'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

const categories:Record<string,string>={
  supplier_acceptance:'Paid orders awaiting supplier',failed_delivery:'Failed delivery',unassigned_delivery:'Delivery needs assignment',
  overdue_delivery:'Overdue delivery or offer',collection_waiting:'Collection awaiting pickup',order_review:'Dispute / refund needs specialist',
  supplier_verification:'Supplier verification',driver_verification:'Driver verification',vet_verification:'Veterinary verification',insurance_quote:'Insurance quote beyond 15 days',
};
const states:Record<string,string>={unreviewed:'Unreviewed',reviewing:'In review',escalated:'Escalated',reviewed:'Reviewed'};
const priorities:Record<string,string>={critical:'Critical',high:'High',medium:'Medium'};
const PAGE=25;
const selectClass='min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm';
type Item={kind:string;subjectId:string;reference:string;sourceStatus:string;openedAt:string;sourceUpdatedAt:string;priority:string;
  state:string;revision:number;ownerName:string|null;latestNote:string|null;reviewedAt:string|null;canEdit:boolean};
type Queue={asOf:string;total:number;summary:Record<string,number>;categories:{kind:string;count:number}[];items:Item[]};
const fmt=(value:string)=>new Date(value).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'});

function ReviewEditor({admin,item,onDone,onClose}:{admin:boolean;item:Item;onDone:()=>void;onClose:()=>void}){
  const [state,setState]=useState(item.state==='unreviewed'?'reviewing':item.state);
  const [note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const expected=useRef(item.revision);
  const source=useRef(item.sourceUpdatedAt);
  const inFlight=useRef(false);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(inFlight.current||note.trim().length<3)return;
    inFlight.current=true;setBusy(true);setError('');
    try{
      const r=await supabase.rpc('staff_ops_review',{p_admin:admin,p_kind:item.kind,p_subject_id:item.subjectId,
        p_source_updated_at:source.current,p_expected_revision:expected.current,p_state:state,p_note:note.trim()});
      if(!live.current)return;
      if(r.error){setError(r.error.code==='40001'?'This exception changed. Close and refresh the queue.':r.error.code==='42501'?'Review ownership changed. Refresh before continuing.':'Could not save the review. Try again.');return;}
      onDone();
    }catch{if(live.current)setError('Could not save. Refresh before retrying.');}
    finally{inFlight.current=false;if(live.current)setBusy(false);}
  };
  return <form onSubmit={e=>void submit(e)} className="space-y-2 rounded-lg border p-3">
    <h3 className="font-semibold">Internal exception review</h3>
    <p className="text-xs text-muted-foreground">Reviewing claims the task. Escalated signals the Super Admin. Reviewed records the triage only; it does not change the source transaction or approve an account.</p>
    <Label htmlFor={'ops-state-'+item.subjectId}>Review status</Label>
    <select id={'ops-state-'+item.subjectId} className={selectClass} value={state} onChange={e=>setState(e.target.value)} disabled={busy}>
      {['reviewing','escalated','reviewed'].map(s=><option key={s} value={s}>{states[s]}</option>)}
    </select>
    <Label htmlFor={'ops-note-'+item.subjectId}>Review or escalation note</Label>
    <textarea id={'ops-note-'+item.subjectId} className={selectClass+' min-h-20'} minLength={3} maxLength={500} required value={note} onChange={e=>setNote(e.target.value)} disabled={busy} placeholder="Operational findings only. Do not include identity documents, payment credentials or private farm data."/>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={busy||note.trim().length<3}>{busy?'Saving…':'Save review'}</Button><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Close</Button></div>
  </form>;
}

