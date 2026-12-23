'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { CommissionPayouts } from '@/components/staff/commission-payouts';
import { CommissionRecovery } from '@/components/staff/commission-recovery';
import { CommissionStatement } from '@/components/staff/commission-statement';

type Summary = { pendingMinor:number; approvedMinor:number; heldMinor:number; reversedMinor:number; evidenceChangedMinor:number; payableMinor:number; paidMinor:number; reservedMinor:number; recoveryMinor:number; recoveredMinor:number; paidReviewMinor:number; total:number };
type Payment = { id:string; provider:string; reference:string|null; amountMinor:number; walletMinor?:number; orderTotalMinor?:number; verifiedAt:string|null };
type Evidence = { eventId:string; payments:Payment[] };
type Entry = { acquisition_type:string; subject_id:string; rule_id?:string; rule_version:number; threshold?:number; rate_bps?:number|null; fixed_minor?:number|null;
  rule_authorized?:boolean; amount_minor:number; captured_at:string; approved_at?:string; reversed_at?:string; earning_id?:string; status:string;
  payable_minor?:number; paid_minor?:number; reserved_minor?:number; recovery_minor?:number; recovered_minor?:number; paid_review_minor?:number;
  evidence?:Evidence[]; approved_evidence?:Evidence[]; reconciliations?:Record<string,string>; approval_reason?:string; reversal_reason?:string };
