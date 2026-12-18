'use client';
import { Switch } from '@/components/ui/switch';
import { formatMoney, type DeliveryDriver } from '@/lib/marketplace';
import { usePreferences } from '@/lib/preferences-context';
import { Power, Truck, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
export function DutyCard({ driver, range, count, net, currency, busy, online, onToggle }: {driver:DeliveryDriver;range:number|null;count:number|null;net:number|null;currency:string;busy:boolean;online:boolean;onToggle:()=>void}) {
  const {t}=usePreferences();const on=driver.availability!=='OFF_DUTY';
  return <section className="rounded-[1.25rem] border bg-card p-5 shadow-sm">
    <div className="flex items-center justify-between gap-3"><div><h2 className="font-display text-lg font-bold">{t(on?'mp.drv.ui.onDuty':'mp.drv.ui.offDuty')}</h2><p className="mt-1 text-sm text-muted-foreground">{on&&range!=null?t('mp.drv.ui.receiving',{km:range}):t(on?'mp.drv.ui.awaiting':'mp.drv.ui.offHint')}</p></div><Switch className="min-h-7" checked={on} disabled={busy||!online||driver.availability==='BUSY'} onCheckedChange={onToggle} aria-label={t('mp.drv.availability')}/></div>
    <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-4"><div><p className="text-xs text-muted-foreground">{t('mp.drv.ui.todayEarnings')}</p><p className="font-display text-lg font-bold tabular-nums break-words">{net==null?'—':formatMoney(net,currency)}</p></div><div><p className="text-xs text-muted-foreground">{t('mp.drv.ui.todayDeliveries')}</p><p className="font-display text-lg font-bold tabular-nums">{count??'—'}</p></div><div><p className="text-xs text-muted-foreground">{t('mp.drv.rating')}</p><p className="flex items-center gap-1 font-display text-lg font-bold tabular-nums">{driver.rating_count?Number(driver.rating_avg).toFixed(1):'—'}<Star aria-hidden className="h-4 w-4 fill-accent text-accent"/></p></div></div>
  </section>;
}
export function IdleCard({on,range,share,busy,online,onToggle,onProfile}:{on:boolean;range:number|null;share:boolean;busy:boolean;online:boolean;onToggle:()=>void;onProfile:()=>void}) {
 const {t}=usePreferences();return <section className="flex min-h-60 flex-col items-center justify-center gap-3 rounded-[1.25rem] border bg-card p-5 text-center shadow-sm">
 <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">{on?<Truck/>:<Power/>}</span>
 <h2 className="font-display text-xl font-bold">{t(on?'mp.drv.ui.looking':'mp.drv.ui.offDuty')}</h2><p className="max-w-sm text-sm text-muted-foreground">{on&&range!=null?t('mp.drv.ui.lookingRange',{km:range}):t(on?'mp.drv.ui.awaiting':'mp.drv.ui.offHint')}</p>
 {!on&&(!share?<Button variant="outline" className="min-h-11 rounded-full" onClick={onProfile}>{t('mp.drv.ui.enableLocation')}</Button>:<Button className="min-h-14 rounded-full bg-accent text-accent-foreground hover:bg-accent/90 w-full max-w-xs" disabled={busy||!online} onClick={onToggle}>{t('mp.drv.ui.goDuty')}</Button>)}
 </section>
}
