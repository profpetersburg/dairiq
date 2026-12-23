'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { buildStaffReferralLink } from '@/lib/staff-referral-qr';
import { StaffReferralShare } from './referral-share';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Stage = 'new' | 'contacted' | 'interested' | 'registered' | 'qualified' | 'lost';
type ManualStage = 'new' | 'contacted' | 'interested' | 'lost';
type Kind = 'farmer' | 'driver' | 'vet' | 'supplier';
type Lead = {
  id: string; name: string; email: string | null; phone: string | null; territory: string | null;
  ownerId: string; ownerName: string; ownerStatus: string; acquisitionType: Kind;
  stage: Stage; manualStage: ManualStage; followUpOn: string | null; version: number;
  matchCaptured: boolean; registeredAt: string | null; referralCode: string | null; updatedAt: string;
};
type Person = { id: string; name: string; staffCode: string; territory: string | null };
type Pipeline = { asOf: string; today: string; canAssign: boolean; total: number; leads: Lead[];
  summary: Record<Stage | 'total' | 'due', number> };
type CrmEvent = { id: string; kind: string; note: string | null; actor: string; createdAt: string;
  stage: ManualStage | null; followUp: string | null; newOwner: string | null };
const PAGE = 25;
const kinds: Record<Kind,string> = { farmer:'Farmer', driver:'Driver', vet:'Veterinarian', supplier:'Supplier' };
const stages: Record<Stage,string> = { new:'New', contacted:'Contacted', interested:'Interested', registered:'Registered', qualified:'Qualified', lost:'Lost' };
const manualStages: ManualStage[] = ['new','contacted','interested','lost'];
const selectClass = 'min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm';

function errorMessage(code?: string) {
  if (code==='23505') return 'A lead of this type already uses that email or phone. Search your pipeline or contact your manager.';
  if (code==='40001') return 'This lead changed. Close and refresh before retrying.';
  if (code==='42501') return 'Your access or the lead assignment changed. Refresh the pipeline.';
  if (code==='22023' || code==='23514') return 'Check contact details, follow-up date and pipeline stage.';
  return 'Could not complete this action. Try again or refresh before retrying.';
}

function OwnerPicker({ admin, selected, onSelect, disabled, allowSelf=false }: {
  admin:boolean; selected:Person|null; onSelect:(person:Person|null)=>void; disabled:boolean; allowSelf?:boolean;
}) {
  const [input,setInput]=useState('');
  const [search,setSearch]=useState('');
  const [offset,setOffset]=useState(0);
  const [result,setResult]=useState<{total:number;staff:Person[]}|null>(null);
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let live=true;
    setResult(null);setError('');
    void (async()=>{
      try {
        const r=await supabase.rpc('staff_crm_assignable',{p_admin:admin,p_search:search,p_limit:PAGE,p_offset:offset});
        if(!live)return;
        if(r.error||!r.data||!Array.isArray(r.data.staff))throw new Error();
        setResult(r.data);
      }catch{if(live)setError('Could not load eligible staff.');}
    })();
    return()=>{live=false;};
  },[admin,search,offset,revision]);
  return <div className="space-y-2 rounded-md border p-3">
    <p className="text-sm font-medium">Lead owner: {selected?.name || (allowSelf?'Myself':'Choose staff')}</p>
    <div className="flex items-center gap-2">
      <Input aria-label="Find sales staff" value={input} onChange={e=>setInput(e.target.value)} maxLength={150} placeholder="Staff name or territory" disabled={disabled} />
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={()=>{setSearch(input.trim());setOffset(0);setRevision(n=>n+1);}}>Find</Button>
    </div>
    {allowSelf && <Button type="button" size="sm" variant={selected===null?'default':'outline'} disabled={disabled} onClick={()=>onSelect(null)}>Assign to myself</Button>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {!result&&!error&&<p className="text-xs text-muted-foreground" role="status">Loading staff…</p>}
    {result?.staff.map(person=><button type="button" key={person.id} aria-pressed={selected?.id===person.id}
      disabled={disabled} onClick={()=>onSelect(person)} className={'block w-full rounded-md border p-2 text-left text-sm '+(selected?.id===person.id?'border-primary bg-primary/10':'')}>
      <span className="block font-medium">{person.name}</span><span className="text-xs text-muted-foreground">{person.staffCode} · {person.territory||'No territory'}</span>
    </button>)}
    {result?.total===0&&<p className="text-xs text-muted-foreground">No eligible active sales staff.</p>}
    {result&&result.total>PAGE&&<div className="flex gap-2">
      <Button type="button" size="sm" variant="outline" disabled={disabled||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-PAGE))}>Previous</Button>
      <Button type="button" size="sm" variant="outline" disabled={disabled||offset+PAGE>=result.total} onClick={()=>setOffset(n=>n+PAGE)}>Next</Button>
    </div>}
  </div>;
}