export function StaffOperationsWorkspace({admin=false,onUnauthorized}:{admin?:boolean;onUnauthorized:()=>Promise<void>}){
  const [queue,setQueue]=useState<Queue|null>(null);
  const [kind,setKind]=useState('');
  const [state,setState]=useState('');
  const [offset,setOffset]=useState(0);
  const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [editing,setEditing]=useState<string|null>(null);
  useEffect(()=>{
    let live=true;let inFlight=false;let last=0;
    setQueue(null);setError('');setLoading(true);
    const load=async()=>{
      if(!live||inFlight)return;inFlight=true;last=Date.now();
      try{
        const r=await supabase.rpc('staff_ops_queue',{p_admin:admin,p_kind:kind||null,p_state:state||null,p_limit:PAGE,p_offset:offset});
        if(!live)return;
        if(r.error||!r.data||!Array.isArray(r.data.items)||!r.data.summary){setQueue(null);setEditing(null);setError('Could not load the operations queue. Refresh or sign in again.');if(r.error?.code==='42501')void onUnauthorized();return;}
        const data=r.data as Queue;setQueue(data);setError('');
        setEditing(old=>old&&data.items.some(item=>item.kind+':'+item.subjectId+':'+item.sourceUpdatedAt===old&&item.canEdit)?old:null);
      }catch{if(live){setQueue(null);setEditing(null);setError('Could not load the queue.');}}
      finally{inFlight=false;if(live)setLoading(false);}
    };
    void load();
    const recheck=()=>{if(!document.hidden&&Date.now()-last>=120000)void load();};
    const onVisible=()=>{if(!document.hidden&&Date.now()-last>=5000)void load();};
    const timer=window.setInterval(recheck,120000);
    window.addEventListener('focus',onVisible);document.addEventListener('visibilitychange',onVisible);
    return()=>{live=false;window.clearInterval(timer);window.removeEventListener('focus',onVisible);document.removeEventListener('visibilitychange',onVisible);};
  },[admin,kind,state,offset,revision,onUnauthorized]);
  const filter=()=>{setOffset(0);setEditing(null);};
  return <section aria-label="Operations workspace" className="space-y-4 rounded-xl border p-4">
    <div className="flex flex-wrap justify-between gap-2"><div className="space-y-1"><h2 className="text-lg font-semibold">{admin?'Operations oversight':'Operations workspace'}</h2><p className="text-xs text-muted-foreground">Live exceptions from ordering, delivery, verification and overdue insurance quotes. Review and escalate without changing underlying transactions.</p></div><Button size="sm" variant="outline" disabled={loading} onClick={()=>{setEditing(null);setRevision(n=>n+1);}}>Refresh</Button></div>
    {notice&&<p role="status" className="rounded-lg bg-muted p-2 text-sm">{notice}</p>}
    {queue&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(states).map(([key,label])=><button key={key} type="button" aria-pressed={state===key} onClick={()=>{filter();setState(state===key?'':key);}} className={'rounded-lg border p-2.5 text-left '+(state===key?'border-primary bg-primary/10':'')}><span className="block text-xs text-muted-foreground">{label}</span><span className="text-xl font-semibold">{queue.summary[key]??0}</span></button>)}</div>}
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><select className={selectClass} aria-label="Exception category" value={kind} onChange={e=>{filter();setKind(e.target.value);}}>
      <option value="">All categories</option>{Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      <select className={selectClass} aria-label="Triage status" value={state} onChange={e=>{filter();setState(e.target.value);}}><option value="">All review states</option>{Object.entries(states).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></div>
    {loading&&<p role="status" className="text-sm text-muted-foreground">Loading operational exceptions…</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {queue&&<>
      <p className="text-xs text-muted-foreground">{queue.total} matching of {queue.summary.total} current exceptions · Checked {fmt(queue.asOf)} EAT</p>
      {queue.items.length===0&&<p className="rounded-lg bg-muted/30 p-3 text-sm">No exceptions match these filters.</p>}
      {queue.items.map(item=>{
        const key=item.kind+':'+item.subjectId+':'+item.sourceUpdatedAt;
        return <article key={key} className="space-y-3 rounded-xl border p-3">
          <div className="flex flex-wrap items-start justify-between gap-1"><div className="min-w-0 flex-1"><h3 className="break-words font-semibold">{categories[item.kind]||item.kind}</h3><p className="break-all text-sm">{item.reference}</p><p className="text-xs text-muted-foreground">Source: {item.sourceStatus.replaceAll('_',' ')}</p></div>
            <span className={'rounded-full px-2 py-1 text-xs font-semibold '+(item.priority==='critical'?'bg-red-100 text-red-800':item.priority==='high'?'bg-amber-100 text-amber-800':'bg-muted text-muted-foreground')}>{priorities[item.priority]||item.priority}</span></div>
          <p className="text-xs text-muted-foreground">Since {fmt(item.openedAt)} EAT · {states[item.state]||item.state}{item.ownerName?' · '+item.ownerName:''}</p>
          {item.latestNote&&<div className="rounded-md bg-muted/40 p-2 text-xs whitespace-pre-wrap break-words">{item.latestNote}</div>}
          <div className="flex flex-wrap gap-2">{item.canEdit&&<Button size="sm" variant="outline" onClick={()=>setEditing(key)}>Review exception</Button>}<Button size="sm" variant="ghost" onClick={()=>void navigator.clipboard.writeText(item.subjectId).then(()=>setNotice('Record reference copied.')).catch(()=>setNotice('Record ID: '+item.subjectId))}>Copy record ID</Button></div>
          {editing===key&&item.canEdit&&<ReviewEditor admin={admin} item={item} onDone={()=>{setEditing(null);setNotice('Internal review recorded. Source status unchanged.');setRevision(n=>n+1);}} onClose={()=>setEditing(null)}/>}
        </article>;
      })}
      {queue.total>PAGE&&<div className="flex items-center justify-between gap-2"><Button variant="outline" size="sm" disabled={loading||offset===0} onClick={()=>{setEditing(null);setOffset(n=>Math.max(0,n-PAGE));}}>Previous</Button><span className="text-xs">{Math.min(offset+1,queue.total)}–{Math.min(offset+PAGE,queue.total)} of {queue.total}</span><Button variant="outline" size="sm" disabled={loading||offset+PAGE>=queue.total} onClick={()=>{setEditing(null);setOffset(n=>n+PAGE);}}>Next</Button></div>}
    </>}
    <p className="text-xs text-muted-foreground">No access to customer contact details, payment data, identity documents or specialist approval actions. A changed or cleared source automatically leaves its old review history intact.</p>
  </section>;
}
