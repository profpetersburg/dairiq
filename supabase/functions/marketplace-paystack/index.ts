import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";
import { collectionProviderBlock } from "../_shared/payment-provider-controls.ts";

import { eligibleForSplit, initializeSplit, initializeMpesaCheckout, mpesaRouteSelected, lookupSplit, splitEnabled, supplierSplitSelected, verifySplitPayment } from "../_shared/marketplace-paystack-split.ts";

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

// When `channel` is "all" (or anything not in the map) we send no `channels`
// field to Paystack, so the hosted checkout shows every method enabled on the
// account (card, M-Pesa, Apple Pay, bank transfer, etc.) — matching the
// subscription checkout behaviour. Specific channels can still be requested.
const CHANNELS: Record<string, string[]> = {
  card: ["card"],
  apple_pay: ["apple_pay"],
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
    if (!orderId || (action !== "initialize" && action !== "verify")) {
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
      .select("id, order_number, buyer_user_id, total_amount, balance_due_amount, wallet_applied_amount, currency, status, supplier_id, fulfilment_method, delivery_fee, selected_driver_id")
      .eq("id", orderId)
      .maybeSingle();
    if (!order) return json({ error: "Order not found" }, 404);
    if (order.buyer_user_id !== user.id) return json({ error: "This order does not belong to you" }, 403);

    // Verification must continue after a provider is disabled. Only new starts
    // are gated, including bank splits and the hosted M-Pesa withdrawal pilot.
    if (action === "initialize") {
      const providerBlock = await collectionProviderBlock(admin, "paystack");
      if (providerBlock) return json(providerBlock.body, providerBlock.status);
    }

    const split = await lookupSplit(admin, "order_id", orderId);
    if (action === "verify" && split) {
      const result = await verifySplitPayment(admin, split);
      const { data: latest } = await admin.from("marketplace_orders").select("status").eq("id", orderId).single();
      return json(latest?.status === "CANCELLED" ? { ...result, status: "CANCELLED" } : result);
    }
    if (action === "initialize" && (split?.route==="MPESA_TRANSFER" || (!split&&eligibleForSplit(order)&&await mpesaRouteSelected(admin,order.supplier_id)))) {
      if(order.status!=="PENDING_PAYMENT")return json({error:"Order is not awaiting payment."},409);
      const result=await initializeMpesaCheckout(admin,order,user,channel);
      return json(result,result.statusCode??200);
    }
    if (action === "initialize" && (split || (eligibleForSplit(order) && await splitEnabled(admin) && await supplierSplitSelected(admin,order.supplier_id)))) {
      if (order.status !== "PENDING_PAYMENT") return json({ error: "Order is not awaiting payment." }, 409);
      const result = await initializeSplit(admin, order, user, channel);
      return json(result, result.statusCode ?? 200);
    }
    if (!paystackSecret) return json({ error: "Card payments are not configured yet." }, 503);
    if (action === "verify") {
      return json(await verifyOrderPayment(admin, paystackSecret, order));
    }

    if (order.status !== "PENDING_PAYMENT") {
      return json({ error: "This order is not awaiting payment.", status: order.status }, 409);
    }

    const amount = Number(order.balance_due_amount ?? Math.max(Number(order.total_amount) - Number(order.wallet_applied_amount ?? 0), 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      return json({ error: "This order has no payable amount" }, 400);
    }

    // Supersede any earlier unfinished card attempt so only one reference can settle the order.
    await admin
      .from("marketplace_payments")
      .update({ status: "CANCELLED", failure_reason: "Superseded by a new payment attempt", updated_at: new Date().toISOString() })
      .eq("order_id", orderId)
      .eq("provider", "paystack")
      .in("status", ["PENDING", "PROCESSING"]);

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
    if (channel && CHANNELS[channel]) {
      initBody.channels = CHANNELS[channel];
    }

    const initRes = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${paystackSecret}`, "Content-Type": "application/json" },
      body: JSON.stringify(initBody),
    });
    const initData = await initRes.json();

    if (!initData?.status || !initData?.data?.authorization_url) {
      console.error("[marketplace-paystack] init failed:", JSON.stringify(initData));
      await admin.rpc("fail_marketplace_payment", {
        p_payment_id: payment.id,
        p_reason: initData?.message || "Paystack initialization failed",
      });
      return json({ error: "The payment page could not be opened. Please try again." }, 502);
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

async function verifyOrderPayment(
  admin: SupabaseClient,
  paystackSecret: string,
  order: { id: string; status: string; total_amount: number; balance_due_amount?: number | null; wallet_applied_amount?: number | null; currency: string },
) {
  if (order.status !== "PENDING_PAYMENT") return { status: "PAID" };

  const { data: payment } = await admin
    .from("marketplace_payments")
    .select("id, amount, provider_checkout_id")
    .eq("order_id", order.id)
    .eq("provider", "paystack")
    .in("status", ["PENDING", "PROCESSING"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!payment?.provider_checkout_id) return { status: "NONE" };

  const res = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(payment.provider_checkout_id)}`,
    { headers: { Authorization: `Bearer ${paystackSecret}` } },
  );
  const result = await res.json();
  const tx = result?.data;
  if (!result?.status || !tx) return { status: "PENDING" };

  if (tx.status === "success") {
    const paidOk = Number(tx.amount) === Math.round(Number(order.balance_due_amount ?? Math.max(Number(order.total_amount) - Number(order.wallet_applied_amount ?? 0), 0)) * 100) &&
      String(tx.currency).toUpperCase() === String(order.currency).toUpperCase();
    if (!paidOk) {
      await admin.rpc("fail_marketplace_payment", {
        p_payment_id: payment.id,
        p_reason: `Amount mismatch: expected ${order.balance_due_amount ?? (Number(order.total_amount) - Number(order.wallet_applied_amount ?? 0))} ${order.currency}, received ${Number(tx.amount) / 100} ${tx.currency}`,
        p_raw_callback: tx,
      });
      return { status: "FAILED" };
    }
    const { error } = await admin.rpc("confirm_marketplace_payment", {
      p_payment_id: payment.id,
      p_provider_ref: String(tx.reference),
      p_raw_callback: tx,
    });
    if (error) {
      console.error("[marketplace-paystack] confirm error:", error.message);
      return { status: "PENDING" };
    }
    return { status: "PAID" };
  }

  if (tx.status === "failed" || tx.status === "reversed" || tx.status === "abandoned") {
    // "abandoned" also covers a checkout that is still open, so only record hard failures.
    if (tx.status !== "abandoned") {
      await admin.rpc("fail_marketplace_payment", {
        p_payment_id: payment.id,
        p_reason: tx.gateway_response || `Paystack status ${tx.status}`,
        p_raw_callback: tx,
      });
      return { status: "FAILED" };
    }
  }
  return { status: "PENDING" };
}
