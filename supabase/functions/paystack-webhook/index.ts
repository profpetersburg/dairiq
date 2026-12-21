import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";
import { MPESA_CHARGE_PREFIX, MPESA_WITHDRAWAL_PREFIX, reconcileMpesaWithdrawal } from "../_shared/marketplace-paystack-mpesa.ts";
import { lookupSplit, SPLIT_REFERENCE_PREFIX, splitTestSecret, verifySplitPayment } from "../_shared/marketplace-paystack-split.ts";
import { pilotWebhookKey, verifyWebhookSignature } from "../_shared/paystack-webhook-signature.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, x-paystack-signature, Paystack-Signature",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  const ordinaryKey = Deno.env.get("PAYSTACK_SECRET_KEY");
  const ordinaryWebhookKey = Deno.env.get("PAYSTACK_WEBHOOK_SECRET");
  const rawBody = new Uint8Array(await req.arrayBuffer());
  // Parse before authentication only to select the signing key. Never use the
  // untrusted payload to change state before validating its signature.
  let event: { event?: string; data?: Record<string, any> };
  try { event = JSON.parse(new TextDecoder().decode(rawBody)); }
  catch { return new Response(JSON.stringify({ error: "Invalid webhook payload" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }); }
  if (!event || typeof event !== "object") return new Response(JSON.stringify({error:"Invalid webhook payload"}),{status:400,headers:{...corsHeaders,"Content-Type":"application/json"}});
  const eventReference=String(event.data?.transaction?.reference??event.data?.reference??"");
  const isMpesaWithdrawal=eventReference.startsWith(MPESA_WITHDRAWAL_PREFIX);
  const isMpesaCharge=eventReference.startsWith(MPESA_CHARGE_PREFIX);
  const isSplit=eventReference.startsWith(SPLIT_REFERENCE_PREFIX)||isMpesaCharge;
  const isPilot=isSplit||isMpesaWithdrawal;
  const testKey=isPilot?splitTestSecret():null;
  if(isPilot&&!testKey)return new Response(JSON.stringify({error:"Staging test Paystack key not configured"}),{status:503,headers:{...corsHeaders,"Content-Type":"application/json"}});
  const paystackSecret=isPilot?testKey:ordinaryKey;
  const webhookSecret=isPilot
    ? pilotWebhookKey(testKey!,ordinaryKey,ordinaryWebhookKey,Deno.env.get("PAYSTACK_SPLIT_TEST_WEBHOOK_SECRET"))
    : ordinaryWebhookKey;
  if(!paystackSecret&&!webhookSecret)return new Response(JSON.stringify({error:"Paystack webhook verification is not configured"}),{status:503,headers:{...corsHeaders,"Content-Type":"application/json"}});
  if(!await verifyWebhookSignature(rawBody,req.headers.get("Paystack-Signature"),req.headers.get("x-paystack-signature"),paystackSecret,webhookSecret)){
    return new Response(JSON.stringify({error:"Invalid or missing webhook signature"}),{status:401,headers:{...corsHeaders,"Content-Type":"application/json"}});
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return new Response(JSON.stringify({ error: "Payment processing is not configured" }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  const supabase = createClient(supabaseUrl, serviceKey);

  try {
    if(isMpesaWithdrawal){
      if(["transfer.success","transfer.failed","transfer.reversed"].includes(String(event.event))){
        await reconcileMpesaWithdrawal(supabase,testKey!,eventReference);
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
    const tx = event.data || {};
    const metadata = tx.metadata || {};
    const reference = typeof tx.reference === "string" ? tx.reference : "";
    if (!reference) return new Response(JSON.stringify({ received: true, ignored: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

    if (metadata.kind === "marketplace") {
      await processMarketplaceEvent(supabase, event.event || "", tx);
    } else if (tx.metadata?.kind === "vet_consultation") {
      await processVetConsultationEvent(supabase, event.event || "", tx, "vet_consultation");
    } else if (tx.metadata?.kind === "vet_subscription") {
      await processVetConsultationEvent(supabase, event.event || "", tx, "vet_subscription");
    } else if (event.event === "charge.success") {
      await processSubscriptionPayment(supabase, tx);
    } else if (event.event === "charge.failed" && tx.status === "failed") {
      const { error } = await supabase.from("payments").update({
        status: "FAILED", failure_reason: "PAYSTACK_CONFIRMED_TERMINAL: failed", updated_at: new Date().toISOString(),
      }).eq("provider", "paystack").eq("paystack_reference", reference).in("status", ["PENDING","PROCESSING"]);
      if (error) throw new Error(error.message);
    } else {
      console.log("[paystack-webhook] Ignored event:", event.event);
    }
    return new Response(JSON.stringify({ received: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("[paystack-webhook] Processing error:", error instanceof Error ? error.message : "Unknown error");
    return new Response(JSON.stringify({ error: "Failed to process webhook; Paystack may retry" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});

async function processMarketplaceEvent(supabase: SupabaseClient, eventName: string, tx: Record<string, any>) {
  if (!["charge.success", "charge.failed"].includes(eventName)) return;
  const { data: payment, error: lookupError } = await supabase.from("marketplace_payments")
    .select("id, amount, currency, status").eq("provider_checkout_id", String(tx.reference)).maybeSingle();
  if (lookupError) throw new Error(lookupError.message);
  if (!payment || payment.status === "SUCCEEDED") return;
  if (eventName === "charge.success") {
    if (String(tx.status || "").toLowerCase() !== "success") return;
    const paidOk = Number(tx.amount) === Math.round(Number(payment.amount) * 100) &&
      String(tx.currency || "").toUpperCase() === String(payment.currency || "").toUpperCase();
    if (!paidOk) {
      const { error } = await supabase.from("marketplace_payments").update({failure_reason:"RECONCILIATION_REQUIRED: Paystack amount or currency mismatch",raw_callback:tx,updated_at:new Date().toISOString()}).eq("id",payment.id).in("status",["PENDING","PROCESSING"]);
      if (error) throw new Error(error.message);
      return;
    }
    const { error } = await supabase.rpc("confirm_marketplace_payment", {
      p_payment_id: payment.id, p_provider_ref: String(tx.reference), p_raw_callback: tx,
    });
    if (error) throw new Error(error.message);
  } else if (tx.status === "failed") {
    const { error } = await supabase.rpc("fail_marketplace_payment", {
      p_payment_id: payment.id, p_reason: "PAYSTACK_CONFIRMED_TERMINAL: failed", p_raw_callback: tx,
    });
    if (error) throw new Error(error.message);
  }
}

async function processVetConsultationEvent(supabase: SupabaseClient, eventName: string, tx: Record<string, any>, kind: string) {
  if (!["charge.success", "charge.failed"].includes(eventName)) return;
  const { data: payment, error: lookupError } = await supabase.from("vet_payment_transactions")
    .select("id, provider, provider_reference, amount, currency, status, invoice_id, subscription_id")
    .eq("provider_reference", String(tx.reference)).maybeSingle();
  if (lookupError) throw new Error(lookupError.message);
  if (!payment || payment.provider !== "PAYSTACK") {
    console.error("[paystack-webhook] Veterinary transaction not found for reference");
    return;
  }
  if (payment.status !== "PENDING") return;
  const metadata = tx.metadata || {};
  if (metadata.vet_transaction_id && metadata.vet_transaction_id !== payment.id) return;
  if ((kind === "vet_consultation" && !payment.invoice_id) || (kind === "vet_subscription" && !payment.subscription_id)) return;

  if (eventName === "charge.failed") {
    if (payment.invoice_id) {
      const { error } = await supabase.rpc("fail_vet_consultation_payment", { p_transaction_id: payment.id, p_provider_payload: tx });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from("vet_payment_transactions").update({ status: "FAILED", provider_payload: tx })
        .eq("id", payment.id).eq("status", "PENDING");
      if (error) throw new Error(error.message);
    }
    return;
  }

  if (String(tx.status || "").toLowerCase() !== "success") return;
  const amountMatches = Number(tx.amount) === Math.round(Number(payment.amount) * 100);
  const currencyMatches = String(tx.currency || "").toUpperCase() === String(payment.currency || "").toUpperCase();
  if (!amountMatches || !currencyMatches) {
    console.error("[paystack-webhook] Veterinary amount/currency mismatch; invoice held for reconciliation", payment.id);
    const { error } = await supabase.from("vet_payment_transactions").update({
      provider_payload: { ...tx, reconciliation_required: true, reconciliation_reason: "Amount or currency mismatch" },
    }).eq("id", payment.id).eq("status", "PENDING");
    if (error) throw new Error(error.message);
    return;
  }
  const rpcName = payment.invoice_id ? "confirm_vet_consultation_payment" : "confirm_vet_subscription_payment";
  const { error } = await supabase.rpc(rpcName, {
    p_transaction_id: payment.id, p_provider_reference: String(tx.reference),
    p_amount: Number(tx.amount) / 100, p_currency: String(tx.currency).toUpperCase(), p_provider_payload: tx,
  });
  if (error) throw new Error(error.message);
}

async function processSubscriptionPayment(supabase: SupabaseClient, tx: Record<string, any>) {
  if (String(tx.status || "").toLowerCase() !== "success") return;
  const reference = String(tx.reference || "");
  const { data: payment, error: lookupError } = await supabase.from("payments")
    .select("id, org_id, plan_id, billing_cycle, amount, currency, status, provider, paystack_reference, user_id, failure_reason")
    .eq("provider", "paystack").eq("paystack_reference", reference).maybeSingle();
  if (lookupError) throw new Error(lookupError.message);
  if (!payment) {
    console.error("[paystack-webhook] No stored payment matches Paystack reference");
    return;
  }
  if (!["PENDING","PROCESSING"].includes(payment.status) &&
      !(payment.status==="FAILED" && String(payment.failure_reason||"").startsWith("PAYSTACK_CONFIRMED_TERMINAL:"))) return;
  const metadata = tx.metadata || {};
  const metadataMatches =
    (!metadata.payment_id || metadata.payment_id === payment.id) &&
    (!metadata.org_id || metadata.org_id === payment.org_id) &&
    (!metadata.plan_id || metadata.plan_id === payment.plan_id) &&
    (!metadata.user_id || metadata.user_id === payment.user_id) &&
    (!metadata.billing_cycle || metadata.billing_cycle === payment.billing_cycle);
  const amountMatches = Number(tx.amount) === Math.round(Number(payment.amount) * 100);
  const currencyMatches = String(tx.currency || "").toUpperCase() === String(payment.currency || "").toUpperCase();
  if (!metadataMatches || !amountMatches || !currencyMatches) {
    const reason = "RECONCILIATION_REQUIRED: Paystack reference matched, but metadata, amount or currency did not match the stored payment.";
    console.error("[paystack-webhook] Subscription payment held for reconciliation", payment.id);
    const { error } = await supabase.from("payments").update({ failure_reason: reason, updated_at: new Date().toISOString() })
      .eq("id", payment.id).eq("status", "PENDING");
    if (error) throw new Error(error.message);
    return;
  }

  const { data: result, error: rpcError } = await supabase.rpc("activate_paystack_subscription", {
    p_org_id: payment.org_id, p_plan_id: payment.plan_id,
    p_billing_cycle: payment.billing_cycle || "monthly", p_payment_id: payment.id, p_paystack_reference: reference,
  });
  if (rpcError) throw new Error(rpcError.message);
  if (!result?.success) {
    console.error("[paystack-webhook] Subscription activation rejected:", result?.error || "unknown reason");
    return;
  }
  if (result.already_processed) return;
  try {
    await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/send-payment-receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") },
      body: JSON.stringify({ paymentId: payment.id }),
    });
  } catch (error) {
    console.error("[paystack-webhook] Receipt email failed:", error instanceof Error ? error.message : "Unknown error");
  }
}
