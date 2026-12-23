'use client';

import { useEffect, useState, useRef, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Method='bank'|'mpesa';
type Profile={id:string;method:Method;version:number;last4:string|null;status:'pending'|'approved'|'rejected'|'disabled';submittedAt:string;reviewedAt?:string|null;reviewReason?:string|null;staffId?:string;staffName?:string;staffCode?:string;canReview?:boolean};
type Details={beneficiary:string;bank:string|null;account:string;legacy?:false}|{legacy:true};
const methods:Method[]=['mpesa','bank'];
const label=(method:Method)=>method==='mpesa'?'M-Pesa wallet':'Kenyan bank account';
const statusLabel:Record<Profile['status'],string>={pending:'Awaiting review',approved:'Approved',rejected:'Needs correction',disabled:'Disabled'};
const masked=(p:Profile)=>p.last4?'Ending '+p.last4:'No saved destination';
const errorText=(code?:string)=>code==='40001'?'Destination changed. Close and refresh before retrying.':code==='42501'?'Your access has changed. Sign in again.':code==='22023'?'Check the destination details, verification or unresolved payout.':'Could not confirm this request. Refresh before retrying.';

function ProfileEditor({method,profile,disable,onDone,onClose}:{method:Method;profile?:Profile;disable:boolean;onDone:()=>void;onClose:()=>void}){
  const [beneficiary,setBeneficiary]=useState('');
  const [bank,setBank]=useState('');
  const [account,setAccount]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const expected=useRef(profile?.version??0);
  const inFlight=useRef(false);
  const request=useRef<{id:string;payload:string}|null>(null);
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(inFlight.current||!confirm||(!disable&&(!beneficiary.trim()||!account.trim()||(method==='bank'&&!bank.trim()))))return;
    const payload=JSON.stringify({beneficiary:beneficiary.trim(),bank:bank.trim(),account:account.trim(),disable});
    if(!request.current||request.current.payload!==payload)request.current={id:crypto.randomUUID(),payload};
    inFlight.current=true;setBusy(true);setError('');
    try{
      const r=await supabase.rpc('staff_submit_payout_profile',{p_profile_id:request.current.id,p_method:method,p_expected_version:expected.current,
        p_beneficiary:disable?null:beneficiary.trim(),p_bank:disable||method==='mpesa'?null:bank.trim(),
        p_account:disable?null:account.trim(),p_disable:disable,p_attested:confirm});
      if(r.error){setError(errorText(r.error.code));return;}
      setBeneficiary('');setBank('');setAccount('');request.current=null;onDone();
    }catch{setError(errorText());}finally{inFlight.current=false;setBusy(false);}
  };
  return <form onSubmit={e=>void submit(e)} className="space-y-3 rounded-lg border p-3" aria-label={disable?'Disable payout destination':'Update payout destination'}>
    <h3 className="font-semibold">{disable?'Disable '+label(method):'Set '+label(method)}</h3>
    {disable?<p className="text-sm">This stops new manual reservations for this method. An unresolved payout must be completed or cancelled first.</p>:<>
      <Label htmlFor="payout-profile-name">Registered account holder</Label><Input id="payout-profile-name" value={beneficiary} onChange={e=>setBeneficiary(e.target.value)} required maxLength={150} autoComplete="off" disabled={busy}/>
      {method==='bank'&&<><Label htmlFor="payout-profile-bank">Bank name</Label><Input id="payout-profile-bank" value={bank} onChange={e=>setBank(e.target.value)} maxLength={100} required autoComplete="off" disabled={busy}/></>}
      <Label htmlFor="payout-profile-account">{method==='mpesa'?'Personal M-Pesa mobile number':'Bank account number'}</Label><Input id="payout-profile-account" inputMode={method==='mpesa'?'tel':'text'} autoComplete="off" spellCheck={false} maxLength={40} value={account} onChange={e=>setAccount(e.target.value)} required disabled={busy} placeholder={method==='mpesa'?'+2547…':'Account number'}/>
      <p className="text-xs text-muted-foreground">Use your own registered account. Never enter a PIN, password or OTP. This replaces the current {label(method)} and requires independent review before a new payout.</p>
    </>}
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} required disabled={busy}/>{disable?'I confirm that this destination should be disabled.':'I confirm these are my correct payout instructions.'}</label>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex gap-2"><Button disabled={busy||!confirm}>{busy?'Saving…':disable?'Disable destination':'Submit for review'}</Button><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></div>
  </form>;
}

