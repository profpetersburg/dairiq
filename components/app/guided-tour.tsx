'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { useFarm } from '@/lib/farm-context';
import { navGroups, isNavItemVisible } from '@/lib/app-nav';
type TourStep = { key: string; targetId?: string; titleKey?: string; bodyKey?: string };
type Rect = { top: number; left: number; width: number; height: number };
export function GuidedTour() {
 const { tourOpen, completeTour, closeTour, t } = usePreferences();
 const { farm, farms, isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin, isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, isVeterinarian } = useFarm();
 const [index,setIndex]=useState(0); const [rect,setRect]=useState<Rect|null>(null);
 const access=useMemo(()=>({isAdmin,canAccessFinance,isPlatformAdmin,isSuperAdmin,isMarketplaceAdmin,isInsuranceAdmin,isOrgOwner,isSupplier,isDriver,isFarmMember:farms.length>0||!!farm,isVeterinarian}),[isAdmin,canAccessFinance,isPlatformAdmin,isSuperAdmin,isMarketplaceAdmin,isInsuranceAdmin,isOrgOwner,isSupplier,isDriver,farms.length,farm,isVeterinarian]);
 const featureSteps=useMemo(()=>{const seen=new Set<string>();return navGroups.flatMap(g=>g.items).filter(item=>{if(seen.has(item.href))return false;seen.add(item.href);return isNavItemVisible(item,access);}).map(item=>({key:item.href,targetId:`tour-nav-${item.href.replace(/^\/app\//, '').replaceAll('/', '-')}`,titleKey:item.labelKey,bodyKey:item.descriptionKey}));},[access]);
 const steps=useMemo<TourStep[]>(()=>[{key:'welcome'},...featureSteps,{key:'mobileNav'},{key:'search',targetId:'tour-search'},{key:'offline',targetId:'tour-offline'},{key:'finish'}],[featureSteps]);
 const step=steps[Math.min(index,steps.length-1)]; const isFirst=index===0; const isLast=index>=steps.length-1;
 const measure=useCallback(()=>{if(window.matchMedia('(max-width: 639px)').matches||!step?.targetId){setRect(null);return;}const el=document.getElementById(step.targetId);if(!el){setRect(null);return;}const b=el.getBoundingClientRect();if(!b.width||!b.height){setRect(null);return;}setRect({top:b.top,left:b.left,width:b.width,height:b.height});},[step?.targetId]);
 useLayoutEffect(()=>{if(tourOpen)measure();},[tourOpen,measure]);
 useEffect(()=>{if(!tourOpen)return;const fn=()=>measure();window.addEventListener('resize',fn);window.addEventListener('scroll',fn,true);return()=>{window.removeEventListener('resize',fn);window.removeEventListener('scroll',fn,true);};},[tourOpen,measure]);
 useEffect(()=>{if(!tourOpen)return;const fn=(e:KeyboardEvent)=>{if(e.key==='Escape')closeTour();if(e.key==='ArrowRight')setIndex(i=>Math.min(i+1,steps.length-1));if(e.key==='ArrowLeft')setIndex(i=>Math.max(i-1,0));};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn);},[tourOpen,closeTour,steps.length]);
 useEffect(()=>{if(tourOpen)setIndex(0);},[tourOpen]);
 if(!tourOpen||!step)return null;
 const next=()=>isLast?completeTour():setIndex(i=>i+1); const back=()=>setIndex(i=>Math.max(i-1,0));
 const vw=typeof window!=='undefined'?window.innerWidth:1200;const vh=typeof window!=='undefined'?window.innerHeight:800;const mobile=vw<640;const width=Math.min(360,vw-24);
 let cardStyle:React.CSSProperties;
 if(mobile)cardStyle={position:'fixed',left:'50%',bottom:'calc(12px + env(safe-area-inset-bottom))',width,maxHeight:'calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom))',transform:'translateX(-50%)',overflowY:'auto'};
 else if(rect){const h=Math.min(300,vh-24);const below=vh-(rect.top+rect.height);const wanted=below>h+18?rect.top+rect.height+14:rect.top-h-14;const top=Math.max(12,Math.min(wanted,vh-h-12));const left=Math.min(Math.max(12,rect.left+rect.width/2-width/2),Math.max(12,vw-width-12));cardStyle={position:'fixed',top,left,width,maxHeight:'calc(100dvh - 24px)',overflowY:'auto'};}
 else cardStyle={position:'fixed',top:'50%',left:'50%',width,maxHeight:'calc(100dvh - 24px)',transform:'translate(-50%, -50%)',overflowY:'auto'};
 const title=step.titleKey?t(step.titleKey):t(`tour.${step.key}.title`);const body=step.bodyKey?t(step.bodyKey):t(`tour.${step.key}.body`);
 const progress=t('tour.stepOf','Step {n} of {total}').replace('{n}',String(index+1)).replace('{total}',String(steps.length));
 return <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label={t('tour.welcome.title')}>
 {rect&&!mobile?<div className="pointer-events-none absolute rounded-xl ring-2 ring-primary transition-all duration-300" style={{top:rect.top-6,left:rect.left-6,width:rect.width+12,height:rect.height+12,boxShadow:'0 0 0 9999px rgba(2, 12, 8, 0.72)'}}/>:<div className="absolute inset-0 bg-[rgba(2,12,8,0.72)] backdrop-blur-sm"/>}
 <div style={cardStyle} className="animate-fade-up rounded-2xl border border-border bg-card p-4 shadow-float sm:p-5">
 <div className="mb-3 flex items-start justify-between gap-3"><span className="text-[11px] font-semibold uppercase tracking-wider text-primary">{progress}</span><button onClick={closeTour} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted" aria-label={t('tour.skip')}><X className="h-4 w-4"/></button></div>
 <h3 className="font-display text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
 <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index+1} aria-label={progress}><div className="h-full rounded-full bg-primary transition-all duration-300" style={{width:`${(index+1)/steps.length*100}%`}}/></div>
 <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">{!isFirst&&<Button variant="ghost" size="sm" onClick={back} className="min-h-touch w-full rounded-full sm:w-auto"><ArrowLeft className="mr-1.5 h-3.5 w-3.5"/>{t('tour.back')}</Button>}<Button size="sm" onClick={next} className="min-h-touch w-full rounded-full sm:w-auto">{isLast?<><Check className="mr-1.5 h-3.5 w-3.5"/>{t('tour.done')}</>:<>{t('tour.next')}<ArrowRight className="ml-1.5 h-3.5 w-3.5"/></>}</Button></div>
 {isFirst&&<button onClick={completeTour} className="mt-3 min-h-touch w-full text-center text-xs text-muted-foreground hover:text-foreground">{t('tour.skip')}</button>}
 </div></div>;
}