'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

const PAGE=25;
const MESSAGE_PAGE=50;
const scopes={queue:'Waiting for team',mine:'My active tickets',resolved:'My resolved tickets'} as const;
type Scope=keyof typeof scopes;
type TicketRow={id:string;ticketNumber:string|null;requesterRole:string;source:string;category:string|null;status:string;priority:string;lastMessageAt:string;createdAt:string;scope:Scope};
type TicketQueue={asOf:string;total:number;summary:Record<Scope,number>;tickets:TicketRow[]};
type Message={id:string;senderRole:string;body:string;createdAt:string};
type TicketDetail={id:string;ticketNumber:string|null;status:string;category:string|null;priority:string;requesterRole:string;source:string;internalNotes:string;resolution:string|null;totalMessages:number;messages:Message[]};
type Action='claim'|'reply'|'note'|'resolve'|'release'|'escalate'|'priority';
type Request={id:string;ticket:string;action:Action;body:string|null};
type Escalation={id:string;ticketNumber:string|null;status:string;priority:string;category:string|null;reason:string;raisedAt:string;staffName:string};
const fmt=(value:string)=>new Date(value).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'});
const label=(row:{id:string;ticketNumber:string|null})=>row.ticketNumber||'Ticket '+row.id.slice(0,8).toUpperCase();
const selectClass='min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm';
const priorityClass=(priority:string)=>priority==='CRITICAL'?'bg-red-100 text-red-800':priority==='HIGH'?'bg-amber-100 text-amber-800':'bg-muted text-muted-foreground';
const actionLabels:Record<Action,string>={claim:'Take ownership',reply:'Send reply',note:'Save internal note',resolve:'Resolve support ticket',release:'Return to team queue',escalate:'Escalate to Super Admin',priority:'Update priority'};
const senderLabels:Record<string,string>={USER:'Customer',AI:'DairiQ Assistant',ADMIN:'DairiQ Support',SYSTEM:'DairiQ'};
function errorText(code?:string){return code==='42501'?'Ticket access changed. Refresh your queue.':code==='40001'?'This request was already used or changed. Refresh the ticket.':'Could not complete this support action. Try again.';}

