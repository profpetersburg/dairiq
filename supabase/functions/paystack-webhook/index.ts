import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";

import { MPESA_CHARGE_PREFIX, MPESA_WITHDRAWAL_PREFIX, reconcileMpesaWithdrawal } from "../_shared/marketplace-paystack-mpesa.ts";
import { lookupSplit, SPLIT_REFERENCE_PREFIX, splitTestSecret, verifySplitPayment } from "../_shared/marketplace-paystack-split.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  // Select the guarded staging test secret only for pilot charge references.
  // Untrusted JSON is used solely to choose the signature key; no state is
  // touched until the signature is validated.
  const body = await req.text();
  let event;
  try { event = JSON.parse(body); } catch {
    return new Response(JSON.stringify({ error: "Invalid webhook JSON" }), { status: 400 });
  }
  const eventReference=String(event.data?.transaction?.reference??event.data?.reference??"");
  const isMpesaWithdrawal=eventReference.startsWith(MPESA_WITHDRAWAL_PREFIX);
  const isMpesaCharge=eventReference.startsWith(MPESA_CHARGE_PREFIX);
  const isSplit = eventReference.startsWith(SPLIT_REFERENCE_PREFIX)||isMpesaCharge;
  const paystackSecret = isSplit||isMpesaWithdrawal ? splitTestSecret() : Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!paystackSecret) {
    return new Response(
      JSON.stringify({ error: "Paystack not configured" }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  // Verify the Paystack signature
  const signature = req.headers.get("x-paystack-signature");
  if (!signature) {
    return new Response(
      JSON.stringify({ error: "Missing x-paystack-signature header" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  // Verify signature using HMAC-SHA512
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(paystackSecret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );

  const expectedSig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(body),
  );

  const expectedSigHex = Array.from(new Uint8Array(expectedSig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (signature !== expectedSigHex) {
    console.error("[paystack-webhook] Signature verification failed");
    return new Response(
      JSON.stringify({ error: "Webhook signature verification failed" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  try {
    if(isMpesaWithdrawal){
      if(["transfer.success","transfer.failed","transfer.reversed"].includes(String(event.event))){
        await reconcileMpesaWithdrawal(supabase,paystackSecret,eventReference);
      }
      return new Response(JSON.stringify({received:true}),{headers:{...corsHeaders,"Content-Type":"application/json"}});
    }
    if (isSplit) {
      const ledger = await lookupSplit(supabase, "reference", eventReference);
      if (!ledger) throw new Error("Unknown split transaction reference");
      if(isMpesaCharge&&(/^(charge.dispute|refund)\./.test(String(event.event))||event.event==="charge.reversed")){
        const {error}=await supabase.from("marketplace_paystack_split_ledger").update({mpesa_recovery_hold:true,reconciliation_note:"Paystack refund/dispute/reversal requires review."}).eq("order_id",ledger.order_id);
        if(error)throw new Error("Could not hold earnings for reversal review");
      }
      if (["charge.success", "charge.failed","charge.reversed"].includes(String(event.event))) {
        // A signed webhook is a signal, not financial proof: use server verification.
        const verified = await verifySplitPayment(supabase, ledger);
        if (event.event === "charge.success" && verified.status !== "PAID") throw new Error("Split charge not yet verified");
      }
      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (["transfer.success", "transfer.failed", "transfer.reversed"].includes(String(event.event))) {
      const transfer = event.data || {};
      const reference = String(transfer.reference || "");
      if (reference) {
        const { data: payout, error: payoutLookupError } = await supabase
          .from("vet_payout_requests").select("id, status, transfer_code, amount, currency")
          .eq("provider_reference", reference).maybeSingle();
        if (payoutLookupError) throw new Error(payoutLookupError.message);
        if (payout) {
          if (event.event === "transfer.success" &&
              (Math.round(Number(transfer.amount)) !== Math.round(Number(payout.amount) * 100) ||
               String(transfer.currency || "").toUpperCase() !== String(payout.currency).toUpperCase())) {
            console.error("[paystack-webhook] Vet payout transfer amount/currency mismatch; payout held for reconciliation", payout.id);
            return new Response(JSON.stringify({ received: true, reconciliation_required: true }), {
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
          const finalStatus = event.event === "transfer.success" ? "PAID" : event.event === "transfer.reversed" ? "REVERSED" : "FAILED";
          const { error: payoutFinalizeError } = await supabase.rpc("finalize_vet_payout_transfer", {
            p_request_id: payout.id, p_status: finalStatus, p_provider_reference: reference,
            p_transfer_code: transfer.transfer_code || payout.transfer_code,
            p_failure_reason: finalStatus === "FAILED" ? (transfer.reason || transfer.gateway_response || String(event.event)) : null,
          });
          if (payoutFinalizeError) throw new Error(payoutFinalizeError.message);
        } else { console.warn("[paystack-webhook] No veterinarian payout matched transfer reference", reference); }
      }
      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (event.data?.metadata?.kind === "vet_subscription") {
      await processVetSubscriptionEvent(supabase, event);
    } else if (event.data?.metadata?.kind === "vet_consultation") {
      await processVetConsultationEvent(supabase, event);
    } else if (event.data?.metadata?.kind === "marketplace") {
      await processMarketplaceEvent(supabase, event);
    } else if (event.event === "charge.success") {
      const data = event.data;
      const reference = data.reference;
      const metadata = data.metadata || {};

      const paymentId = metadata.payment_id;
      const orgId = metadata.org_id;
      const planId = metadata.plan_id;
      const billingCycle = metadata.billing_cycle || "monthly";

      if (!paymentId || !orgId || !planId) {
        // Try to find the payment by reference
        const { data: payment } = await supabase
          .from("payments")
          .select("id, org_id, plan_id, billing_cycle")
          .eq("paystack_reference", reference)
          .maybeSingle();

        if (payment) {
          await processPayment(supabase, payment.id, payment.org_id, payment.plan_id, payment.billing_cycle, reference);
        } else {
          console.error("[paystack-webhook] Could not find payment for reference:", reference);
        }
      } else {
        await processPayment(supabase, paymentId, orgId, planId, billingCycle, reference);
      }
    } else if (event.event === "charge.failed") {
      const reference = event.data?.reference;
      if (reference) {
        await supabase
          .from("payments")
          .update({ status: "FAILED", failure_reason: event.data?.gateway_response || "Payment failed", updated_at: new Date().toISOString() })
          .eq("paystack_reference", reference)
          .eq("status", "PENDING");
      }
    } else {
      console.log(`[paystack-webhook] Unhandled event: ${event.event}`);
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[paystack-webhook] Error processing event:", err instanceof Error ? err.message : "Unknown webhook error");
    return new Response(
      JSON.stringify({ error: "Failed to process webhook" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  async function processMarketplaceEvent(
    supabase: SupabaseClient,
    event: { event: string; data: Record<string, any> },
  ) {
    const tx = event.data;
    const { data: payment } = await supabase
      .from("marketplace_payments")
      .select("id, amount, currency, status")
      .eq("provider_checkout_id", String(tx.reference))
      .maybeSingle();
    if (!payment || payment.status === "SUCCEEDED") return;

    if (event.event === "charge.success") {
      const paidOk = Number(tx.amount) === Math.round(Number(payment.amount) * 100) &&
        String(tx.currency).toUpperCase() === String(payment.currency).toUpperCase();
      if (!paidOk) {
        await supabase.rpc("fail_marketplace_payment", {
          p_payment_id: payment.id,
          p_reason: `Amount mismatch: expected ${payment.amount} ${payment.currency}, received ${Number(tx.amount) / 100} ${tx.currency}`,
          p_raw_callback: tx,
        });
        return;
      }
      const { error } = await supabase.rpc("confirm_marketplace_payment", {
        p_payment_id: payment.id,
        p_provider_ref: String(tx.reference),
        p_raw_callback: tx,
      });
      // Throwing returns a 500 so Paystack retries instead of the payment being dropped.
      if (error) throw new Error(error.message);
    } else if (event.event === "charge.failed") {
      await supabase.rpc("fail_marketplace_payment", {
        p_payment_id: payment.id,
        p_reason: tx.gateway_response || "Payment failed",
        p_raw_callback: tx,
      });
    }
  }

  // Subscription confirmation activates the account only after a signed,
  // amount- and currency-matched Paystack success event.
  async function processVetSubscriptionEvent(
    supabase: SupabaseClient,
    event: { event: string; data: Record<string, any> },
  ) {
    const tx = event.data;
    const transactionId = tx.metadata?.vet_transaction_id;
    const reference = String(tx.reference || "");
    if (!transactionId || !reference) {
      console.error("[paystack-webhook] Veterinary subscription metadata is incomplete");
      return;
    }

    const { data: payment, error: lookupError } = await supabase
      .from("vet_payment_transactions")
      .select("id, subscription_id, amount, currency, provider, provider_reference, status")
      .eq("id", transactionId)
      .maybeSingle();
    if (lookupError) throw new Error(lookupError.message);
    if (!payment || !payment.subscription_id || payment.provider !== "PAYSTACK" ||
        payment.provider_reference !== reference) {
      console.error("[paystack-webhook] Veterinary subscription payment reference mismatch");
      return;
    }
    if (payment.status === "SUCCEEDED") return;

    if (event.event === "charge.success") {
      const receivedAmount = Number(tx.amount) / 100;
      const receivedCurrency = String(tx.currency || "").toUpperCase();
      if (Math.round(receivedAmount * 100) !== Math.round(Number(payment.amount) * 100) ||
          receivedCurrency !== String(payment.currency).toUpperCase()) {
        await supabase.from("vet_payment_transactions")
          .update({ status: "FAILED", provider_payload: tx })
          .eq("id", payment.id).eq("status", "PENDING");
        console.error("[paystack-webhook] Veterinary subscription amount/currency mismatch");
        return;
      }
      const { error } = await supabase.rpc("confirm_vet_subscription_payment", {
        p_transaction_id: payment.id,
        p_provider_reference: reference,
        p_amount: receivedAmount,
        p_currency: receivedCurrency,
        p_provider_payload: tx,
      });
      if (error) throw new Error(error.message);
    } else if (event.event === "charge.failed") {
      await supabase.from("vet_payment_transactions")
        .update({ status: "FAILED", provider_payload: tx })
        .eq("id", payment.id).eq("status", "PENDING");
    }
  }

  // Veterinary consultation payments use their own immutable invoice/ledger.
  // The SQL RPC validates reference, amount and currency and is idempotent.
  async function processVetConsultationEvent(
    supabase: SupabaseClient,
    event: { event: string; data: Record<string, any> },
  ) {
    const tx = event.data;
    const transactionId = tx.metadata?.vet_transaction_id;
    const reference = String(tx.reference || "");
    if (!transactionId || !reference) {
      console.error("[paystack-webhook] Veterinary payment metadata is incomplete");
      return;
    }

    const { data: payment, error: lookupError } = await supabase
      .from("vet_payment_transactions")
      .select("id, invoice_id, amount, currency, provider, provider_reference, status")
      .eq("id", transactionId)
      .maybeSingle();

    if (lookupError) throw new Error(lookupError.message);
    if (!payment || payment.provider_reference !== reference || payment.provider !== "PAYSTACK") {
      console.error("[paystack-webhook] Veterinary payment reference did not match its transaction");
      return;
    }
    if (payment.status === "SUCCEEDED") return;

    if (event.event === "charge.success") {
      const receivedAmount = Number(tx.amount) / 100;
      const receivedCurrency = String(tx.currency || "").toUpperCase();
      if (Math.round(receivedAmount * 100) !== Math.round(Number(payment.amount) * 100) ||
          receivedCurrency !== String(payment.currency).toUpperCase()) {
        // Keep this attempt and invoice locked for manual reconciliation: Paystack
        // says money moved, but the amount/currency does not match the invoice.
        console.error("[paystack-webhook] Veterinary payment amount/currency mismatch; invoice held for reconciliation");
        return;
      }

      const { error } = await supabase.rpc("confirm_vet_consultation_payment", {
        p_transaction_id: payment.id,
        p_provider_reference: reference,
        p_amount: receivedAmount,
        p_currency: receivedCurrency,
        p_provider_payload: tx,
      });
      if (error) throw new Error(error.message);
    } else if (event.event === "charge.failed") {
      const { error } = await supabase.rpc("fail_vet_consultation_payment", {
        p_transaction_id: payment.id,
        p_provider_payload: tx,
      });
      if (error) throw new Error(error.message);
    }
  }

  // Helper: activate subscription after successful Paystack charge
  async function processPayment(
    supabase: SupabaseClient,
    paymentId: string,
    orgId: string,
    planId: string,
    billingCycle: string,
    reference: string,
  ) {
    // Update payment with reference if not already set
    await supabase
      .from("payments")
      .update({
        paystack_reference: reference,
        provider_ref: reference,
        updated_at: new Date().toISOString(),
      })
      .eq("id", paymentId);

    // Activate the subscription
    const { data: result, error: rpcErr } = await supabase.rpc("activate_paystack_subscription", {
      p_org_id: orgId,
      p_plan_id: planId,
      p_billing_cycle: billingCycle,
      p_payment_id: paymentId,
      p_paystack_reference: reference,
    });

    if (rpcErr) {
      console.error("[paystack-webhook] RPC error:", rpcErr.message);
    } else {
      console.log("[paystack-webhook] Subscription activated:", JSON.stringify(result));
    }

    // Send email receipt
    try {
      await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-payment-receipt`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        },
        body: JSON.stringify({ paymentId }),
      });
    } catch (e) {
      console.error("[paystack-webhook] Receipt email failed:", e instanceof Error ? e.message : "Unknown receipt error");
    }
  }
});
