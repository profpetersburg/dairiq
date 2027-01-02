'use client';

import { useCallback,useEffect,useRef,useState } from 'react';
import Link from 'next/link';
import { useRouter,useSearchParams } from 'next/navigation';
import { ArrowLeft,MessageCircle,Send,Loader2,AlertTriangle,PackageOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Card,CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';
import { browseProducts,formatMoney,productImageUrl,type CatalogueProduct } from '@/lib/marketplace';
import {
  type Enquiry, type EnquiryMessage, type EnquiryRole, enquiryScope, unreadFor, isEnquiryUuid,
  getEnquiries,getEnquiry,getEnquiryMessages,startEnquiry,sendEnquiryMessage,markEnquiryRead,mergeEnquiryMessages,
} from '@/lib/marketplace-enquiries';
import { cn } from '@/lib/utils';

function dateLabel(value:string) {
  const date=new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'}).format(date) : '—';
}
type Active = {key:string;thread:Enquiry|null;product:CatalogueProduct|null;failed:boolean};

function Conversation({thread,product,role,onCreated,refreshInbox}:{
  thread:Enquiry|null;product:CatalogueProduct|null;role:EnquiryRole;
  onCreated:(id:string)=>void;refreshInbox:()=>void;
}) {
  const {t}=usePreferences();
  const id=thread?.id;
  const productId=product?.id;
  const [messages,setMessages]=useState<EnquiryMessage[]>([]);
  const loadedMessages=useRef<EnquiryMessage[]>([]);loadedMessages.current=messages;
  const [loading,setLoading]=useState(Boolean(id));
  const [failed,setFailed]=useState(false);
  const [older,setOlder]=useState(false);
  const [hasOlder,setHasOlder]=useState(false);
  const [draft,setDraft]=useState('');
  const [sending,setSending]=useState(false);
  const [sendError,setSendError]=useState(false);
  const lock=useRef(false);
  const retry=useRef<{body:string;id:string}|null>(null);
  const enabled=useRef(true);
  const generation=useRef(0);
  const display=useRef<HTMLDivElement>(null);
  const bottom=useRef(true);
  const lastReceipt=useRef(0);
  const acknowledge=useCallback(async(seen:number)=>{
    if(!id||document.hidden||!bottom.current||seen<=lastReceipt.current)return;
    const before=lastReceipt.current;lastReceipt.current=seen;
    try{await markEnquiryRead(id,seen)}catch{if(lastReceipt.current===seen)lastReceipt.current=before}
  },[id]);
  const scrollAdjustment=useRef<number|null>(null);
  const load=useCallback(async()=>{
    if(!id || document.hidden)return;
    const g=++generation.current;
    try {
      const known=loadedMessages.current;
      const knownLast=known[known.length-1]?.seq??0;
      let latest=await getEnquiryMessages(id);
      // A reconnect may deliver more than one page. Fill the gap before
      // merging and advancing the read receipt; never retain a hole in history.
      for(let page=0;knownLast>0&&latest.length&&latest[0].seq>knownLast+1&&page<10;page++){
        const earlier=await getEnquiryMessages(id,latest[0].seq);
        if(!enabled.current||generation.current!==g)return;
        if(!earlier.length)break;
        latest=mergeEnquiryMessages(earlier,latest);
      }
      if(!enabled.current || generation.current!==g)return;
      // For very large gaps use a contiguous latest window; loadOlder can
      // still reach the complete history, unlike merging a disconnected page.
      const reset=knownLast>0&&latest.length>0&&latest[0].seq>knownLast+1;
      const merged=latest.length===0?[]:reset?latest:mergeEnquiryMessages(known,latest);
      setMessages(previous=>latest.length===0?[]:reset?latest:mergeEnquiryMessages(previous,latest));
      setHasOlder((merged[0]?.seq??1)>1);
      setFailed(false);setLoading(false);
      if(latest.length)void acknowledge(latest[latest.length-1].seq);
    } catch {
      if(enabled.current && generation.current===g){setFailed(true);setLoading(false);}
    }
  },[id,acknowledge]);

  useEffect(()=>{
    enabled.current=true;
    if(!id)return()=>{enabled.current=false};
    const refresh=()=>{void load()};
    const channel=supabase.channel('marketplace-enquiry-messages:'+id+':'+crypto.randomUUID())
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'marketplace_enquiry_messages',filter:`enquiry_id=eq.${id}`},refresh)
      .subscribe(status=>{if(status==='SUBSCRIBED')refresh()});
    refresh();
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return()=>{enabled.current=false;generation.current++;window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);void supabase.removeChannel(channel)};
  },[id,load]);

  useEffect(()=>{
    const box=display.current;
    if(!box)return;
    if(scrollAdjustment.current!=null){
      box.scrollTop=box.scrollHeight-scrollAdjustment.current;
      scrollAdjustment.current=null;
    }else if(bottom.current)box.scrollTop=box.scrollHeight;
  },[messages]);
  const loadOlder=async()=>{
    if(!id||older||!messages.length)return;
    setOlder(true);
    try{
      const rows=await getEnquiryMessages(id,messages[0].seq);
      if(!enabled.current)return;
      const box=display.current;
      if(box)scrollAdjustment.current=box.scrollHeight-box.scrollTop;
      bottom.current=false;
      setMessages(previous=>mergeEnquiryMessages(previous,rows));
      setHasOlder(rows.length===50);
    }catch{setFailed(true)}
    finally{if(enabled.current)setOlder(false)}
  };

  const send=async()=>{
    const body=draft.trim();
    if(lock.current||!body||body.length>2000||(!id&&!productId))return;
    lock.current=true;setSending(true);setSendError(false);
    const request=retry.current?.body===body?retry.current:{body,id:crypto.randomUUID()};
    retry.current=request;
    try{
      if(id){
        await sendEnquiryMessage(id,body,request.id);
        if(!enabled.current)return;
        retry.current=null;setDraft('');bottom.current=true;
        await load();refreshInbox();
      }else if(productId){
        const created=await startEnquiry(productId,body,request.id);
        if(!enabled.current)return;
        retry.current=null;setDraft('');onCreated(created);
      }
    }catch{if(enabled.current)setSendError(true)}
    finally{lock.current=false;if(enabled.current)setSending(false)}
  };
  const name=thread?.product_name??product?.name??'';
  const supplier=thread?.supplier_name??product?.supplier_name??'';
  const person=role==='SUPPLIER'&&thread?t('mp.enquiry.farmer')+' · '+thread.id.slice(0,6).toUpperCase():supplier;
  const photo=product?productImageUrl(product.image_path):null;

  return <section className="flex min-w-0 flex-col rounded-2xl border bg-card shadow-sm" aria-label={t('mp.enquiry.conversation')}>
    <header className="flex items-center gap-3 border-b p-4">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-primary/10 text-primary">
        {photo?(
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className="h-full w-full object-cover"/>
        ):<PackageOpen className="h-6 w-6" aria-hidden/>}
      </div>
      <div className="min-w-0 flex-1"><h2 className="truncate font-display text-lg font-bold">{name}</h2><p className="truncate text-sm text-muted-foreground">{person}</p>{product&&<p className="text-sm font-semibold">{formatMoney(product.effective_price,product.currency)}</p>}</div>
      {product && <Badge variant="outline">{t('mp.enquiry.new')}</Badge>}
    </header>
    <p className="border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground">{t('mp.enquiry.safety')}</p>
    <div ref={display} onScroll={event=>{const box=event.currentTarget;bottom.current=box.scrollHeight-box.scrollTop-box.clientHeight<100;if(bottom.current&&messages.length)void acknowledge(messages[messages.length-1].seq)}} role="log" aria-live="polite" aria-label={t('mp.enquiry.conversation')} className="min-h-[220px] max-h-[48dvh] flex-1 space-y-3 overflow-y-auto p-4 sm:min-h-[300px]">
      {loading&&<div className="flex justify-center p-6"><Loader2 className="h-6 w-6 animate-spin" aria-hidden/></div>}
      {hasOlder&&<Button variant="ghost" size="sm" className="w-full" disabled={older} onClick={()=>void loadOlder()}>{t('mp.enquiry.older')}</Button>}
      {!loading&&!messages.length&&!failed&&<div className="mx-auto max-w-xs space-y-2 py-10 text-center text-muted-foreground"><MessageCircle className="mx-auto h-9 w-9" aria-hidden/><p className="font-medium text-foreground">{t('mp.enquiry.start')}</p><p className="text-sm">{t('mp.enquiry.startHint')}</p></div>}
      {messages.map(message=><div key={message.id} className={cn('flex',message.sender_role===role?'justify-end':'justify-start')}>
        <div className={cn('max-w-[86%] space-y-1 rounded-2xl px-3 py-2 sm:max-w-[75%]',message.sender_role===role?'bg-primary text-primary-foreground':'bg-muted text-foreground')}>
          <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p><p className="text-[10px] opacity-75">{dateLabel(message.created_at)} EAT</p>
        </div>
      </div>)}
      {failed&&<div role="alert" className="flex items-center gap-2 text-sm text-destructive"><AlertTriangle className="h-4 w-4" aria-hidden/>{t('mp.enquiry.loadFailed')}<Button size="sm" variant="ghost" onClick={()=>void load()}>{t('common.retry')}</Button></div>}
    </div>
    <form className="space-y-2 border-t p-3" onSubmit={event=>{event.preventDefault();void send()}}>
      <label htmlFor="enquiry-message" className="sr-only">{t('mp.enquiry.message')}</label>
      <Textarea id="enquiry-message" value={draft} onChange={event=>setDraft(event.target.value)} placeholder={t('mp.enquiry.placeholder')} maxLength={2000} rows={2} disabled={sending} className="min-h-[60px] resize-y"/>
      {sendError&&<p role="alert" className="text-xs text-destructive">{t('mp.enquiry.sendFailed')}</p>}
      <div className="flex items-center justify-between gap-3"><span className="text-xs text-muted-foreground">{draft.length}/2000</span><Button type="submit" className="min-h-11 gap-2" disabled={sending||!draft.trim()}>{sending?<Loader2 className="h-4 w-4 animate-spin" aria-hidden/>:<Send className="h-4 w-4" aria-hidden/>}{t('mp.enquiry.send')}</Button></div>
    </form>
  </section>;
}

