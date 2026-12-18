'use client';
import { useState,useRef } from 'react';
import { Dialog,DialogContent,DialogDescription,DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { usePreferences } from '@/lib/preferences-context';
const delays=['TRAFFIC','ROAD_CLOSURE','SUPPLIER_WAIT','RECIPIENT_WAIT'];
const failures=['unreachable','unsafe','damaged','breakdown','other'];
export function ProblemSheet({kind,online,onClose,onSend}:{kind:'delay'|'fail';online:boolean;onClose:()=>void;onSend:(reason:string,details:string,minutes:number)=>Promise<boolean>}) {
 const {t}=usePreferences();const reasons=kind==='delay'?delays:failures;const [reason,setReason]=useState(reasons[0]);const [details,setDetails]=useState('');const [minutes,setMinutes]=useState('30');const [busy,setBusy]=useState(false);const lock=useRef(false);const [error,setError]=useState(false);
 const send=async()=>{if(lock.current||!online)return;if(kind==='delay'&&(!Number.isInteger(Number(minutes))||Number(minutes)<1||Number(minutes)>720||details.trim().length<8)){setError(true);return}lock.current=true;setBusy(true);try{if(await onSend(reason,details.trim(),Number(minutes)))onClose()}finally{lock.current=false;setBusy(false)}};
 return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}><DialogContent className="max-h-[90dvh] overflow-y-auto rounded-2xl">
 <DialogTitle>{t(kind==='delay'?'mp.drv.ui.reportDelay':'mp.drv.failJob')}</DialogTitle><DialogDescription>{t(kind==='delay'?'mp.drv.ui.delayDescription':'mp.drv.ui.failDescription')}</DialogDescription>
 <div role="group" aria-label={t('mp.drv.reason')} className="flex flex-wrap gap-2">{reasons.map(r=><Button key={r} type="button" variant={r===reason?'default':'outline'} className="min-h-11 rounded-full whitespace-normal" aria-pressed={r===reason} disabled={busy} onClick={()=>setReason(r)}>{t('mp.drv.ui.reason.'+r)}</Button>)}</div>
 {kind==='delay'&&<div><Label htmlFor="driver-delay-minutes">{t('mp.drv.ui.delayMinutes')}</Label><Input id="driver-delay-minutes" type="number" min={1} max={720} value={minutes} onChange={e=>setMinutes(e.target.value)}/></div>}
 <div><Label htmlFor="driver-report-details">{t(kind==='delay'?'mp.drv.ui.delayDetails':'mp.drv.ui.details')}</Label><Textarea id="driver-report-details" value={details} onChange={e=>setDetails(e.target.value)}/></div>
 {error&&<p role="alert" className="text-sm text-destructive">{t('mp.drv.ui.delayValidation')}</p>}
 <div className="grid grid-cols-2 gap-2"><Button variant="outline" disabled={busy} onClick={onClose} className="min-h-11 rounded-full">{t('mp.drv.cancelFail')}</Button><Button disabled={busy||!online} onClick={()=>void send()} className="min-h-11 rounded-full" variant={kind==='fail'?'destructive':'default'}>{t(kind==='delay'?'mp.drv.ui.sendReport':'mp.drv.ui.endDelivery')}</Button></div>
 </DialogContent></Dialog>
}
