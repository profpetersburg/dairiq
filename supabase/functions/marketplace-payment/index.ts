import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { recoverMarketplaceSwitch, checking } from "../_shared/paystack-switch-recovery.ts";
import { collectionProviderBlock } from "../_shared/payment-provider-controls.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalisePhone(phone: string): string | null {
  let p = phone.replace(/\s/g, "").replace(/^\+/, "");
  if (p.startsWith("254")) {
    // already correct
  } else if (p.startsWith("0")) {
    p = "254" + p.slice(1);
  } else if (p.startsWith("7") && p.length === 9) {
    p = "254" + p;
  } else {
    return null;
  }
  if (!/^2547\d{8}$/.test(p)) return null;
  return p;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return json({ error: "Authentication required" }, 401);
    }

    const body = await req.json();
    const { orderId, phone, action } = body ?? {};
    const checkOnly = action === "check_previous";
    if (!orderId || (!checkOnly && !phone)) {
      return json({ error: "Missing required fields: orderId, phone" }, 400);
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return json({ error: "Invalid or expired session" }, 401);
    }

    const formattedPhone = checkOnly ? "" : (normalisePhone(phone) || "");
    if (!checkOnly && !formattedPhone) {
      return json({ error: "Enter a valid Safaricom number, for example 0712345678." }, 400);
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // The buyer must own the order. Checked server-side; the order id alone is not proof.
    const { data: order, error: orderErr } = await admin
      .from("marketplace_orders")
      .select("id, order_number, buyer_user_id, total_amount, balance_due_amount, wallet_applied_amount, currency, status, supplier_id, fulfilment_method, livestock_reserved_until")
      .eq("id", orderId)
      .maybeSingle();

    if (orderErr || !order) {
      return json({ error: "Order not found" }, 404);
    }
    if (order.buyer_user_id !== user.id) {
      return json({ error: "This order does not belong to you" }, 403);
    }
    if (order.livestock_reserved_until) return json({ error: "Livestock reservations must use Paystack at collection." }, 409);
    if (order.status !== "PENDING_PAYMENT") {
      if (order.status !== "CANCELLED") return json({status:"COMPLETED",message:"Your previous payment has been confirmed. No new payment was started."});
      return json(
        { error: "This order is not awaiting payment.", status: order.status },
        409,
      );
    }

    const { data: split, error: splitError } = await admin.from("marketplace_paystack_split_ledger")
      .select("order_id").eq("order_id", orderId).maybeSingle();
    if (splitError) return json({ error: "Could not establish the order's settlement route." }, 503);
    if (split) return json({ error: "This order is locked to hosted Paystack. Direct M-PESA is not available." }, 409);
    if(order.fulfilment_method==="COLLECTION"&&order.currency==="KES"&&Number(order.wallet_applied_amount)===0){
      const {data:route,error:re}=await admin.from("marketplace_paystack_mpesa_preferences").select("route").eq("supplier_id",order.supplier_id).maybeSingle();
      if(re)return json({error:"Could not establish the supplier payout route."},503);
      if(route?.route==="MPESA_TRANSFER")return json({error:"This supplier uses Paystack-only checkout. No direct Till payment was started."},409);
    }

    const recovery = await recoverMarketplaceSwitch(admin,orderId,Deno.env.get("PAYSTACK_SECRET_KEY"));
    if(checkOnly || recovery.status!=="READY")return json(recovery,recovery.status==="PREVIOUS_PAYMENT_CHECKING"?409:200);
    const providerBlock = await collectionProviderBlock(admin, "mpesa");
    if (providerBlock) return json(providerBlock.body, providerBlock.status);

    // Re-read the amount from the frozen order total — never from the request body.
    const amount = Number(order.balance_due_amount ?? Math.max(Number(order.total_amount) - Number(order.wallet_applied_amount ?? 0), 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return json({ error: "This order has no payable amount" }, 400);
    }

    // Reuse any pending attempt so a retry does not create a second payable record.
    const { data: existing, error: existingError } = await admin
      .from("marketplace_payments")
      .select("id, status, provider_checkout_id, created_at")
      .eq("order_id", orderId)
      .eq("method", "MPESA")
      .in("status", ["PENDING", "PROCESSING"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingError) return json(checking(), 503);

    let paymentId: string;
    if (existing) {
      const ageMinutes = (Date.now() - new Date(existing.created_at).getTime()) / 60000;
      const inSwitch = (await admin.from("platform_payment_provider_settings").select("paystack_enabled").eq("id",true).single()).data?.paystack_enabled !== true;
      if (existing.provider_checkout_id && (ageMinutes < 5 || inSwitch)) {
        return json({
          paymentId: existing.id,
          status: "STK_SENT",
          checkoutRequestId: existing.provider_checkout_id,
          message: "A payment request is already pending. Check your phone for the M-Pesa prompt.",
        });
      }
      if (inSwitch) return json({status:"PREVIOUS_PAYMENT_CHECKING",message:"An M-Pesa payment request is already awaiting confirmation."},409);
      await admin
        .from("marketplace_payments")
        .update({
          status: "FAILED",
          failure_reason: "Superseded by a new payment attempt",
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);
      paymentId = existing.id;
      const {error:reuseError}=await admin
        .from("marketplace_payments")
        .update({
          status: "PENDING",
          method: "MPESA",
          amount,
          currency: order.currency,
          failure_reason: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", paymentId);
      if(reuseError) {
        const latest=await recoverMarketplaceSwitch(admin,orderId,Deno.env.get("PAYSTACK_SECRET_KEY"));
        return json(latest.status==="READY"?checking():latest,latest.status==="COMPLETED"?200:409);
      }
    } else {
      // Every retry after a terminal M-Pesa attempt gets a new key. Requests
      // racing from the same terminal attempt still share a deterministic key.
      // During a provider switch the database also locks and rechecks the order.
      const { data: previous, error: previousError } = await admin
        .from("marketplace_payments")
        .select("id")
        .eq("order_id", orderId)
        .eq("method", "MPESA")
        .in("status", ["FAILED", "CANCELLED"])
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (previousError) return json(checking(), 503);
      const idempotencyKey = previous ? `mkt-order-${orderId}-retry-${previous.id}` : `mkt-order-${orderId}`;
      const { data: created, error: createErr } = await admin
        .from("marketplace_payments")
        .insert({
          order_id: orderId,
          buyer_user_id: user.id,
          supplier_id: order.supplier_id,
          amount,
          currency: order.currency,
          method: "MPESA",
          provider: "mpesa",
          status: "PENDING",
          idempotency_key: idempotencyKey,
        })
        .select("id")
        .single();

      if (createErr || !created) {
        // A concurrent request may have reserved or settled already. Never
        // reuse its reservation to send a second STK request.
        const latest=await recoverMarketplaceSwitch(admin,orderId,Deno.env.get("PAYSTACK_SECRET_KEY"));
        if(latest.status!=="READY")return json(latest,latest.status==="COMPLETED"?200:409);
        return json(checking(),409);
      } else {
        paymentId = created.id;
      }
    }

    const consumerKey = Deno.env.get("MPESA_CONSUMER_KEY");
    const consumerSecret = Deno.env.get("MPESA_CONSUMER_SECRET");
    const passkey = Deno.env.get("MPESA_PASSKEY");
    const shortcode = Deno.env.get("MPESA_SHORTCODE");
    const mpesaEnv = Deno.env.get("MPESA_ENV") || "sandbox";

    if (!consumerKey || !consumerSecret || !passkey || !shortcode) {
      await admin.rpc("fail_marketplace_payment", {
        p_payment_id: paymentId,
        p_reason: "M-Pesa is not configured",
      });
      return json({
        paymentId,
        status: "FAILED",
        message: "M-Pesa is not fully configured yet. Please contact support.",
      }, 503);
    }

    const authUrl = mpesaEnv === "production"
      ? "https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials"
      : "https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials";

    const tokenRes = await fetch(authUrl, {
      headers: { Authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}` },
    });
    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;

    if (!accessToken) {
      console.error("[marketplace-payment] Daraja auth failed:", JSON.stringify(tokenData));
      await admin.rpc("fail_marketplace_payment", {
        p_payment_id: paymentId,
        p_reason: "Daraja authentication failed",
      });
      return json({
        paymentId,
        status: "FAILED",
        message: "Payment service authentication failed. Please try again later.",
      }, 502);
    }

    const timestamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
    const password = btoa(`${shortcode}${passkey}${timestamp}`);

    const stkUrl = mpesaEnv === "production"
      ? "https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest"
      : "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest";

    const callbackUrl = Deno.env.get("MPESA_MARKETPLACE_CALLBACK_URL") ||
      `${Deno.env.get("SUPABASE_URL")}/functions/v1/marketplace-mpesa-callback`;

    const beforeStk=await recoverMarketplaceSwitch(admin,orderId,Deno.env.get("PAYSTACK_SECRET_KEY"));
    if(beforeStk.status!=="READY"){
      await admin.rpc("fail_marketplace_payment",{p_payment_id:paymentId,p_reason:"New collection not sent: previous payment awaiting confirmation"});
      return json(beforeStk,beforeStk.status==="COMPLETED"?200:409);
    }
    const stkRes = await fetch(stkUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        // M-Pesa only accepts whole shillings.
        Amount: Math.round(amount),
        PartyA: formattedPhone,
        PartyB: shortcode,
        PhoneNumber: formattedPhone,
        CallBackURL: callbackUrl,
        AccountReference: order.order_number,
        TransactionDesc: `DairiQ marketplace ${order.order_number}`,
      }),
    });

    const stkData = await stkRes.json();

    if (stkData.ResponseCode === "0") {
      await admin
        .from("marketplace_payments")
        .update({
          provider_ref: stkData.CheckoutRequestID,
          provider_checkout_id: stkData.CheckoutRequestID,
          status: "PROCESSING",
          updated_at: new Date().toISOString(),
        })
        .eq("id", paymentId);

      return json({
        paymentId,
        status: "STK_SENT",
        checkoutRequestId: stkData.CheckoutRequestID,
        message: "Payment request sent. Check your phone and enter your M-Pesa PIN to complete the payment.",
      });
    }

    await admin.rpc("fail_marketplace_payment", {
      p_payment_id: paymentId,
      p_reason: stkData.errorMessage || stkData.ResponseDescription || "STK push rejected",
      p_raw_callback: stkData,
    });

    console.error("[marketplace-payment] STK push failed:", JSON.stringify(stkData));
    return json({
      paymentId,
      status: "FAILED",
      message: stkData.errorMessage || stkData.ResponseDescription || "The M-Pesa request failed. Please try again.",
    }, 400);
  } catch (err) {
    console.error("[marketplace-payment] Error:", (err as Error).message);
    return json({ error: "An unexpected error occurred. Please try again." }, 500);
  }
});
