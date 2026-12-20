import type { SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";

// Project-bound bank settlement credentials; the separate M-PESA pilot remains test-only.
import { MPESA_CHARGE_PREFIX, matchingRecipient, paystackTestRequest, readDetails, type Destination } from "./marketplace-paystack-mpesa.ts";
import { providerReadiness } from "./marketplace-paystack-supplier-setup.ts";
const STAGING_URL = "https://qggzkwovufvxcqyuxzla.supabase.co";
const PRODUCTION_URL = "https://jnfnoaiacssshqjvzuag.supabase.co";
export type PaystackDomain = "test" | "live";
export function bankSplitEnvironment(): {domain: PaystackDomain; callbackOrigin: string} | null {
  const url = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
  if (url === STAGING_URL) return { domain: "test", callbackOrigin: "https://profpetersburg-dairi-f71x.bolt.host" };
  if (url === PRODUCTION_URL) return { domain: "live", callbackOrigin: "https://dairiq.com" };
  return null;
}
export function bankSplitContext(): {domain: PaystackDomain; callbackOrigin: string; secret: string} | null {
  const environment = bankSplitEnvironment();
  if (!environment) return null;
  const secret = environment.domain === "test" ? splitTestSecret() : Deno.env.get("PAYSTACK_SECRET_KEY");
  const prefix = `sk_${environment.domain}_`;
  return secret?.startsWith(prefix) && secret.length > prefix.length ? { ...environment, secret } : null;
}
export const SPLIT_REFERENCE_PREFIX = "mkt-split-";
export function isSplitStaging(): boolean {
  return Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === STAGING_URL;
}
export function splitTestSecret(): string | null {
  if (!isSplitStaging()) return null;
  // Prefer an explicitly configured pilot key to preserve existing mappings and
  // encryption; otherwise reuse the ordinary Paystack test secret in staging.
  // A configured but invalid override must fail closed, not fall back.
  const secret = Deno.env.get("PAYSTACK_SPLIT_TEST_SECRET_KEY") ??
    Deno.env.get("PAYSTACK_SECRET_KEY");
  return secret?.startsWith("sk_test_") && secret.length > "sk_test_".length
    ? secret : null;
}

export type SplitOrder = {
  id: string; supplier_id: string; currency: string; fulfilment_method: string;
  delivery_fee: number; wallet_applied_amount: number; total_amount: number;
  balance_due_amount: number | null; selected_driver_id: string | null;
};
export type SplitLedger = {
  order_id: string; payment_id: string; reference: string; subaccount_code: string;
  provider_account_id: string | null; provider_domain?: PaystackDomain; route?: "BANK_SPLIT" | "MPESA_TRANSFER"; mpesa_destination_id?: string | null; gross_minor: number; supplier_minor: number;
  commission_minor: number; payment_state: string; authorization_url: string | null;
};
export function eligibleForSplit(order: SplitOrder): boolean {
  return order.fulfilment_method === "COLLECTION" && order.currency === "KES" &&
    Number(order.delivery_fee) === 0 && Number(order.wallet_applied_amount) === 0 &&
    Number(order.balance_due_amount ?? order.total_amount) === Number(order.total_amount) &&
    !order.selected_driver_id;
}
export function splitInitializeBody(ledger: SplitLedger, email: string, callbackUrl: string, channel?: string) {
  // Exactly one supplier; flat commission overrides any subaccount default.
  return {
    email, amount: Number(ledger.gross_minor), currency: "KES", reference: ledger.reference,
    subaccount: ledger.subaccount_code, transaction_charge: Number(ledger.commission_minor),
    bearer: "account", channels: channel === "card" ? ["card"] : channel === "mobile_money" ? ["mobile_money"] : ["card", "mobile_money"],
    callback_url: callbackUrl,
    metadata: { kind: "marketplace", order_id: ledger.order_id, payment_id: ledger.payment_id, split_pilot: true },
  };
}
export function verifiedTestAccount(data: any, code: string, providerAccountId: string, domain: PaystackDomain = "test"): boolean {
  return data?.domain === domain && data?.active === true && data?.is_verified === true &&
    data?.currency === "KES" && data?.settlement_schedule === "AUTO" &&
    data?.subaccount_code === code && String(data?.id) === providerAccountId;
}
export function verifySplitTransaction(tx: any, ledger: SplitLedger) {
  const providerAccountId = typeof tx?.subaccount === "object" && tx.subaccount !== null
    ? String(tx.subaccount.id ?? "") : String(tx?.subaccount ?? "");
  const reportedCode = typeof tx?.subaccount === "object" && tx.subaccount !== null
    ? tx.subaccount.subaccount_code : undefined;
  const fees = tx?.fees;
  const merchant = ledger.route === "MPESA_TRANSFER";
  const domain = merchant ? "test" : (ledger.provider_domain ?? "test");
  const merchantIdentity = tx?.subaccount == null || tx.subaccount === 0 ||
    (typeof tx.subaccount === "object" && Object.keys(tx.subaccount).length === 0);
  const unsplit = tx?.split == null || (typeof tx.split === "object" && Object.keys(tx.split).length===0);
  if (tx?.status !== "success" || tx?.domain !== domain || tx?.reference !== ledger.reference ||
      tx?.currency !== "KES" || !Number.isSafeInteger(tx?.amount) || tx.amount !== Number(ledger.gross_minor) ||
      !Number.isSafeInteger(tx?.id) || tx.id <= 0 || !Number.isSafeInteger(fees) || fees < 0 ||
      (merchant ? (!merchantIdentity || !unsplit || !!tx.split_code) : providerAccountId !== ledger.provider_account_id) ||
      (reportedCode && reportedCode !== ledger.subaccount_code) ||
      !["card", "mobile_money"].includes(tx?.channel) ||
      (!merchant && tx.transaction_charge != null && Number(tx.transaction_charge) !== Number(ledger.commission_minor)) ||
      (!merchant && tx.bearer != null && tx.bearer !== "account")) {
    throw new Error("Provider verification did not match the frozen split");
  }
  return {
    p_reference: ledger.reference, p_transaction_id: String(tx.id), p_amount_minor: tx.amount,
    p_currency: tx.currency, p_domain: tx.domain, p_provider_account_id: merchant ? null : providerAccountId,
    p_fee_minor: fees, p_channel: tx.channel,
  };
}
export async function lookupSplit(admin: SupabaseClient, column: "order_id" | "reference", value: string): Promise<SplitLedger | null> {
  const { data, error } = await admin.from("marketplace_paystack_split_ledger")
    .select("order_id,payment_id,reference,subaccount_code,provider_account_id,provider_domain,route,mpesa_destination_id,gross_minor,supplier_minor,commission_minor,payment_state,authorization_url")
    .eq(column, value).maybeSingle();
  if (error) throw new Error("Could not inspect split routing");
  return data;
}
export async function splitEnabled(admin: SupabaseClient): Promise<boolean> {
  const { data, error } = await admin.from("marketplace_paystack_split_settings").select("enabled,provider_domain").eq("id", true).single();
  if (error) throw new Error("Could not inspect split pilot settings");
  // Fail closed instead of falling back to a different payment route on a mode mismatch.
  if (data.enabled === true && data.provider_domain !== bankSplitEnvironment()?.domain) throw new Error("Split payment environment mismatch");
  return data.enabled === true;
}

// Enrollment is independent of provider health: an enrolled supplier with an
// invalid bank destination is held for review, never silently rerouted.
export async function supplierSplitSelected(admin: SupabaseClient, supplierId: string): Promise<boolean> {
  const {data,error}=await admin.from("marketplace_paystack_split_accounts").select("checkout_enabled").eq("supplier_id",supplierId).maybeSingle();
  if(error)throw new Error("Could not inspect supplier split activation");
  return data?.checkout_enabled===true;
}

export async function initializeSplit(admin: SupabaseClient, order: SplitOrder, buyer: { id: string; email?: string }, channel?: string) {
  const context = bankSplitContext();
  if (!context || !buyer.email) return { error: "Supplier split requires the configured Paystack connection for this environment.", statusCode: 503 };
  const { secret, domain, callbackOrigin } = context;
  const existing = await lookupSplit(admin, "order_id", order.id);
  if (existing) {
    // Do not create another provider charge—even if the flag was switched off.
    if (existing.route !== "MPESA_TRANSFER" && existing.provider_domain === domain && existing.payment_state === "PENDING" && existing.authorization_url) {
      return { url: existing.authorization_url, reference: existing.reference, splitPilot: true };
    }
    return { error: "A split payment attempt already exists. Check the order status or contact support before creating another order.", statusCode: 409 };
  }
  if (!(await splitEnabled(admin))) return { error: "Supplier split payments are disabled.", statusCode: 409 };
  const { data: account, error: accountError } = await admin.from("marketplace_paystack_split_accounts")
    .select("subaccount_code,provider_account_id,setup_request_id,destination_id").eq("supplier_id", order.supplier_id).eq("enabled", true).eq("checkout_enabled", true).maybeSingle();
  if (accountError) throw new Error("Could not inspect supplier settlement setup");
  if (!account?.setup_request_id || !account?.destination_id) return { error: "This supplier has not completed approved Paystack settlement setup. No payment was started.", statusCode: 409 };
  const {data: setup, error: setupError}=await admin.from("marketplace_paystack_split_setup_requests")
    .select("id,business_name").eq("id",account.setup_request_id).eq("supplier_id",order.supplier_id)
    .eq("is_current",true).eq("review_state","APPROVED").maybeSingle();
  const {data: destination, error: destinationError}=await admin.from("marketplace_paystack_split_destinations")
    .select("*").eq("id",account.destination_id).eq("supplier_id",order.supplier_id).eq("provider_state","READY").maybeSingle();
  if(setupError||destinationError||!setup||!destination) return {error:"Supplier Paystack destination needs verification. No payment was started.",statusCode:409};

  const headers = { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" };
  const accountResponse = await fetch(`https://api.paystack.co/subaccount/${encodeURIComponent(account.subaccount_code)}`, { headers });
  const accountResult = await accountResponse.json();
  if (!accountResponse.ok || accountResult?.status !== true ||
      !verifiedTestAccount(accountResult.data, account.subaccount_code, account.provider_account_id, domain) ||
      await providerReadiness(accountResult.data,destination,setup,account.subaccount_code,account.provider_account_id,domain)!=="READY") {
    // A changed/unverified provider destination must not silently keep accepting new orders.
    await admin.rpc("record_marketplace_paystack_setup",{p_request_id:setup.id,p_code:account.subaccount_code,
      p_provider_id:account.provider_account_id,p_state:"NEEDS_ATTENTION",p_note:"Checkout verification could not establish the approved Paystack destination."});
    return { error: "Paystack could not confirm an active, verified KES settlement account for this supplier. No payment was started.", statusCode: 409 };
  }
  const { data, error } = await admin.rpc("reserve_marketplace_paystack_split", {
    p_order_id: order.id, p_buyer_id: buyer.id, p_subaccount: account.subaccount_code,
    p_provider_account_id: account.provider_account_id,
  });
  if (error || !data) return { error: "The order could not be reserved for the supplier split. No fallback payment was started.", statusCode: 409 };
  const ledger = data as SplitLedger;
  if (ledger.route === "MPESA_TRANSFER" || ledger.provider_domain !== domain) throw new Error("Reservation environment mismatch; no provider charge was started");
  const callback = `${callbackOrigin}/app/marketplace/orders/${order.id}`;
  // If this request times out, keep the reservation locked for reconciliation.
  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST", headers, body: JSON.stringify(splitInitializeBody(ledger, buyer.email, callback, channel)),
  });
  const result = await response.json();
  let safeUrl = false;
  try {
    const url = new URL(result?.data?.authorization_url);
    safeUrl = url.protocol === "https:" && url.hostname === "checkout.paystack.com" && !url.username && !url.password;
  } catch { /* no authorization URL */ }
  if (!response.ok || result?.status !== true || result.data?.reference !== ledger.reference || !safeUrl) {
    await admin.from("marketplace_paystack_split_ledger").update({ reconciliation_note: "Initialization not confirmed; do not retry or switch payment rails." })
      .eq("reference", ledger.reference).eq("payment_state", "INITIALIZING");
    return { error: "Paystack split initialization could not be confirmed. No fallback was attempted. Contact support.", statusCode: 502 };
  }
  const { data: updated, error: updateError } = await admin.from("marketplace_paystack_split_ledger")
    .update({ payment_state: "PENDING", authorization_url: result.data.authorization_url })
    .eq("reference", ledger.reference).eq("payment_state", "INITIALIZING").select("reference").maybeSingle();
  if (updateError || !updated) throw new Error("Paystack split reservation requires reconciliation");
  // Existing polling finds the pending payment by reference. It need not be moved
  // to PROCESSING in a separate write, avoiding a race with charge.success.
  return { url: result.data.authorization_url, reference: ledger.reference, splitPilot: true };
}

