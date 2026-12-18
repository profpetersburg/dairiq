'use client';
import { MapPin, Package, Phone, Clock, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { formatMoney, type DriverQueueItem } from '@/lib/marketplace';
import { isActive, nextAction } from './journey';
import { contactPhoneHref } from '@/lib/marketplace-phone';

export function FeeBreakdown({item,offer=false}:{item:DriverQueueItem;offer?:boolean}) {
 const {t}=usePreferences();const money=(v:number)=>formatMoney(v,item.currency);
 const items: [string,number|null|undefined][]=[['baseFee',item.base_fee],['distanceFee',item.distance_fee],['trafficFee',item.traffic_delay_fee],['waitingFee',item.waiting_fee]];
 return <details className="rounded-xl border p-3"><summary className="flex min-h-11 cursor-pointer items-center font-medium text-sm">{t(offer?'mp.drv.ui.feeCalc':'mp.drv.ui.feeBreakdown')}</summary><dl className="space-y-2 text-sm">
 {!offer&&<div className="flex justify-between"><dt>{t('mp.drv.orderValue')}</dt><dd>{money(item.total_amount)}</dd></div>}
 {items.filter(([,v])=>v!=null).map(([key,v])=><div className="flex justify-between gap-2" key={key}><dt className="text-muted-foreground">{t('mp.drv.ui.'+key)}</dt><dd className="tabular-nums">{money(Number(v))}</dd></div>)}
 {Number(item.rural_return_km)>0&&<div className="flex justify-between"><dt>{t('mp.drv.ui.ruralDistance')}</dt><dd>{item.rural_return_km} km</dd></div>}
 {item.billable_distance_km!=null&&<div className="flex justify-between"><dt>{t('mp.drv.ui.billableDistance')}</dt><dd>{item.billable_distance_km} km</dd></div>}
 </dl></details>;
}
function JobContact({phone,kind}:{phone:string|null|undefined;kind:'buyer'|'supplier'}) {
 const {t}=usePreferences();
 const href=contactPhoneHref(phone);
 return href?<Button asChild variant="outline" className="mt-3 min-h-11 rounded-full"><a href={href}><Phone className="mr-2 h-4 w-4" aria-hidden/>{t(kind==='supplier'?'mp.drv.ui.callSupplier':'mp.drv.ui.callBuyer')}</a></Button>:
 <p className="mt-2 text-xs text-muted-foreground">{t(kind==='supplier'?'mp.drv.ui.supplierPhoneUnavailable':'mp.drv.ui.buyerPhoneUnavailable')}</p>;
}
export function JobCard({item,online,busy,onReport,onProof,proof}:{item:DriverQueueItem;online:boolean;busy:boolean;onReport:(kind:'delay'|'fail')=>void;onProof:()=>void;proof:boolean}) {
 const {t}=usePreferences();const step=nextAction(item).step; const stages=['accepted','toSupplier','collectStep','toBuyer','handover'];const supplier=step<=2;
 return <section className="space-y-4 rounded-[1.25rem] border bg-card p-5 shadow-sm">
 <div className="flex justify-between gap-3"><div className="min-w-0"><h2 className="font-display text-lg font-bold break-words">{item.order_number}</h2><p className="text-sm text-muted-foreground">{item.supplier_name}</p></div><div className="text-right"><p className="font-display text-lg font-bold tabular-nums">{item.fee_to_driver==null?'—':formatMoney(item.fee_to_driver,item.currency)}</p><p className="text-xs text-muted-foreground">{t('mp.drv.ui.expectedGross')}</p></div></div>
 <div role="status" aria-label={t('mp.drv.ui.progress',{step:step+1,label:t('mp.drv.ui.'+stages[step])})} className="grid grid-cols-5 gap-1.5">
 {stages.map((s,i)=><div key={s} className="min-w-0"><div className={'h-2 rounded-full '+(i<step?'bg-primary':i===step?'bg-accent':'bg-muted')}/><p className={'mt-1 text-xs break-words '+(i===step?'font-bold':'text-muted-foreground')}>{t('mp.drv.ui.'+s)}</p></div>)}</div>
 <div className={'rounded-xl border p-3 '+(supplier?'border-primary bg-primary/5':'')}><p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><Package className="h-4 w-4"/>{t('mp.drv.ui.collectFrom')}</p><p className="mt-1 font-semibold">{item.supplier_name}</p><p className="text-sm text-muted-foreground">{item.supplier_address??'—'}</p>{isActive(item)&&<JobContact kind="supplier" phone={item.supplier_phone}/>}</div>
 <div className={'rounded-xl border p-3 '+(!supplier?'border-primary bg-primary/5':'')}><p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><MapPin className="h-4 w-4"/>{t('mp.drv.dropoff')}</p><p className="mt-1 font-semibold">{item.delivery_address??t('mp.trk.noDestination')}</p>{item.delivery_instructions&&<p className="mt-2 text-sm">{item.delivery_instructions}</p>}{isActive(item)&&<JobContact kind="buyer" phone={item.recipient_phone}/>}</div>
 {item.journey_stage==='AT_SUPPLIER'&&<p role="status" className={'rounded-xl p-3 text-sm '+(item.order_status==='DISPATCHED'?'bg-success/10 text-success':'bg-warning/10 text-warning')}>{t(item.order_status==='DISPATCHED'?'mp.drv.ui.goodsReady':'mp.drv.ui.goodsNotReady')}</p>}
 {item.journey_stage==='AT_BUYER'&&proof&&<Button className="min-h-11 rounded-full w-full" variant="outline" disabled={!online||busy} onClick={onProof}>{t('mp.drv.ui.updateProof')}</Button>}
 <FeeBreakdown item={item}/>
 <div className="grid grid-cols-2 gap-2"><Button variant="outline" className="min-h-11 rounded-full whitespace-normal" disabled={!online||busy} onClick={()=>onReport('delay')}><Clock className="mr-1 h-4 w-4 shrink-0"/>{t('mp.drv.ui.reportDelay')}</Button><Button variant="outline" className="min-h-11 rounded-full whitespace-normal border-destructive text-destructive" disabled={!online||busy} onClick={()=>onReport('fail')}><AlertTriangle className="mr-1 h-4 w-4 shrink-0"/>{t('mp.drv.failJob')}</Button></div>
 </section>;
}
