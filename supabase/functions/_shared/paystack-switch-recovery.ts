import type { SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";

export const CHECKING_MESSAGE = "We’re checking your previous payment";
export type Recovery = { status: "READY" | "PREVIOUS_PAYMENT_CHECKING" | "COMPLETED"; paymentId?: string; message?: string };
export const checking = (paymentId?: string): Recovery => ({ status: "PREVIOUS_PAYMENT_CHECKING", paymentId, message: CHECKING_MESSAGE });
const ready = (): Recovery => ({ status: "READY", message: "Your previous payment did not complete. You can now choose M-Pesa." });
const completed = (paymentId?: string): Recovery => ({ status: "COMPLETED", paymentId, message: "Your previous payment has been confirmed. No new payment was started." });

type Attempt = {
  id: string; amount: number | string; currency: string; status: string;
  paystack_reference?: string | null; provider_checkout_id?: string | null;
  org_id?: string; plan_id?: string; billing_cycle?: string; user_id?: string; order_id?: string;
  failure_reason?: string | null;
};
type Tx = { status: string; reference: string; amount: number; currency: string; metadata?: Record<string, unknown>; gateway_response?: string };
export type Verification = { kind: "checking" } | { kind: "terminal" | "success"; tx: Tx };
type Verify = (attempt: Attempt, secret: string | undefined) => Promise<Verification>;
const terminalReason = (status: string) => `PAYSTACK_CONFIRMED_TERMINAL: ${status}`;
const unsettled = ["PENDING", "PROCESSING"];
const isTerminal = (reason?: string | null) => String(reason || "").startsWith("PAYSTACK_CONFIRMED_TERMINAL:");
const isLegacyUncertain = (reason?: string | null) => /^(Reconciled: payment timed out|Superseded by a new payment attempt)/i.test(reason || "");

export async function verifyStoredPaystackAttempt(attempt: Attempt, secret: string | undefined, fetcher: typeof fetch = fetch): Promise<Verification> {
  const reference = attempt.paystack_reference || attempt.provider_checkout_id;
  if (!reference || !secret) return { kind: "checking" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetcher(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      method: "GET", headers: { Authorization: `Bearer ${secret}` }, signal: controller.signal,
    });
    if (!response.ok) return { kind: "checking" };
    const result = await response.json();
    const tx = result?.data as Tx | undefined;
    if (result?.status !== true || !tx || tx.reference !== reference ||
        typeof tx.amount !== "number" || tx.amount !== Math.round(Number(attempt.amount) * 100) ||
        String(tx.currency || "").toUpperCase() !== String(attempt.currency || "").toUpperCase()) return { kind: "checking" };
    const metadata = tx.metadata || {};
    for (const [field, expected] of Object.entries({payment_id:attempt.id,org_id:attempt.org_id,plan_id:attempt.plan_id,billing_cycle:attempt.billing_cycle,user_id:attempt.user_id,order_id:attempt.order_id})) {
      if (expected && metadata[field] != null && metadata[field] !== expected) return {kind:"checking"};
    }
    const state = String(tx.status || "").toLowerCase();
    if (state === "success") return {kind:"success",tx};
    if (state === "abandoned" || state === "failed") return {kind:"terminal",tx};
    return {kind:"checking"};
  } catch {
    return {kind:"checking"};
  } finally { clearTimeout(timeout); }
}

// Read the row again even after an uncertain response: a verified webhook may
// have settled this exact attempt while the Verify API request was in flight.
async function currentStatus(admin: SupabaseClient, table: string, id: string): Promise<string | null> {
  const {data,error}=await admin.from(table).select("status").eq("id",id).maybeSingle();
  return error ? null : data?.status ?? null;
}

