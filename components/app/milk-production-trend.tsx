'use client';

import { useState } from 'react';
import { Droplets, TrendingUp } from 'lucide-react';
import { milkTrendAxis, milkTrendSummary, type MilkTrendPoint, type MilkTrendRange } from '@/lib/milk-trend';

type Props = {
 points:MilkTrendPoint[];
 range:MilkTrendRange;
 locale:string;
 t:(key:string,params?:Record<string,string|number>)=>string;
};
export function MilkProductionTrend({points,range,locale,t}:Props) {
 const [selectedKey,setSelectedKey]=useState<string|null>(null);
 const summary=milkTrendSummary(points);
 const selected=points.find(p=>p.key===selectedKey)??points.find(p=>p.isCurrent)??points[points.length-1];
 const axis=milkTrendAxis(Math.max(...points.map(p=>p.litres),0));
 const axisFormat=new Intl.NumberFormat(locale,{maximumFractionDigits:2,notation:'compact'});
 const litres=(value:number)=>new Intl.NumberFormat(locale,{minimumFractionDigits:1,maximumFractionDigits:1}).format(value)+' L';
 const averageLabel=range==='7d'?t('milk.trendAvgDay'):range==='30d'?t('milk.trendAvg3Days'):t('milk.trendAvgMonth');
 if(!summary.hasRecords) return (
  <div className="rounded-2xl border border-dashed border-border bg-muted/25 px-4 py-12 text-center">
   <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Droplets className="h-6 w-6" aria-hidden="true"/></span>
   <p className="font-medium">{t('milk.trendEmptyTitle')}</p>
   <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{t('milk.trendEmptyBody')}</p>
  </div>
 );
 return (
  <div className="space-y-5">
   <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
    <div className="min-w-0 rounded-2xl border border-primary/15 bg-primary/5 p-3 sm:p-4">
     <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Droplets className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true"/>{t('milk.trendTotal')}</p>
     <p className="mt-1 break-words font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl" data-numeric>{litres(summary.total)}</p>
    </div>
    <div className="min-w-0 rounded-2xl border border-border/80 bg-muted/30 p-3 sm:p-4">
     <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><TrendingUp className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true"/>{averageLabel}</p>
     <p className="mt-1 break-words font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl" data-numeric>{litres(summary.average)}</p>
    </div>
   </div>
   <div className="rounded-2xl border border-border/70 bg-background p-3 sm:p-5">
    {selected && <div className="mb-4 flex min-h-[3.5rem] items-center justify-between gap-3 rounded-xl bg-muted/40 px-3 py-2.5" aria-live="polite">
     <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{selected.isCurrent&&range==='7d'?t('common.today'):t('milk.trendSelected')}</p>
      <p className="break-words text-sm font-medium">{selected.detailLabel}</p>
     </div>
     <p className="max-w-[45%] shrink-0 break-words text-right font-display text-base font-semibold sm:text-lg" data-numeric>{selected.hasRecords?litres(selected.litres):t('milk.trendNoRecord')}</p>
    </div>}
    <div className="grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] gap-1 sm:grid-cols-[3.25rem_minmax(0,1fr)] sm:gap-2">
     <div aria-hidden="true" className="flex h-44 flex-col justify-between text-right text-[10px] tabular-nums text-muted-foreground sm:h-56 sm:text-xs">
      <span>{axisFormat.format(axis)} L</span><span>{axisFormat.format(axis/2)} L</span><span>0 L</span>
     </div>
     <div className="relative min-w-0" role="group" aria-label={t('milk.trendChartLabel')}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-44 flex-col justify-between sm:h-56">
       <div className="border-t border-dashed border-border"/><div className="border-t border-dashed border-border"/><div className="border-t border-border"/>
      </div>
      <div className={`relative grid gap-0.5 sm:gap-2 ${range==='7d'?'grid-cols-7':range==='30d'?'grid-cols-10':'grid-cols-6'}`}>
       {points.map(point=>{
        const active=selected?.key===point.key;
        const value=point.hasRecords?litres(point.litres):t('milk.trendNoRecord');
        return <button key={point.key} type="button" aria-pressed={active}
         aria-label={point.detailLabel+': '+value}
         onClick={()=>setSelectedKey(point.key)}
         className="group flex min-w-0 flex-col items-center rounded-lg text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
         <span className="relative flex h-44 w-full items-end justify-center sm:h-56">
          {point.hasRecords&&point.litres>0?<svg aria-hidden="true" className="block h-full w-full max-w-14 overflow-hidden" viewBox="0 0 100 100" preserveAspectRatio="none"><rect x="14" y={100-Math.min(100,Math.max(1,point.litres/axis*100))} width="72" height={Math.min(100,Math.max(1,point.litres/axis*100))} rx="5" className={active?'fill-primary':point.isCurrent?'fill-brand-400':'fill-brand-300 group-hover:fill-brand-500'} /></svg>:
           <span aria-hidden="true" className={`w-[70%] max-w-12 border-t-2 ${point.hasRecords?'border-primary/60':'border-dashed border-muted-foreground/40'}`}/>}
         </span>
         <span className={`mt-2 flex min-h-8 w-full flex-col items-center gap-1 break-normal text-[10px] leading-tight sm:text-xs ${active?'font-semibold text-primary':'text-muted-foreground'}`}>
          <span className="max-w-full break-words whitespace-normal">{point.label}</span>
          {point.isCurrent&&<span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true"/>}
         </span>
        </button>;
       })}
      </div>
     </div>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
     <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true"/>{t('milk.trendCurrent')}</span><span className="inline-flex items-center gap-1.5"><span className="w-3 border-t-2 border-dashed border-muted-foreground/60" aria-hidden="true"/>{t('milk.trendNoRecord')}</span></span>
     <span>{t('milk.trendTapHint')}</span>
    </div>
   </div>
   <p className="text-xs text-muted-foreground">{t('milk.trendAverageNote')}</p>
  </div>
 );
}