export function EnquiryWorkspace({role,scope}:{role:EnquiryRole;scope:string}) {
  const {t}=usePreferences();
  const router=useRouter();
  const params=useSearchParams();
  const base=role==='BUYER'?'/app/marketplace/messages':'/app/supplier/messages';
  const requested=params.get('enquiry');
  const productId=role==='BUYER'?params.get('product'):null;
  const queryKey=requested?'enquiry:'+requested:productId?'product:'+productId:'';
  const [active,setActive]=useState<Active|null>(null);
  const [threads,setThreads]=useState<Enquiry[]>([]);
  const [limit,setLimit]=useState(50);
  const [loading,setLoading]=useState(true);
  const [failed,setFailed]=useState(false);
  const [query,setQuery]=useState('');
  const requestVersion=useRef(0);
  const mounted=useRef(true);
  const activeQuery=useRef(queryKey);activeQuery.current=queryKey;
  const refresh=useCallback(async()=>{
    if(document.hidden)return;
    const generation=++requestVersion.current;
    try{
      const rows=await getEnquiries(role,scope,limit);
      if(mounted.current&&generation===requestVersion.current){setThreads(rows);setFailed(false)}
    }catch{if(mounted.current&&generation===requestVersion.current)setFailed(true)}
    finally{if(mounted.current&&generation===requestVersion.current)setLoading(false)}
  },[role,scope,limit]);
  useEffect(()=>{
    mounted.current=true;
    const reload=()=>{void refresh()};
    const channel=supabase.channel('marketplace-enquiries:'+role+':'+scope+':'+crypto.randomUUID())
      .on('postgres_changes',{event:'*',schema:'public',table:'marketplace_enquiries',filter:`${enquiryScope(role)}=eq.${scope}`},reload)
      .subscribe(status=>{if(status==='SUBSCRIBED')reload()});
    reload();
    window.addEventListener('focus',reload);document.addEventListener('visibilitychange',reload);
    return()=>{mounted.current=false;requestVersion.current++;window.removeEventListener('focus',reload);document.removeEventListener('visibilitychange',reload);void supabase.removeChannel(channel)};
  },[role,scope,refresh]);
  useEffect(()=>{
    if(!queryKey){setActive(null);return;}
    let current=true;
    void (async()=>{
      try{
        if(requested){
          const thread=isEnquiryUuid(requested)?await getEnquiry(role,scope,requested):null;
          if(current)setActive({key:queryKey,thread,product:null,failed:!thread});
        }else if(productId&&role==='BUYER'&&isEnquiryUuid(productId)){
          const saved=await getEnquiry(role,scope,productId,true);
          if(!current)return;
          if(saved){router.replace(base+'?enquiry='+encodeURIComponent(saved.id),{scroll:false});return;}
          const rows=await browseProducts({productId,limit:1});
          if(current)setActive({key:queryKey,thread:null,product:rows.find(row=>row.id===productId)??null,failed:!rows.some(row=>row.id===productId)});
        }else if(current)setActive({key:queryKey,thread:null,product:null,failed:true});
      }catch{if(current)setActive({key:queryKey,thread:null,product:null,failed:true})}
    })();
    return()=>{current=false};
  },[requested,productId,queryKey,role,scope,router,base]);

  const open=(id:string)=>router.replace(base+'?enquiry='+encodeURIComponent(id),{scroll:false});
  const shown=active?.key===queryKey?active:null;
  const selected=shown?.thread?(threads.find(row=>row.id===shown.thread?.id)??shown.thread):null;
  const filtered=threads.filter(thread=>[thread.product_name,thread.supplier_name,thread.id.slice(0,6)].some(value=>value.toLowerCase().includes(query.toLowerCase().trim())));
  return <main className="mx-auto max-w-6xl space-y-4">
    <PageHeader title={t('mp.enquiry.inbox')} description={t('mp.enquiry.inboxHint')} actions={role==='BUYER'?<Button asChild variant="outline"><Link href="/app/marketplace">{t('mp.enquiry.browse')}</Link></Button>:undefined}/>
    {queryKey&&<Button variant="ghost" className="min-h-11 lg:hidden" onClick={()=>router.replace(base,{scroll:false})}><ArrowLeft className="mr-2 h-4 w-4" aria-hidden/>{t('mp.enquiry.inbox')}</Button>}
    <div className="grid gap-4 lg:grid-cols-[minmax(280px,350px)_minmax(0,1fr)]">
      <Card className={cn('min-w-0',queryKey&&'hidden lg:block')}>
        <CardContent className="space-y-3 p-3">
          <input className="h-11 w-full rounded-xl border bg-background px-3 text-sm" value={query} onChange={event=>setQuery(event.target.value)} placeholder={t('mp.enquiry.search')} aria-label={t('mp.enquiry.search')}/>
          {loading&&<div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin" aria-hidden/></div>}
          {failed&&<div role="alert" className="space-y-2 p-3 text-sm text-destructive">{t('mp.enquiry.loadFailed')}<Button variant="outline" className="w-full" onClick={()=>void refresh()}>{t('common.retry')}</Button></div>}
          {!loading&&!filtered.length&&!failed&&<div className="space-y-2 p-6 text-center"><MessageCircle className="mx-auto h-7 w-7 text-muted-foreground" aria-hidden/><p className="font-medium">{t('mp.enquiry.empty')}</p><p className="text-sm text-muted-foreground">{t(role==='BUYER'?'mp.enquiry.emptyBuyer':'mp.enquiry.emptySupplier')}</p></div>}
          <div className="max-h-[60dvh] space-y-1 overflow-y-auto">
            {filtered.map(thread=><button type="button" key={thread.id} onClick={()=>open(thread.id)} aria-current={selected?.id===thread.id?'page':undefined} className={cn('flex min-h-[78px] w-full items-start gap-3 rounded-xl border px-3 py-3 text-left hover:bg-muted',selected?.id===thread.id?'border-primary bg-primary/5':'border-transparent')}>
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{thread.product_name}</p><p className="truncate text-xs text-muted-foreground">{role==='BUYER'?thread.supplier_name:t('mp.enquiry.farmer')+' · '+thread.id.slice(0,6).toUpperCase()}</p><p className="mt-1 truncate text-xs">{thread.last_message_preview}</p></div>
              {unreadFor(thread,role)>0&&<Badge className="shrink-0">{unreadFor(thread,role)>99?'99+':unreadFor(thread,role)}</Badge>}
            </button>)}
          </div>
          {threads.length===limit&&<Button variant="outline" className="w-full" onClick={()=>setLimit(value=>value+50)}>{t('mp.loadMore')}</Button>}
        </CardContent>
      </Card>
      {!queryKey?<Card className="hidden lg:flex lg:min-h-[340px] lg:items-center lg:justify-center"><CardContent className="max-w-sm p-5 text-center text-muted-foreground"><MessageCircle className="mx-auto mb-3 h-10 w-10" aria-hidden/>{t('mp.enquiry.choose')}</CardContent></Card>
        : !shown?<Card><CardContent className="flex justify-center p-12"><Loader2 className="h-6 w-6 animate-spin" aria-hidden/></CardContent></Card>
        : shown.failed?<Card><CardContent className="space-y-3 p-6 text-center"><p role="alert">{t('mp.enquiry.unavailable')}</p><Button variant="outline" onClick={()=>router.replace(base,{scroll:false})}>{t('mp.enquiry.inbox')}</Button></CardContent></Card>
        : <Conversation key={selected?.id??shown.product?.id??queryKey} thread={selected} product={shown.product} role={role} onCreated={id=>{if(activeQuery.current===queryKey)open(id);void refresh()}} refreshInbox={()=>void refresh()}/>}
    </div>
  </main>;
}
