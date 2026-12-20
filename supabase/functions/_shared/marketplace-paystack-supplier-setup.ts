// Bank provider contract and environment-bound crypto helpers. No payment movement.
import type { PaystackDomain } from "./marketplace-paystack-split.ts";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
export type KenyanBank = { code: string; name: string };
export type Destination = {
  id: string; supplier_id: string; fingerprint: string; bank_code: string;
  bank_name: string; account_last4: string; encrypted_account: string;
  provider_code: string | null; provider_account_id: string | null;
  provider_state: string; create_started_at: string | null; note: string | null;
};
export type SetupRequest = {
  id: string; supplier_id: string; destination_id: string; business_name: string;
  review_state: string; is_current: boolean; confirmed_by: string; confirmed_at: string;
  existing_verified_account_id: string | null; reviewed_by: string | null;
  reviewed_at: string | null; review_reason: string | null;
};
export function normalizeName(s: unknown): string {
  return typeof s === "string" ? s.trim().replace(/\s+/g, " ").toLowerCase() : "";
}
export function eligibleKenyanBanks(data: unknown): KenyanBank[] {
  if (!Array.isArray(data)) return [];
  const found = new Map<string, KenyanBank>();
  for (const b of data) {
    if (b?.type === "kepss" && b.currency === "KES" && b.active === true &&
        typeof b.code === "string" && /^[0-9]{1,12}$/.test(b.code) &&
        typeof b.name === "string" && b.name.trim()) {
      found.set(b.code, { code: b.code, name: b.name.trim() });
    }
  }
  return [...found.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
export function validAccountNumber(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{6,20}$/.test(value);
}
export async function sha256(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return [...bytes].map(x => x.toString(16).padStart(2,"0")).join("");
}
export function settlementFingerprint(supplierId: string, bankCode: string, number: string, domain: PaystackDomain = "test") {
  // Stable identifier within one provider domain. This value is service-only.
  return sha256(JSON.stringify([`dairiq-paystack-${domain}-bank-v1`, supplierId,bankCode,number]));
}
function toBase64(bytes: Uint8Array): string { return btoa(String.fromCharCode(...bytes)); }
function fromBase64(value: string) {
  const decoded=atob(value),bytes=new Uint8Array(decoded.length);
  for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i);
  return bytes;
}
async function bankKey(secret: string, domain: PaystackDomain) {
  const prefix=`sk_${domain}_`;
  if (!secret.startsWith(prefix) || secret.length<=prefix.length) throw new Error("Matching Paystack encryption key required");
  const material=await crypto.subtle.importKey("raw",encoder.encode(secret),"HKDF",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:encoder.encode(domain==="test"?"dairiq-staging-split-bank-v1":"dairiq-production-split-bank-v1"),
    info:encoder.encode("supplier settlement setup encryption")},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function encryptAccount(secret: string, fingerprint: string, number: string, domain: PaystackDomain = "test"): Promise<string> {
  if (!validAccountNumber(number)) throw new Error("Invalid bank account number");
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(fingerprint)},await bankKey(secret,domain),encoder.encode(number));
  return ["v1",toBase64(iv),toBase64(new Uint8Array(ciphertext))].join(".");
}
export async function decryptAccount(secret: string, fingerprint: string, ciphertext: string, domain: PaystackDomain = "test"): Promise<string> {
  const [version,iv,body]=ciphertext.split(".");
  if (version!=="v1" || !iv || !body) throw new Error("Invalid protected bank data");
  const value=decoder.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:fromBase64(iv),additionalData:encoder.encode(fingerprint)},await bankKey(secret,domain),fromBase64(body)));
  if (!validAccountNumber(value)) throw new Error("Invalid protected bank data");
  return value;
}
export function providerMarker(destinationId: string, domain: PaystackDomain = "test"): string { return `dairiq-${domain==="test"?"staging":"production"}-supplier-destination-${destinationId}`; }
export function createSubaccountBody(d: Destination, r: SetupRequest, number: string, domain: PaystackDomain = "test") {
  // Kenya-specific documented settlement_bank parameter; every checkout overrides
  // percentage_charge with the server-calculated fixed commission.
  return {
    business_name:r.business_name, settlement_bank:d.bank_code, account_number:number,
    percentage_charge:0, description:providerMarker(d.id,domain),
    metadata:JSON.stringify({dairiq_pilot:domain==="test"?"staging":"production",destination_id:d.id}),
  };
}
export function providerIdentity(data: any): { code: string; id: string } | null {
  if (typeof data?.subaccount_code !== "string" || !/^ACCT_[A-Za-z0-9]+$/.test(data.subaccount_code)) return null;
  const id=String(data?.id ?? "");
  if (!/^[0-9]+$/.test(id) || (typeof data.id==="number" && !Number.isSafeInteger(data.id))) return null;
  return { code:data.subaccount_code,id };
}
export async function matchingProviderDestination(data: any,d: Destination,r: Pick<SetupRequest,"business_name">,domain: PaystackDomain = "test"): Promise<boolean> {
  if (!validAccountNumber(data?.account_number) || normalizeName(data.settlement_bank)!==normalizeName(d.bank_name) ||
      normalizeName(data.business_name)!==normalizeName(r.business_name) ||
      (data.bank_code != null && String(data.bank_code)!==d.bank_code)) return false;
  return await settlementFingerprint(d.supplier_id,d.bank_code,data.account_number,domain)===d.fingerprint;
}
export async function providerReadiness(data: any,d: Destination,r: Pick<SetupRequest,"business_name">,expectedCode:string,expectedId:string,domain: PaystackDomain = "test"): Promise<string> {
  const identity=providerIdentity(data);
  if (!identity || data.domain!==domain || identity.code!==expectedCode || identity.id!==expectedId ||
      !(await matchingProviderDestination(data,d,r,domain)) || data.currency!=="KES" ||
      data.active!==true || data.settlement_schedule!=="AUTO") return "NEEDS_ATTENTION";
  return data.is_verified===true ? "READY" : "PENDING_VERIFICATION";
}
export function findMarkedSubaccounts(data: unknown,destinationId:string,domain: PaystackDomain = "test"): Array<{code:string;id:string}> {
  if (!Array.isArray(data)) return [];
  return data.filter(x=>x?.description===providerMarker(destinationId,domain)).map(providerIdentity)
    .filter((x): x is {code:string;id:string}=>!!x);
}
export function publicSetupStatus(r: SetupRequest | null,d: Destination | null,mappingReady:boolean): string {
  if (!r || !d) return "Not set up";
  if (r.review_state==="REJECTED") return "Needs attention";
  if (r.review_state==="PENDING") return "Pending verification";
  if (d.provider_state==="READY" && mappingReady) return "Ready";
  if (d.provider_state==="NEEDS_ATTENTION" || d.provider_state==="READY") return "Needs attention";
  return "Pending verification";
}

