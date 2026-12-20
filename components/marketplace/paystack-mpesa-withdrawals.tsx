'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Badge} from '@/components/ui/badge';
import {supabase} from '@/lib/supabase';

type Kind='WALLET'|'TILL'|'PAYBILL';
type Destination={id:string;kind:Kind;holder_name:string;last4:string;review_state:string;provider_state:string};
type Withdrawal={id:string;kind:Kind;gross_minor:number;fee_minor:number;net_minor:number;status:string;reference:string;quote_expires_at:string;actual_fee_minor:number|null;returned_minor:number;note:string|null};
type Sale={order_id:string;reference?:string;gross_minor:number;supplier_minor:number;commission_minor?:number;processing_fee_minor:number|null;payment_state:string;mpesa_recovery_hold:boolean;marketplace_orders?:{order_number:string;status:string};marketplace_paystack_mpesa_funding?:{credited_minor:number}|null;marketplace_paystack_mpesa_collections?:{confirmed_at:string}|null};
type Status={enabled:boolean;active?:boolean;configured?:boolean;route?:string;destination?:Destination|null;available_minor?:number;fundingReady?:boolean;feeReady?:boolean;recovery?:boolean;sales?:Sale[];withdrawals?:Withdrawal[]};
type Admin={enabled:boolean;configured?:boolean;destinations?:{supplier_id:string;destination:Destination}[];sales?:Sale[];withdrawals?:Withdrawal[]};
const panel='space-y-4 rounded-[20px] border border-border bg-card p-4 shadow-sm sm:p-5';
const money=(v:number)=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(v/100);
const errorText=(e:unknown)=>e instanceof Error?e.message:'Operation could not be confirmed.';
const label=(k:Kind)=>({WALLET:'M-PESA wallet',TILL:'M-PESA Till',PAYBILL:'M-PESA Paybill'})[k];
const amountMinor=(s:string)=>/^\d+(\.\d{1,2})?$/.test(s)&&Number.isSafeInteger(Math.round(Number(s)*100))?Math.round(Number(s)*100):0;
async function call<T>(body:Record<string,unknown>):Promise<T>{
 const {data}=await supabase.auth.getSession();
 if(!data.session?.access_token)throw new Error('Sign in again to continue.');
 const reply=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/marketplace-paystack-mpesa`,{method:'POST',headers:{Authorization:`Bearer ${data.session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
 const result=await reply.json();
 if(!reply.ok)throw new Error(result.error??'Operation could not be confirmed.');
 return result as T;
}
export function SupplierMpesaWithdrawals({businessName,online}:{businessName:string;online:boolean}){
 const [status,setStatus]=useState<Status|null>(null);
 const [kind,setKind]=useState<Kind>('WALLET');
 const [holder,setHolder]=useState(businessName);
 const [number,setNumber]=useState('');
 const [accountReference,setAccountReference]=useState('');
 const [consent,setConsent]=useState(false);
 const [editing,setEditing]=useState(false);
 const [amount,setAmount]=useState('');
 const [quote,setQuote]=useState<Withdrawal|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const lock=useRef(false);
 const load=useCallback(async()=>setStatus(await call<Status>({action:'status'})),[]);
 useEffect(()=>{void load().catch(()=>{});},[load]);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current||!online)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(errorText(e));}finally{setBusy(false);lock.current=false;}};
 if(!status?.enabled)return null;
 const d=status.destination;
 const canAct=status.active&&status.configured&&online&&!busy;
 const ready=d?.review_state==='APPROVED'&&d.provider_state==='READY';
 return <section className={panel} aria-label="Paystack M-PESA withdrawal pilot">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-lg font-bold">Paystack M-PESA withdrawals</h2><Badge variant={ready?'success':'warning'}>{ready?'Ready':d?'Pending verification':'Not set up'}</Badge></div>
  <p className="text-sm text-muted-foreground">Staging test only. New eligible collection orders use the selected payout route. Bank splits are never withdrawable here. The M-PESA route uses Ecodrops&apos; Paystack balance; no automatic bank settlement.</p>
  <p className="text-sm font-medium">New orders: {status.route==='MPESA_TRANSFER'?'M-PESA withdrawal':'Bank split'}</p>
  {d&&<p className="text-sm">{label(d.kind)} · ending {d.last4} · {d.holder_name}</p>}
  <div className="flex flex-wrap gap-2">
   <Button variant="outline" disabled={!canAct} onClick={()=>{setEditing(!editing);setHolder(d?.holder_name??businessName);setKind(d?.kind??'WALLET');setQuote(null);}}> {editing?'Cancel':'Set up M-PESA destination'} </Button>
   {status.route==='MPESA_TRANSFER'&&<Button variant="outline" disabled={!canAct} onClick={()=>void run(async()=>{setStatus(await call<Status>({action:'select-bank'}));setQuote(null);})}>Use bank split for new orders</Button>}
   <Button variant="outline" disabled={!online||busy} onClick={()=>void run(load)}>Refresh status</Button>
  </div>
  {editing&&<div className="space-y-3 rounded-lg border p-3">
   <Label htmlFor="mpesa-kind">Destination type</Label><select id="mpesa-kind" value={kind} onChange={e=>{setKind(e.target.value as Kind);setNumber('');setAccountReference('');}} className="block w-full rounded-md border bg-background p-2"><option value="WALLET">Personal M-PESA wallet</option><option value="TILL">Business Till</option><option value="PAYBILL">Paybill</option></select>
   <Label htmlFor="mpesa-holder">Registered holder or business name</Label><Input id="mpesa-holder" value={holder} onChange={e=>setHolder(e.target.value)} />
   <Label htmlFor="mpesa-number">Synthetic destination number</Label><Input id="mpesa-number" value={number} onChange={e=>setNumber(e.target.value)} autoComplete="off" />
   {kind!=='WALLET'&&<><Label htmlFor="mpesa-ref">Business account reference</Label><Input id="mpesa-ref" value={accountReference} onChange={e=>setAccountReference(e.target.value)} autoComplete="off"/></>}
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} />I confirm these synthetic destination details and choose M-PESA for new eligible collection orders.</label>
   <Button disabled={!canAct||!consent} onClick={()=>void run(async()=>{setStatus(await call<Status>({action:'submit',kind,holderName:holder,number,accountReference,confirm:true}));setEditing(false);setConsent(false);setNumber('');setAccountReference('');})}>Submit for verification</Button>
  </div>}
  <div className="rounded-lg border p-3"><p className="text-sm text-muted-foreground">Eligible, funded M-PESA earnings</p><p className="font-display text-2xl font-bold">{money(status.available_minor??0)}</p>
   {!status.fundingReady&&<p className="text-sm text-muted-foreground">Paystack funding confirmation pending. Withdrawals remain blocked.</p>}
   {!status.feeReady&&<p className="text-sm text-muted-foreground">Verified Paystack transfer tariff pending. No transfer can be submitted.</p>}
   {status.recovery&&<p className="text-sm text-destructive">Refund or dispute recovery requires review before further withdrawals.</p>}
  </div>
  {ready&&<div className="space-y-3">
   <Label htmlFor="mpesa-gross">Withdrawal amount (KES)</Label><Input id="mpesa-gross" value={amount} inputMode="decimal" onChange={e=>{setAmount(e.target.value);setQuote(null);}}/>
   <Button disabled={!canAct||!status.fundingReady||!status.feeReady||!!status.recovery||amountMinor(amount)<=0||amountMinor(amount)>(status.available_minor??0)} onClick={()=>void run(async()=>setQuote(await call<Withdrawal>({action:'quote',grossMinor:amountMinor(amount)})))}>Get exact fee quote</Button>
   {quote&&<div className="space-y-2 rounded-lg border p-3">
    <p className="text-sm font-medium">Confirm {label(quote.kind)} withdrawal to destination ending {d?.last4}</p>
    <dl className="grid grid-cols-2 gap-2 text-sm"><dt>Withdrawal amount</dt><dd className="text-right font-medium">{money(quote.gross_minor)}</dd><dt>Paystack transfer fee</dt><dd className="text-right">{money(quote.fee_minor)}</dd><dt>Amount you&apos;ll receive</dt><dd className="text-right font-bold">{money(quote.net_minor)}</dd></dl>
    <p className="text-xs text-muted-foreground">The gross amount is reserved once. Quote expires within two minutes; a changed fee requires fresh confirmation.</p>
    <Button disabled={!canAct||Date.parse(quote.quote_expires_at)<=Date.now()} onClick={()=>void run(async()=>{await call<Withdrawal>({action:'confirm',withdrawalId:quote.id,grossMinor:quote.gross_minor,feeMinor:quote.fee_minor,netMinor:quote.net_minor,confirm:true});setQuote(null);setAmount('');await load();})}>Confirm test withdrawal</Button>
   </div>}
  </div>}
  {!!status.sales?.length&&<div className="space-y-2"><h3 className="font-semibold">M-PESA collection earnings</h3>{status.sales.map(s=><div key={s.order_id} className="rounded-lg border p-3 text-sm"><p className="font-medium">{s.marketplace_orders?.order_number??'Order'} · supplier {money(s.supplier_minor)}</p><p>Commission {money(s.commission_minor??0)} · checkout fee {s.processing_fee_minor==null?'Not verified':money(s.processing_fee_minor)}</p><p className="text-muted-foreground">{s.mpesa_recovery_hold?'Recovery hold':s.marketplace_paystack_mpesa_funding?'Funding reviewed':'Awaiting balance credit evidence'} · {s.marketplace_paystack_mpesa_collections?'Collection confirmed':'Awaiting buyer collection confirmation'}</p></div>)}</div>}
  {!!status.withdrawals?.length&&<div className="space-y-2"><h3 className="font-semibold">Withdrawal history</h3>{status.withdrawals.map(w=><div key={w.id} className="rounded-lg border p-3 text-sm"><div className="flex justify-between"><strong>{money(w.gross_minor)} · {label(w.kind)}</strong><Badge variant={w.status==='PAID'?'success':'warning'}>{w.status}</Badge></div><p>Fee {money(w.fee_minor)} · recipient {money(w.net_minor)}</p><p className="break-all text-xs text-muted-foreground">{w.reference}</p>{w.note&&<p>{w.note}</p>}{w.returned_minor>0&&<p>Confirmed returned credit: {money(w.returned_minor)}</p>}<Button size="sm" variant="outline" disabled={!status.configured||!online||busy} onClick={()=>void run(async()=>{await call({action:'verify',withdrawalId:w.id});await load();})}>Verify status</Button></div>)}</div>}
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 </section>;
}
export function BuyerMpesaCollection({orderId}:{orderId:string}){
 const [status,setStatus]=useState<{enabled:boolean;canConfirm?:boolean;confirmed?:boolean}|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{let active=true;void call<{enabled:boolean;canConfirm?:boolean;confirmed?:boolean}>({action:'buyer-status',orderId}).then(v=>{if(active)setStatus(v);}).catch(()=>{});return()=>{active=false;};},[orderId]);
 if(!status?.enabled)return null;
 return <section className={panel}><h2 className="font-semibold">Confirm collection</h2>{status.confirmed?<p className="text-sm">Collection confirmed.</p>:status.canConfirm?<><p className="text-sm">Confirm only after you have collected the goods. This permits the supplier&apos;s eligible earnings to be released for withdrawal after funding review.</p><Button disabled={busy} onClick={()=>{setBusy(true);setError('');void call<{enabled:boolean;canConfirm?:boolean;confirmed?:boolean}>({action:'buyer-confirm',orderId,confirm:true}).then(setStatus).catch(e=>setError(errorText(e))).finally(()=>setBusy(false));}}>I have collected my order</Button></>:<p className="text-sm text-muted-foreground">Awaiting completion of collection.</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}</section>;
}
export function AdminMpesaWithdrawalQueue(){
 const [status,setStatus]=useState<Admin|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [evidence,setEvidence]=useState('');
 const [credit,setCredit]=useState('');
 const [selected,setSelected]=useState<{id:string;type:'destination'|'fund'|'return'}|null>(null);
 const [details,setDetails]=useState<{number:string;accountReference:string|null}|null>(null);
 const lock=useRef(false);
 const load=useCallback(async()=>setStatus(await call<Admin>({action:'admin-list'})),[]);
 useEffect(()=>{void load().catch(()=>{});},[load]);
 const run=async(fn:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(errorText(e));}finally{setBusy(false);lock.current=false;}};
 if(!status?.enabled)return null;
 const open=(id:string,type:'destination'|'fund'|'return')=>{setSelected({id,type});setEvidence('');setCredit('');setDetails(null);};
 return <section className={panel}><h2 className="font-display text-lg font-bold">M-PESA Paystack pilot review</h2><p className="text-sm text-muted-foreground">Synthetic evidence only. Reviewer must independently confirm recipient ownership and exact Paystack balance credit. Never record an assumed fee, payment or credit.</p>
 <Button variant="outline" disabled={busy} onClick={()=>void run(load)}>Refresh queue</Button>
 {status.destinations?.map(({destination:d})=><div key={d.id} className="rounded-lg border p-3 text-sm"><strong>{d.holder_name} · {label(d.kind)} · ending {d.last4}</strong><p>{d.review_state} / {d.provider_state}</p><Button variant="outline" size="sm" disabled={busy||!status.configured} onClick={()=>{open(d.id,'destination');void run(async()=>setDetails(await call<{number:string;accountReference:string|null}>({action:'admin-inspect',destinationId:d.id})));}}>Inspect and review</Button>{d.review_state==='APPROVED'&&<Button variant="outline" size="sm" disabled={busy||!status.configured} onClick={()=>void run(async()=>{await call({action:'admin-refresh',destinationId:d.id});await load();})}>Refresh recipient</Button>}</div>)}
 {status.sales?.map(s=><div key={s.order_id} className="rounded-lg border p-3 text-sm"><strong>Order {s.order_id.slice(0,8)} · {money(s.supplier_minor)} supplier share</strong><p className="break-all">{s.reference}</p><p>Expected collected net: {s.processing_fee_minor==null?'Unknown':money(s.gross_minor-s.processing_fee_minor)}</p><Button variant="outline" size="sm" disabled={busy||!status.configured||!!s.marketplace_paystack_mpesa_funding||s.mpesa_recovery_hold} onClick={()=>open(s.order_id,'fund')}>Record confirmed balance credit</Button></div>)}
 {status.withdrawals?.map(w=><div key={w.id} className="rounded-lg border p-3 text-sm"><strong>{money(w.gross_minor)} · {w.status}</strong><p className="break-all">{w.reference}</p><p>Quoted fee {money(w.fee_minor)} · actual fee {w.actual_fee_minor==null?'Unverified':money(w.actual_fee_minor)} · confirmed returned {money(w.returned_minor)}</p><Button variant="outline" size="sm" disabled={busy||!status.configured} onClick={()=>void run(async()=>{await call({action:'admin-verify',withdrawalId:w.id});await load();})}>Verify transfer</Button>{['FAILED','REVERSED'].includes(w.status)&&<Button variant="outline" size="sm" disabled={busy||!status.configured} onClick={()=>open(w.id,'return')}>Record confirmed return</Button>}</div>)}
 {selected&&<div className="space-y-3 rounded-lg border p-3">
  {selected.type==='destination'&&details&&<p className="text-sm">Synthetic number {details.number}{details.accountReference&&` · account reference ${details.accountReference}`}</p>}
  <Label htmlFor="mpesa-review-evidence">{selected.type==='destination'?'Verified ownership evidence':'Unique provider balance credit reference'}</Label><Input id="mpesa-review-evidence" value={evidence} onChange={e=>setEvidence(e.target.value)}/>
  {selected.type!=='destination'&&<><Label htmlFor="mpesa-review-credit">Confirmed credit (KES)</Label><Input id="mpesa-review-credit" value={credit} onChange={e=>setCredit(e.target.value)} inputMode="decimal"/></>}
  <div className="flex flex-wrap gap-2"><Button disabled={busy||evidence.trim().length<10||(selected.type==='destination'?!details:amountMinor(credit)<=0)} onClick={()=>void run(async()=>{
   if(selected.type==='destination')await call({action:'admin-review',destinationId:selected.id,approve:true,evidence});
   else if(selected.type==='fund')await call({action:'admin-fund',orderId:selected.id,creditedMinor:amountMinor(credit),evidence});
   else await call({action:'admin-return',withdrawalId:selected.id,creditMinor:amountMinor(credit),evidence});
   setSelected(null);setDetails(null);await load();
  })}>Confirm reviewed evidence</Button>{selected.type==='destination'&&<Button variant="outline" disabled={busy||evidence.trim().length<10} onClick={()=>void run(async()=>{await call({action:'admin-review',destinationId:selected.id,approve:false,evidence});setSelected(null);setDetails(null);await load();})}>Reject destination</Button>}<Button variant="outline" onClick={()=>{setSelected(null);setDetails(null);setEvidence('');}}>Cancel</Button></div>
 </div>}
 {error&&<p className="text-sm text-destructive" role="alert">{error}</p>}
 </section>;
}
