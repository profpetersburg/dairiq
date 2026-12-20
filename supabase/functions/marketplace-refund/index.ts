import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!url || !anon || !service || !secret) return json({ error: "Refund processing is not configured on this environment" }, 503);

    const userClient = createClient(url, anon, { global: { headers: { Authorization: authorization } } });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Invalid or expired session" }, 401);
    const admin = createClient(url, service);

    const { data: platformUser } = await admin.from("platform_users")
      .select("platform_role").eq("user_id", authData.user.id).maybeSingle();
    if (!platformUser || !["SUPER_ADMIN", "SYSTEM_ADMIN"].includes(platformUser.platform_role)) {
      return json({ error: "Only DairiQ administrators can process refunds" }, 403);
    }

    const body = await req.json();
    const caseId = String(body?.caseId ?? "");
    const action = String(body?.action ?? "");
    if (!caseId || !["initiate", "verify"].includes(action)) return json({ error: "Invalid refund action" }, 400);

    const { data: refundCase, error: caseError } = await admin.from("marketplace_refund_cases")
      .select("id,order_id,status,approved_amount,currency,admin_decision_reason,provider_reference,provider_confirmation")
      .eq("id", caseId).maybeSingle();
    if (caseError || !refundCase) return json({ error: "Refund case not found" }, 404);
    if (!["APPROVED", "PROCESSING"].includes(refundCase.status)) return json({ error: "Only an approved refund can be processed" }, 409);
    const { data: split, error: splitError } = await admin.from("marketplace_paystack_split_ledger")
      .select("order_id,route").eq("order_id", refundCase.order_id).maybeSingle();
    if (splitError) return json({ error: "Could not establish the order's settlement route; no refund was started." }, 503);
    if (split) return json({ error: split.route==="MPESA_TRANSFER"?"This Paystack M-PESA withdrawal order is held for refund funding and supplier recovery reconciliation. No refund was started.":"This Paystack split refund is held for provider-funded reversal and partner-share recovery confirmation. No DairiQ-funded refund was started." }, 409);


    const { data: order } = await admin.from("marketplace_orders")
      .select("id,order_number,status").eq("id", refundCase.order_id).maybeSingle();
    if (!order || order.status !== "REFUND_PENDING") return json({ error: "Order is not awaiting an approved refund" }, 409);

    const { data: payment } = await admin.from("marketplace_payments")
      .select("id,provider,method,provider_ref,provider_checkout_id,status,amount,currency")
      .eq("order_id", refundCase.order_id).eq("status", "SUCCEEDED").neq("method", "WALLET")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!payment) return json({ error: "No successful payment was found" }, 409);
    const expectedAmountMinor = Math.round(Number(refundCase.approved_amount) * 100);
    if (!Number.isSafeInteger(expectedAmountMinor) || expectedAmountMinor <= 0 ||
        expectedAmountMinor > Math.round(Number(payment.amount) * 100)) {
      return json({ error: "Approved refund amount exceeds the successful payment amount or is invalid" }, 409);
    }
    if (String(payment.currency).toUpperCase() !== String(refundCase.currency).toUpperCase()) {
      return json({ error: "Refund currency does not match the original payment currency" }, 409);
    }
    if (payment.provider !== "paystack") {
      return json({ error: "This payment was not collected through Paystack. Use the controlled manual reversal process for its payment rail." }, 409);
    }
    const transaction = payment.provider_ref || payment.provider_checkout_id;
    if (!transaction) return json({ error: "The original Paystack transaction reference is missing" }, 409);

    if (action === "initiate") {
      if (refundCase.provider_reference) return json({ status: "ALREADY_INITIATED", reference: refundCase.provider_reference, provider: "paystack" });
      const reference = `dairiq_${caseId.replaceAll("-", "")}`;
      const lookup = await fetch(`https://api.paystack.co/refund?reference=${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const existing = await lookup.json();
      let refundData = Array.isArray(existing?.data) ? existing.data[0] : null;
      if (!refundData) {
        const amount = Math.round(Number(refundCase.approved_amount) * 100);
        if (!Number.isSafeInteger(amount) || amount <= 0) return json({ error: "Approved refund amount is invalid" }, 400);
        const response = await fetch("https://api.paystack.co/refund", {
          method: "POST",
          headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            transaction,
            amount,
            currency: refundCase.currency,
            reference,
            customer_note: `DairiQ refund for order ${order.order_number}`,
            merchant_note: refundCase.admin_decision_reason || "DairiQ approved marketplace refund",
          }),
        });
        const result = await response.json();
        if (!response.ok || !result?.status || !result?.data) {
          console.error("[marketplace-refund] Paystack initiation failed", response.status, result?.message);
          return json({ error: result?.message || "Paystack could not initiate this refund" }, 502);
        }
        refundData = result.data;
      }
      const returnedAmount = Number(refundData.amount);
      if (!Number.isSafeInteger(returnedAmount) || returnedAmount !== expectedAmountMinor ||
          (refundData.currency && String(refundData.currency).toUpperCase() !== String(refundCase.currency).toUpperCase())) {
        return json({ error: "Paystack refund amount or currency does not match the approved DairiQ amount. No ledger reconciliation was made." }, 409);
      }
      const providerReference = String(refundData.reference || reference);
      await admin.from("marketplace_refund_cases").update({
        status: "PROCESSING",
        provider_reference: providerReference,
        provider_confirmation: JSON.stringify({ id: refundData.id, status: refundData.status, expected_at: refundData.expected_at }),
        updated_at: new Date().toISOString(),
      }).eq("id", caseId);
      await admin.from("marketplace_refund_case_events").insert({
        case_id: caseId, actor_user_id: authData.user.id, actor_role: "PLATFORM_ADMIN",
        event_type: "PAYSTACK_REFUND_INITIATED", from_status: refundCase.status, to_status: "PROCESSING",
        details: { reference: providerReference, provider_status: refundData.status, amount: refundData.amount },
      });
      return json({ status: refundData.status || "pending", reference: providerReference, message: "Paystack has accepted the refund request. The refund will be reconciled only after provider confirmation." });
    }

    if (!refundCase.provider_reference || !refundCase.provider_confirmation) {
      return json({ error: "No Paystack refund has been initiated for this case" }, 409);
    }
    let confirmation: { id?: number; status?: string } = {};
    try { confirmation = JSON.parse(refundCase.provider_confirmation); } catch { /* handled below */ }
    if (!confirmation.id) return json({ error: "The Paystack refund ID is missing" }, 409);
    const check = await fetch(`https://api.paystack.co/refund/${confirmation.id}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
    const checkResult = await check.json();
    if (!check.ok || !checkResult?.status || !checkResult?.data) return json({ error: checkResult?.message || "Could not verify refund status" }, 502);
    const verifiedAmount = Number(checkResult.data.amount);
    if (!Number.isSafeInteger(verifiedAmount) || verifiedAmount !== expectedAmountMinor ||
        (checkResult.data.currency && String(checkResult.data.currency).toUpperCase() !== String(refundCase.currency).toUpperCase())) {
      return json({ error: "Paystack's confirmed refund amount or currency does not match the approved DairiQ amount. The ledger remains unchanged." }, 409);
    }
    const providerStatus = String(checkResult.data.status || "").toLowerCase();
    if (providerStatus === "processed") {
      const { error } = await userClient.rpc("platform_confirm_marketplace_refund", {
        p_case_id: caseId,
        p_provider_reference: refundCase.provider_reference,
        p_provider_confirmation: JSON.stringify({ id: checkResult.data.id, status: providerStatus, refunded_at: checkResult.data.refunded_at }),
      });
      if (error) return json({ error: "Provider reports a processed refund, but DairiQ reconciliation failed. Escalate for manual reconciliation." }, 500);
      return json({ status: "REFUNDED", reference: refundCase.provider_reference, message: "Paystack confirmed the refund and DairiQ reconciled the ledger." });
    }
    if (["failed", "needs-attention"].includes(providerStatus)) {
      await admin.from("marketplace_refund_cases").update({
        status: "FAILED", failure_reason: `Paystack refund status: ${providerStatus}`, updated_at: new Date().toISOString(),
      }).eq("id", caseId);
      await admin.from("marketplace_refund_case_events").insert({
        case_id: caseId, actor_user_id: authData.user.id, actor_role: "PLATFORM_ADMIN",
        event_type: "PAYSTACK_REFUND_NEEDS_ATTENTION", from_status: "PROCESSING", to_status: "FAILED",
        details: { provider_status: providerStatus, reason: checkResult.data.reason ?? null },
      });
      return json({ status: "FAILED", providerStatus, message: "Paystack needs attention. Review the provider response before retrying or using an alternative refund route." });
    }
    return json({ status: "PROCESSING", providerStatus, reference: refundCase.provider_reference, message: "Paystack has not yet confirmed that the funds have been returned." });
  } catch (error) {
    console.error("[marketplace-refund] Unexpected error", (error as Error).message);
    return json({ error: "Unexpected refund processing error" }, 500);
  }
});
