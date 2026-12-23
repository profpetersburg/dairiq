'use client';
import { useEffect, useState } from 'react';
import { ClipboardCheck, ShieldCheck, BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePreferences } from '@/lib/preferences-context';
import { driverTourEligible } from '@/lib/driver-workspace';

export function DriverPendingTour({ driverId, status, onVerification }: { driverId: string; status: string; onVerification: () => void }) {
  const { language } = usePreferences();
  const [open, setOpen] = useState(false);
  const key = 'dairiq-driver-pending-tour-v1:' + driverId;
  useEffect(() => {
    if (!driverTourEligible(status)) { setOpen(false); return; }
    try { if (localStorage.getItem(key)) return; } catch {}
    setOpen(true);
  }, [key, status]);
  const dismiss = () => {
    setOpen(false);
    try { localStorage.setItem(key, '1'); } catch {}
  };
  const sw = language === 'sw';
  const steps = [
    [ClipboardCheck, sw ? 'Kagua hati zako' : 'Review your documents', sw ? 'Angalia picha na hati zako kwenye wasifu.' : 'Check your selfie, vehicle photo and required documents in your profile.'],
    [ShieldCheck, sw ? 'Fuatilia uthibitishaji' : 'Track verification', sw ? 'Angalia hali na maoni kwenye maelezo ya uthibitishaji.' : 'Open Verification details for your status and any feedback from DairiQ.'],
    [BellRing, sw ? 'Anza baada ya kuidhinishwa' : 'Start after approval', sw ? 'Kazi, mapato na historia huonekana baada ya kuidhinishwa.' : 'Jobs, earnings and delivery history become available only after your driver account is approved.'],
  ] as const;
  return <Dialog open={open && driverTourEligible(status)} onOpenChange={value => { if (!value) dismiss(); }}>
    <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl">
      <DialogHeader><DialogTitle>{sw ? 'Karibu kwenye DairiQ Driver' : 'Welcome to DairiQ Driver'}</DialogTitle>
        <DialogDescription>{sw ? 'Ombi lako linasubiri uthibitishaji.' : 'Your application is pending verification. Here is what happens next.'}</DialogDescription></DialogHeader>
      <div className="space-y-4">{steps.map(([Icon,title,body]) => <div key={title} className="flex items-start gap-3"><Icon className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden/><div><p className="font-semibold">{title}</p><p className="text-sm text-muted-foreground">{body}</p></div></div>)}</div>
      <div className="grid gap-2"><Button className="min-h-touch rounded-full" onClick={() => { dismiss(); onVerification(); }}>{sw ? 'Angalia uthibitishaji' : 'View verification'}</Button><Button variant="outline" className="min-h-touch rounded-full" onClick={dismiss}>{sw ? 'Nimeelewa' : 'Got it'}</Button></div>
    </DialogContent>
  </Dialog>;
}
