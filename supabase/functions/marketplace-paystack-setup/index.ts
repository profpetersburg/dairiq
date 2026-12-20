import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";
import { splitEnabled, bankSplitContext, bankSplitEnvironment, type PaystackDomain } from "../_shared/marketplace-paystack-split.ts";
import { decryptAccount, eligibleKenyanBanks, encryptAccount, normalizeName, provisionClaim, publicSetupStatus,
  settlementFingerprint, sha256, validAccountNumber, type SetupClaim } from "../_shared/marketplace-paystack-supplier-setup.ts";
const cors = {
  "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Cache-Control":"no-store",
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const isUuid=(s:unknown):s is string=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const safeName=(s:unknown):s is string=>typeof s==="string"&&s.trim().length>=2&&s.trim().length<=150&&!/[\x00-\x1f\x7f]/.test(s);

async function provider(secret:string,path:string,body?:unknown) {
  const response=await fetch(`https://api.paystack.co${path}`,{
    method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${secret}`,"Content-Type":"application/json"},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000),
  });
  const payload=await response.json();
  if (!response.ok || payload?.status!==true) throw new Error("Paystack provider request not confirmed");
  return payload;
}
async function banks(secret:string) {
  const response=await provider(secret,"/bank?country=kenya&currency=KES&perPage=100");
  const result=eligibleKenyanBanks(response.data);
  if (!result.length) throw new Error("No verified KES bank directory available");
  return result;
}
async function record(admin:SupabaseClient,id:string,code:string|null,providerId:string|null,state:string,note:string|null) {
  const {error}=await admin.rpc("record_marketplace_paystack_setup",{p_request_id:id,p_code:code,p_provider_id:providerId,p_state:state,p_note:note});
  if(error) throw new Error("Could not reconcile supplier settlement setup");
}
async function provision(admin:SupabaseClient,secret:string,requestId:string,domain:PaystackDomain) {
  const {data,error}=await admin.rpc("claim_marketplace_paystack_setup",{p_request_id:requestId});
  if(error||!data) throw new Error("Current approved setup is required");
  await provisionClaim(data as SetupClaim,secret,{
    get:path=>provider(secret,path),create:body=>provider(secret,"/subaccount",body),
    record:(code,id,state,note)=>record(admin,requestId,code,id,state,note),
  },domain);
}

async function readSetup(admin:SupabaseClient,supplierId:string) {
  const {data:r,error}=await admin.from("marketplace_paystack_split_setup_requests").select("*")
    .eq("supplier_id",supplierId).eq("is_current",true).maybeSingle();
  if(error) throw new Error("Cannot read setup status");
  if(!r) return {status:"Not set up",request:null};
  const {data:d,error:destError}=await admin.from("marketplace_paystack_split_destinations").select("*").eq("id",r.destination_id).single();
  const {data:m,error:mappingError}=await admin.from("marketplace_paystack_split_accounts").select("enabled,checkout_enabled,setup_request_id,destination_id")
    .eq("supplier_id",supplierId).maybeSingle();
  if(destError||mappingError||!d) throw new Error("Cannot read settlement destination");
  return {
    status:publicSetupStatus(r,d,m?.enabled===true&&m.setup_request_id===r.id&&m.destination_id===d.id),
    checkoutEnabled:m?.checkout_enabled===true,
    request:{id:r.id,business_name:r.business_name,bank_name:d.bank_name,bank_code:d.bank_code,
      account_last4:d.account_last4,review_state:r.review_state,confirmed_at:r.confirmed_at,
      reviewed_at:r.reviewed_at,review_reason:r.review_reason,provider_state:d.provider_state,note:d.note,
      matches_verified_account:!!r.existing_verified_account_id},
  };
}
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  const auth=req.headers.get("Authorization");
  if(!auth?.startsWith("Bearer ")) return json({error:"Authentication required"},401);
  try {
    const url=Deno.env.get("SUPABASE_URL")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!, service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}}});
    const {data:{user},error:userError}=await userClient.auth.getUser();
    if(userError||!user) return json({error:"Invalid session"},401);
    const body=await req.json(); const action=body?.action;
    const environment=bankSplitEnvironment();
    if(!environment) return action==="status"||action==="admin-list"?json({enabled:false}):json({error:"Supplier settlement unavailable in this environment"},403);
    const {domain}=environment;
    const secret=bankSplitContext()?.secret;
    const admin=createClient(url,service);
    const isAdminAction=typeof action==="string"&&action.startsWith("admin-");
    if(isAdminAction) {
      const {data:role,error:roleError}=await admin.from("platform_users").select("platform_role").eq("user_id",user.id).maybeSingle();
      if(roleError||!role||!["SUPER_ADMIN","SYSTEM_ADMIN"].includes(role.platform_role)) return json({error:"Financial setup reviewer required"},403);
      const {data:settings,error:settingsError}=await admin.from("marketplace_paystack_split_settings")
        .select("enabled,provider_domain").eq("id",true).single();
      if(settingsError||!settings) throw new Error("Cannot load split payment settings");
      const canManage=role.platform_role==="SUPER_ADMIN";
      if(action==="admin-list") {
        const {data:rows,error}=await admin.from("marketplace_paystack_split_setup_requests")
          .select("id,supplier_id,business_name,review_state,confirmed_at,reviewed_at,review_reason,reviewed_by,existing_verified_account_id,destination:marketplace_paystack_split_destinations(bank_name,account_last4,provider_state,note)")
          .eq("is_current",true).order("confirmed_at",{ascending:false}).limit(100);
        if(error) throw new Error("Cannot load setup review queue");
        const supplierIds=(rows??[]).map(r=>r.supplier_id);
        const {data:mappings,error:mappingError}=supplierIds.length ? await admin.from("marketplace_paystack_split_accounts")
          .select("supplier_id,enabled,checkout_enabled,setup_request_id").in("supplier_id",supplierIds) : {data:[],error:null};
        if(mappingError)throw new Error("Cannot load checkout activation");
        const bySupplier=new Map((mappings??[]).map(m=>[m.supplier_id,m]));
        return json({enabled:settings.enabled,configured:!!secret,mode:domain,modeMatches:settings.provider_domain===domain,canManage,
          rows:(rows??[]).map(r=>{const m=bySupplier.get(r.supplier_id);return {...r,checkout_enabled:m?.checkout_enabled===true,
            checkout_ready:m?.enabled===true&&m.setup_request_id===r.id};})});
      }
      if(action==="admin-set-activation"||action==="admin-set-supplier-activation"){
        if(!canManage)return json({error:"Super Admin required"},403);
        const supplier=action==="admin-set-supplier-activation";
        if(typeof body.enabled!=="boolean"||typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500||
          (supplier&&(!isUuid(body.supplierId)||!isUuid(body.requestId))))return json({error:"Activation decision and reason required"},400);
        if(body.enabled&&(!secret||settings.provider_domain!==domain))return json({error:"Matching Paystack connection required to enable split checkout"},409);
        const {error}=await admin.rpc("set_marketplace_paystack_split_activation",{p_actor:user.id,p_enabled:body.enabled,p_domain:domain,
          p_supplier_id:supplier?body.supplierId:null,p_request_id:supplier?body.requestId:null,p_reason:body.reason.trim()});
        if(error)return json({error:"Activation not changed. Check current supplier verification, payout route and global settings."},409);
        return json({updated:true});
      }
      if(!(await splitEnabled(admin)))return json({error:"Split payments are disabled"},409);
      if(!secret) return json({error:"Paystack connection is not configured for this environment"},503);
      if(!isUuid(body?.requestId)) return json({error:"Invalid setup request"},400);
      const {data:r,error:reqError}=await admin.from("marketplace_paystack_split_setup_requests").select("*").eq("id",body.requestId).eq("is_current",true).maybeSingle();
      if(reqError||!r) return json({error:"Setup request no longer current"},409);
      if(action==="admin-inspect") {
        const {data:d,error:de}=await admin.from("marketplace_paystack_split_destinations").select("*").eq("id",r.destination_id).single();
        if(de||!d) throw new Error("Could not inspect protected bank details");
        return json({accountNumber:await decryptAccount(secret,d.fingerprint,d.encrypted_account,domain)});
      }
      if(action==="admin-review") {
        if(typeof body.approve!=="boolean"||typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500)
          return json({error:"Review decision and reason required"},400);
        const {error}=await admin.rpc("review_marketplace_paystack_setup",{p_request_id:r.id,p_reviewer:user.id,p_approve:body.approve,p_reason:body.reason});
        if(error) return json({error:"Review rejected: request must be current and independently approved"},409);
        if(body.approve) await provision(admin,secret,r.id,domain);
        return json(await readSetup(admin,r.supplier_id));
      }
      if(action==="admin-refresh") {
        await provision(admin,secret,r.id,domain);return json(await readSetup(admin,r.supplier_id));
      }
      return json({error:"Unknown review action"},400);
    }
    if(!(await splitEnabled(admin))) return action==="status"?json({enabled:false,configured:!!secret,mode:domain}):json({error:"Split payments are disabled"},409);
    const {data:supplier,error:supplierError}=await admin.from("suppliers").select("id,status,country,legal_name")
      .eq("user_id",user.id).maybeSingle();
    if(supplierError||!supplier||supplier.status!=="APPROVED"||normalizeName(supplier.country)!=="kenya")
      return json({error:"Approved Kenyan supplier account required"},403);
    if(action==="status") return json({enabled:true,configured:!!secret,mode:domain,...await readSetup(admin,supplier.id)});
    if(!secret) return json({error:"Paystack connection is not configured for this environment"},503);
    if(action==="banks") return json({banks:await banks(secret)});
    if(action==="submit") {
      if(body.confirm!==true||!safeName(body.businessName)||!validAccountNumber(body.accountNumber)||
         typeof body.bankCode!=="string") return json({error:"Confirm your business name and Kenyan bank details"},400);
      const bank=(await banks(secret)).find(b=>b.code===body.bankCode);
      if(!bank) return json({error:"Select an eligible Kenyan bank; mobile-money accounts are not supported"},400);
      const fingerprint=await settlementFingerprint(supplier.id,bank.code,body.accountNumber,domain);
      const {error}=await admin.rpc("submit_marketplace_paystack_setup",{
        p_supplier_id:supplier.id,p_actor:user.id,p_business_name:body.businessName.trim(),p_bank_code:bank.code,
        p_bank_name:bank.name,p_last4:body.accountNumber.slice(-4),p_fingerprint:fingerprint,
        p_encrypted_account:await encryptAccount(secret,fingerprint,body.accountNumber,domain),
        p_legacy_account_hash:await sha256(body.accountNumber),
      });
      if(error) return json({error:"Could not submit the current supplier setup"},409);
      return json({enabled:true,configured:true,mode:domain,...await readSetup(admin,supplier.id)});
    }
    if(action==="refresh") {
      const {data:r,error}=await admin.from("marketplace_paystack_split_setup_requests").select("id,review_state")
        .eq("supplier_id",supplier.id).eq("is_current",true).maybeSingle();
      if(error||!r||r.review_state!=="APPROVED") return json({error:"Independent approval is required before Paystack verification"},409);
      await provision(admin,secret,r.id,domain);
      return json({enabled:true,configured:true,mode:domain,...await readSetup(admin,supplier.id)});
    }
    return json({error:"Unknown setup action"},400);
  } catch {
    // Financial details, account numbers, provider data and secrets are never logged.
    return json({error:"Supplier settlement setup could not be confirmed. No payment or transfer was initiated."},502);
  }
});
