import {createClient,type SupabaseClient} from "npm:@supabase/supabase-js@2.58.0";
import {isSplitStaging,splitTestSecret} from "../_shared/marketplace-paystack-split.ts";
import {availableKesBalance,destinationFingerprint,matchingRecipient,normalizeDestination,paystackTestRequest,protectDetails,provisionMpesaRecipient,readDetails,reconcileMpesaWithdrawal,routes,transferBody,type Destination,type Kind,type Withdrawal} from "../_shared/marketplace-paystack-mpesa.ts";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Cache-Control":"no-store"};
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{...cors,"Content-Type":"application/json"}});
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(v);
const positive=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
async function rpc(admin:SupabaseClient,name:string,args:Record<string,unknown>={}){
  const {data,error}=await admin.rpc(name,args);if(error)throw new Error("Operation could not be confirmed: "+name);return data;
}
async function row(admin:SupabaseClient,table:string,id:string){
  const {data,error}=await admin.from(table).select("*").eq("id",id).single();if(error||!data)throw new Error("Record unavailable");return data;
}
const publicWithdrawal=(w:Withdrawal)=>({id:w.id,kind:w.kind,gross_minor:w.gross_minor,fee_minor:w.fee_minor,net_minor:w.net_minor,status:w.status,reference:w.reference,quote_expires_at:w.quote_expires_at,actual_fee_minor:w.actual_fee_minor,returned_minor:w.returned_minor,note:w.note});
async function provision(admin:SupabaseClient,secret:string,id:string){
  const claim=await rpc(admin,"claim_mpesa_pilot_recipient",{p_id:id});
  const d=claim.destination as Destination,details=await readDetails(secret,d);
  await provisionMpesaRecipient(d,claim.mode,details,{
    get:path=>paystackTestRequest(secret,path),create:body=>paystackTestRequest(secret,"/transferrecipient",body),
    record:async(code,providerId,ready)=>{await rpc(admin,"record_mpesa_pilot_recipient",{p_id:d.id,p_code:code,p_provider_id:providerId,p_ready:ready});},
  });
}
async function supplierStatus(admin:SupabaseClient,supplier:string,configured:boolean,enabled:boolean){
  const {data:p,error:pe}=await admin.from("marketplace_paystack_mpesa_preferences").select("route,destination_id").eq("supplier_id",supplier).maybeSingle();
  if(pe)throw new Error("Preference unavailable");
  const d=p?.destination_id?await row(admin,"marketplace_paystack_mpesa_destinations",p.destination_id):null;
  const {data:sales,error:se}=await admin.from("marketplace_paystack_split_ledger").select("order_id,gross_minor,supplier_minor,commission_minor,processing_fee_minor,payment_state,mpesa_recovery_hold,marketplace_orders(order_number,status),marketplace_paystack_mpesa_funding(credited_minor),marketplace_paystack_mpesa_collections(confirmed_at)").eq("supplier_id",supplier).eq("route","MPESA_TRANSFER").order("created_at",{ascending:false}).limit(100);
  const {data:withdrawals,error:we}=await admin.from("marketplace_paystack_mpesa_withdrawals").select("*").eq("supplier_id",supplier).neq("status","QUOTED").order("created_at",{ascending:false}).limit(100);
  if(se||we)throw new Error("Withdrawal history unavailable");
  const earnings=await rpc(admin,"mpesa_pilot_earnings",{p_supplier:supplier});
  const recovery=await rpc(admin,"mpesa_pilot_recovery_block",{p_supplier:supplier});
  const funding=await rpc(admin,"mpesa_pilot_funding_ready");
  const {data:gate,error:ge}=await admin.from("marketplace_paystack_mpesa_settings").select("transfer_confirmed_until").eq("id",true).single();
  if(ge)throw new Error("Fee contract unavailable");
  const {data:tariff,error:te}=d?await admin.from("marketplace_paystack_mpesa_tariffs").select("confirmed_until").eq("kind",d.kind).maybeSingle():{data:null,error:null};
  if(te)throw new Error("Fee tariff unavailable");
  const feeReady=!!gate?.transfer_confirmed_until&&Date.parse(gate.transfer_confirmed_until)>Date.now()&&!!tariff?.confirmed_until&&Date.parse(tariff.confirmed_until)>Date.now();
  return {enabled:enabled||!!p||(sales?.length??0)>0,active:enabled,configured,route:p?.route??"BANK_SPLIT",
   destination:d?{id:d.id,kind:d.kind,holder_name:d.holder_name,last4:d.last4,review_state:d.review_state,provider_state:d.provider_state}:null,
   available_minor:recovery?0:(earnings??[]).reduce((sum:number,x:{available_minor:number})=>sum+Number(x.available_minor),0),
   fundingReady:funding,feeReady,recovery,sales,withdrawals:(withdrawals??[]).map(publicWithdrawal)};
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const auth=req.headers.get("Authorization");if(!auth?.startsWith("Bearer "))return json({error:"Sign in again"},401);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const client=createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:auth}}});
  const {data:{user},error:ue}=await client.auth.getUser();if(ue||!user)return json({error:"Invalid session"},401);
  const b=await req.json();const action=String(b?.action??"");
  if(!isSplitStaging())return action.endsWith("status")||action==="admin-list"?json({enabled:false}):json({error:"Staging only"},403);
  const admin=createClient(url,service);
  const enabled=await rpc(admin,"mpesa_pilot_enabled")===true;
  const secret=splitTestSecret();
  if(action==="buyer-status"||action==="buyer-confirm"){
    if(!uuid(b.orderId))return json({error:"Invalid order"},400);
    const {data:o,error:oe}=await admin.from("marketplace_orders").select("id,status,buyer_user_id").eq("id",b.orderId).maybeSingle();
    if(oe||!o||o.buyer_user_id!==user.id)return json({error:"Order unavailable"},404);
    const {data:l,error:le}=await admin.from("marketplace_paystack_split_ledger").select("route,payment_state").eq("order_id",o.id).maybeSingle();
    if(le)throw new Error("Order route unavailable");
    if(l?.route!=="MPESA_TRANSFER")return json({enabled:false});
    if(action==="buyer-confirm"){
      if(b.confirm!==true)return json({error:"Confirm collection explicitly"},400);
      await rpc(admin,"record_mpesa_pilot_collection",{p_order:o.id,p_actor:user.id});
    }
    const {data:c,error:ce}=await admin.from("marketplace_paystack_mpesa_collections").select("confirmed_at").eq("order_id",o.id).maybeSingle();
    if(ce)throw new Error("Confirmation unavailable");
    return json({enabled:true,canConfirm:o.status==="DELIVERED"&&l.payment_state==="VERIFIED"&&!c,confirmed:!!c});
  }
  if(action.startsWith("admin-")){
    if(await rpc(admin,"mpesa_pilot_admin",{p_actor:user.id})!==true)return json({error:"Independent financial reviewer required"},403);
    if(action==="admin-list"){
      const {data:destinations,error:de}=await admin.from("marketplace_paystack_mpesa_preferences").select("supplier_id,route,destination:marketplace_paystack_mpesa_destinations(id,kind,holder_name,last4,review_state,provider_state)").eq("route","MPESA_TRANSFER").limit(100);
      const {data:sales,error:se}=await admin.from("marketplace_paystack_split_ledger").select("order_id,supplier_id,reference,gross_minor,supplier_minor,processing_fee_minor,payment_state,mpesa_recovery_hold,marketplace_paystack_mpesa_funding(credited_minor)").eq("route","MPESA_TRANSFER").eq("payment_state","VERIFIED").limit(100);
      const {data:withdrawals,error:we}=await admin.from("marketplace_paystack_mpesa_withdrawals").select("*").neq("status","QUOTED").order("created_at",{ascending:false}).limit(100);
      if(de||se||we)throw new Error("Queue unavailable");
      return json({enabled:enabled||!!sales?.length||!!withdrawals?.length,configured:!!secret,destinations,sales,withdrawals:(withdrawals??[]).map(publicWithdrawal)});
    }
    if(!secret||(!enabled&&action!=="admin-verify"&&action!=="admin-return"))return json({error:"Enabled staging test pilot required"},409);
    if(action==="admin-fund"){
      if(!uuid(b.orderId)||!positive(b.creditedMinor)||typeof b.evidence!=="string"||b.evidence.trim().length<10)return json({error:"Verified Paystack balance credit evidence required"},400);
      await rpc(admin,"record_mpesa_pilot_funding",{p_order:b.orderId,p_actor:user.id,p_credited:b.creditedMinor,p_evidence:b.evidence.trim()});return json({ok:true});
    }
    if(action==="admin-return"){
      if(!uuid(b.withdrawalId)||!positive(b.creditMinor)||typeof b.evidence!=="string"||b.evidence.trim().length<10)return json({error:"Unique confirmed provider balance credit reference required"},400);
      await rpc(admin,"record_mpesa_pilot_return",{p_id:b.withdrawalId,p_actor:user.id,p_credit:b.creditMinor,p_credit_ref:b.evidence.trim()});return json({ok:true});
    }
    if(action==="admin-verify"){
      if(!uuid(b.withdrawalId))return json({error:"Invalid withdrawal"},400);
      const w=await row(admin,"marketplace_paystack_mpesa_withdrawals",b.withdrawalId);
      await reconcileMpesaWithdrawal(admin,secret,w.reference);return json({ok:true});
    }
    if(!uuid(b.destinationId))return json({error:"Invalid destination"},400);
    const d=await row(admin,"marketplace_paystack_mpesa_destinations",b.destinationId);
    if(action==="admin-inspect")return json(await readDetails(secret,d));
    if(action==="admin-review"){
      if(typeof b.approve!=="boolean"||typeof b.evidence!=="string"||b.evidence.trim().length<10)return json({error:"Independent synthetic ownership verification evidence required"},400);
      await rpc(admin,"review_mpesa_pilot_destination",{p_id:d.id,p_actor:user.id,p_approve:b.approve,p_evidence:b.evidence.trim()});
      if(b.approve)await provision(admin,secret,d.id);return json({ok:true});
    }
    if(action==="admin-refresh"){await provision(admin,secret,d.id);return json({ok:true});}
    return json({error:"Invalid action"},400);
  }
  const {data:s,error:se}=await admin.from("suppliers").select("id,status,country").eq("user_id",user.id).maybeSingle();
  if(se||!s||s.status!=="APPROVED"||String(s.country).toLowerCase()!=="kenya")return json({error:"Approved Kenyan supplier required"},403);
  if(action==="status")return json(await supplierStatus(admin,s.id,!!secret,enabled));
  if(!secret||(!enabled&&action!=="verify"))return json({error:"Enabled staging test pilot required"},409);
  if(action==="select-bank"){await rpc(admin,"select_mpesa_pilot_bank",{p_supplier:s.id,p_actor:user.id});return json(await supplierStatus(admin,s.id,true,enabled));}
  if(action==="submit"){
    const kind=b.kind as Kind;
    const details=Object.hasOwn(routes,kind)?normalizeDestination(kind,b.number,b.accountReference):null;
    const name=typeof b.holderName==="string"?b.holderName.trim():"";
    if(b.confirm!==true||!details||name.length<2||name.length>150||/[\x00-\x1f\x7f]/.test(name))return json({error:"Confirm synthetic destination, holder and business reference"},400);
    const fingerprint=await destinationFingerprint(s.id,kind,name,details);
    await rpc(admin,"submit_mpesa_pilot_destination",{p_supplier:s.id,p_actor:user.id,p_kind:kind,p_name:name,p_fingerprint:fingerprint,p_cipher:await protectDetails(secret,fingerprint,details),p_last4:details.number.slice(-4)});
    return json(await supplierStatus(admin,s.id,true,enabled));
  }
  if(action==="quote"){
    if(!positive(b.grossMinor))return json({error:"Enter a positive amount in KES minor units"},400);
    const w=await rpc(admin,"quote_mpesa_pilot_withdrawal",{p_supplier:s.id,p_actor:user.id,p_gross:b.grossMinor});
    return json(publicWithdrawal(w));
  }
  if(!uuid(b.withdrawalId))return json({error:"Invalid withdrawal"},400);
  const w=await row(admin,"marketplace_paystack_mpesa_withdrawals",b.withdrawalId) as Withdrawal;
  if(w.supplier_id!==s.id||w.requested_by!==user.id)return json({error:"Withdrawal unavailable"},404);
  if(action==="verify"){
    await reconcileMpesaWithdrawal(admin,secret,w.reference);
    return json(publicWithdrawal(await row(admin,"marketplace_paystack_mpesa_withdrawals",w.id)));
  }
  if(action==="confirm"){
    if(b.confirm!==true||b.grossMinor!==w.gross_minor||b.feeMinor!==w.fee_minor||b.netMinor!==w.net_minor)return json({error:"Fresh explicit quote confirmation required"},400);
    if(w.status!=="QUOTED"){
      // Retry is verification-only, with the same reference. No second transfer.
      await reconcileMpesaWithdrawal(admin,secret,w.reference);
      return json(publicWithdrawal(await row(admin,"marketplace_paystack_mpesa_withdrawals",w.id)));
    }
    const d=await row(admin,"marketplace_paystack_mpesa_destinations",w.destination_id) as Destination;
    const details=await readDetails(secret,d);
    const recipient=await paystackTestRequest(secret,"/transferrecipient/"+encodeURIComponent(w.recipient_code));
    if(!matchingRecipient(recipient.data,d,details))return json({error:"Recipient verification failed; no transfer submitted"},409);
    const balance=availableKesBalance((await paystackTestRequest(secret,"/balance")).data);
    if(balance===null)return json({error:"Paystack KES balance unavailable; no transfer submitted"},409);
    // Atomic fee revision, funding, collection, refund and gross allocation guard.
    const reserved=await rpc(admin,"reserve_mpesa_pilot_withdrawal",{p_id:w.id,p_actor:user.id,p_provider_balance:balance}) as Withdrawal;
    try{
      if(await rpc(admin,"can_submit_mpesa_pilot_transfer",{p_id:reserved.id})!==true){
        await admin.from("marketplace_paystack_mpesa_withdrawals").update({note:"Eligibility, fee or destination changed before submission. No POST sent; reconcile the reservation and quote again."}).eq("id",reserved.id).eq("status","RESERVED");
        return json(publicWithdrawal(await row(admin,"marketplace_paystack_mpesa_withdrawals",w.id)));
      }
      const lastBalance=availableKesBalance((await paystackTestRequest(secret,"/balance")).data);
      if(lastBalance===null||lastBalance<reserved.gross_minor){
        await admin.from("marketplace_paystack_mpesa_withdrawals").update({note:"Paystack balance insufficient or unavailable before submission. No POST sent; reconcile the reservation."}).eq("id",reserved.id).eq("status","RESERVED");
        return json(publicWithdrawal(await row(admin,"marketplace_paystack_mpesa_withdrawals",w.id)));
      }
      await paystackTestRequest(secret,"/transfer",transferBody(reserved,d,details));
      await reconcileMpesaWithdrawal(admin,secret,reserved.reference);
    }catch{/* Hold reserved gross; verification only, no repeat POST, no assumed failure. */}
    return json(publicWithdrawal(await row(admin,"marketplace_paystack_mpesa_withdrawals",w.id)));
  }
  return json({error:"Invalid action"},400);
 }catch{return json({error:"Paystack test operation could not be verified. Check eligibility, exact fee quote, balance, or reconcile the previous reference. No alternate payout was attempted."},409);}
});