export function StaffPayoutProfiles({onUnauthorized}:{onUnauthorized:()=>Promise<void>}){
  const [data,setData]=useState<Profile[]|null>(null);
  const [editing,setEditing]=useState<{method:Method;disable:boolean}|null>(null);
  const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    let live=true;setLoading(true);setData(null);setError('');
    void (async()=>{
      try{
        const r=await supabase.rpc('get_my_staff_payout_profiles');
        if(!live)return;
        if(r.error||!Array.isArray(r.data)){setError(errorText(r.error?.code));if(r.error?.code==='42501')void onUnauthorized();return;}
        setData(r.data);
      }catch{if(live)setError(errorText());}finally{if(live)setLoading(false);}
    })();return()=>{live=false;};
  },[revision,onUnauthorized]);
  return <section className="space-y-3 rounded-xl border p-4" aria-label="My payout destinations">
    <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">My payout destinations</h2><Button size="sm" variant="outline" disabled={loading} onClick={()=>{setEditing(null);setRevision(n=>n+1);}}>Refresh</Button></div>
    <p className="text-xs text-muted-foreground">Provide encrypted payout instructions for manual company payments. Funds are never transferred automatically. New or changed destinations require independent approval.</p>
    {notice&&<p role="status" className="text-sm">{notice}</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {loading&&<p role="status" className="text-xs">Loading destinations…</p>}
    {data&&methods.map(method=>{const p=data.find(x=>x.method===method);return <article key={method} className="space-y-2 rounded-lg border p-3">
      <p className="font-medium">{label(method)}</p><p className="text-xs text-muted-foreground">{p?statusLabel[p.status]+' · '+masked(p)+' · v'+p.version:'Not configured'}</p>
      {p?.status==='rejected'&&p.reviewReason&&<p className="text-xs break-words">{p.reviewReason}</p>}
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={()=>setEditing({method,disable:false})}>{p?'Replace':'Add destination'}</Button>
        {p&&!['disabled'].includes(p.status)&&<Button size="sm" variant="ghost" onClick={()=>setEditing({method,disable:true})}>Disable</Button>}</div>
      {editing?.method===method&&<ProfileEditor key={method+':'+editing.disable} method={method} profile={p} disable={editing.disable}
        onDone={()=>{setEditing(null);setNotice(editing.disable?'Destination disabled.':'Destination submitted for independent review.');setRevision(n=>n+1);}} onClose={()=>setEditing(null)}/>}
    </article>;})}
  </section>;
}

function DetailFields({details}:{details:Details}){
  if(details.legacy)return <p className="text-sm">Legacy or former-staff manual payout. Verify the destination and recipient independently using approved external evidence.</p>;
  return <div className="space-y-1 rounded-md border bg-muted/30 p-3 text-sm">
    <p className="break-words"><span className="font-medium">Account holder:</span> {details.beneficiary}</p>
    {details.bank&&<p><span className="font-medium">Bank:</span> {details.bank}</p>}
    <p className="break-all"><span className="font-medium">Destination:</span> {details.account}</p>
  </div>;
}

function ProfileReviewEditor({profile,onDone,onClose}:{profile:Profile;onDone:()=>void;onClose:()=>void}){
  const [details,setDetails]=useState<Details|null>(null);
  const [decision,setDecision]=useState<'approved'|'rejected'>('approved');
  const [reason,setReason]=useState('');
  const [attested,setAttested]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const timer=useRef<number>();
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;window.clearTimeout(timer.current);};},[]);
  const reveal=async()=>{
    if(busy)return;setBusy(true);setError('');setAttested(false);
    try{
      const r=await supabase.rpc('staff_reveal_pending_payout_profile',{p_profile_id:profile.id});
      if(!live.current)return;
      if(r.error||!r.data){setError(errorText(r.error?.code));return;}
      setDetails(r.data as Details);window.clearTimeout(timer.current);timer.current=window.setTimeout(()=>{setDetails(null);setAttested(false);},60000);
    }catch{if(live.current)setError(errorText());}finally{if(live.current)setBusy(false);}
  };
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(busy||reason.trim().length<3||(decision==='approved'&&(!details||!attested)))return;setBusy(true);setError('');
    try{
      const r=await supabase.rpc('staff_review_payout_profile',{p_profile_id:profile.id,p_decision:decision,p_reason:reason.trim(),p_attested:attested});
      if(!live.current)return;
      if(r.error){setError(errorText(r.error.code));return;}setDetails(null);onDone();
    }catch{if(live.current)setError(errorText());}finally{if(live.current)setBusy(false);}
  };
  return <form onSubmit={e=>void submit(e)} className="space-y-2 rounded-lg border p-3">
    <p className="text-xs">Reveal the submitted instructions, verify account ownership independently, and record the result. This is not automatic bank or M-Pesa verification. Access is audited.</p>
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>{if(details){setDetails(null);setAttested(false);}else void reveal();}}>{details?'Hide confidential details':'Reveal destination (audited)'}</Button>
    {details&&<DetailFields details={details}/>}
    <Label htmlFor="payout-profile-decision">Decision</Label><select id="payout-profile-decision" value={decision} onChange={e=>{setDecision(e.target.value as 'approved'|'rejected');setAttested(false);}} className="min-h-10 w-full rounded-md border bg-background px-3" disabled={busy}><option value="approved">Approve verified destination</option><option value="rejected">Reject / correction required</option></select>
    <Label htmlFor="payout-profile-reason">Review reason (do not include account numbers)</Label><Input id="payout-profile-reason" maxLength={500} required minLength={3} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/>
    {decision==='approved'&&<label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)} disabled={!details||busy}/>I independently verified the registered recipient and destination details.</label>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex gap-2"><Button disabled={busy||reason.trim().length<3||(decision==='approved'&&(!details||!attested))}>Record review</Button><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></div>
  </form>;
}

