'use client';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';
import { driverVerificationTone, vehicleLabelKey, type DeliveryDriver, type DriverKycDocument } from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { submittedAfterReview } from './document-rules';

export function VerificationPanel({driver,documents,onBack,onDocuments}:{driver:DeliveryDriver;documents:DriverKycDocument[]|null;onBack:()=>void;onDocuments:()=>void}) {
  const {t,language}=usePreferences();
  const tr=(key:string)=>t('mp.drv.review.'+key);
  const verified=driver.verification_status==='VERIFIED'&&driver.is_active;
  const date=(value:string|null)=>value?new Date(value).toLocaleDateString(language==='sw'?'sw-KE':'en-KE',{day:'numeric',month:'short',year:'numeric'}):'—';
  const updatePending=documents?.some(d=>submittedAfterReview(d.created_at,driver.verified_at));
  const details=[
    [tr('name'),driver.full_name], [tr('phone'),driver.phone], [t('mp.drv.vehicleType'),t(vehicleLabelKey(driver.vehicle_type))],
    [t('mp.drv.vehicleRegistration'),driver.vehicle_registration??'—'],
    [tr('location'),[driver.base_town,driver.base_county].filter(Boolean).join(', ')||'—'],
    [tr('submitted'),date(driver.created_at)], [tr('verifiedOn'),date(driver.verified_at)], [tr('expiresOn'),date(driver.verification_expires_at)],
  ];
  return <div className="mx-auto max-w-3xl space-y-4">
    <Button variant="ghost" className="min-h-11 rounded-full" onClick={onBack}><ArrowLeft className="mr-2 h-4 w-4"/>{tr('back')}</Button>
    <section className="space-y-4 rounded-[1.25rem] border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-2"><ShieldCheck className={'h-6 w-6 '+(verified?'text-success':'text-warning')}/><h1 className="font-display text-xl font-bold">{t('mp.drv.ui.verificationDetails')}</h1><Badge variant="outline" className={cn('ml-auto',driverVerificationTone(driver.verification_status))}>{t('mp.drv.verification.'+driver.verification_status)}</Badge></div>
      <p className="text-sm text-muted-foreground">{tr(verified?'verified':driver.verification_status==='VERIFIED'?'inactive':driver.verification_status)}</p>
      {updatePending&&<div role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">{tr('updatesPending')}</div>}
      {driver.verification_notes&&<div className="space-y-1 rounded-xl bg-muted p-3"><p className="text-xs font-semibold text-muted-foreground">{tr('notes')}</p><p className="whitespace-pre-wrap break-words text-sm">{driver.verification_notes}</p></div>}
    </section>
    <section className="space-y-4 rounded-[1.25rem] border bg-card p-5 shadow-sm"><h2 className="font-display font-bold">{tr('application')}</h2><dl className="grid grid-cols-2 gap-4">{details.map(([key,value])=><div key={key} className="min-w-0"><dt className="text-xs text-muted-foreground">{key}</dt><dd className="mt-1 break-words text-sm font-medium">{value}</dd></div>)}</dl><Button className="min-h-11 w-full rounded-full" onClick={onDocuments}>{tr('manageDocuments')}</Button></section>
  </div>;
}
