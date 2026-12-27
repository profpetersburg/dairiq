'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp, Bot, CalendarDays, ChevronRight, ClipboardCheck, Droplets, HeartPulse, Loader2, LockKeyhole, Plus, Sparkles, Wheat, Wallet, RefreshCw, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { AddMilkDialog, type MilkAnimal } from '@/components/app/add-milk-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { supabase } from '@/lib/supabase';
import { useFeatureAvailability } from '@/lib/feature-availability';
import { useFarm, type Farm } from '@/lib/farm-context';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { useOffline } from '@/lib/offline/offline-context';
import { cn } from '@/lib/utils';
import type { Answer, MilkDraft, Plan, Language } from '@/supabase/functions/farmer-assistant/core';

type Turn={id:number;role:'user';text:string}|{id:number;role:'assistant';answer:Answer};
const local=(lang:Language,en:string,sw:string)=>lang==='sw'?sw:en;
const prompts=[
 {icon:ClipboardCheck, title:['Farm priorities','Vipaumbele'],question:['What needs my attention today?','Ni nini kinahitaji umakini leo?']},
 {icon:Droplets,title:['Milk production','Maziwa'],question:['What is my milk production today?','Nimepata maziwa kiasi gani leo?']},
 {icon:Wheat,title:['Feed insights','Chakula'],question:['Is feed affecting my milk production?','Chakula kinaathiri maziwa yangu?']},
 {icon:HeartPulse,title:['Herd health','Afya ya mifugo'],question:['Which cows are sick?','Hali ya afya ya ng’ombe wangu?']},
 {icon:CalendarDays,title:['Upcoming calving','Kuzaa'],question:['Which cows are due to calve?','Ni ng’ombe gani watazaa hivi karibuni?']},
 {icon:Wallet,title:['Farm finances','Fedha za shamba'],question:['What are my expenses this month?','Gharama zangu mwezi huu ni kiasi gani?']},
] as const;
const knownLinks=new Set(['/app/herd','/app/milk','/app/food','/app/health','/app/breeding','/app/finance']);
function AssistantAnswer({answer,language,onDraft,opening}:{answer:Answer;language:Language;onDraft:(d:MilkDraft)=>void;opening:boolean}){
 const t=(en:string,sw:string)=>local(language,en,sw);
 return <article className="min-w-0 flex-1 max-w-3xl rounded-2xl border border-border/70 bg-card p-4 sm:p-5 shadow-sm">
   <div className="mb-2 flex flex-wrap items-center gap-2">
     <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-800"><Sparkles className="h-3 w-3" aria-hidden/>{answer.mode==='language_model'?t('AI-assisted routing','AI imesaidia'):t('Farm record analysis','Uchambuzi wa rekodi')}</span>
     {answer.degraded&&<span className="rounded-full bg-amber-50 px-2 py-1 text-[11px] text-amber-800">{t('Language service unavailable · built-in mode','Huduma ya lugha haipatikani · hali ya ndani')}</span>}
     {answer.period&&<span className="text-xs text-muted-foreground">{answer.period}</span>}
   </div>
   <h2 className="font-display text-lg font-semibold text-foreground">{answer.title}</h2>
   <p className="mt-1 text-sm leading-relaxed text-muted-foreground whitespace-pre-wrap">{answer.summary}</p>
   {answer.metrics.length>0&&<div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">{answer.metrics.map((m,i)=><div key={i} className="rounded-xl border border-border/70 bg-muted/30 p-3"><p className="text-xs leading-snug text-muted-foreground">{m.label}</p><p className="mt-1 break-words font-display text-xl font-bold tracking-tight text-foreground">{m.value}</p></div>)}</div>}
   {answer.items.length>0&&<ul className="mt-4 space-y-2">{answer.items.map((item,i)=><li key={i} className="flex items-start gap-2 text-sm leading-relaxed"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600"/><span className="break-words min-w-0">{item}</span></li>)}</ul>}
   {answer.caveat&&<p className="mt-4 rounded-xl bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">{answer.caveat}</p>}
   {answer.draft&&<Button type="button" disabled={opening} onClick={()=>onDraft(answer.draft!)} className="mt-4 w-full sm:w-auto"><ClipboardCheck className="mr-2 h-4 w-4"/>{t('Review and confirm milk record','Kagua na thibitisha rekodi')}</Button>}
   {answer.sources.length>0&&<div className="mt-4 flex flex-wrap gap-2 border-t border-border/70 pt-3">{answer.sources.filter(s=>knownLinks.has(s.href)).map(s=><Link key={s.href} href={s.href} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-brand-700 hover:bg-brand-50">{s.label}<ChevronRight className="h-4 w-4" aria-hidden/></Link>)}</div>}
 </article>
}
function AssistantWorkspace({farm,language,canAccessFinance}:{farm:Farm;language:Language;canAccessFinance:boolean}){
 const t=(en:string,sw:string)=>local(language,en,sw);
 const [turns,setTurns]=useState<Turn[]>([]);
 const [input,setInput]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<{message:string;question:string;planBlocked?:boolean}|null>(null);
 const [remaining,setRemaining]=useState<number|null>(null);
 const [context,setContext]=useState<Plan|null>(null);
 const [draft,setDraft]=useState<MilkDraft|null>(null);
 const [draftAnimals,setDraftAnimals]=useState<MilkAnimal[]>([]);
 const [opening,setOpening]=useState(false);
 const {isOnline}=useOffline();
 const lock=useRef(false),alive=useRef(true),seq=useRef(0),end=useRef<HTMLDivElement>(null),inputRef=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 useEffect(()=>{if(turns.length||busy||error)end.current?.scrollIntoView({block:'nearest',behavior:'smooth'})},[turns,busy,error]);
 const reset=()=>{if(lock.current||opening||draft)return;setTurns([]);setContext(null);setInput('');setError(null);inputRef.current?.focus()};
 async function ask(question:string,retry=false){
   const q=question.trim();if(!q||q.length>600||lock.current||!isOnline)return;
   lock.current=true;setBusy(true);setError(null);setInput('');
   if(!retry)setTurns(prev=>[...prev,{role:'user',text:q,id:++seq.current}]);
   try{
     const {data, error:err}=await supabase.functions.invoke('farmer-assistant',{body:{farmId:farm.id,question:q,language,context}});
     if(!alive.current)return;
     if(err||!data||data.error){
       let body=data;try{const response=(err as {context?:Response})?.context;if(response&&typeof response.json==='function')body=await response.json()}catch{}
       const code=body?.error,blocked=['plan_limit','subscription_required'].includes(code);
       const message=typeof body?.message==='string'?body.message:code==='rate_limit'?t('Too many requests. Wait a minute and try again.','Maombi mengi. Subiri dakika moja ujaribu tena.'):blocked?t('Your plan or assistant allowance needs attention. Review your subscription.','Kagua mpango wako na kikomo cha msaidizi.'):code==='farm_access_required'?t('You do not have access to this farm assistant.','Huna ruhusa ya kutumia msaidizi wa shamba hili.'):t('The assistant could not complete this request. Please try again.','Msaidizi hakukamilisha ombi hili. Jaribu tena.');
       setError({message,question:q,planBlocked:blocked});return;
     }
     const answer=data as Answer;
     if(!Array.isArray(answer.metrics)||!Array.isArray(answer.items)||!Array.isArray(answer.sources)||typeof answer.title!=='string'||typeof answer.summary!=='string')throw Error('Invalid reply');
     setTurns(prev=>[...prev,{role:'assistant',answer,id:++seq.current}]);
     if(answer.context)setContext(answer.context);
     setRemaining(typeof answer.remaining==='number'?answer.remaining:null);
   }catch{if(alive.current)setError({message:t('Could not reach the assistant. Check your connection and retry.','Msaidizi hakupatikana. Kagua muunganisho ujaribu tena.'),question:q})}
   finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function openDraft(d:MilkDraft){
   if(opening||!isOnline)return;setOpening(true);
   try{
    const {data,error:err}=await supabase.from('animals').select('id,tag,name,today_milk,avg_milk,status').eq('farm_id',farm.id).eq('id',d.animalId).maybeSingle();
    if(err||!data||!['Lactating','Sick'].includes(data.status))throw Error('Animal unavailable');
    if(alive.current){setDraftAnimals([data as MilkAnimal]);setDraft(d)}
   }catch{if(alive.current)setTurns(prev=>[...prev,{role:'assistant',id:++seq.current,answer:{title:t('Unable to open the draft','Rasimu haikufunguka'),summary:t('The animal could not be verified. Open Milk records and check its status.','Hali ya mnyama haikuthibitishwa. Fungua rekodi za maziwa.'),items:[],metrics:[],sources:[{label:t('Milk records','Rekodi za maziwa'),href:'/app/milk'}]}}])}
   finally{if(alive.current)setOpening(false)}
 }
 const ix=language==='sw'?1:0;
 return <div className="mx-auto max-w-6xl space-y-4 pb-4">
   <section className="relative overflow-hidden rounded-3xl bg-[#0F3D2E] px-5 py-5 sm:px-8 sm:py-7 text-white">
    <div aria-hidden className="absolute -right-14 -top-20 h-64 w-64 rounded-full border border-white/10 bg-white/5"/><div className="relative flex flex-wrap items-start justify-between gap-3">
     <div className="max-w-2xl"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium"><Sparkles className="h-3.5 w-3.5 text-amber-200" aria-hidden/>{t('DairiQ intelligence','Akili ya DairiQ')}</div>
      <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">{t('Your farm copilot','Msaidizi wa shamba lako')}</h1>
      <p className="mt-2 max-w-xl text-sm sm:text-base leading-relaxed text-white/80">{t('Ask a question, understand your records, and decide what to do next.','Uliza swali, elewa rekodi zako, na amua hatua inayofuata.')}</p>
     </div>
     <Button type="button" variant="outline" className="bg-white/10 border-white/30 text-white hover:bg-white/20 hover:text-white" onClick={reset} disabled={busy||opening||!!draft}><Plus className="mr-1.5 h-4 w-4"/>{t('New chat','Mazungumzo mapya')}</Button>
    </div>
    <div className="relative mt-5 flex flex-wrap gap-2 text-xs text-white/80"><span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-black/15 px-2.5 py-1.5"><LockKeyhole className="h-3.5 w-3.5 shrink-0"/><span className="truncate">{farm.name}</span></span><span className="inline-flex items-center gap-1.5 rounded-full bg-black/15 px-2.5 py-1.5">{t('Your authorised farm records','Rekodi zilizoidhinishwa')}</span>{remaining!==null&&<span className="rounded-full bg-black/15 px-2.5 py-1.5">{remaining} {t('requests left','maombi yaliyobaki')}</span>}</div>
   </section>
   {!turns.length&&<section aria-label={t('Suggested questions','Maswali yaliyopendekezwa')} className="space-y-2">
    <div className="flex flex-wrap items-baseline justify-between gap-1"><h2 className="font-display text-base font-semibold">{t('Start with an insight','Anza na uchambuzi')}</h2><p className="text-xs text-muted-foreground">{t('Or ask in English or Kiswahili','Au uliza kwa Kiingereza au Kiswahili')}</p></div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{prompts.filter(p=>p.icon!==Wallet||canAccessFinance).map(({icon:Icon,title,question})=><button type="button" key={title[0]} onClick={()=>void ask(question[ix])} disabled={busy||!isOnline} className="group min-h-[96px] rounded-2xl border border-border/80 bg-card p-3 text-left transition hover:border-brand-200 hover:bg-brand-50/50 disabled:opacity-50"><Icon className="mb-2 h-5 w-5 text-brand-700" aria-hidden/><span className="block text-sm font-medium">{title[ix]}</span></button>)}</div>
   </section>}
   <Card className="overflow-hidden rounded-3xl border-border/80 shadow-sm">
     <div className={cn('space-y-4 p-4 sm:p-6',turns.length?'min-h-[260px] max-h-[min(58dvh,680px)] overflow-y-auto':'min-h-[130px]')} role="log" aria-label={t('Conversation','Mazungumzo')} aria-live="polite">
       {!turns.length&&<div className="flex min-h-[100px] items-center gap-3"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700"><Bot className="h-6 w-6" aria-hidden/></span><div className="min-w-0"><p className="font-semibold">{t('How can I help with your farm?','Ninawezaje kusaidia shamba lako?')}</p><p className="mt-1 text-sm text-muted-foreground">{t('Try “how much milk yesterday?” or “record 12 litres for Daisy this morning”.','Jaribu “maziwa kiasi gani jana?” au “rekodi lita 12 kwa Daisy asubuhi leo”.')}</p></div></div>}
       {turns.map(turn=>turn.role==='user'?<div key={turn.id} className="flex justify-end"><p className="max-w-[92%] break-words rounded-2xl rounded-br-md bg-[#0F3D2E] px-4 py-3 text-sm text-white whitespace-pre-wrap sm:max-w-[75%]">{turn.text}</p></div>:<div key={turn.id} className="flex items-start gap-2 sm:gap-3"><span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 sm:h-10 sm:w-10"><Bot className="h-4 w-4 sm:h-5 sm:w-5"/></span><AssistantAnswer answer={turn.answer} language={language} onDraft={openDraft} opening={opening||!!draft}/></div>)}
       {busy&&<div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin"/>{t('Checking your farm records…','Ninakagua rekodi za shamba…')}</div>}
       {error&&<div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>{error.message}</p>{error.planBlocked?<Link href="/app/settings" className="mt-2 inline-block font-semibold underline">{t('Review subscription','Kagua usajili')}</Link>:<Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy||!isOnline} onClick={()=>void ask(error.question,true)}><RefreshCw className="mr-1.5 h-3.5 w-3.5"/>{t('Retry','Jaribu tena')}</Button>}</div>}
       <div ref={end}/>
     </div>
     <form onSubmit={e=>{e.preventDefault();void ask(input)}} className="border-t border-border bg-card p-3 sm:p-4">
       {!isOnline&&<p className="mb-2 text-sm font-medium text-amber-700">{t('The assistant needs an internet connection to read synced records.','Msaidizi anahitaji intaneti kusoma rekodi zilizosawazishwa.')}</p>}
       <div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-brand-200">
        <textarea ref={inputRef} aria-label={t('Ask your farm assistant','Uliza msaidizi wa shamba')} rows={2} maxLength={600} value={input} disabled={!isOnline||busy} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void ask(input)}}} placeholder={t('Ask anything about your farm records…','Uliza kuhusu rekodi za shamba…')} className="min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none"/>
        <Button type="submit" aria-label={t('Send question','Tuma swali')} size="icon" className="h-11 w-11 shrink-0 rounded-xl bg-[#0F3D2E] text-white hover:bg-[#185841]" disabled={busy||!isOnline||!input.trim()}>{busy?<Loader2 className="h-5 w-5 animate-spin"/>:<ArrowUp className="h-5 w-5"/>}</Button>
       </div>
       <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{t('Answers use synced records. Question text may be processed by an AI service to interpret it; farm records are not sent to the model. Not veterinary diagnosis.','Majibu yanatumia rekodi zilizosawazishwa. Swali linaweza kuchakatwa na AI kulielewa; rekodi za shamba hazitumwi kwa modeli. Si utambuzi wa ugonjwa.')}</p>
     </form>
   </Card>
   <Dialog open={!!draft} onOpenChange={open=>{if(!open)setDraft(null)}}>{draft&&<AddMilkDialog key={draft.animalId+draft.date+draft.session} farmId={farm.id} timezone={farm.timezone} animals={draftAnimals} initialDraft={draft} onAdded={()=>{setDraft(null);setTurns(prev=>[...prev,{role:'assistant',id:++seq.current,answer:{title:t('Milk form submitted','Fomu ya maziwa imetumwa'),summary:t('Check Milk records for the saved entry and sync status.','Kagua rekodi za maziwa na hali ya kusawazisha.'),items:[],metrics:[],sources:[{label:t('Milk records','Rekodi za maziwa'),href:'/app/milk'}]}}])}}/>}</Dialog>
 </div>
}
export default function AIPage(){
 const {farm,loading,canAccessFinance}=useFarm();const {user}=useAuth();const {language}=usePreferences();
 const available=useFeatureAvailability('ai_assistant', true);
 if(!available)return <EmptyState icon={Bot} title={local(language,'Farm assistant temporarily unavailable','Msaidizi wa shamba hapatikani kwa sasa')} bordered={false} className="py-20"/>;
 if(loading)return <div className="flex min-h-48 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground"/></div>;
 if(!farm||!user)return <EmptyState icon={MessageCircle} title={local(language,'Select a farm to use your assistant','Chagua shamba kutumia msaidizi')} bordered={false} className="py-20"/>;
 return <AssistantWorkspace key={user.id+':'+farm.id} farm={farm} language={language} canAccessFinance={canAccessFinance}/>;
}
