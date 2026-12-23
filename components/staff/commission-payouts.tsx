'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { PayoutDestinationReveal } from '@/components/staff/payout-profiles';
import { amountInput, hasRecordedRequest, minorUnits, nairobiDate } from '@/lib/staff-payouts';

type Entry = { earning_id?:string; acquisition_type:string; subject_id:string; approved_at?:string; payable_minor?:number };
type Summary = { reservedMinor:number; recoveryMinor:number; paidReviewMinor:number };
type Attempt = { destination_last4?:string|null; destination_version?:number|null; destination_state?:'bound'|'legacy'; approval_status?:'awaiting_approval'|'authorized'|'legacy'; authorized_at?:string|null; authorization_reason?:string|null; recipient_name?:string|null; recipient_code?:string|null; can_authorize?:boolean; can_record_paid?:boolean; can_record_failed?:boolean; id:string; period:string; method:'bank'|'mpesa'; amount_minor:number; created_at:string; status:'processing'|'paid'|'failed';
  reference:string|null; paid_on:string|null; resolved_at:string|null; eligible_now:boolean; resolution_evidence:string|null; reservation_reason:string|null;
  allocations:{ earning_id:string; acquisition_type:string; amount_minor:number }[] };
type History = { entries:Attempt[]; total:number };
const money=(minor:number)=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(minor/100);
const today=()=>nairobiDate(new Date());
const shortDate=(value:string)=>new Date(value).toLocaleDateString('en-KE',{timeZone:'Africa/Nairobi'});
const pageSize=25;