function TicketPanel({id,onClose,onFinished}:{id:string;onClose:()=>void;onFinished:(message:string)=>void}){
  const [ticket,setTicket]=useState<TicketDetail|null>(null);
  const [offset,setOffset]=useState(0);
  const [revision,setRevision]=useState(0);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [action,setAction]=useState<Action>('reply');
  const [body,setBody]=useState('');
  const [priority,setPriority]=useState('MEDIUM');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const inflight=useRef(false);
  const request=useRef<Request|null>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    let live=true;let running=false;let last=0;
    setLoading(true);setTicket(null);setError('');
    const load=async()=>{
      if(!live||running)return;running=true;last=Date.now();
      try{
        const r=await supabase.rpc('staff_support_ticket',{p_conversation_id:id,p_limit:MESSAGE_PAGE,p_offset:offset});
        if(!live)return;
        if(r.error||!r.data||!Array.isArray(r.data.messages)){setTicket(null);setError(errorText(r.error?.code));return;}
        const data=r.data as TicketDetail;setTicket(data);setError('');
      }catch{if(live){setTicket(null);setError(errorText());}}
      finally{running=false;if(live)setLoading(false);}
    };
    void load();
    const check=()=>{if(!document.hidden&&Date.now()-last>=60000)void load();};
    const onVisible=()=>{if(!document.hidden&&Date.now()-last>=5000)void load();};
    const timer=window.setInterval(check,60000);
    window.addEventListener('focus',onVisible);document.addEventListener('visibilitychange',onVisible);
    return()=>{live=false;window.clearInterval(timer);window.removeEventListener('focus',onVisible);document.removeEventListener('visibilitychange',onVisible);};
  },[id,offset,revision]);
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(!ticket||inflight.current)return;
    const command:Action=ticket.status==='WAITING_HUMAN'?'claim':action;
    const payload=command==='claim'?null:command==='priority'?priority:body.trim();
    if(command!=='claim'&&(!payload||(command!=='reply'&&command!=='priority'&&payload.length<3)))return;
    if(!request.current||request.current.ticket!==id||request.current.action!==command||request.current.body!==payload)
      request.current={id:crypto.randomUUID(),ticket:id,action:command,body:payload};
    const current=request.current;inflight.current=true;setBusy(true);setError('');setNotice('');
    try{
      const r=await supabase.rpc('staff_support_action',{p_conversation_id:id,p_action:command,p_body:payload,p_request_id:current.id});
      if(!mounted.current)return;
      if(r.error){setError(errorText(r.error.code));if(r.error.code==='42501'){setTicket(null);}return;}
      request.current=null;setBody('');
      if(command==='resolve'||command==='release'||command==='escalate'){onFinished(command==='resolve'?'Support ticket resolved.':command==='escalate'?'Escalated for Super Admin review.':'Returned to support queue.');return;}
      setNotice(command==='reply'?'Reply sent in the customer conversation.':command==='note'?'Internal note saved.':command==='priority'?'Priority updated.':'Ticket claimed.');
      setOffset(0);setRevision(n=>n+1);
    }catch{if(mounted.current)setError('Connection interrupted. Retry the same action safely or refresh first.');}
    finally{inflight.current=false;if(mounted.current)setBusy(false);}
  };
  const active=ticket?.status==='HUMAN'||ticket?.status==='WAITING_HUMAN';
  return <section aria-label="Assigned support conversation" className="space-y-3 rounded-xl border border-primary/30 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{ticket?label(ticket):'Assigned ticket'}</h3><div className="flex gap-2"><Button size="sm" variant="outline" disabled={loading||busy} onClick={()=>setRevision(n=>n+1)}>Refresh</Button><Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>Close</Button></div></div>
    {notice&&<p role="status" className="rounded-lg bg-muted p-2 text-xs">{notice}</p>}
    {loading&&<p role="status" className="text-xs text-muted-foreground">Loading conversation…</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {ticket&&<>
      <p className="text-xs text-muted-foreground">{ticket.requesterRole} · {ticket.source} · {ticket.category||'Uncategorised'} · {ticket.status} · {ticket.priority}</p>
      {ticket.totalMessages>MESSAGE_PAGE&&<div className="flex justify-between gap-2"><Button size="sm" variant="outline" disabled={loading||offset+MESSAGE_PAGE>=ticket.totalMessages} onClick={()=>setOffset(n=>n+MESSAGE_PAGE)}>Older messages</Button><Button size="sm" variant="outline" disabled={loading||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-MESSAGE_PAGE))}>Newer</Button></div>}
      <div className="max-h-[28rem] space-y-2 overflow-y-auto rounded-lg bg-muted/25 p-2">
        {ticket.messages.length===0&&<p className="text-sm text-muted-foreground">No messages yet.</p>}
        {ticket.messages.map(message=><article key={message.id} className={'max-w-[95%] space-y-1 rounded-lg border p-2 '+(message.senderRole==='ADMIN'?'ml-auto bg-primary/10':'bg-card')}>
          <p className="text-xs font-semibold">{senderLabels[message.senderRole]||'DairiQ'}</p><p className="break-words whitespace-pre-wrap text-sm">{message.body}</p><p className="text-[10px] text-muted-foreground">{fmt(message.createdAt)} EAT</p></article>)}
      </div>
      {ticket.internalNotes&&<details className="rounded-lg border p-2"><summary className="cursor-pointer text-sm font-semibold">Internal handover notes</summary><p className="mt-2 text-xs text-muted-foreground">Visible only to assigned support or platform administration.</p><pre className="mt-2 whitespace-pre-wrap break-words font-sans text-xs">{ticket.internalNotes}</pre></details>}
      {ticket.resolution&&<p className="rounded-lg bg-muted p-2 text-sm">Resolution: {ticket.resolution}</p>}
      {active&&<form onSubmit={e=>void submit(e)} className="space-y-2 rounded-lg border p-3">
        {ticket.status==='WAITING_HUMAN'?<p className="text-sm">Take ownership to respond.</p>:<>
          <Label htmlFor="staff-support-action">Action</Label><select className={selectClass} id="staff-support-action" value={action} onChange={e=>{setAction(e.target.value as Action);setBody('');setPriority(ticket.priority);}} disabled={busy}>
            {(['reply','note','priority','resolve','release','escalate'] as Action[]).map(key=><option key={key} value={key}>{actionLabels[key]}</option>)}</select>
          {action==='priority'?<><Label htmlFor="staff-support-priority">Priority</Label><select className={selectClass} id="staff-support-priority" disabled={busy} value={priority} onChange={e=>setPriority(e.target.value)}>{['CRITICAL','HIGH','MEDIUM','LOW'].map(p=><option key={p}>{p}</option>)}</select></>:<>
            <Label htmlFor="staff-support-body">{action==='reply'?'Customer-visible reply':action==='resolve'?'Customer-visible resolution':'Internal note / reason'}</Label>
            <textarea id="staff-support-body" className={selectClass+' min-h-24'} value={body} onChange={e=>setBody(e.target.value)} maxLength={action==='reply'?4000:action==='resolve'?1000:2000} required disabled={busy}/>
            <p className="text-xs text-muted-foreground">{action==='reply'?'This message will appear in the customer’s existing DairiQ conversation.':action==='resolve'?'Only the support ticket is resolved. This does not approve a refund, complete an order or change insurance.':action==='escalate'?'The ticket goes to platform administration and is removed from the general staff claim queue.':'This note is internal, not a customer reply.'}</p></>}
        </>}
        <Button disabled={busy||(ticket.status==='HUMAN'&&action!=='priority'&&(!body.trim()||(action!=='reply'&&body.trim().length<3)))}>{busy?'Submitting…':ticket.status==='WAITING_HUMAN'?'Take ownership':actionLabels[action]}</Button>
      </form>}
    </>}
  </section>;
}

