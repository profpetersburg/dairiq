'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, RefreshCw, ShieldAlert, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';

type RequestRow = { id:string; veterinarian_user_id:string; payout_account_id:string; gross_amount:number; processing_fee:number; amount:number; currency:string; status:string; requested_at:string; provider_reference:string|null; transfer_code:string|null; failure_reason:string|null };
type Account = { id:string; account_holder_name:string; destination_label:string; destination_masked:string; method?:string };
type Profile = { user_id:string; full_name:string };
type LedgerSummaryRow = { gross_amount:number; platform_commission:number; net_amount:number; currency:string; status:string };
type StpAudit = { id:string; payout_request_id:string; veterinarian_user_id:string; event_type:string; decision:string; reason:string|null; details:Record<string,unknown>; created_at:string };
const money=(n:number,c:string)=>new Intl.NumberFormat(undefined,{style:'currency',currency:c}).format(n);

export default function VetPayoutRequestsAdminPage(){
 const {user}=useAuth(); const [allowed,setAllowed]=useState(false); const [checking,setChecking]=useState(true); const [loading,setLoading]=useState(false);
 const [rows,setRows]=useState<RequestRow[]>([]); const [accounts,setAccounts]=useState<Record<string,Account>>({}); const [names,setNames]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState<string|null>(null); const [otpRequest,setOtpRequest]=useState<string|null>(null); const [otp,setOtp]=useState('');
 const [commissionSummary,setCommissionSummary]=useState({gross:0,commission:0,vetOutstanding:0,vetPaid:0});
 const [stpSettings,setStpSettings]=useState({enabled:false,maxSingle:20000,dailyLimit:100000,maxDailyCount:10,minDestinationAgeHours:24});
 const [savingStp,setSavingStp]=useState(false);
 const [stpAudit,setStpAudit]=useState<StpAudit[]>([]);
 const load=useCallback(async()=>{
  if(!user)return; setLoading(true);
  try{
   const {data:isAdmin,error:roleError}=await supabase.rpc('is_platform_super_admin'); if(roleError)throw roleError; setAllowed(Boolean(isAdmin)); if(!isAdmin)return;
   const [requestResult,ledgerResult,settingsResult]=await Promise.all([
    supabase.from('vet_payout_requests').select('id,veterinarian_user_id,payout_account_id,gross_amount,processing_fee,amount,currency,status,requested_at,provider_reference,transfer_code,failure_reason').order('requested_at',{ascending:false}).limit(300),
    supabase.from('vet_payout_ledger').select('gross_amount,platform_commission,net_amount,currency,status').in('status',['AVAILABLE','REQUESTED','PAID','ON_HOLD']).limit(5000),
    supabase.from('vet_platform_settings').select('payout_stp_enabled,payout_stp_max_single,payout_stp_daily_limit,payout_stp_max_daily_count,payout_stp_min_destination_age_hours').eq('id',1).single(),
   ]);
   if(requestResult.error)throw requestResult.error;if(ledgerResult.error)throw ledgerResult.error;if(settingsResult.error)throw settingsResult.error;
   setStpSettings({enabled:Boolean(settingsResult.data.payout_stp_enabled),maxSingle:Number(settingsResult.data.payout_stp_max_single),dailyLimit:Number(settingsResult.data.payout_stp_daily_limit),maxDailyCount:Number(settingsResult.data.payout_stp_max_daily_count),minDestinationAgeHours:Number(settingsResult.data.payout_stp_min_destination_age_hours)});
   const {data:auditData,error:auditError}=await supabase.functions.invoke('vet-payouts',{body:{action:'list_stp_audit'}});
   if(auditError)throw auditError;if(!auditData?.success)throw new Error(auditData?.error||'Could not load STP audit events');
   setStpAudit((auditData.events??[]) as StpAudit[]);
   const list=(requestResult.data??[]) as RequestRow[]; setRows(list);
   const paidLedger=(ledgerResult.data??[]) as LedgerSummaryRow[];
   setCommissionSummary({
    gross:paidLedger.reduce((s,x)=>s+Number(x.gross_amount),0),
    commission:paidLedger.reduce((s,x)=>s+Number(x.platform_commission),0),
    vetOutstanding:paidLedger.filter(x=>['AVAILABLE','REQUESTED','ON_HOLD'].includes(x.status)).reduce((s,x)=>s+Number(x.net_amount),0),
    vetPaid:paidLedger.filter(x=>x.status==='PAID').reduce((s,x)=>s+Number(x.net_amount),0),
   });
   const ids=Array.from(new Set(list.map(x=>x.payout_account_id))), vets=Array.from(new Set(list.map(x=>x.veterinarian_user_id)));
   const [a,v]=await Promise.all([ids.length?supabase.from('vet_payout_accounts').select('id,account_holder_name,destination_label,destination_masked,method').in('id',ids):Promise.resolve({data:[],error:null}),vets.length?supabase.from('veterinarian_profiles').select('user_id,full_name').in('user_id',vets):Promise.resolve({data:[],error:null})]);
   if(a.error)throw a.error;if(v.error)throw v.error;
   setAccounts(Object.fromEntries(((a.data??[]) as Account[]).map(x=>[x.id,x])));setNames(Object.fromEntries(((v.data??[]) as Profile[]).map(x=>[x.user_id,x.full_name])));
  }catch(e){toast.error(e instanceof Error?e.message:'Could not load payout requests');}finally{setLoading(false);setChecking(false);}
 },[user]);
 useEffect(()=>{void load();},[load]);
 const saveStpSettings=async()=>{
  setSavingStp(true);
  try{
   const {data,error}=await supabase.functions.invoke('vet-payouts',{body:{
    action:'update_stp_settings',enabled:stpSettings.enabled,maxSingle:stpSettings.maxSingle,dailyLimit:stpSettings.dailyLimit,
    maxDailyCount:stpSettings.maxDailyCount,minDestinationAgeHours:stpSettings.minDestinationAgeHours,
   }});
   if(error)throw error;if(!data?.success)throw new Error(data?.error||'Could not save STP settings');
   toast.success('Automatic payout controls saved');await load();
  }catch(e){toast.error(e instanceof Error?e.message:'Could not save STP settings');}
  finally{setSavingStp(false);}
 };
 const process=async(id:string)=>{
  setBusy(id);try{const {data,error}=await supabase.functions.invoke('vet-payouts',{body:{action:'process_request',requestId:id}});if(error)throw error;if(!data?.success)throw new Error(data?.error||'Could not initiate transfer');if(data.otpRequired){setOtpRequest(id);toast.info('Paystack requires a transfer approval OTP.');}else toast.success('Paystack transfer initiated. Final payment status will be confirmed by webhook.');await load();}catch(e){toast.error(e instanceof Error?e.message:'Transfer initiation failed');}finally{setBusy(null);}
 };
 const verify=async(id:string)=>{
  setBusy(id);
  try{
   const {data,error}=await supabase.functions.invoke('vet-payouts',{body:{action:'verify_request',requestId:id}});
   if(error)throw error;
   if(!data?.success)throw new Error(data?.error||'Could not verify transfer');
   if(data.otpRequired)setOtpRequest(id);
   toast.success('Paystack transfer status: '+String(data.status||data.finalStatus));
   await load();
  }catch(e){toast.error(e instanceof Error?e.message:'Could not verify payout transfer');}
  finally{setBusy(null);}
 };
 const finalize=async()=>{
  if(!otpRequest)return;setBusy(otpRequest);
  try{const {data,error}=await supabase.functions.invoke('vet-payouts',{body:{action:'finalize_otp',requestId:otpRequest,otp}});if(error)throw error;if(!data?.success)throw new Error(data?.error||'Could not approve transfer');toast.success('Transfer approval submitted. Waiting for Paystack confirmation.');setOtpRequest(null);setOtp('');await load();}catch(e){toast.error(e instanceof Error?e.message:'Could not approve transfer');}finally{setBusy(null);}
 };
 if(checking)return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin"/></div>;
 if(!allowed)return <div className="mx-auto flex max-w-xl flex-col items-center py-20 text-center"><ShieldAlert className="mb-4 h-10 w-10 text-destructive"/><h1 className="text-xl font-semibold">Platform administrator access required</h1></div>;
 return <div className="mx-auto max-w-[90rem] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
  <div className="space-y-2"><Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/app/vet/admin/billing"><ArrowLeft className="mr-2 h-4 w-4"/>Veterinary billing</Link></Button>
   <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-2xl font-bold">Veterinarian payout requests</h1><p className="text-sm text-muted-foreground">Review and initiate Paystack M-Pesa or Kenyan bank disbursements from DairiQ&apos;s Paystack balance.</p></div><Button variant="outline" onClick={()=>void load()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4"/>Refresh</Button></div>
  </div>
  <Card className="border-amber-500/30 bg-amber-50/60"><CardContent className="p-4 text-sm text-amber-950"><strong>Before processing:</strong> confirm DairiQ&apos;s Paystack business transfer access and available balance. Transfer initiation sends real money. Paystack may require an OTP from the business owner; final PAID status is set only from a verified Paystack transfer webhook.</CardContent></Card>
  <Card><CardContent className="space-y-4 p-4">
   <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Straight-through payout processing</h2><p className="text-sm text-muted-foreground">Eligible repeat payouts can be submitted automatically after the destination&apos;s first manually reviewed successful payout.</p></div><Badge variant={stpSettings.enabled?'default':'secondary'}>{stpSettings.enabled?'Enabled':'Disabled'}</Badge></div>
   <label className="flex items-center gap-3 text-sm font-medium"><input type="checkbox" checked={stpSettings.enabled} onChange={e=>setStpSettings(s=>({...s,enabled:e.target.checked}))}/>Enable automatic payouts for eligible veterinarians</label>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <div className="space-y-1"><Label htmlFor="stp-max-single">Maximum single payout (KES)</Label><Input id="stp-max-single" type="number" min="10" value={stpSettings.maxSingle} onChange={e=>setStpSettings(s=>({...s,maxSingle:Number(e.target.value)}))}/></div>
    <div className="space-y-1"><Label htmlFor="stp-daily-limit">Daily vet limit (KES)</Label><Input id="stp-daily-limit" type="number" min="10" value={stpSettings.dailyLimit} onChange={e=>setStpSettings(s=>({...s,dailyLimit:Number(e.target.value)}))}/></div>
    <div className="space-y-1"><Label htmlFor="stp-count">Maximum payouts per vet / day</Label><Input id="stp-count" type="number" min="1" value={stpSettings.maxDailyCount} onChange={e=>setStpSettings(s=>({...s,maxDailyCount:Number(e.target.value)}))}/></div>
    <div className="space-y-1"><Label htmlFor="stp-age">Destination verification age (hours)</Label><Input id="stp-age" type="number" min="0" max="720" value={stpSettings.minDestinationAgeHours} onChange={e=>setStpSettings(s=>({...s,minDestinationAgeHours:Number(e.target.value)}))}/></div>
   </div>
   <p className="text-xs text-muted-foreground">New or changed payout destinations remain manual-review only until a successful reviewed Paystack payout verifies them. Failed, pending or ambiguous transfers are never automatically resubmitted.</p>
   <Button onClick={()=>void saveStpSettings()} disabled={savingStp||stpSettings.maxSingle<10||stpSettings.dailyLimit<stpSettings.maxSingle||stpSettings.maxDailyCount<1||stpSettings.minDestinationAgeHours<0||stpSettings.minDestinationAgeHours>720}>{savingStp?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:null}Save STP settings</Button>
  </CardContent></Card>
  <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
   <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Paid consultation gross</p><p className="mt-1 text-xl font-bold">{money(commissionSummary.gross,'KES')}</p></CardContent></Card>
   <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">DairiQ commission retained</p><p className="mt-1 text-xl font-bold text-leaf-700">{money(commissionSummary.commission,'KES')}</p></CardContent></Card>
   <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Vet net outstanding</p><p className="mt-1 text-xl font-bold">{money(commissionSummary.vetOutstanding,'KES')}</p></CardContent></Card>
   <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">Vet net paid out</p><p className="mt-1 text-xl font-bold">{money(commissionSummary.vetPaid,'KES')}</p></CardContent></Card>
  </div>
  <p className="text-xs text-muted-foreground">Commission is calculated from the rate captured on each invoice and is retained by DairiQ when the vet receives the net payout. Unpaid invoices are excluded. <Link className="underline" href="/app/vet/admin/billing">Configure the commission rate</Link>.</p>
  {otpRequest&&<Card><CardContent className="space-y-3 p-4"><div><p className="font-semibold">Paystack transfer approval</p><p className="text-sm text-muted-foreground">Enter the OTP sent to the Paystack business owner&apos;s registered contact.</p></div><div className="flex gap-2"><div className="flex-1"><Label htmlFor="vet-transfer-otp">OTP</Label><Input id="vet-transfer-otp" value={otp} onChange={e=>setOtp(e.target.value)} inputMode="numeric" maxLength={8}/></div><Button className="self-end" onClick={()=>void finalize()} disabled={busy===otpRequest||!otp.trim()}>{busy===otpRequest?<Loader2 className="h-4 w-4 animate-spin"/>:'Approve transfer'}</Button></div></CardContent></Card>}
  <Card><CardContent className="space-y-3 p-4">
   <div><h2 className="font-semibold">STP decisions & exceptions</h2><p className="text-sm text-muted-foreground">Recent automated eligibility decisions and Paystack transfer outcomes. Held requests remain in the manual queue.</p></div>
   {stpAudit.length===0?<p className="py-4 text-center text-sm text-muted-foreground">No STP events recorded yet.</p>:stpAudit.map(event=><div key={event.id} className="flex flex-wrap items-start justify-between gap-3 border-b pb-3 last:border-0"><div className="min-w-0 flex-1"><p className="text-sm font-medium">{event.event_type.replaceAll('_',' ')} · {event.decision.replaceAll('_',' ')}</p><p className="text-xs text-muted-foreground">Vet {names[event.veterinarian_user_id]||event.veterinarian_user_id.slice(0,8)} · Request {event.payout_request_id.slice(0,8)} · {new Date(event.created_at).toLocaleString()}</p>{event.reason&&<p className="mt-1 text-sm text-muted-foreground">{event.reason}</p>}<p className="mt-1 break-all text-xs text-muted-foreground">{event.details?.reference ? "Paystack ref: " + String(event.details.reference) : ""}</p></div><Badge variant={event.decision==='AUTO'||event.decision==='SUCCESS'?'default':event.decision==='FAILURE'?'destructive':'secondary'}>{event.decision.replaceAll('_',' ')}</Badge></div>)}
  </CardContent></Card>
  {rows.length===0?<Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No payout requests have been submitted.</CardContent></Card>:<div className="space-y-3">{rows.map(r=>{const a=accounts[r.payout_account_id];return <Card key={r.id} className="rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)]"><CardContent className="flex flex-wrap items-start justify-between gap-4 p-4"><div className="min-w-0 flex-1 space-y-1"><p className="font-semibold">{names[r.veterinarian_user_id]||'Veterinarian'} · Vet receives {money(Number(r.amount),r.currency)}</p><p className="text-sm text-muted-foreground">Gross {money(Number(r.gross_amount),r.currency)} · Paystack fee {money(Number(r.processing_fee),r.currency)} · {a?.account_holder_name||'Account holder'} · {a?.method==='BANK'?'Bank transfer':'M-PESA'} · {a?.destination_label||'M-PESA'} · {a?.destination_masked||'—'}</p><p className="text-xs text-muted-foreground">Requested {new Date(r.requested_at).toLocaleString()}{r.provider_reference?' · '+r.provider_reference:''}</p>{r.failure_reason&&<p className="text-xs text-destructive">{r.failure_reason}</p>}</div><div className="flex items-center gap-2"><Badge variant={r.status==='PAID'?'default':r.status==='FAILED'?'destructive':'secondary'}>{r.status}</Badge>{r.status==='REQUESTED'&&<Button size="sm" onClick={()=>void process(r.id)} disabled={busy===r.id}>{busy===r.id?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<Send className="mr-2 h-4 w-4"/>}Process payout</Button>}{r.status==='PROCESSING'&&<Button size="sm" variant="outline" onClick={()=>void verify(r.id)} disabled={busy===r.id}>{busy===r.id?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<RefreshCw className="mr-2 h-4 w-4"/>}Check status</Button>}</div></CardContent></Card>})}</div>}
 </div>;
}