export function CommissionPayouts({staffId,finance=false,entries,summary,onChanged,onUnauthorized}:{
  staffId?:string; finance?:boolean; entries:Entry[]; summary:Summary; onChanged:()=>Promise<void>; onUnauthorized:()=>Promise<void>;
}){
  const [history,setHistory]=useState<History|null>(null);
  const [profileOptions,setProfileOptions]=useState<{staffStatus:string|null;profiles:{method:'bank'|'mpesa';status:string;last4:string|null}[]}|null>(null);
  const [offset,setOffset]=useState(0);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [period,setPeriod]=useState(()=>today().slice(0,7));
  const [method,setMethod]=useState<'bank'|'mpesa'>('mpesa');
  const [amounts,setAmounts]=useState<Record<string,string>>({});
  const [reason,setReason]=useState('');
  const [resolution,setResolution]=useState<{id:string;status:'paid'|'failed'|'authorize'}|null>(null);
  const [reference,setReference]=useState('');
  const [paidOn,setPaidOn]=useState(today);
  const [evidence,setEvidence]=useState('');
  const [attested,setAttested]=useState(false);
  const active=useRef(true);
  const serial=useRef(0);
  const writing=useRef(false);
  const requestId=useRef<string|null>(null);

  const refresh=useCallback(async()=>{
    const seq=++serial.current;
    setLoading(true);
    try {
      const [res,profiles]=await Promise.all([staffId?supabase.rpc('staff_admin_commission_payouts',{p_staff_id:staffId,p_limit:pageSize,p_offset:offset}):
        finance?supabase.rpc('staff_finance_commission_payout_queue',{p_limit:pageSize,p_offset:offset}):
        supabase.rpc('get_my_staff_commission_payouts',{p_limit:pageSize,p_offset:offset}), staffId?supabase.rpc('staff_payout_profiles_for_review',{p_staff_id:staffId,p_limit:2,p_offset:0}):Promise.resolve(null)]);
      if(!active.current||seq!==serial.current)return;
      setProfileOptions(profiles&&!profiles.error&&profiles.data&&Array.isArray(profiles.data.profiles)?profiles.data:null);
      if(res.error||!Array.isArray(res.data?.entries)){
        setHistory(null);setError('Could not load payout history.');
        if(res.error?.code==='42501')await onUnauthorized();
      }else {
        const data=res.data as History;
        setHistory(data);
        // A lost reservation response is reconciled only by the exact request
        // appearing in server history. Never reuse a known attempt's ID.
        if(hasRecordedRequest(requestId.current,data.entries)){
          requestId.current=null;setAmounts({});setReason('');
        }
      }
    }catch{if(active.current&&seq===serial.current){setHistory(null);setError('Could not load payout history.');}}
    finally{if(active.current&&seq===serial.current)setLoading(false);}
  },[staffId,finance,offset,onUnauthorized]);

  useEffect(()=>{active.current=true;void refresh();return()=>{active.current=false;++serial.current;};},[refresh,entries]);
  const available=entries.filter(e=>e.earning_id&&Number(e.payable_minor)>0&&e.approved_at&&
    nairobiDate(new Date(e.approved_at)).slice(0,7)<=period);
  const chosen=available.filter(e=>e.earning_id&&Object.prototype.hasOwnProperty.call(amounts,e.earning_id));
  const values=chosen.map(e=>({id:e.earning_id!,minor:minorUnits(amounts[e.earning_id!]),available:e.payable_minor||0}));
  const allocationValid=values.length>0&&values.every(v=>v.minor!==null&&v.minor<=v.available);
  const total=values.reduce((sum,v)=>sum+(v.minor||0),0);
  const blocked=summary.reservedMinor>0||summary.recoveryMinor>0||summary.paidReviewMinor>0;
  const chosenProfile=profileOptions?.profiles.find(p=>p.method===method);
  const destinationReady=chosenProfile?.status==='approved'||profileOptions?.staffStatus==='deactivated';
  const canReserve=Boolean(staffId&&history&&destinationReady&&!blocked&&!busy&&!loading&&allocationValid&&reason.trim().length>=3&&period&&period<=today().slice(0,7));
  const resetResolution=()=>{setResolution(null);setReference('');setEvidence('');setAttested(false);setPaidOn(today());};
  const reload=async()=>{await onChanged();await refresh();};
  const actionError=(code?:string)=>{
    if(code==='23505')return 'That payment reference is already recorded. Reconcile the original payment; do not create another transfer.';
    if(code==='22023'||code==='40001')return 'Action rejected: verify the approved payout destination, eligible balance and current evidence. Refresh and reconcile before retrying.';
    return 'Could not confirm the action. Refresh the ledger and payout history before retrying. Do not send another payment.';
  };
  const reserve=async()=>{
    if(!canReserve||!staffId||writing.current)return;
    writing.current=true;setBusy(true);setError('');setMessage('');
    try{
      requestId.current??=crypto.randomUUID();
      const allocations=Object.fromEntries(values.map(v=>[v.id,v.minor]));
      const res=await supabase.rpc('staff_admin_reserve_commission_payout',{p_staff_id:staffId,p_period:period+'-01',p_method:method,
        p_allocations:allocations,p_request_id:requestId.current,p_reason:reason.trim()});
      if(!active.current)return;
      if(res.error){
        if(res.error.code==='42501'){await onUnauthorized();return;}
        setError(actionError(res.error.code));if(offset!==0)setOffset(0);await reload();return;
      }
      requestId.current=null;setAmounts({});setReason('');
      setMessage('Payout reserved. A separate verified Finance or Super Admin reviewer must authorize it before any external transfer. DairiQ did not send money.');
      if(offset!==0)setOffset(0);
      await reload();
    }catch{if(active.current){setError(actionError());if(offset!==0)setOffset(0);await reload();}}
    finally{writing.current=false;if(active.current)setBusy(false);}
  };
  const resolve=async()=>{
    if(!resolution||!attested||evidence.trim().length<3||busy||writing.current||
      (resolution.status==='paid'&&(reference.trim().length<3||!paidOn)))return;
    writing.current=true;setBusy(true);setError('');setMessage('');
    try{
      const res=resolution.status==='authorize'?await supabase.rpc('staff_finance_authorize_commission_payout',{p_attempt_id:resolution.id,p_reason:evidence.trim(),p_attested:attested}):await supabase.rpc('staff_admin_resolve_commission_payout',{
        p_attempt_id:resolution.id,p_status:resolution.status,p_reference:resolution.status==='paid'?reference.trim():null,
        p_paid_on:resolution.status==='paid'?paidOn:null,p_evidence:evidence.trim(),p_attested:attested});
      if(!active.current)return;
      if(res.error){
        if(res.error.code==='42501'){resetResolution();await onUnauthorized();return;}
        setError(actionError(res.error.code));await reload();return;
      }
      if(requestId.current===resolution.id){requestId.current=null;setAmounts({});setReason('');}
      setMessage(resolution.status==='authorize'?'Independent authorization recorded. No money has been sent by DairiQ. Refresh and independently verify eligibility immediately before any external transfer.':resolution.status==='paid'?'Confirmed external payment recorded.':'Verified failure recorded. Eligible allocations are released.');
      resetResolution();if(finance&&offset!==0)setOffset(0);await reload();
    }catch{if(active.current)setError(actionError());}
    finally{writing.current=false;if(active.current)setBusy(false);}
  };
  return <section className="space-y-4 rounded-lg border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{finance?'Finance payout review queue':'Monthly commission payouts'}</h3>
      <Button size="sm" variant="outline" disabled={busy||loading} onClick={()=>{setError('');void reload();}}>Refresh payouts</Button>
    </div>
    <p className="text-sm text-muted-foreground">Payments are grouped by recipient and Nairobi calendar month. New reservations require independent approval before any transfer. Only confirmed external M-Pesa or bank payments are marked paid.</p>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    {summary.recoveryMinor>0&&<p role="alert" className="rounded border p-2 text-sm">Recovery outstanding: {money(summary.recoveryMinor)}. Original payments are retained. Further payouts are blocked until verified recovery receipts settle the outstanding amount; no automatic deduction or transfer is made.</p>}
    {summary.paidReviewMinor>0&&<p className="rounded border p-2 text-sm">Previously paid earnings of {money(summary.paidReviewMinor)} need evidence review. Further reservations are blocked.</p>}
    {staffId&&<>
      <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
        <h4 className="text-sm font-medium">Reserve a manual payout</h4>
        <p className="text-xs text-muted-foreground">Select available earnings on this ledger page. A reservation prevents duplicate allocation; it does not initiate a transfer. Another verified reviewer must authorize it. Older eligible earnings can be carried into a later month.</p>
        {summary.reservedMinor>0&&<p className="text-sm">Resolve the existing processing payment before reserving another one.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <div><Label htmlFor="commission-period">Payout month</Label><Input id="commission-period" type="month" value={period} max={today().slice(0,7)} disabled={busy} onChange={e=>{setPeriod(e.target.value);setAmounts({});}}/></div>
          <div><Label htmlFor="commission-method">External payment method</Label>
            <select id="commission-method" value={method} disabled={busy} onChange={e=>setMethod(e.target.value==='bank'?'bank':'mpesa')} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
              <option value="mpesa">M-Pesa</option><option value="bank">Bank transfer</option>
            </select></div>
        </div>
        {chosenProfile?.status==='approved'?<p className="text-xs text-muted-foreground">Approved destination ending {chosenProfile.last4}. The exact version is frozen when reserved.</p>:profileOptions?.staffStatus==='deactivated'?<p className="text-xs text-muted-foreground">Former staff: independently verify manual destination evidence before transfer.</p>:<p className="text-xs text-destructive">An approved {method==='bank'?'bank':'M-Pesa'} destination is required. Review the staff profile, then refresh payouts.</p>}
        {!available.length&&<p className="text-sm text-muted-foreground">No available earnings on this ledger page for that month.</p>}
        {available.map(e=>{
          const id=e.earning_id!;
          const selected=Object.prototype.hasOwnProperty.call(amounts,id);
          return <div key={id} className="space-y-2 rounded border bg-background p-2">
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" disabled={busy||blocked} checked={selected}
              onChange={ev=>{const checked=ev.target.checked;setAmounts(old=>{const next={...old};if(checked)next[id]=amountInput(e.payable_minor||0);else delete next[id];return next;});}} />
              <span><span className="capitalize">{e.acquisition_type}</span> · {money(e.payable_minor||0)} available<br/><span className="break-all text-xs text-muted-foreground">{e.subject_id}</span></span>
            </label>
            {selected&&<div><Label htmlFor={'allocation-'+id}>Allocate (KSh)</Label><Input id={'allocation-'+id} inputMode="decimal" disabled={busy||blocked} value={amounts[id]} onChange={ev=>setAmounts(old=>({...old,[id]:ev.target.value}))}/></div>}
          </div>;
        })}
        <Label htmlFor="commission-payout-reason">Audit reason</Label><Input id="commission-payout-reason" maxLength={500} disabled={busy||blocked} value={reason} onChange={e=>setReason(e.target.value)}/>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">Total selected: {money(total)}</p><Button size="sm" disabled={!canReserve} onClick={()=>void reserve()}>Reserve payout</Button></div>
      </div>
    </>}
    <h4 className="text-sm font-medium">{finance?'Unresolved payouts for other staff':'Payment history'}</h4>
    {loading&&!history&&<p role="status" className="text-sm">Loading payouts…</p>}
    {history?.entries.length===0&&<p className="text-sm text-muted-foreground">{finance?'No unresolved payouts to review.':'No commission payments recorded yet.'}</p>}
    {history?.entries.map(a=><article key={a.id} className="space-y-2 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-3">
        <div>{finance&&<p className="font-medium break-words">{a.recipient_name} · {a.recipient_code}</p>}<p className="font-medium">{a.method==='mpesa'?'M-Pesa':'Bank transfer'} · {a.period.slice(0,7)}</p><p className="text-xs text-muted-foreground">{a.status==='processing'?(a.approval_status==='awaiting_approval'?'Awaiting independent approval':a.approval_status==='authorized'?'Authorized — external outcome unconfirmed':'Processing — external outcome unconfirmed'):a.status==='paid'?'Paid — externally confirmed':'Failed — verified no payment'} · {shortDate(a.created_at)}</p></div>
        <p className="font-semibold tabular-nums whitespace-nowrap">{money(a.amount_minor)}</p>
      </div>
      {a.destination_last4&&<p className="text-xs">Frozen destination ending {a.destination_last4} · v{a.destination_version}</p>}
      {a.reference&&<p className="text-xs break-all">Payment reference: {a.reference} · Paid on {a.paid_on}</p>}
      <details className="text-xs"><summary className="cursor-pointer">Allocated earnings</summary>
        <ul className="space-y-1">{a.allocations.map(x=><li key={x.earning_id} className="break-all">{x.acquisition_type} · {money(x.amount_minor)} · {x.earning_id}</li>)}</ul>
      </details>
      {a.reservation_reason&&<p className="text-xs break-words">Reservation: {a.reservation_reason}</p>}
      {a.authorized_at&&<p className="text-xs">Authorized {shortDate(a.authorized_at)}{a.authorization_reason?' · '+a.authorization_reason:''}</p>}
      {a.resolution_evidence&&<p className="text-xs break-words">Reconciliation: {a.resolution_evidence}</p>}
      {(staffId||finance)&&a.status==='processing'&&<>
        <PayoutDestinationReveal key={a.id} attemptId={a.id}/>
        <p className="text-xs">{a.approval_status==='legacy'?'Legacy reservation: do not initiate a new transfer. Reconcile only a verified previously initiated transfer, or confirm no payment.':a.approval_status==='awaiting_approval'?'Do not send money until an independent reviewer authorizes this reservation.':a.eligible_now?'Authorized and eligibility current at last refresh. Independently verify amount, recipient, and evidence immediately before paying externally.':'Evidence changed or review required. Do not send money. If a transfer was already sent, reconcile its actual outcome.'} Unknown or pending external status must remain processing.</p>
        <div className="flex flex-wrap gap-2">
          {a.can_authorize&&<Button size="sm" disabled={busy||loading} onClick={()=>{resetResolution();setResolution({id:a.id,status:'authorize'});}}>Authorize payout</Button>}
          {a.can_record_paid&&<Button size="sm" variant="outline" disabled={busy||loading} onClick={()=>{resetResolution();setResolution({id:a.id,status:'paid'});}}>Record confirmed payment</Button>}
          {a.can_record_failed&&<Button size="sm" variant="outline" disabled={busy||loading} onClick={()=>{resetResolution();setResolution({id:a.id,status:'failed'});}}>Record verified failure</Button>}
        </div>
        {resolution?.id===a.id&&<div className="space-y-2 rounded border p-3">
          <p className="font-medium text-sm">{resolution.status==='authorize'?'Independently authorize '+money(a.amount_minor):resolution.status==='paid'?'Confirm external payment of '+money(a.amount_minor):'Confirm no money was paid'}</p>
          {resolution.status==='paid'&&<>
            <Label htmlFor="commission-payment-reference">External payment reference</Label><Input id="commission-payment-reference" maxLength={150} value={reference} onChange={e=>setReference(e.target.value)}/>
            <Label htmlFor="commission-paid-date">Actual payment date (Nairobi)</Label><Input id="commission-paid-date" type="date" value={paidOn} max={today()} onChange={e=>setPaidOn(e.target.value)}/>
          </>}
          <Label htmlFor="commission-resolution-evidence">{resolution.status==='authorize'?'Approval review / audit note':'Reconciliation evidence / audit note'}</Label><Input id="commission-resolution-evidence" maxLength={500} value={evidence} onChange={e=>setEvidence(e.target.value)}/>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={attested} onChange={e=>setAttested(e.target.checked)}/>
            {resolution.status==='authorize'?'I independently checked the frozen destination, recipient, allocation, amount, and current eligibility. This authorizes a manual transfer but does not send money.':resolution.status==='paid'?'I independently verified the full amount was successfully paid to the frozen destination and intended recipient using this reference.':'I independently verified the external payment failed or was never sent, and no money was paid. A timeout alone is not proof.'}</label>
          <div className="flex gap-2"><Button size="sm" disabled={busy||!attested||evidence.trim().length<3||(resolution.status==='paid'&&(reference.trim().length<3||!paidOn))} onClick={()=>void resolve()}>{resolution.status==='authorize'?'Confirm authorization':'Confirm record'}</Button><Button size="sm" variant="outline" disabled={busy} onClick={resetResolution}>Cancel</Button></div>
        </div>}
      </>}
    </article>)}
    {history&&<div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={busy||loading||offset===0} onClick={()=>{resetResolution();setOffset(n=>Math.max(0,n-pageSize));}}>Previous</Button>
      <Button size="sm" variant="outline" disabled={busy||loading||offset+pageSize>=history.total} onClick={()=>{resetResolution();setOffset(n=>n+pageSize);}}>Next</Button>
    </div>}
  </section>;
}

const noEntries:Entry[]=[];
const emptySummary:Summary={reservedMinor:0,recoveryMinor:0,paidReviewMinor:0};
const noChange=async()=>{};
export function FinancePayoutQueue({onUnauthorized}:{onUnauthorized:()=>Promise<void>}){
  return <CommissionPayouts finance entries={noEntries} summary={emptySummary} onChanged={noChange} onUnauthorized={onUnauthorized}/>;
}