function LeadEditor({ admin, lead, canAssign, onDone, onClose }: {
  admin:boolean; lead?:Lead; canAssign:boolean; onDone:(message:string)=>void; onClose:()=>void;
}) {
  const [kind,setKind]=useState<Kind>(lead?.acquisitionType||'farmer');
  const [name,setName]=useState(lead?.name||'');
  const [email,setEmail]=useState(lead?.email||'');
  const [phone,setPhone]=useState(lead?.phone||'');
  const [territory,setTerritory]=useState(lead?.territory||'');
  const [stage,setStage]=useState<ManualStage>(lead?.manualStage||'new');
  const [followUp,setFollowUp]=useState(lead?.followUpOn||'');
  const [note,setNote]=useState('');
  const [permission,setPermission]=useState(false);
  const [owner,setOwner]=useState<Person|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const saving=useRef(false);
  const requestId=useRef<string|null>(null);
  const expectedVersion=useRef(lead?.version);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);

  const save=async(e:FormEvent)=>{
    e.preventDefault();
    if(saving.current)return;
    if(!name.trim()||(!email.trim()&&!phone.trim())||(!lead&&(!permission||(admin&&!owner)))){
      setError('Enter a contact name, email or phone, and confirm permission. Assign an owner when required.');return;
    }
    saving.current=true;setBusy(true);setError('');
    try{
      const shared={p_admin:admin,p_name:name.trim(),p_email:email.trim()||null,p_phone:phone.trim()||null,
        p_territory:territory.trim()||null,p_follow_up_on:followUp||null,p_note:note.trim()||null};
      let response;
      if(lead){
        response=await supabase.rpc('staff_crm_update',{...shared,p_lead_id:lead.id,p_expected_version:expectedVersion.current,p_stage:stage});
      }else{
        requestId.current=requestId.current||crypto.randomUUID();
        response=await supabase.rpc('staff_crm_create',{...shared,p_lead_id:requestId.current,p_owner_id:owner?.id||null,p_acquisition_type:kind,p_permission:permission});
      }
      if(!live.current)return;
      if(response.error){setError(errorMessage(response.error.code));return;}
      onDone(lead?'Lead updated.':'Lead added to the pipeline.');
    }catch{if(live.current)setError(errorMessage());}
    finally{saving.current=false;if(live.current)setBusy(false);}
  };
  return <form className="space-y-3 rounded-xl border p-3" onSubmit={e=>void save(e)} aria-label={lead?'Edit lead':'Add new lead'}>
    <h3 className="font-semibold">{lead?'Update prospect':'Add new lead'}</h3>
    {!lead && <div className="space-y-1"><Label htmlFor="crm-edit-kind">Acquisition type</Label>
      <select id="crm-edit-kind" className={selectClass} value={kind} onChange={e=>setKind(e.target.value as Kind)} disabled={busy}>
        {Object.entries(kinds).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></div>}
    <div className="space-y-1"><Label htmlFor="crm-edit-name">Prospect name</Label><Input id="crm-edit-name" value={name} onChange={e=>setName(e.target.value)} required maxLength={150} disabled={busy}/></div>
    <div className="space-y-1"><Label htmlFor="crm-edit-email">Registration email (if known)</Label><Input id="crm-edit-email" type="email" value={email} onChange={e=>setEmail(e.target.value)} maxLength={254} disabled={busy||!!lead?.matchCaptured}/>
      <p className="text-xs text-muted-foreground">{lead?.matchCaptured?'The email is locked to a captured referral.':'Use the exact email they will register with to track their conversion automatically.'}</p></div>
    <div className="space-y-1"><Label htmlFor="crm-edit-phone">Phone (with country code)</Label><Input id="crm-edit-phone" type="tel" value={phone} onChange={e=>setPhone(e.target.value)} placeholder="+254…" maxLength={24} disabled={busy}/></div>
    <div className="space-y-1"><Label htmlFor="crm-edit-territory">Territory or location (optional)</Label><Input id="crm-edit-territory" value={territory} onChange={e=>setTerritory(e.target.value)} maxLength={150} disabled={busy}/></div>
    {lead&&<div className="space-y-1"><Label htmlFor="crm-edit-stage">Pipeline stage</Label>
      {lead.registeredAt?<p className="text-sm font-semibold">{stages[lead.stage]} · verified from referral evidence</p>:
        <select id="crm-edit-stage" className={selectClass} value={stage} onChange={e=>setStage(e.target.value as ManualStage)} disabled={busy}>{manualStages.map(s=><option key={s} value={s}>{stages[s]}</option>)}</select>}</div>}
    <div className="space-y-1"><Label htmlFor="crm-edit-followup">Next follow-up (EAT, optional)</Label><Input id="crm-edit-followup" type="date" min="2000-01-01" value={followUp} onChange={e=>setFollowUp(e.target.value)} disabled={busy}/></div>
    <div className="space-y-1"><Label htmlFor="crm-edit-note">{lead?'Interaction note (optional)':'Initial note (optional)'}</Label>
      <textarea id="crm-edit-note" className={selectClass+' min-h-20'} value={note} maxLength={500} onChange={e=>setNote(e.target.value)} disabled={busy} placeholder="Business follow-up details only; no confidential documents or credentials." /></div>
    {!lead&&canAssign&&<OwnerPicker admin={admin} selected={owner} onSelect={setOwner} disabled={busy} allowSelf={!admin}/>}
    {!lead&&<label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={permission} onChange={e=>setPermission(e.target.checked)} required disabled={busy}/>
      I have an appropriate permission or business basis to record and contact this prospect. Do not record unnecessary personal details.</label>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy}>{busy?'Saving…':lead?'Save changes':'Create lead'}</Button><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Close</Button></div>
  </form>;
}