export async function reconcileSubscriptionAttempt(admin: SupabaseClient, attempt: Attempt, secret: string | undefined, verify: Verify = verifyStoredPaystackAttempt): Promise<Recovery> {
  if (attempt.status === "COMPLETED") return completed(attempt.id);
  const evidence = await verify(attempt, secret);
  if (evidence.kind === "success") {
    const {data,error}=await admin.rpc("activate_paystack_subscription", {
      p_org_id:attempt.org_id,p_plan_id:attempt.plan_id,p_billing_cycle:attempt.billing_cycle || "monthly",
      p_payment_id:attempt.id,p_paystack_reference:attempt.paystack_reference,
    });
    if (!error && data?.success && await currentStatus(admin,"payments",attempt.id)==="COMPLETED") {
      if (!data.already_processed) {
        try {
          await fetch(Deno.env.get("SUPABASE_URL")+"/functions/v1/send-payment-receipt",{
            method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")},
            body:JSON.stringify({paymentId:attempt.id}),
          });
        } catch { /* payment committed; receipt failure does not permit another collection */ }
      }
      return completed(attempt.id);
    }
    if (data?.reconciliation_required === true) return {...checking(attempt.id),message:"Payment received but plan activation requires review. Do not pay again."};
    return checking(attempt.id);
  }
  if (evidence.kind === "terminal") {
    const {data,error}=await admin.from("payments").update({
      status:"FAILED",failure_reason:terminalReason(evidence.tx.status),updated_at:new Date().toISOString(),
    }).eq("id",attempt.id).eq("provider","paystack").eq("paystack_reference",attempt.paystack_reference)
      .in("status",unsettled).select("status").maybeSingle();
    if (!error && data?.status === "FAILED") return await currentStatus(admin,"payments",attempt.id)==="COMPLETED" ? completed(attempt.id) : ready();
  }
  const status=await currentStatus(admin,"payments",attempt.id);
  return status === "COMPLETED" ? completed(attempt.id) : evidence.kind==="terminal" && status==="FAILED" && isTerminal(attempt.failure_reason) ? ready() : checking(attempt.id);
}

// Scope the lookup to the authorized organisation (not browser session or the
// requested new plan). All unresolved references are checked one at a time.
export async function recoverSubscriptionSwitch(admin: SupabaseClient, orgId: string, secret: string | undefined, verify: Verify = verifyStoredPaystackAttempt): Promise<Recovery> {
  const {data:settings,error:settingsError}=await admin.from("platform_payment_provider_settings").select("paystack_enabled,updated_at").eq("id",true).single();
  if (settingsError || !settings) return checking();
  const {data:attempts,error}=await admin.from("payments")
    .select("id,org_id,plan_id,billing_cycle,user_id,amount,currency,status,provider,paystack_reference,failure_reason,updated_at")
    .eq("org_id",orgId).in("status",["PENDING","PROCESSING","FAILED"]).order("created_at",{ascending:false});
  if (error || !attempts) return checking();
  const nonPaystackHold = attempts.find(attempt => attempt.provider !== "paystack" && unsettled.includes(attempt.status) && String(attempt.failure_reason || "").startsWith("RECONCILIATION_REQUIRED:"));
  if (nonPaystackHold) return {...checking(nonPaystackHold.id),message:"A payment needs reconciliation. Do not pay again; contact support."};
  for (const attempt of attempts) {
    if (attempt.provider !== "paystack" && !attempt.paystack_reference) continue;
    if (!unsettled.includes(attempt.status) && !(!settings.paystack_enabled && isTerminal(attempt.failure_reason) && Date.parse(attempt.updated_at)>=Date.parse(settings.updated_at))) continue;
    const result=await reconcileSubscriptionAttempt(admin,attempt,secret,verify);
    if(result.status!=="READY")return result;
  }
  // A webhook may already have settled the previous attempt before this fresh
  // session started. During a switch, don't renew a still-active subscription
  // again if Paystack completed after the switch.
  if (!settings.paystack_enabled) {
    const {data:paid,error:paidError}=await admin.from("payments").select("id,plan_id,completed_at")
      .eq("org_id",orgId).eq("provider","paystack").eq("status","COMPLETED").gte("completed_at",settings.updated_at)
      .order("completed_at",{ascending:false}).limit(1).maybeSingle();
    if(paidError)return checking();
    if(paid) {
      const {data:sub,error:subError}=await admin.from("org_subscriptions").select("plan_id,status,paid_through_at,renews_at").eq("org_id",orgId).maybeSingle();
      if(subError)return checking();
      if(sub?.status==="ACTIVE" && sub.plan_id===paid.plan_id && Date.parse(sub.paid_through_at||sub.renews_at)>Date.now())return completed(paid.id);
    }
  }
  return ready();
}