export function StaffSupportWorkspace({onUnauthorized}:{onUnauthorized:()=>Promise<void>}){
  const [scope,setScope]=useState<Scope>('queue');
  const [offset,setOffset]=useState(0);
  const [revision,setRevision]=useState(0);
  const [queue,setQueue]=useState<TicketQueue|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const claiming=useRef(false);
  const pending=useRef<Request|null>(null);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  useEffect(()=>{
    let mounted=true;let running=false;let last=0;
    setQueue(null);setError('');setLoading(true);
    const load=async()=>{
      if(!mounted||running)return;running=true;last=Date.now();
      try{
        const r=await supabase.rpc('staff_support_queue',{p_scope:scope,p_limit:PAGE,p_offset:offset});
        if(!mounted)return;
        if(r.error||!r.data||!Array.isArray(r.data.tickets)){setQueue(null);setSelected(null);setError(errorText(r.error?.code));if(r.error?.code==='42501')void onUnauthorized();return;}
        setQueue(r.data as TicketQueue);setError('');
      }catch{if(mounted){setQueue(null);setSelected(null);setError(errorText());}}
      finally{running=false;if(mounted)setLoading(false);}
    };
    void load();
    const check=()=>{if(!document.hidden&&Date.now()-last>=120000)void load();};
    const onVisible=()=>{if(!document.hidden&&Date.now()-last>=5000)void load();};
    const timer=window.setInterval(check,120000);
    window.addEventListener('focus',onVisible);document.addEventListener('visibilitychange',onVisible);
    return()=>{mounted=false;window.clearInterval(timer);window.removeEventListener('focus',onVisible);document.removeEventListener('visibilitychange',onVisible);};
  },[scope,offset,revision,onUnauthorized]);
  const claim=async(id:string)=>{
    if(claiming.current)return;
    claiming.current=true;setBusy(true);setError('');setNotice('');
    if(!pending.current||pending.current.ticket!==id)pending.current={id:crypto.randomUUID(),ticket:id,action:'claim',body:null};
    try{
      const r=await supabase.rpc('staff_support_action',{p_conversation_id:id,p_action:'claim',p_body:null,p_request_id:pending.current.id});
      if(!live.current)return;
      if(r.error){setError(errorText(r.error.code));return;}
      pending.current=null;setScope('mine');setOffset(0);setSelected(id);setNotice('Ticket claimed. You can now view and reply.');setRevision(n=>n+1);
    }catch{if(live.current)setError('Could not confirm claim. Retry or refresh the queue.');}
    finally{claiming.current=false;if(live.current)setBusy(false);}
  };
  const finish=useCallback((message:string)=>{setSelected(null);setNotice(message);setRevision(n=>n+1);},[]);
  return <section className="space-y-4 rounded-xl border p-4" aria-label="Support workspace">
    <div className="flex flex-wrap justify-between gap-2"><div className="space-y-1"><h2 className="text-lg font-semibold">Support workspace</h2><p className="text-xs text-muted-foreground">Claim a ticket before reading its conversation. Respond in-app, add private notes, resolve support questions or escalate to administration.</p></div><Button size="sm" variant="outline" disabled={loading||busy} onClick={()=>setRevision(n=>n+1)}>Refresh</Button></div>
    {notice&&<p role="status" className="rounded-lg bg-muted p-2 text-sm">{notice}</p>}
    <div data-staff-metrics className="grid gap-3">{(Object.keys(scopes) as Scope[]).map(key=><button key={key} type="button" aria-pressed={scope===key} disabled={busy} onClick={()=>{setScope(key);setOffset(0);setSelected(null);}} className={'rounded-tile border bg-background p-3 text-left transition-colors motion-reduce:transition-none '+(scope===key?'border-primary bg-primary/10':'')}><span className="block text-xs">{scopes[key]}</span><span className="text-xl font-semibold">{queue?.summary[key]??'–'}</span></button>)}</div>
    {selected&&<TicketPanel key={selected} id={selected} onClose={()=>setSelected(null)} onFinished={finish}/>}
    {loading&&<p role="status" className="text-sm text-muted-foreground">Loading tickets…</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {queue&&<>
      {queue.tickets.length===0&&<p className="rounded-lg bg-muted/30 p-3 text-sm">No tickets in this queue.</p>}
      {queue.tickets.map(ticket=><article key={ticket.id} className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{label(ticket)}</h3><p className="text-xs text-muted-foreground">{ticket.requesterRole} · {ticket.source} · {ticket.category||'Uncategorised'}</p></div><span className={'rounded-full px-2 py-1 text-xs font-semibold '+priorityClass(ticket.priority)}>{ticket.priority}</span></div>
        <p className="text-xs">Last activity {fmt(ticket.lastMessageAt)} EAT · {ticket.status.replaceAll('_',' ')}</p>
        {scope==='queue'?<Button size="sm" disabled={busy} onClick={()=>void claim(ticket.id)}>Claim ticket</Button>:<Button size="sm" variant="outline" disabled={busy} onClick={()=>setSelected(ticket.id)}>Open conversation</Button>}
      </article>)}
      {queue.total>PAGE&&<div className="flex items-center justify-between gap-2"><Button size="sm" variant="outline" disabled={busy||loading||offset===0} onClick={()=>{setSelected(null);setOffset(n=>Math.max(0,n-PAGE));}}>Previous</Button><span className="text-xs">{Math.min(offset+1,queue.total)}–{Math.min(offset+PAGE,queue.total)} of {queue.total}</span><Button size="sm" variant="outline" disabled={busy||loading||offset+PAGE>=queue.total} onClick={()=>{setSelected(null);setOffset(n=>n+PAGE);}}>Next</Button></div>}
    </>}
    <p className="text-xs text-muted-foreground">This workspace cannot access customer accounts, change financial transactions, verify partners or modify policies. Escalate specialist requests.</p>
  </section>;
}

function ReturnTicket({ticket,onDone,onClose}:{ticket:Escalation;onDone:()=>void;onClose:()=>void}){
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const inFlight=useRef(false);
  const request=useRef<{id:string;reason:string}|null>(null);
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(inFlight.current||reason.trim().length<3)return;inFlight.current=true;setBusy(true);setError('');
    if(!request.current||request.current.reason!==reason.trim())request.current={id:crypto.randomUUID(),reason:reason.trim()};
    try{
      const r=await supabase.rpc('staff_support_admin_return',{p_conversation_id:ticket.id,p_reason:reason.trim(),p_request_id:request.current.id});
      if(r.error){setError(errorText(r.error.code));return;}onDone();
    }catch{setError(errorText());}finally{inFlight.current=false;setBusy(false);}
  };
  return <form onSubmit={e=>void submit(e)} className="space-y-2 rounded-lg border p-3"><p className="text-xs">Return {label(ticket)} to the staff claim queue, releasing any current administrator assignment.</p><Label htmlFor={'return-'+ticket.id}>Handover reason</Label><textarea id={'return-'+ticket.id} className={selectClass+' min-h-16'} value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000} required disabled={busy}/>{error&&<p role="alert" className="text-xs text-destructive">{error}</p>}<div className="flex flex-wrap gap-2"><Button disabled={busy||reason.trim().length<3}>Return to staff</Button><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></div></form>;
}

