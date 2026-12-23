'use client';
import { useEffect, useState } from 'react';
import { ClipboardCheck, ShieldCheck, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePreferences } from '@/lib/preferences-context';
import { driverTourEligible } from '@/lib/driver-workspace';
import { getOnboardingTour } from '@/lib/onboarding-tour-content';

export function DriverPendingTour({ driverId, status, onVerification }: { driverId: string; status: string; onVerification: () => void }) {
  const { language } = usePreferences();
  const [open, setOpen] = useState(false);
  const key = 'dairiq-driver-pending-tour-v1:' + driverId;
  const eligible=driverTourEligible(status);
  useEffect(() => {
    if (!eligible) { setOpen(false); return; }
    try { if (localStorage.getItem(key)) return; } catch {}
    setOpen(true);
  }, [key, eligible]);
  const dismiss = () => {
    setOpen(false);
    try { localStorage.setItem(key, '1'); } catch {}
  };
  if(!eligible)return null;
  const sw = language === 'sw';
  const guide=getOnboardingTour('driver',language);
  const icons=[ClipboardCheck,ShieldCheck,Truck];
  return <>
   <div className="mb-3 flex justify-end"><Button variant="outline" className="min-h-touch rounded-full" onClick={()=>setOpen(true)}>{sw?'Mwongozo wa ombi':'Application guide'}</Button></div>
   <Dialog open={open && eligible} onOpenChange={value => { if (!value) dismiss(); }}>
    <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl">
      <DialogHeader><DialogTitle>{guide.title}</DialogTitle><DialogDescription>{guide.description}</DialogDescription></DialogHeader>
      <div className="space-y-4">{guide.steps.map((step,i)=>{const Icon=icons[i];return <div key={step.key} className="flex items-start gap-3"><Icon className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden/><div><p className="font-semibold">{step.title}</p><p className="text-sm text-muted-foreground">{step.body}</p></div></div>})}</div>
      <div className="grid gap-2"><Button className="min-h-touch rounded-full" onClick={() => { dismiss(); onVerification(); }}>{sw ? 'Angalia uthibitishaji' : 'View verification'}</Button><Button variant="outline" className="min-h-touch rounded-full" onClick={dismiss}>{sw ? 'Nimeelewa' : 'Got it'}</Button></div>
    </DialogContent>
   </Dialog>
  </>;
}
