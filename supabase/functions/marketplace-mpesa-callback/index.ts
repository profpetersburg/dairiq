import { createClient } from "npm:@supabase/supabase-js@2.58.0";

/**
 * M-Pesa STK callback for marketplace orders.
 *
 * Safaricom posts to this endpoint unauthenticated, so the payload itself cannot be
 * trusted. Two things make it safe to act on:
 *
 *   1. The CheckoutRequestID must match a payment row this platform created and stored
 *      at initiation. An attacker cannot guess one, and an unknown id is dropped.
 *   2. The credited amount must equal the order total frozen at order time. A callback
 *      claiming a smaller amount is recorded but does not settle the order.
 *
 * Settlement itself is idempotent inside `confirm_marketplace_payment`: it claims the
 * payment with `WHERE status IN ('PENDING','PROCESSING')`, so Safaricom's retries update
 * zero rows the second time and no ledger entries are duplicated.
 *
 * Safaricom expects a 200 with a body; anything else makes it retry.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function ack(message: string) {
  return new Response(
    JSON.stringify({ ResponseCode: "0", ResponseDesc: message }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const payload = await req.json();
    const stk = payload?.Body?.stkCallback;

    if (!stk) {
      console.error("[marketplace-mpesa-callback] Malformed callback body");
      return ack("Ignored");
    }

    const checkoutRequestId: string | undefined = stk.CheckoutRequestID;
    const resultCode = String(stk.ResultCode ?? "");
    const resultDesc: string = stk.ResultDesc ?? "";

    if (!checkoutRequestId) {
      console.error("[marketplace-mpesa-callback] No CheckoutRequestID in callback");
      return ack("Ignored");
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Match only a payment this platform initiated.
    const { data: payment } = await admin
      .from("marketplace_payments")
      .select("id, order_id, amount, status")
      .eq("provider_checkout_id", checkoutRequestId)
      .maybeSingle();

    if (!payment) {
      console.error(
        "[marketplace-mpesa-callback] Unknown CheckoutRequestID:",
        checkoutRequestId,
      );
      return ack("Ignored");
    }

    // Already settled — a retry. Acknowledge without touching anything.
    if (payment.status === "SUCCEEDED") {
      return ack("Already processed");
    }

    if (resultCode !== "0") {
      const { error } = await admin.rpc("fail_marketplace_payment", {
        p_payment_id: payment.id,
        p_reason: resultDesc || `M-Pesa result code ${resultCode}`,
        p_raw_callback: payload,
      });
      if (error) {
        console.error("[marketplace-mpesa-callback] fail record error:", error.message);
        return new Response("Retry", { status: 500, headers: corsHeaders });
      }
      console.log(
        "[marketplace-mpesa-callback] Payment failed",
        payment.id,
        "code",
        resultCode,
        resultDesc,
      );
      return ack("Recorded failure");
    }

    const items: { Name?: string; Value?: string | number }[] =
      stk.CallbackMetadata?.Item ?? [];
    const paidAmount = Number(
      items.find((i) => i.Name === "Amount")?.Value ?? NaN,
    );
    const receipt = String(
      items.find((i) => i.Name === "MpesaReceiptNumber")?.Value ?? "",
    );

    // The callback reports what was actually paid. It must match the order total.
    if (!Number.isFinite(paidAmount) || Math.round(paidAmount) !== Math.round(Number(payment.amount))) {
      console.error(
        "[marketplace-mpesa-callback] Amount mismatch for payment",
        payment.id,
        "expected",
        payment.amount,
        "received",
        paidAmount,
      );
      await admin.rpc("fail_marketplace_payment", {
        p_payment_id: payment.id,
        p_reason: `Amount mismatch: expected ${payment.amount}, received ${paidAmount}`,
        p_raw_callback: payload,
      });
      return ack("Recorded mismatch");
    }

    const { error: confirmErr } = await admin.rpc("confirm_marketplace_payment", {
      p_payment_id: payment.id,
      p_provider_ref: receipt || checkoutRequestId,
      p_raw_callback: payload,
    });

    if (confirmErr) {
      // Returning non-200 lets Safaricom retry rather than silently losing a real payment.
      console.error("[marketplace-mpesa-callback] confirm error:", confirmErr.message);
      return new Response("Retry", { status: 500, headers: corsHeaders });
    }

    console.log("[marketplace-mpesa-callback] Payment confirmed", payment.id, "receipt", receipt);
    return ack("Accepted");
  } catch (err) {
    console.error("[marketplace-mpesa-callback] Error:", (err as Error).message);
    return new Response("Retry", { status: 500, headers: corsHeaders });
  }
});
