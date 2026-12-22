'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import { amountInput, minorUnits, nairobiDate } from '@/lib/staff-payouts';
type Entry={earning_id?:string; acquisition_type:string; subject_id:string; recovery_minor?:number};
const money=(n:number)=>new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES'}).format(n/100);
export function CommissionRecovery({staffId,entries,onChanged,onUnauthorized}:{staffId:string;entries:Entry[];onChanged:()=>Promise<void>;onUnauthorized:()=>Promise<void>}){
 const [amounts,setAmounts]=useState<Record<string,string>>({});
 const [method,setMethod]=useState('mpesa');
 const [reference,setReference]=useState('');
 const [receivedOn,setReceivedOn]=useState(()=>nairobiDate(new Date()));
 const [evidence,setEvidence]=useState('');
 const [attested,setAttested]=useState(false);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const active=useRef(true);
 const writing=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 const available=entries.filter(e=>e.earning_id&&(e.recovery_minor||0)>0);
 const values=available.filter(e=>Object.prototype.hasOwnProperty.call(amounts,e.earning_id!)).map(e=>({id:e.earning_id!,minor:minorUnits(amounts[e.earning_id!]),available:e.recovery_minor||0}));
 const total=values.reduce((s,x)=>s+(x.minor||0),0);
 const valid=values.length>0&&values.every(x=>x.minor!==null&&x.minor<=x.available)&&reference.trim().length>=3&&evidence.trim().length>=3
    &&Boolean(receivedOn)&&receivedOn<=nairobiDate(new Date())&&attested;
 const submit=async()=>{
  if(!valid||writing.current)return;
  writing.current=true;setBusy(true);setError('');setMessage('');
  try{
   const res=await supabase.rpc('staff_admin_record_commission_recovery',{p_staff_id:staffId,p_method:method,p_reference:reference.trim(),p_received_on:receivedOn,
    p_allocations:Object.fromEntries(values.map(x=>[x.id,x.minor])),p_evidence:evidence.trim(),p_attested:attested});
   if(!active.current)return;
   if(res.error){
    if(res.error.code==='42501'){await onUnauthorized();return;}
    setError(res.error.code==='23505'?'Reference already recorded. Check the statement and original receipt before retrying.':'Recovery rejected. Check the confirmed receipt date, reversed earnings and outstanding balances.');
    await onChanged();return;
   }
   setAmounts({});setReference('');setEvidence('');setAttested(false);
   setMessage('Confirmed recovery recorded. Original payment history retained. Generate the monthly statement to see the receipt.');
   await onChanged();
  }catch{if(active.current){setError('Receipt outcome could not be confirmed. Refresh and check the statement using the same reference; do not invent a new reference.');await onChanged();}}
  finally{writing.current=false;if(active.current)setBusy(false);}
 };
 return <section className="space-y-3 rounded-lg border p-3">
  <h3 className="font-semibold">Record commission repayment</h3>
  <p className="text-sm text-muted-foreground">Record only money actually received back for reversed earnings. This does not deduct wages, initiate a transfer or write off a balance. Select outstanding reversed earnings on this ledger page.</p>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {message&&<p role="status" className="text-sm">{message}</p>}
  {!available.length?<p className="text-sm text-muted-foreground">No outstanding recovery on this ledger page.</p>:<>
   {available.map(e=>{const id=e.earning_id!;const picked=Object.prototype.hasOwnProperty.call(amounts,id);
    return <div key={id} className="space-y-2 rounded border p-2"><label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={picked}
      onChange={ev=>{const checked=ev.target.checked;setAmounts(old=>{const next={...old};if(checked)next[id]=amountInput(e.recovery_minor||0);else delete next[id];return next;});}}/>
     <span><span className="capitalize">{e.acquisition_type}</span> · {money(e.recovery_minor||0)} outstanding <span className="block break-all text-xs text-muted-foreground">{e.subject_id}</span></span></label>
     {picked&&<><Label htmlFor={'recovery-'+id}>Amount received (KSh)</Label><Input id={'recovery-'+id} inputMode="decimal" disabled={busy} value={amounts[id]} onChange={ev=>setAmounts(old=>({...old,[id]:ev.target.value}))}/></>}
    </div>;
   })}
   <div className="grid gap-2 sm:grid-cols-2"><div><Label htmlFor="staff-recovery-method">Receipt method</Label><select id="staff-recovery-method" value={method} disabled={busy} onChange={e=>setMethod(e.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm"><option value="mpesa">M-Pesa</option><option value="bank">Bank transfer</option></select></div>
   <div><Label htmlFor="staff-recovery-date">Actual receipt date (Nairobi)</Label><Input id="staff-recovery-date" type="date" value={receivedOn} max={nairobiDate(new Date())} disabled={busy} onChange={e=>setReceivedOn(e.target.value)}/></div></div>
   <Label htmlFor="staff-recovery-reference">Unique incoming payment reference</Label><Input id="staff-recovery-reference" maxLength={150} disabled={busy} value={reference} onChange={e=>setReference(e.target.value)}/>
   <Label htmlFor="staff-recovery-evidence">Reconciliation evidence / audit note</Label><Input id="staff-recovery-evidence" maxLength={500} disabled={busy} value={evidence} onChange={e=>setEvidence(e.target.value)}/>
   <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={busy} checked={attested} onChange={e=>setAttested(e.target.checked)}/>I independently verified the selected amount was actually received from this staff member and is allocated to the correct reversed earnings.</label>
   <div className="flex flex-wrap justify-between items-center gap-2"><p className="font-medium">Total received: {money(total)}</p><Button size="sm" disabled={busy||!valid} onClick={()=>void submit()}>{busy?'Recording…':'Record confirmed receipt'}</Button></div>
  </>}
 </section>;
}
