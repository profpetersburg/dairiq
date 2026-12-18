'use client';
import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { type DriverQueueItem, formatMoney } from '@/lib/marketplace';
import { FeeBreakdown } from './job-card';
import { offerSeconds } from './journey';
export function OfferDialog({item,online,busy,onRespond,onExpired}:{item:DriverQueueItem;online:boolean;busy:boolean;onRespond:(action:'ACCEPT'|'DECLINE')=>void;onExpired:()=>void}) {
 const {t}=usePreferences();const [now,setNow]=useState(Date.now);
 const seconds=offerSeconds(item,now);
 useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),250);return()=>window.clearInterval(id)},[]);
 useEffect(()=>{if(seconds===0&&!busy)onExpired()},[seconds,busy,onExpired]);
 const blocked=!online||busy||seconds===0;const percent=seconds==null?1:Math.min(1,seconds/90);
 return <Dialog.Root open>
 <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/60"/>
 <Dialog.Content onEscapeKeyDown={e=>e.preventDefault()} onPointerDownOutside={e=>e.preventDefault()} onInteractOutside={e=>e.preventDefault()} className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[95dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl sm:bottom-auto sm:left-1/2 sm:right-auto sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
 <div className="space-y-4">
 {seconds!=null&&<div className="relative mx-auto grid h-20 w-20 place-items-center"><svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="40" cy="40" r="34" fill="none" stroke="currentColor" strokeWidth="7" className="text-muted"/><circle cx="40" cy="40" r="34" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeDasharray={213.63} strokeDashoffset={213.63*(1-percent)} className="text-primary motion-safe:transition-all"/></svg><span className="font-display text-2xl font-bold tabular-nums">{seconds}</span></div>}
 <div className="text-center"><Dialog.Title className="font-display text-xl font-bold">{t('mp.drv.ui.newRequest')}</Dialog.Title><Dialog.Description className="text-sm text-muted-foreground">{t(seconds==null?'mp.drv.ui.respondRequest':'mp.drv.ui.acceptBefore')}</Dialog.Description></div>
 <div className="rounded-2xl bg-primary/10 p-4 text-center"><p className="text-sm text-muted-foreground">{t('mp.drv.ui.expectedGross')}</p><p className="font-display text-3xl font-bold tabular-nums">{item.fee_to_driver==null?'—':formatMoney(item.fee_to_driver,item.currency)}</p>{item.outbound_distance_km!=null&&<p className="text-sm text-muted-foreground">{item.outbound_distance_km} km · {t('mp.drv.ui.deliveryDistance')}</p>}</div>
 <div className="space-y-3 border-l-2 border-primary/30 pl-4"><div><p className="text-xs text-muted-foreground">{t('mp.drv.ui.collectFrom')}</p><p className="font-semibold">{item.supplier_name}</p><p className="text-sm text-muted-foreground">{item.supplier_address??'—'}</p></div><div><p className="text-xs text-muted-foreground">{t('mp.drv.dropoff')}</p><p className="font-medium">{item.delivery_address??'—'}</p></div></div>
 <FeeBreakdown item={item} offer/>
 <div className="grid grid-cols-2 gap-3"><Button disabled={blocked} onClick={()=>onRespond('DECLINE')} variant="outline" className="h-14 rounded-full border-destructive text-destructive">{t('mp.drv.declineJob')}</Button><Button disabled={blocked} onClick={()=>onRespond('ACCEPT')} className="h-14 rounded-full bg-accent text-accent-foreground hover:bg-accent/90">{t('mp.drv.ui.accept')}</Button></div>
 {!online&&<p role="status" className="text-center text-sm text-warning">{t('mp.drv.ui.reconnect')}</p>}
 </div></Dialog.Content></Dialog.Portal></Dialog.Root>
}