function ReassignLead({ admin, lead, onDone, onClose }: {admin:boolean;lead:Lead;onDone:(message:string)=>void;onClose:()=>void}) {
  const [owner,setOwner]=useState<Person|null>(null);
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const saving=useRef(false);
  const expectedVersion=useRef(lead.version);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const save=async(e:FormEvent)=>{
    e.preventDefault();
    if(saving.current||!owner||owner.id===lead.ownerId||reason.trim().length<3)return;
    saving.current=true;setBusy(true);setError('');
    try{
      const r=await supabase.rpc('staff_crm_assign',{p_admin:admin,p_lead_id:lead.id,p_expected_version:expectedVersion.current,p_owner_id:owner.id,p_reason:reason.trim()});
      if(!live.current)return;
      if(r.error){setError(errorMessage(r.error.code));return;}
      onDone('Lead reassigned. Existing commission attribution is unchanged.');
    }catch{if(live.current)setError(errorMessage());}
    finally{saving.current=false;if(live.current)setBusy(false);}
  };
  return <form onSubmit={e=>void save(e)} className="space-y-3 rounded-xl border p-3">
    <h3 className="font-semibold">Reassign lead</h3><p className="text-xs text-muted-foreground">Current owner: {lead.ownerName}. Referral credit remains with whoever obtained the valid referral.</p>
    <OwnerPicker admin={admin} selected={owner} onSelect={setOwner} disabled={busy}/>
    <Label htmlFor="crm-reassign-reason">Reason</Label><Input id="crm-reassign-reason" minLength={3} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} required disabled={busy}/>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy||!owner||owner.id===lead.ownerId||reason.trim().length<3}>{busy?'Saving…':'Reassign'}</Button><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Close</Button></div>
  </form>;
}