export function StaffSupportEscalations({onUnauthorized}:{onUnauthorized:()=>Promise<void>}){
  const [offset,setOffset]=useState(0);
  const [revision,setRevision]=useState(0);
  const [data,setData]=useState<{total:number;tickets:Escalation[]}|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [selected,setSelected]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    let live=true;setLoading(true);setData(null);setError('');
    void (async()=>{
      try{
        const r=await supabase.rpc('staff_support_admin_escalations',{p_limit:PAGE,p_offset:offset});
        if(!live)return;
        if(r.error||!r.data||!Array.isArray(r.data.tickets)){setError(errorText(r.error?.code));if(r.error?.code==='42501')void onUnauthorized();return;}
        setData(r.data);
      }catch{if(live)setError(errorText());}
      finally{if(live)setLoading(false);}
    })();
    return()=>{live=false;};
  },[offset,revision,onUnauthorized]);
  return <section className="space-y-3 rounded-xl border p-4" aria-label="Staff support escalations">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold">Support escalations to Super Admin</h2><p className="text-xs text-muted-foreground">Handle these in the existing <Link href="/app/platform/marketplace" className="underline">Marketplace administration → Support inbox</Link>, or return them to the staff queue with instructions.</p></div><Button size="sm" variant="outline" disabled={loading} onClick={()=>{setSelected(null);setRevision(n=>n+1);}}>Refresh</Button></div>
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {loading&&<p role="status" className="text-xs text-muted-foreground">Loading escalations…</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {data&&<>{data.total===0&&<p className="text-xs text-muted-foreground">No open staff escalations.</p>}
      {data.tickets.map(ticket=><article key={ticket.id} className="space-y-2 rounded-lg border p-3"><div className="flex justify-between gap-2"><h3 className="font-semibold">{label(ticket)}</h3><span className={'rounded-full px-2 py-1 text-xs '+priorityClass(ticket.priority)}>{ticket.priority}</span></div><p className="text-xs text-muted-foreground">{ticket.staffName} · {ticket.category||'Uncategorised'} · {fmt(ticket.raisedAt)} EAT</p><p className="break-words whitespace-pre-wrap text-sm">{ticket.reason}</p><Button size="sm" variant="outline" onClick={()=>setSelected(ticket.id)}>Return to staff queue</Button>{selected===ticket.id&&<ReturnTicket ticket={ticket} onDone={()=>{setSelected(null);setNotice('Ticket returned to the staff queue.');setRevision(n=>n+1);}} onClose={()=>setSelected(null)}/>}</article>)}
      {data.total>PAGE&&<div className="flex gap-2"><Button size="sm" variant="outline" disabled={loading||offset===0} onClick={()=>{setSelected(null);setOffset(n=>Math.max(0,n-PAGE));}}>Previous</Button><Button size="sm" variant="outline" disabled={loading||offset+PAGE>=data.total} onClick={()=>{setSelected(null);setOffset(n=>n+PAGE);}}>Next</Button></div>}
    </>}
  </section>;
}