export async function mpesaRouteSelected(admin:SupabaseClient,supplierId:string):Promise<boolean>{
  const {data,error}=await admin.from("marketplace_paystack_mpesa_preferences").select("route").eq("supplier_id",supplierId).maybeSingle();
  if(error)throw new Error("Could not inspect supplier payout route");
  return data?.route==="MPESA_TRANSFER";
}
export function mpesaInitializeBody(ledger:SplitLedger,email:string,callback:string,channel?:string){
  return {email,amount:Number(ledger.gross_minor),currency:"KES",reference:ledger.reference,
    channels:channel==="card"?["card"]:channel==="mobile_money"?["mobile_money"]:["card","mobile_money"],
    callback_url:callback,metadata:{kind:"marketplace",order_id:ledger.order_id,payment_id:ledger.payment_id,mpesa_pilot:true}};
}
export async function initializeMpesaCheckout(admin:SupabaseClient,order:SplitOrder,buyer:{id:string;email?:string},channel?:string){
  const secret=splitTestSecret();
  if(!secret||!buyer.email)return {error:"Staging-only Paystack test credentials required.",statusCode:503};
  const existing=await lookupSplit(admin,"order_id",order.id);
  if(existing){
    if(existing.route==="MPESA_TRANSFER"&&existing.payment_state==="PENDING"&&existing.authorization_url)return {url:existing.authorization_url,reference:existing.reference,mpesaPilot:true};
    return {error:"A payment already exists. Reconcile it before starting a fresh order.",statusCode:409};
  }
  const {data:ready,error:gateError}=await admin.rpc("mpesa_pilot_funding_ready");
  if(gateError||ready!==true)return {error:"Paystack transfer funding confirmation is required. No payment was started.",statusCode:409};
  const {data:p,error:pe}=await admin.from("marketplace_paystack_mpesa_preferences").select("destination_id").eq("supplier_id",order.supplier_id).eq("route","MPESA_TRANSFER").maybeSingle();
  if(pe||!p)return {error:"Supplier M-PESA route is not configured.",statusCode:409};
  const {data:d,error:de}=await admin.from("marketplace_paystack_mpesa_destinations").select("*").eq("id",p.destination_id).eq("supplier_id",order.supplier_id).eq("review_state","APPROVED").eq("provider_state","READY").single();
  if(de||!d)return {error:"Supplier M-PESA recipient is not approved and ready.",statusCode:409};
  const dest=d as Destination;
  const result=await paystackTestRequest(secret,"/transferrecipient/"+encodeURIComponent(dest.recipient_code??""));
  if(!matchingRecipient(result.data,dest,await readDetails(secret,dest)))return {error:"Recipient verification failed. No payment was started.",statusCode:409};
  const {data:l,error}=await admin.rpc("reserve_marketplace_paystack_mpesa",{p_order_id:order.id,p_buyer_id:buyer.id,p_destination:d.id});
  if(error||!l)return {error:"Order could not be reserved for Paystack only. No fallback was attempted.",statusCode:409};
  const ledger=l as SplitLedger;
  if(!ledger.reference.startsWith(MPESA_CHARGE_PREFIX))throw new Error("Inconsistent reservation");
  const reply=await paystackTestRequest(secret,"/transaction/initialize",mpesaInitializeBody(ledger,buyer.email,"https://profpetersburg-dairi-f71x.bolt.host/app/marketplace/orders/"+order.id,channel));
  let safe=false;try{const u=new URL(reply.data?.authorization_url);safe=u.protocol==="https:"&&u.hostname==="checkout.paystack.com"&&!u.username&&!u.password;}catch{/* invalid URL */}
  if(reply.data?.reference!==ledger.reference||!safe)throw new Error("Ambiguous test checkout; reservation remains held");
  const {data:updated,error:ue}=await admin.from("marketplace_paystack_split_ledger").update({payment_state:"PENDING",authorization_url:reply.data.authorization_url})
    .eq("reference",ledger.reference).eq("payment_state","INITIALIZING").select("reference").maybeSingle();
  if(ue||!updated)throw new Error("Checkout reservation requires reconciliation");
  return {url:reply.data.authorization_url,reference:ledger.reference,mpesaPilot:true};
}