export async function reconcileMarketplaceAttempt(admin: SupabaseClient, attempt: Attempt, secret: string | undefined, verify: Verify = verifyStoredPaystackAttempt): Promise<Recovery> {
  if (attempt.status === "SUCCEEDED") return completed(attempt.id);
  const evidence=await verify(attempt,secret);
  if(evidence.kind==="success"){
    const {data,error}=await admin.rpc("confirm_marketplace_payment",{p_payment_id:attempt.id,p_provider_ref:attempt.provider_checkout_id,p_raw_callback:evidence.tx});
    return !error && data?.status==="SUCCEEDED" ? completed(attempt.id) : checking(attempt.id);
  }
  if(evidence.kind==="terminal"){
    if(isLegacyUncertain(attempt.failure_reason) && ["FAILED","CANCELLED"].includes(attempt.status)){
      const {data,error}=await admin.from("marketplace_payments").update({status:"FAILED",failure_reason:terminalReason(evidence.tx.status),updated_at:new Date().toISOString()}).eq("id",attempt.id).eq("status",attempt.status).eq("failure_reason",attempt.failure_reason).select("status").maybeSingle();
      if(error)return checking(attempt.id);
      const state=await currentStatus(admin,"marketplace_payments",attempt.id);
      return state==="SUCCEEDED"?completed(attempt.id):data?.status==="FAILED"&&state==="FAILED"?ready():checking(attempt.id);
    }
    const {data,error}=await admin.rpc("fail_marketplace_payment",{p_payment_id:attempt.id,p_reason:terminalReason(evidence.tx.status),p_raw_callback:evidence.tx});
    if(!error && data?.status==="FAILED"){
      return await currentStatus(admin,"marketplace_payments",attempt.id)==="SUCCEEDED" ? completed(attempt.id) : ready();
    }
    if(!error && data?.status==="SUCCEEDED")return completed(attempt.id);
  }
  return await currentStatus(admin,"marketplace_payments",attempt.id)==="SUCCEEDED" ? completed(attempt.id) : checking(attempt.id);
}
export async function recoverMarketplaceSwitch(admin: SupabaseClient, orderId: string, secret: string | undefined, verify: Verify = verifyStoredPaystackAttempt): Promise<Recovery> {
  const {data:order,error:orderError}=await admin.from("marketplace_orders").select("status").eq("id",orderId).single();
  if(orderError||!order)return checking();
  if(order.status!=="PENDING_PAYMENT")return order.status==="CANCELLED" ? checking() : completed();
  const {data:attempts,error}=await admin.from("marketplace_payments")
    .select("id,order_id,amount,currency,status,provider_checkout_id,failure_reason").eq("order_id",orderId)
    .eq("provider","paystack").in("status",["PENDING","PROCESSING","FAILED","CANCELLED"]).order("created_at",{ascending:false});
  if(error||!attempts)return checking();
  for(const attempt of attempts){
    if(!unsettled.includes(attempt.status)&&!isTerminal(attempt.failure_reason)&&!isLegacyUncertain(attempt.failure_reason))continue;
    const result=await reconcileMarketplaceAttempt(admin,attempt,secret,verify);
    if(result.status!=="READY")return result;
  }
  const {data:latest,error:latestError}=await admin.from("marketplace_orders").select("status").eq("id",orderId).single();
  if(latestError||!latest)return checking();
  if(latest.status!=="PENDING_PAYMENT")return latest.status==="CANCELLED" ? checking() : completed();
  return ready();
}