export type SetupClaim={mode:"CREATE"|"RECONCILE"|"VERIFY"|"LEGACY";request:SetupRequest;destination:Destination;legacy_code:string|null;legacy_id:string|null};
type ProviderResult={data:any;meta?:{pageCount?:number}};
export type ProvisionDependencies={
  get:(path:string)=>Promise<ProviderResult>;
  create:(body:unknown)=>Promise<ProviderResult>;
  record:(code:string|null,id:string|null,state:string,note:string|null)=>Promise<void>;
};
export async function provisionClaim(claim:SetupClaim,secret:string,deps:ProvisionDependencies,domain: PaystackDomain = "test") {
  const r=claim.request,d=claim.destination;
  let code=d.provider_code,providerId=d.provider_account_id;
  let safeCode=d.provider_code,safeId=d.provider_account_id;
  try {
    if(claim.mode==="LEGACY") {
      code=claim.legacy_code;providerId=claim.legacy_id;
    } else if(claim.mode==="CREATE") {
      const number=await decryptAccount(secret,d.fingerprint,d.encrypted_account,domain);
      const created=await deps.create(createSubaccountBody(d,r,number,domain));
      const identity=providerIdentity(created.data);
      if(!identity || !(await matchingProviderDestination(created.data,d,r,domain)) ||
        (created.data.domain && created.data.domain!==domain)) throw new Error("Creation response could not establish the expected destination");
      code=identity.code;providerId=identity.id;
      // Store the returned code in an unverified state before any follow-up request.
      await deps.record(code,providerId,"PENDING_VERIFICATION","Subaccount created; awaiting independent provider verification.");
      safeCode=code;safeId=providerId;
    } else if(claim.mode==="RECONCILE") {
      // There is no documented idempotency key on Create Subaccount. Never repeat
      // the POST after a claim, even if a prior HTTP attempt timed out.
      const matches: Array<{code:string;id:string}>=[];
      for(let page=1;page<=20;page++) {
        const response=await deps.get(`/subaccount?perPage=100&page=${page}`);
        if(!Array.isArray(response.data)) throw new Error("Unexpected subaccount list response");
        matches.push(...findMarkedSubaccounts(response.data,d.id,domain));
        const pages=Number(response.meta?.pageCount);
        if((Number.isFinite(pages)&&pages>0&&page>=pages)||response.data.length<100) break;
        if(page===20) throw new Error("Subaccount list reconciliation was incomplete");
      }
      if(matches.length!==1) {
        await deps.record(null,null,"NEEDS_ATTENTION","Creation outcome is not uniquely confirmed. Do not create again; reconcile with Paystack support.");
        return;
      }
      code=matches[0].code;providerId=matches[0].id;
    }
    if(!code||!providerId) throw new Error("Provider mapping is missing");
    const fetched=await deps.get(`/subaccount/${encodeURIComponent(code)}`);
    const state=await providerReadiness(fetched.data,d,r,code,providerId,domain);
    // Do not adopt a legacy / lookup result unless its bank and business identity
    // match. Existing valid mappings may be reused after a fresh approval.
    if(!(await matchingProviderDestination(fetched.data,d,r,domain)) || fetched.data.domain!==domain) {
      await deps.record(safeCode,safeId,"NEEDS_ATTENTION","Provider destination differs from approved bank or business details.");
      return;
    }
    await deps.record(code,providerId,state,state==="READY"?null:state==="PENDING_VERIFICATION"?
      "Paystack has not verified the supplier settlement account.":"Provider account is inactive or does not meet the KES settlement requirements.");
  } catch {
    // Preserve the claim and any safely recorded mapping. Never log provider payloads
    // or raw bank details, and never initiate a second create request automatically.
    await deps.record(safeCode,safeId,"NEEDS_ATTENTION","Provider setup could not be confirmed; refresh reconciliation without creating another subaccount.");
  }
}