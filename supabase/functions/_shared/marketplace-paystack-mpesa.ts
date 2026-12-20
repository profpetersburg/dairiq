// Kenya Paystack Transfers contract, staging test credentials only.
import { normalizeName, sha256 } from "./marketplace-paystack-supplier-setup.ts";
export const MPESA_CHARGE_PREFIX="mkt-mpesa-";
export const MPESA_WITHDRAWAL_PREFIX="mkt-mw-";
export type Kind="WALLET"|"TILL"|"PAYBILL";
export const routes={WALLET:{type:"mobile_money",bank_code:"MPESA"},TILL:{type:"mobile_money_business",bank_code:"MPTILL"},PAYBILL:{type:"mobile_money_business",bank_code:"MPPAYBILL"}} as const;
export type Details={number:string;accountReference:string|null};
export type Destination={id:string;supplier_id:string;kind:Kind;holder_name:string;fingerprint:string;encrypted_details:string;recipient_code:string|null;recipient_id:string|null};
export type Withdrawal={id:string;supplier_id:string;destination_id:string;requested_by:string;recipient_code:string;recipient_id:string;kind:Kind;gross_minor:number;fee_minor:number;net_minor:number;reference:string;status:string;quote_expires_at:string;transfer_code:string|null;returned_minor:number;actual_fee_minor:number|null;note:string|null};
export function normalizeDestination(kind:Kind,value:unknown,ref:unknown):Details|null {
  if(!Object.hasOwn(routes,kind)||typeof value!=="string")return null;
  let number=value.trim().replace(/\s/g,"");
  if(kind==="WALLET"){
    number=number.replace(/^\+?254/,"0");
    if(!/^0[17][0-9]{8}$/.test(number))return null;
  } else if(!/^[0-9]{4,12}$/.test(number))return null;
  const accountReference=typeof ref==="string"?ref.trim():"";
  // Paystack's transfer endpoint requires account_reference for Kenyan business
  // destinations. Never invent it or omit it; supplier confirms it independently.
  if(kind!=="WALLET"&&!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,49}$/.test(accountReference))return null;
  return {number,accountReference:kind==="WALLET"?null:accountReference};
}
export async function destinationFingerprint(supplier:string,kind:Kind,name:string,details:Details) {
  return sha256(JSON.stringify(["dairiq-test-mpesa-v1",supplier,kind,normalizeName(name),details.number,details.accountReference]));
}
const enc=new TextEncoder(),dec=new TextDecoder();
async function key(secret:string){
  if(!secret.startsWith("sk_test_"))throw new Error("Test key required");
  const material=await crypto.subtle.importKey("raw",enc.encode(secret),"HKDF",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:enc.encode("dairiq-test-mpesa-v1"),info:enc.encode("supplier recipient")},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
const b64=(a:Uint8Array)=>btoa(String.fromCharCode(...a));
const un64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export async function protectDetails(secret:string,fingerprint:string,details:Details){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(fingerprint)},await key(secret),enc.encode(JSON.stringify(details)));
  return [b64(iv),b64(new Uint8Array(ct))].join(".");
}
export async function readDetails(secret:string,d:Destination):Promise<Details>{
  const [iv,ct]=d.encrypted_details.split(".");
  const v=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:un64(iv),additionalData:enc.encode(d.fingerprint)},await key(secret),un64(ct))));
  const details=normalizeDestination(d.kind,v.number,v.accountReference);
  if(!details||await destinationFingerprint(d.supplier_id,d.kind,d.holder_name,details)!==d.fingerprint)throw new Error("Protected recipient details mismatch");
  return details;
}
export const marker=(id:string)=>"dairiq-test-mpesa-"+id;
export function recipientBody(d:Destination,details:Details){
  return {...routes[d.kind],name:d.holder_name,account_number:details.number,currency:"KES",description:marker(d.id),metadata:{dairiq_test_destination:d.id}};
}
export function matchingRecipient(value:any,d:Destination,details:Details){
  const providerNumber=normalizeDestination(d.kind,value?.details?.account_number,details.accountReference);
  return value?.domain==="test"&&value.active===true&&value.is_deleted!==true&&value.isDeleted!==true&&value.currency==="KES"&&value.type===routes[d.kind].type&&
   value.details?.bank_code===routes[d.kind].bank_code&&providerNumber?.number===details.number&&normalizeName(value.name)===normalizeName(d.holder_name)&&
   (!value.details.account_name||normalizeName(value.details.account_name)===normalizeName(d.holder_name))&&
   typeof value.recipient_code==="string"&&/^RCP_[A-Za-z0-9]+$/.test(value.recipient_code)&&/^[0-9]+$/.test(String(value.id))&&
   (!d.recipient_code||value.recipient_code===d.recipient_code)&&(!d.recipient_id||String(value.id)===d.recipient_id);
}
export type Band={min_minor:number;max_minor:number;fee_minor:number};
export function exactFee(gross:number,bands:Band[]){
  if(!Number.isSafeInteger(gross)||gross<=0)return null;
  const fits=bands.filter(b=>[b.min_minor,b.max_minor,b.fee_minor].every(Number.isSafeInteger)&&b.min_minor>0&&b.max_minor>=b.min_minor&&b.fee_minor>=0&&gross-b.fee_minor>=b.min_minor&&gross-b.fee_minor<=b.max_minor);
  return fits.length===1?{fee:fits[0].fee_minor,net:gross-fits[0].fee_minor}:null;
}
export function transferBody(w:Withdrawal,d:Destination,details:Details){
  if(w.gross_minor!==w.net_minor+w.fee_minor||!Number.isSafeInteger(w.net_minor)||w.net_minor<=0||w.recipient_code!==d.recipient_code||
    w.recipient_id!==d.recipient_id||w.kind!==d.kind||w.destination_id!==d.id||!w.reference.startsWith(MPESA_WITHDRAWAL_PREFIX))throw new Error("Withdrawal snapshot mismatch");
  return {source:"balance",currency:"KES",amount:w.net_minor,recipient:w.recipient_code,reference:w.reference,reason:"DairiQ staging supplier withdrawal",...(d.kind==="WALLET"?{}:{account_reference:details.accountReference})};
}
export function availableKesBalance(data:unknown):number|null{
  if(!Array.isArray(data))return null;
  const a=data.filter(v=>v?.currency==="KES");
  return a.length===1&&Number.isSafeInteger(a[0].balance)&&a[0].balance>=0?a[0].balance:null;
}
export function verifiedTransfer(tx:any,w:Withdrawal,d:Destination,details:Details){
  const fee=tx?.fee_charged;
  if(tx?.domain!=="test"||tx.currency!=="KES"||tx.source!=="balance"||tx.reference!==w.reference||tx.amount!==w.net_minor||
   !/^TRF_[A-Za-z0-9]+$/.test(String(tx.transfer_code??""))||
   !["pending","otp","success","failed","reversed"].includes(tx.status)||
   !matchingRecipient(tx.recipient,d,details)||tx.recipient.recipient_code!==w.recipient_code||String(tx.recipient.id)!==w.recipient_id||
   (d.kind!=="WALLET"&&String(tx.account_reference??tx.source_details?.account_reference??"")!==details.accountReference)||
   (fee!=null&&(!Number.isSafeInteger(fee)||fee<0)))throw new Error("Transfer identity or fee not verified");
  return {p_reference:w.reference,p_code:tx.transfer_code,p_status:tx.status,p_fee:fee??null};
}
export async function paystackTestRequest(secret:string,path:string,body?:unknown){
  // Defense in depth: it is impossible to send a provider call with a live key
  // even if a caller forgets the shared staging guard.
  if(!secret.startsWith("sk_test_")||secret.length<=8)throw new Error("Test key required");
  const res=await fetch("https://api.paystack.co"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const result=await res.json();
  if(!res.ok||result?.status!==true)throw new Error("Paystack test request not confirmed");
  return result;
}
export async function provisionMpesaRecipient(
 d:Destination,mode:string,details:Details,
 deps:{get:(path:string)=>Promise<any>;create:(body:unknown)=>Promise<any>;record:(code:string|null,id:string|null,ready:boolean)=>Promise<void>},
){
  let code=d.recipient_code,id=d.recipient_id;
  try{
    if(!code&&(mode==="CREATE"||mode==="RECONCILE")){
      // Search first to reuse an exact existing recipient and avoid introducing
      // duplicates. After an uncertain create only its unique marker is trusted.
      const matches:any[]=[];
      const conflicting:any[]=[];
      for(let page=1;page<=100;page++){
        const reply=await deps.get("/transferrecipient?perPage=100&page="+page);
        if(!Array.isArray(reply.data))throw new Error("Missing recipient listing");
        for(const r of reply.data){
          const sameNumber=normalizeDestination(d.kind,r?.details?.account_number,details.accountReference)?.number===details.number;
          if(r?.domain==="test"&&r?.currency==="KES"&&r?.details?.bank_code===routes[d.kind].bank_code&&sameNumber){
            if(matchingRecipient(r,d,details)&&(mode==="CREATE"||r.description===marker(d.id)||r.metadata?.dairiq_test_destination===d.id))matches.push(r);
            else conflicting.push(r);
          }
        }
        if(!Number.isSafeInteger(reply.meta?.pageCount)||reply.meta.pageCount<0||(reply.meta.pageCount===0&&reply.data.length))throw new Error("Unconfirmed pagination");
        if(page>=reply.meta.pageCount)break;
        if(page===100)throw new Error("Recipient reconciliation limit");
      }
      if(matches.length===1&&!conflicting.length){
        code=matches[0].recipient_code;id=String(matches[0].id);
      } else if(mode==="CREATE"&&!matches.length&&!conflicting.length){
        const result=await deps.create(recipientBody(d,details));
        if(!matchingRecipient(result.data,d,details))throw new Error("Created recipient mismatch");
        code=result.data.recipient_code;id=String(result.data.id);
      } else throw new Error("Unconfirmed or conflicting recipient");
      await deps.record(code,id,false);
    }
    if(!code||!id)throw new Error("Recipient unavailable");
    const check=await deps.get("/transferrecipient/"+encodeURIComponent(code));
    if(!matchingRecipient(check.data,{...d,recipient_code:code,recipient_id:id},details))throw new Error("Fetched recipient mismatch");
    await deps.record(code,id,true);
  }catch{await deps.record(code,id,false);}
}

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.58.0";
export async function reconcileMpesaWithdrawal(admin:SupabaseClient,secret:string,reference:string){
  const {data:w,error}=await admin.from("marketplace_paystack_mpesa_withdrawals").select("*").eq("reference",reference).single();
  if(error||!w||w.status==="QUOTED")throw new Error("Unknown submitted withdrawal");
  const {data:d,error:de}=await admin.from("marketplace_paystack_mpesa_destinations").select("*").eq("id",w.destination_id).single();
  if(de||!d)throw new Error("Withdrawal destination missing");
  const details=await readDetails(secret,d);
  const reply=await paystackTestRequest(secret,"/transfer/verify/"+encodeURIComponent(reference));
  let verified;
  try{verified=verifiedTransfer(reply.data,w,d,details);}catch(err){
    await admin.from("marketplace_paystack_mpesa_withdrawals").update({status:"REVIEW",note:"Provider transfer identity could not be verified. No new transfer or release allowed."})
    .eq("id",w.id).in("status",["RESERVED","PENDING","REVIEW"]);throw err;
  }
  const {error:re}=await admin.rpc("record_mpesa_pilot_transfer",verified);
  if(re)throw new Error("Transfer reconciliation failed");
}