type Ledger = { summary:Summary; entries:Entry[] };
type Selection = { entry:Entry; mode:'authorize'|'approve'|'reverse' };
const names:Record<string,string> = {farmer:'Farmer',driver:'Driver',vet:'Veterinarian',supplier:'Supplier'};
const states:Record<string,string> = {pending_review:'Pending review',evidence_changed:'Evidence changed',approved:'Approved earnings',hold:'Held — evidence changed',reversed:'Reversed'};
const money = (minor:number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(minor/100);
const date = (value:string) => new Date(value).toLocaleDateString('en-KE',{timeZone:'Africa/Nairobi'});
const pageSize=25;

function EvidenceList({ evidence }: {evidence:Evidence[]}) {
  return <ul className="space-y-2">{evidence.map(event=><li key={event.eventId} className="space-y-1 rounded border p-2">
    <p className="break-all text-xs">Event: {event.eventId}</p>
    {event.payments.map(p=><div key={p.id} className="text-xs space-y-1">
      <p>{p.provider} · {money(p.amountMinor)}{p.verifiedAt ? ' · '+date(p.verifiedAt):''}</p>
      <p className="break-all">Payment reference: {p.reference || 'Internal wallet — reconcile funding'} </p>
      {Boolean(p.walletMinor) && <p>Wallet funding: {money(p.walletMinor || 0)} · Order total: {money(p.orderTotalMinor || 0)}</p>}
    </div>)}
  </li>)}</ul>;
}

export function CommissionLedger({ staffId, snapshotCount, onUnauthorized }: {staffId?:string; snapshotCount?:number; onUnauthorized:()=>Promise<void>}) {
  const admin=Boolean(staffId);
  const [ledger,setLedger]=useState<Ledger|null>(null);
  const [offset,setOffset]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [status,setStatus]=useState('');
  const [selection,setSelection]=useState<Selection|null>(null);
  const [reason,setReason]=useState('');
  const [refs,setRefs]=useState<Record<string,string>>({});
  const [attested,setAttested]=useState(false);
  const active=useRef(true);
  const serial=useRef(0);
  const writing=useRef(false);

  const refresh=useCallback(async ()=>{
    const sequence=++serial.current;
    setBusy(true); setError('');
    try {
      const res=staffId ? await supabase.rpc('staff_admin_commission_ledger',{p_staff_id:staffId,p_limit:pageSize,p_offset:offset}) :
        await supabase.rpc('get_my_staff_commission_ledger',{p_limit:pageSize,p_offset:offset});
      if (!active.current || sequence!==serial.current) return;
      if (res.error || !res.data?.summary || !Array.isArray(res.data.entries)) {
        setLedger(null); setSelection(null); setError('Could not load the earnings ledger.');
        if (res.error?.code==='42501') await onUnauthorized();
        return;
      }
      setLedger(res.data as Ledger);
    } catch { if(active.current && sequence===serial.current) {setLedger(null);setSelection(null);setError('Could not load the earnings ledger.');} }
    finally { if(active.current && sequence===serial.current) setBusy(false); }
  },[staffId,offset,onUnauthorized]);

  useEffect(()=>{
    active.current=true;
    setSelection(null);setReason('');setRefs({});setAttested(false);
    void refresh();
    return ()=>{active.current=false;++serial.current;};
  },[refresh,snapshotCount]);

  const open=(entry:Entry,mode:Selection['mode'])=>{
    setSelection({entry,mode});setReason('');setRefs({});setAttested(false);setError('');setStatus('');
  };
  const close=()=>{setSelection(null);setReason('');setRefs({});setAttested(false);};
  const valid=Boolean(selection && reason.trim().length>=3 && (selection.mode!=='approve' ||
    (attested && selection.entry.evidence?.length && selection.entry.evidence.every(e=>(refs[e.eventId] || '').trim().length>=3))));
  const submit=async()=>{
    if(!staffId || !selection || !valid || busy || writing.current)return;
    writing.current=true;setBusy(true);setError('');setStatus('');
    const sequence=++serial.current;
    const {entry,mode}=selection;
    try {
      const res=mode==='authorize'?await supabase.rpc('staff_admin_authorize_commission_rule',{p_rule_id:entry.rule_id,p_reason:reason.trim()}):
      mode==='approve'?await supabase.rpc('staff_admin_approve_commission_earning',{p_type:entry.acquisition_type,p_subject_id:entry.subject_id,p_reconciliations:refs,p_live_attested:attested,p_reason:reason.trim(),p_expected_evidence:entry.evidence}):
      await supabase.rpc('staff_admin_reverse_commission_earning',{p_earning_id:entry.earning_id,p_reason:reason.trim()});
      if(!active.current || sequence!==serial.current)return;
      if(res.error){
        if(res.error.code==='42501'){close();await onUnauthorized();return;}
        if(res.error.code==='40001'){close();await refresh();if(active.current)setError('Payment evidence changed since review. Reconcile the latest evidence before approving.');return;}
        setError('Action rejected. Check the exact rate version and reconcile current evidence before retrying.');return;
      }
      close();
      setStatus(mode==='authorize'?'Rate version authorized for commercial review.':mode==='approve'?'Earning approved. No payment has been made.':'Earning reversed. Original approval and amount retained.');
      await refresh();
    } catch {if(active.current && sequence===serial.current)setError('Could not complete this action. Refresh to check its status.');}
    finally{writing.current=false;if(active.current && sequence===serial.current)setBusy(false);}
  };
  return <section className="space-y-3 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Commission earnings ledger</h2><Button size="sm" variant="outline" disabled={busy} onClick={()=>{close();void refresh();}}>Refresh ledger</Button></div>
    <p className="text-sm text-muted-foreground">Approved earnings are separate from draft estimates. Paid amounts are recorded only after independent confirmation of an external payment.</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {status && <p role="status" className="text-sm">{status}</p>}
    {ledger && <>
      <div data-staff-metrics className="grid gap-3">
        {([['Available to allocate',ledger.summary.payableMinor],['Processing',ledger.summary.reservedMinor],['Pending review',ledger.summary.pendingMinor],['Approved earnings (gross)',ledger.summary.approvedMinor],['Held',ledger.summary.heldMinor],['Reversed',ledger.summary.reversedMinor],['Evidence changed',ledger.summary.evidenceChangedMinor],['Paid (historical)',ledger.summary.paidMinor],['Paid awaiting review',ledger.summary.paidReviewMinor],['Recovery outstanding',ledger.summary.recoveryMinor],['Recovered',ledger.summary.recoveredMinor || 0]] as [string,number][]).map(([label,m])=><div key={label} data-staff-metric={label==='Available to allocate'?'featured':'standard'} className="rounded-tile border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="break-words font-display text-lg font-bold tabular-nums">{money(m)}</p></div>)}
      </div>
      {!ledger.entries.length && <p className="text-sm text-muted-foreground">No captured commission reviews yet.</p>}
      {ledger.entries.map(entry=><article key={entry.acquisition_type+entry.subject_id} className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{names[entry.acquisition_type] || entry.acquisition_type} acquisition</p><p className="text-xs text-muted-foreground">{date(entry.captured_at)} · Rule v{entry.rule_version} · {states[entry.status] || entry.status}</p></div><p className="font-semibold tabular-nums">{money(entry.amount_minor)}</p></div>
        <p className="break-all text-xs text-muted-foreground">Acquisition: {entry.subject_id}</p>
        {entry.earning_id && <p className="text-xs text-muted-foreground">Available: {money(entry.payable_minor || 0)} · Processing: {money(entry.reserved_minor || 0)} · Paid: {money(entry.paid_minor || 0)}{Boolean(entry.recovered_minor) && ` · Recovered: ${money(entry.recovered_minor || 0)}`}{Boolean(entry.recovery_minor) && ` · Recovery required: ${money(entry.recovery_minor || 0)}`}{Boolean(entry.paid_review_minor) && ` · Paid awaiting review: ${money(entry.paid_review_minor || 0)}`}</p>}
        {admin && <>
          <p className="text-xs">{entry.rate_bps!=null ? (entry.rate_bps/100).toFixed(2)+'%' : money(entry.fixed_minor || 0)} · {entry.threshold} qualifying event(s) · {entry.rule_authorized?'Rate authorized':'Rate not authorized'}</p>
          <details className="text-sm"><summary className="cursor-pointer">Current payment evidence</summary><EvidenceList evidence={entry.evidence || []}/></details>
          {entry.approved_evidence && <details className="text-sm"><summary className="cursor-pointer">Original approved evidence and reconciliation</summary><EvidenceList evidence={entry.approved_evidence}/><ul className="space-y-1">{Object.entries(entry.reconciliations || {}).map(([id,ref])=><li key={id} className="break-all text-xs">{id}: {ref}</li>)}</ul><p className="break-words text-xs">Approval reason: {entry.approval_reason}</p></details>}
          {entry.reversal_reason && <p className="break-words text-xs">Reversal reason: {entry.reversal_reason}</p>}
          <div className="flex flex-wrap gap-2">
            {entry.status==='pending_review' && !entry.rule_authorized && <Button size="sm" variant="outline" disabled={busy} onClick={()=>open(entry,'authorize')}>Authorize exact rate</Button>}
            {entry.status==='pending_review' && entry.rule_authorized && <Button size="sm" disabled={busy} onClick={()=>open(entry,'approve')}>Review and approve earning</Button>}
            {(entry.status==='approved'||entry.status==='hold') && <Button size="sm" variant="outline" disabled={busy} onClick={()=>open(entry,'reverse')}>Reverse earning</Button>}
          </div>
          {selection?.entry.subject_id===entry.subject_id && selection.entry.acquisition_type===entry.acquisition_type && <div role="region" aria-label="Commission approval action" className="space-y-3 rounded border p-3">
            <p className="font-medium">{selection.mode==='authorize'?'Authorize this immutable rate version':selection.mode==='approve'?'Verify commercial evidence':'Confirm full reversal'}</p>
            {selection.mode==='approve' && <>
              <p className="text-xs text-muted-foreground">Reconcile each event using the provider or verified wallet funding record. Database payment status alone cannot establish live settlement or exclude fraud. Do not approve test, disputed, cancelled, refunded or fraudulent activity.</p>
              {(entry.evidence || []).map((event,i)=><div className="space-y-1" key={event.eventId}>
                <EvidenceList evidence={[event]}/>
                <Label htmlFor={'reconcile-'+i}>External reconciliation reference {i+1}</Label>
                <Input id={'reconcile-'+i} maxLength={250} value={refs[event.eventId] || ''} onChange={e=>setRefs(old=>({...old,[event.eventId]:e.target.value}))}/>
              </div>)}
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={attested} onChange={e=>setAttested(e.target.checked)}/>I independently verified genuine live payments, completed services, partner eligibility and no fraud or refund for all listed events.</label>
            </>}
            {selection.mode==='reverse' && <p className="text-sm">This permanently reverses the approved earning of {money(entry.amount_minor)}; it does not move money. Any confirmed payout is retained and flagged for recovery.</p>}
            <Label htmlFor="commission-action-reason">Audit reason</Label><Input id="commission-action-reason" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
            <div className="flex gap-2"><Button size="sm" disabled={!valid||busy} onClick={()=>void submit()}>{selection.mode==='authorize'?'Authorize rate':selection.mode==='approve'?'Approve earning':'Confirm reversal'}</Button><Button size="sm" variant="outline" disabled={busy} onClick={close}>Cancel</Button></div>
          </div>}
        </>}
      </article>)}
      <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-pageSize))}>Previous</Button><Button size="sm" variant="outline" disabled={busy||offset+pageSize>=ledger.summary.total} onClick={()=>setOffset(n=>n+pageSize)}>Next</Button></div>
      {staffId && <CommissionRecovery staffId={staffId} entries={ledger.entries} onChanged={refresh} onUnauthorized={onUnauthorized} />}
      <CommissionStatement key={staffId || 'own'} staffId={staffId} onUnauthorized={onUnauthorized} />
      <CommissionPayouts staffId={staffId} entries={ledger.entries} summary={ledger.summary} onChanged={refresh} onUnauthorized={onUnauthorized} />
    </>}
  </section>;
}