export async function verifySplitPayment(admin: SupabaseClient, ledger: SplitLedger): Promise<{ status: string; settlementStatus?: string }> {
  const merchant = ledger.route === "MPESA_TRANSFER";
  const context = merchant ? null : bankSplitContext();
  const secret = merchant ? splitTestSecret() : context?.secret;
  const domain = merchant ? "test" : context?.domain;
  if (!secret || !domain || (ledger.provider_domain ?? "test") !== domain) throw new Error("Split verification requires matching environment credentials");
  const res = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(ledger.reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const result = await res.json();
  const tx = result?.data;
  if (!res.ok || result?.status !== true || !tx) return { status: "PENDING" };
  if (tx.reference !== ledger.reference || tx.domain !== domain) throw new Error("Unexpected provider transaction identity");
  if (tx.status === "success") {
    if (ledger.payment_state === "FAILED") {
      await admin.from("marketplace_paystack_split_ledger")
        .update({ reconciliation_note: "Paystack reported success after a verified failure; order remains held for reconciliation." })
        .eq("reference", ledger.reference).eq("payment_state", "FAILED");
      throw new Error("Late success after terminal failure requires reconciliation");
    }
    let verified;
    try { verified = verifySplitTransaction(tx, ledger); } catch (error) {
      await admin.from("marketplace_paystack_split_ledger")
        .update({ payment_state: "REVIEW", reconciliation_note: "Provider verification did not match the expected split. Manual reconciliation required." })
        .eq("reference", ledger.reference).in("payment_state", ["INITIALIZING", "PENDING", "REVIEW"]);
      throw error;
    }
    const { error } = await admin.rpc("confirm_marketplace_paystack_split", verified);
    if (error) throw new Error("Split payment confirmation requires reconciliation");
    return { status: "PAID", settlementStatus: "UNVERIFIED" };
  }
  if (tx.status === "failed" && ledger.payment_state !== "VERIFIED") {
    const { error } = await admin.rpc("fail_marketplace_paystack_split", { p_reference: ledger.reference, p_reason: "Paystack verified payment failure" });
    if (error) throw new Error("Could not record verified failure");
    return { status: "FAILED" };
  }
  if (tx.status === "reversed") {
    await admin.from("marketplace_paystack_split_ledger").update({ ...(ledger.route==="MPESA_TRANSFER"?{mpesa_recovery_hold:true}:{}), reconciliation_note: "Provider reports reversal; partner recovery and settlement unverified." })
      .eq("reference", ledger.reference);
    return { status: "REVIEW", settlementStatus: "UNVERIFIED" };
  }
  return { status: "PENDING" };
}
