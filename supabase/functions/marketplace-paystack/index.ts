import { createClient } from "npm:@supabase/supabase-js@2.58.0";
import { recoverMarketplaceSwitch } from "../_shared/paystack-switch-recovery.ts";
import { collectionProviderBlock } from "../_shared/payment-provider-controls.ts";

import { eligibleForSplit, initializeSplit, initializeMpesaCheckout, mpesaRouteSelected, lookupSplit, splitEnabled, supplierSplitSelected, verifySplitPayment } from "../_shared/marketplace-paystack-split.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function safeCheckoutUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "checkout.paystack.com" && !u.port && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// When `channel` is "all" (or anything not in the map) we send no `channels`
// field to Paystack, so the hosted checkout shows every method enabled on the
// account (card, M-Pesa, Apple Pay, bank transfer, etc.) — matching the
// subscription checkout behaviour. Specific channels can still be requested.
const CHANNELS: Record<string, string[]> = {
  card: ["card"],
  apple_pay: ["apple_pay"],
  livestock: ["card", "mobile_money"],
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return json({ error: "Authentication required" }, 401);
    }

    const { action, orderId, channel, callbackOrigin } = (await req.json()) ?? {};
    if (!orderId || (action !== "initialize" && action !== "verify" && action !== "resume")) {
      return json({ error: "Missing or invalid fields" }, 400);
    }

    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: "Invalid or expired session" }, 401);

    const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: order } = await admin
      .from("marketplace_orders")
      .select("id, order_number, buyer_user_id, total_amount, balance_due_amount, wallet_applied_amount, currency, status, supplier_id, fulfilment_method, delivery_fee, selected_driver_id, livestock_reserved_until, livestock_arrival_at, livestock_inspected_at")
      .eq("id", orderId)
      .maybeSingle();
    if (!order) return json({ error: "Order not found" }, 404);
    if (order.buyer_user_id !== user.id) return json({ error: "This order does not belong to you" }, 403);

    if (action === "initialize" && order.livestock_reserved_until && (
      !order.livestock_arrival_at || !order.livestock_inspected_at ||
      Date.parse(order.livestock_reserved_until) <= Date.now() || order.status !== "PENDING_PAYMENT"
    )) return json({ error: "Confirm inspection at the supplier before paying, and check the reservation expiry." }, 409);
    if (action === "resume" && (!order.livestock_reserved_until || !order.livestock_arrival_at || !order.livestock_inspected_at || order.status !== "PENDING_PAYMENT")) {
      return json({ error: "There is no eligible livestock checkout to resume." }, 409);
    }
    const selectedChannel = order.livestock_reserved_until ? "livestock" : channel;

    // Verification must continue after a provider is disabled. Only new starts
    // are gated, including bank splits and the hosted M-Pesa withdrawal pilot.
    if (action === "initialize") {
      const providerBlock = await collectionProviderBlock(admin, "paystack");
      if (providerBlock) return json(providerBlock.body, providerBlock.status);
    }

    const split = await lookupSplit(admin, "order_id", orderId);
    // Resume is strictly read/reconcile-only. It never calls transaction/initialize,
    // creates a payment row, or reserves a new split ledger.
    if (action === "resume") {
      const providerBlock = await collectionProviderBlock(admin, "paystack");
      if (providerBlock) return json(providerBlock.body, providerBlock.status);
      if (split) {
        const result = await verifySplitPayment(admin, split);
        if (result.status === "PAID" || result.status === "FAILED") return json(result);
        const latest = await lookupSplit(admin, "order_id", orderId);
        const url = latest?.payment_state === "PENDING" ? safeCheckoutUrl(latest.authorization_url) : null;
        if (result.status === "PENDING" && url) return json({ url, reference: latest?.reference, resumed: true });
        return json({ status: "PREVIOUS_PAYMENT_CHECKING", error: "The existing payment needs reconciliation. Do not pay again." }, 409);
      }
      const prior = await recoverMarketplaceSwitch(admin, orderId, paystackSecret);
      if (prior.status === "COMPLETED") return json({ status: "PAID" });
      if (prior.status === "READY") return json({ status: "FAILED" });
      const { data: attempt, error: attemptError } = await admin.from("marketplace_payments")
        .select("id,provider_checkout_id").eq("order_id", orderId).eq("provider", "paystack")
        .in("status", ["PENDING","PROCESSING"]).maybeSingle();
      if (attemptError || !attempt) return json({ status: "PREVIOUS_PAYMENT_CHECKING", error: "Check the existing payment before retrying." }, 409);
      const { data: link, error: linkError } = await admin.from("livestock_checkout_links")
        .select("authorization_url,reference").eq("payment_id", attempt.id).eq("reference", attempt.provider_checkout_id).maybeSingle();
      const url = !linkError ? safeCheckoutUrl(link?.authorization_url) : null;
      if (url) return json({ url, reference: link?.reference, resumed: true });
      return json({ status: "PREVIOUS_PAYMENT_CHECKING", error: "The original checkout link is not available. Check payment status or contact support; do not pay again." }, 409);
    }
    if (action === "verify" && split) {
      const result = await verifySplitPayment(admin, split);
      const { data: latest } = await admin.from("marketplace_orders").select("status").eq("id", orderId).single();
      return json(latest?.status === "CANCELLED" ? { ...result, status: "CANCELLED" } : result);
    }
    if (action === "initialize" && (split?.route==="MPESA_TRANSFER" || (!split&&eligibleForSplit(order)&&await mpesaRouteSelected(admin,order.supplier_id)))) {
      if(order.status!=="PENDING_PAYMENT")return json({error:"Order is not awaiting payment."},409);
      const result=await initializeMpesaCheckout(admin,order,user,selectedChannel);
      return json(result,result.statusCode??200);
    }
    if (action === "initialize" && (split || (eligibleForSplit(order) && await splitEnabled(admin) && await supplierSplitSelected(admin,order.supplier_id)))) {
      if (order.status !== "PENDING_PAYMENT") return json({ error: "Order is not awaiting payment." }, 409);
      const result = await initializeSplit(admin, order, user, selectedChannel);
      return json(result, result.statusCode ?? 200);
    }
    if (!paystackSecret) return json({ error: "Card payments are not configured yet." }, 503);
    if (action === "verify") {
      if(order.status==="CANCELLED")return json({status:"CANCELLED"});
      const result=await recoverMarketplaceSwitch(admin,orderId,paystackSecret);
      return json({...result,status:result.status==="COMPLETED"?"PAID":result.status==="READY"?"FAILED":"PENDING"});
    }

    if (order.status !== "PENDING_PAYMENT") {
      return json({ error: "This order is not awaiting payment.", status: order.status }, 409);
    }

    const amount = Number(order.balance_due_amount ?? Math.max(Number(order.total_amount) - Number(order.wallet_applied_amount ?? 0), 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return json({ error: "This order has no payable amount" }, 400);
    }

    const prior=await recoverMarketplaceSwitch(admin,orderId,paystackSecret);
    if(prior.status!=="READY")return json(prior,prior.status==="COMPLETED"?200:409);

    const reference = `mkt-${order.order_number}-${crypto.randomUUID().slice(0, 8)}`;
    const { data: payment, error: createErr } = await admin
      .from("marketplace_payments")
      .insert({
        order_id: orderId,
        buyer_user_id: user.id,
        supplier_id: order.supplier_id,
        amount,
        currency: order.currency,
        method: "CARD",
        provider: "paystack",
        status: "PENDING",
        idempotency_key: reference,
        provider_checkout_id: reference,
      })
      .select("id")
      .single();
    if (createErr || !payment) {
      console.error("[marketplace-paystack] create failed:", createErr?.message);
      return json({ error: "Could not start the payment. Please try again." }, 500);
    }

    const origin = typeof callbackOrigin === "string" && /^https?:\/\/[^/]+$/.test(callbackOrigin)
      ? callbackOrigin
      : Deno.env.get("SITE_URL") || "";

    const initBody: Record<string, unknown> = {
      email: user.email,
      amount: Math.round(amount * 100),
      currency: order.currency,
      reference,
      callback_url: origin ? `${origin}/app/marketplace/orders/${orderId}` : undefined,
      metadata: { kind: "marketplace", order_id: orderId, payment_id: payment.id },
    };

    // Only restrict channels when a specific one is requested. For "all" or
    // unspecified, omit the field so Paystack shows every available method.
    if (selectedChannel && CHANNELS[selectedChannel]) {
      initBody.channels = CHANNELS[selectedChannel];
    }

    const initRes = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify(initBody),
    });
    const initData = await initRes.json();

    if (!initData?.status || !initData?.data?.authorization_url) {
      console.error("[marketplace-paystack] init failed:", JSON.stringify(initData));
      return json({status:"PREVIOUS_PAYMENT_CHECKING",message:"We’re checking your previous payment"},502);
    }

    if (order.livestock_reserved_until) {
      const url = safeCheckoutUrl(initData.data.authorization_url);
      if (!url || initData.data.reference !== reference) {
        return json({ status: "PREVIOUS_PAYMENT_CHECKING", message: "Checkout response requires reconciliation." }, 502);
      }
      const { error: saveError } = await admin.from("livestock_checkout_links")
        .insert({ payment_id: payment.id, reference, authorization_url: url });
      if (saveError) return json({ status: "PREVIOUS_PAYMENT_CHECKING", message: "Checkout link could not be confirmed. Check payment status." }, 502);
    }

    await admin
      .from("marketplace_payments")
      .update({ status: "PROCESSING", provider_ref: reference, updated_at: new Date().toISOString() })
      .eq("id", payment.id);

    return json({ url: initData.data.authorization_url, reference });
  } catch (err) {
    console.error("[marketplace-paystack] Error:", (err as Error).message);
    return json({ error: "An unexpected error occurred. Please try again." }, 500);
  }
});