function LeadHistory({ admin, leadId, onClose }: {admin:boolean;leadId:string;onClose:()=>void}) {
  const [offset,setOffset]=useState(0);
  const [data,setData]=useState<{total:number;events:CrmEvent[]}|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let live=true;
    setData(null);setError('');
    void (async()=>{
      try{
        const r=await supabase.rpc('staff_crm_history',{p_admin:admin,p_lead_id:leadId,p_limit:PAGE,p_offset:offset});
        if(!live)return;
        if(r.error||!r.data||!Array.isArray(r.data.events)){setError(errorMessage(r.error?.code));return;}
        setData(r.data);
      }catch{if(live)setError(errorMessage());}
    })();
    return()=>{live=false;};
  },[admin,leadId,offset]);
  return <section className="space-y-2 rounded-xl border p-3" aria-label="Lead history">
    <div className="flex items-center justify-between"><h3 className="font-semibold">Interaction history</h3><Button type="button" size="sm" variant="ghost" onClick={onClose}>Close</Button></div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {!data&&!error&&<p role="status" className="text-xs text-muted-foreground">Loading history…</p>}
    {data?.events.map(event=><article key={event.id} className="space-y-1 border-l-2 border-primary/30 pl-3 py-1">
      <p className="text-sm font-medium capitalize">{event.kind}{event.newOwner?' to '+event.newOwner:''}{event.stage?' · '+stages[event.stage]:''}</p>
      <p className="text-xs text-muted-foreground">{event.actor} · {new Date(event.createdAt).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'})} EAT</p>
      {event.followUp&&<p className="text-xs">Next follow-up: {event.followUp}</p>}
      {event.note&&<p className="break-words whitespace-pre-wrap text-sm">{event.note}</p>}
    </article>)}
    {data&&data.total>PAGE&&<div className="flex gap-2"><Button type="button" variant="outline" size="sm" disabled={offset===0} onClick={()=>setOffset(n=>Math.max(0,n-PAGE))}>Previous</Button><Button type="button" variant="outline" size="sm" disabled={offset+PAGE>=data.total} onClick={()=>setOffset(n=>n+PAGE)}>Next</Button></div>}
  </section>;
}