export function StaffPayoutProfileReview({staffId,onUnauthorized}:{staffId?:string;onUnauthorized:()=>Promise<void>}){
  const [data,setData]=useState<{total:number;profiles:Profile[]}|null>(null);
  const [offset,setOffset]=useState(0);
  const [revision,setRevision]=useState(0);
  const [selected,setSelected]=useState<string|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    let live=true;setLoading(true);setData(null);setError('');
    void (async()=>{
      try{
        const r=await supabase.rpc('staff_payout_profiles_for_review',{p_staff_id:staffId??null,p_limit:25,p_offset:offset});
        if(!live)return;
        if(r.error||!r.data||!Array.isArray(r.data.profiles)){setError(errorText(r.error?.code));if(r.error?.code==='42501')void onUnauthorized();return;}
        setData(r.data);
      }catch{if(live)setError(errorText());}finally{if(live)setLoading(false);}
    })();return()=>{live=false;};
  },[staffId,offset,revision,onUnauthorized]);
  return <section className="space-y-3 rounded-xl border p-3" aria-label="Payout destination review">
    <div className="flex justify-between gap-2"><h3 className="font-semibold">{staffId?'Staff payout destinations':'Pending payout destination reviews'}</h3><Button size="sm" variant="outline" disabled={loading} onClick={()=>{setSelected(null);setRevision(n=>n+1);}}>Refresh</Button></div>
    {loading&&<p role="status" className="text-xs">Loading…</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {data&&<>{data.profiles.length===0&&<p className="text-xs text-muted-foreground">No {staffId?'saved':'pending'} destinations.</p>}
      {data.profiles.map(p=><article key={p.id} className="space-y-2 rounded-lg border p-3">
        {!staffId&&<p className="font-medium">{p.staffName} · {p.staffCode}</p>}<p>{label(p.method)}</p><p className="text-xs text-muted-foreground">{masked(p)} · {statusLabel[p.status]} · v{p.version}</p>
        {p.canReview&&<Button size="sm" variant="outline" onClick={()=>setSelected(p.id)}>Review destination</Button>}
        {p.reviewReason&&<p className="break-words text-xs">{p.reviewReason}</p>}
        {selected===p.id&&p.canReview&&<ProfileReviewEditor key={p.id} profile={p} onDone={()=>{setSelected(null);setRevision(n=>n+1);}} onClose={()=>setSelected(null)}/>}
      </article>)}
      {data.total>25&&<div className="flex gap-2"><Button size="sm" variant="outline" disabled={loading||offset===0} onClick={()=>{setSelected(null);setOffset(n=>Math.max(0,n-25));}}>Previous</Button><Button size="sm" variant="outline" disabled={loading||offset+25>=data.total} onClick={()=>{setSelected(null);setOffset(n=>n+25);}}>Next</Button></div>}
    </>}
  </section>;
}

export function PayoutDestinationReveal({attemptId}:{attemptId:string}){
  const [details,setDetails]=useState<Details|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const timer=useRef<number>();
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;window.clearTimeout(timer.current);};},[]);
  const reveal=async()=>{
    if(busy)return;setBusy(true);setError('');
    try{
      const r=await supabase.rpc('staff_reveal_payout_destination',{p_attempt_id:attemptId});
      if(!live.current)return;
      if(r.error||!r.data){setError(errorText(r.error?.code));return;}
      setDetails(r.data as Details);window.clearTimeout(timer.current);timer.current=window.setTimeout(()=>setDetails(null),60000);
    }catch{if(live.current)setError(errorText());}finally{if(live.current)setBusy(false);}
  };
  return <div className="space-y-2"><Button size="sm" variant="outline" disabled={busy} onClick={()=>{if(details)setDetails(null);else void reveal();}}>{details?'Hide payout details':'Reveal frozen destination (audited)'}</Button>
    {details&&<DetailFields details={details}/>}
    {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
    <p className="text-xs text-muted-foreground">Reveal and verify the exact destination before authorizing or recording a paid outcome. No transfer is initiated.</p>
  </div>;
}