export function StaffCRM({admin=false,onUnauthorized}:{admin?:boolean;onUnauthorized:()=>Promise<void>}) {
  const [pipeline,setPipeline]=useState<Pipeline|null>(null);
  const [filter,setFilter]=useState<Stage|''>('');
  const [typeFilter,setTypeFilter]=useState<Kind|''>('');
  const [dueOnly,setDueOnly]=useState(false);
  const [searchInput,setSearchInput]=useState('');
  const [search,setSearch]=useState('');
  const [offset,setOffset]=useState(0);
  const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [create,setCreate]=useState(false);
  const [selected,setSelected]=useState<{id:string;mode:'edit'|'history'|'assign'|'qr'}|null>(null);
  useEffect(()=>{
    let live=true;
    let inFlight=false;
    let lastRequest=0;
    setLoading(true);setPipeline(null);setError('');
    const load=async()=>{
      if(!live||inFlight)return;
      inFlight=true;lastRequest=Date.now();
      try{
        const r=await supabase.rpc('staff_crm_list',{p_admin:admin,p_stage:filter||null,p_acquisition_type:typeFilter||null,
          p_search:search,p_due_only:dueOnly,p_limit:PAGE,p_offset:offset});
        if(!live)return;
        if(r.error||!r.data||!Array.isArray(r.data.leads)||!r.data.summary){
          setPipeline(null);setCreate(false);setSelected(null);setError(errorMessage(r.error?.code));
          if(r.error?.code==='42501')void onUnauthorized();
          return;
        }
        const data=r.data as Pipeline;
        setPipeline(data);setError('');
        setSelected(old=>old&&data.leads.some(l=>l.id===old.id)?old:null);
      }catch{if(live){setPipeline(null);setSelected(null);setCreate(false);setError(errorMessage());}}
      finally{inFlight=false;if(live)setLoading(false);}
    };
    void load();
    const recheck=()=>{if(!document.hidden&&Date.now()-lastRequest>=120000)void load();};
    const onVisible=()=>{if(!document.hidden&&Date.now()-lastRequest>=5000)void load();};
    const timer=window.setInterval(recheck,120000);
    window.addEventListener('focus',onVisible);document.addEventListener('visibilitychange',onVisible);
    return()=>{live=false;window.clearInterval(timer);window.removeEventListener('focus',onVisible);document.removeEventListener('visibilitychange',onVisible);};
  },[admin,filter,typeFilter,dueOnly,search,offset,revision,onUnauthorized]);
  const finish=(message:string)=>{setCreate(false);setSelected(null);setNotice(message);setRevision(n=>n+1);};
  const copyLink=async(lead:Lead)=>{
    if(!lead.referralCode)return;
    const url=buildStaffReferralLink(window.location.origin,lead.referralCode,lead.acquisitionType);
    if(!url){setNotice('Referral link unavailable. Refresh the pipeline.');return;}
    try{await navigator.clipboard.writeText(url);setNotice('Referral link copied. The prospect must register using the recorded email for automatic tracking.');}
    catch{setNotice('Could not copy automatically. Referral link: '+url);}
  };
  const changeFilter=()=>{setOffset(0);setSelected(null);setCreate(false);};
  return <section className="space-y-4 rounded-xl border p-4" aria-label="CRM and lead management">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="space-y-1"><h2 className="text-lg font-semibold">CRM & lead management</h2><p className="text-xs text-muted-foreground">Prospects, follow-ups and verified acquisition conversions. No commission is created by the CRM.</p></div>
      <Button size="sm" disabled={!pipeline||create} onClick={()=>{setCreate(true);setSelected(null);setNotice('');}}>+ Add lead</Button>
    </div>
    {notice&&<p role="status" className="break-words rounded-lg bg-muted p-2 text-sm">{notice}</p>}
    {pipeline&&<>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <button type="button" aria-pressed={dueOnly} onClick={()=>{changeFilter();setDueOnly(!dueOnly);setFilter('');setTypeFilter('');setSearch('');setSearchInput('');}}
          className={'rounded-lg border p-3 text-left '+(dueOnly?'border-primary bg-primary/10':'')}>
          <p className="text-xs text-muted-foreground">Follow-ups due</p><p className="text-xl font-bold">{pipeline.summary.due}</p></button>
        {Object.entries(stages).map(([key,label])=><button type="button" key={key} aria-pressed={filter===key&&!dueOnly} onClick={()=>{changeFilter();setDueOnly(false);setFilter(filter===key?'':key as Stage);setTypeFilter('');setSearch('');setSearchInput('');}}
          className={'rounded-lg border p-3 text-left '+(filter===key&&!dueOnly?'border-primary bg-primary/10':'')}><span className="block text-xs text-muted-foreground">{label}</span><span className="text-xl font-semibold">{pipeline.summary[key as Stage]}</span></button>)}
      </div>
      <p className="text-xs text-muted-foreground">{pipeline.summary.total} leads · {pipeline.summary.registered+pipeline.summary.qualified} registered · {pipeline.summary.qualified} commercially qualified</p>
    </>}
    {create&&pipeline&&<LeadEditor admin={admin} canAssign={pipeline.canAssign} onDone={finish} onClose={()=>setCreate(false)}/>}
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input aria-label="Search leads" placeholder="Search name, contact or owner" value={searchInput} maxLength={150} onChange={e=>setSearchInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();changeFilter();setSearch(searchInput.trim());setRevision(n=>n+1);}}}/>
        <Button size="sm" variant="outline" onClick={()=>{changeFilter();setSearch(searchInput.trim());setRevision(n=>n+1);}}>Search</Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Filter stage" className={selectClass} value={filter} onChange={e=>{changeFilter();setFilter(e.target.value as Stage|'');}}><option value="">All stages</option>{Object.entries(stages).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
        <select aria-label="Filter acquisition type" className={selectClass} value={typeFilter} onChange={e=>{changeFilter();setTypeFilter(e.target.value as Kind|'');}}><option value="">All types</option>{Object.entries(kinds).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>
      </div>
      <div className="flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={dueOnly} onChange={e=>{changeFilter();setDueOnly(e.target.checked);}}/>Follow-ups due only</label>
        <Button size="sm" variant="outline" disabled={loading} onClick={()=>{setSelected(null);setCreate(false);setRevision(n=>n+1);}}>Refresh</Button></div>
    </div>
    {loading&&<p role="status" className="text-sm text-muted-foreground">Loading leads…</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {pipeline&&<>
      {pipeline.leads.length===0&&<p className="rounded-lg bg-muted/40 p-3 text-sm">No leads match your filters. Add a prospect or change the filters.</p>}
      {pipeline.leads.map(lead=>{
        const overdue=lead.followUpOn&&lead.followUpOn<=pipeline.today&&lead.stage!=='lost'&&lead.stage!=='qualified';
        return <article key={lead.id} className="space-y-3 rounded-xl border p-3">
          <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><h3 className="break-words font-semibold">{lead.name}</h3><p className="text-xs text-muted-foreground">{kinds[lead.acquisitionType]} · {lead.territory||'No territory'}</p></div>
            <span className={'rounded-full px-2 py-1 text-xs font-semibold '+(lead.stage==='qualified'?'bg-emerald-100 text-emerald-800':lead.stage==='lost'?'bg-muted text-muted-foreground':'bg-primary/10 text-primary')}>{stages[lead.stage]}</span></div>
          <div className="space-y-1 text-sm"><p className="break-all">{lead.email||'No registration email'}</p>{lead.phone&&<p>{lead.phone}</p>}<p className="text-xs text-muted-foreground">Assigned to {lead.ownerName}{lead.ownerStatus!=='active'?' ('+lead.ownerStatus+')':''}</p>
            <p className={'text-xs '+(overdue?'font-semibold text-amber-700':'text-muted-foreground')}>{lead.followUpOn ? (overdue?'Follow-up due: ':'Follow-up: ')+lead.followUpOn : 'No follow-up scheduled'}</p>
            {lead.matchCaptured&&!lead.registeredAt&&<p className="text-xs text-primary">Referral signup detected; profile registration pending.</p>}
            {lead.registeredAt&&<p className="text-xs text-primary">Registered through verified referral evidence.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={()=>{setCreate(false);setSelected({id:lead.id,mode:'edit'});}}>Update / note</Button>
            <Button size="sm" variant="outline" onClick={()=>{setCreate(false);setSelected({id:lead.id,mode:'history'});}}>History</Button>
            {pipeline.canAssign&&<Button size="sm" variant="outline" onClick={()=>{setCreate(false);setSelected({id:lead.id,mode:'assign'});}}>Reassign</Button>}
            {lead.referralCode&&!lead.registeredAt&&lead.stage!=='lost'&&<><Button size="sm" variant="outline" onClick={()=>void copyLink(lead)}>Copy signup link</Button><Button size="sm" variant="outline" onClick={()=>{setCreate(false);setSelected({id:lead.id,mode:'qr'});}}>Signup QR</Button></>}
          </div>
          {selected?.id===lead.id&&selected.mode==='edit'&&<LeadEditor key={lead.id} admin={admin} lead={lead} canAssign={pipeline.canAssign} onDone={finish} onClose={()=>setSelected(null)}/>}
          {selected?.id===lead.id&&selected.mode==='assign'&&<ReassignLead key={lead.id} admin={admin} lead={lead} onDone={finish} onClose={()=>setSelected(null)}/>}
          {selected?.id===lead.id&&selected.mode==='qr'&&lead.referralCode&&!lead.registeredAt&&lead.stage!=='lost'&&<div className="space-y-2"><StaffReferralShare key={lead.referralCode} referral={lead.referralCode} kind={lead.acquisitionType} compact/><p className="text-xs text-muted-foreground">{lead.email?'Ask the prospect to register using their recorded email for automatic conversion tracking.':'Record their registration email before signup if you want automatic CRM conversion tracking.'} No prospect details are encoded in this QR.</p><Button type="button" size="sm" variant="outline" onClick={()=>setSelected(null)}>Close QR</Button></div>}
          {selected?.id===lead.id&&selected.mode==='history'&&<LeadHistory key={lead.id} admin={admin} leadId={lead.id} onClose={()=>setSelected(null)}/>}
        </article>;
      })}
      {pipeline.total>PAGE&&<div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="outline" disabled={loading||offset===0} onClick={()=>{setSelected(null);setOffset(n=>Math.max(0,n-PAGE));}}>Previous</Button>
        <span className="text-xs text-muted-foreground">{Math.min(offset+1,pipeline.total)}–{Math.min(offset+PAGE,pipeline.total)} of {pipeline.total}</span>
        <Button size="sm" variant="outline" disabled={loading||offset+PAGE>=pipeline.total} onClick={()=>{setSelected(null);setOffset(n=>n+PAGE);}}>Next</Button></div>}
      <p className="text-xs text-muted-foreground">Follow-ups are in-app only. Registered and Qualified are calculated from actual referral and commercial evidence, not selected manually.</p>
    </>}
  </section>;
}
