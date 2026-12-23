'use client';
import { useEffect,useState } from 'react';
import { Store,MapPin,PackageCheck,Stethoscope,ShieldCheck,CalendarCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog';
import { usePreferences } from '@/lib/preferences-context';
import { pendingPartnerTour } from '@/lib/signup-journey';
import { getOnboardingTour } from '@/lib/onboarding-tour-content';

export function PartnerPendingGuide({role,id,status}:{role:'supplier'|'veterinarian';id:string;status:string}) {
 const {language}=usePreferences(),sw=language==='sw';
 const [open,setOpen]=useState(false);
 // Version 2 replaces the generic verification wording; pending applicants can see it once.
 const key='dairiq-'+role+'-pending-guide-v2:'+id;
 const eligible=pendingPartnerTour(role,status);
 useEffect(()=>{
  if(!eligible){setOpen(false);return}
  try{if(localStorage.getItem(key))return}catch{}
  setOpen(true)
 },[eligible,key]);
 const dismiss=()=>{setOpen(false);try{localStorage.setItem(key,'1')}catch{}};
 if(!eligible)return null;
 const guide=getOnboardingTour(role,language);
 const icons=role==='supplier'?[Store,MapPin,PackageCheck]:[Stethoscope,ShieldCheck,CalendarCheck];
 return <>
  <div className="flex justify-end"><Button variant="outline" className="min-h-touch rounded-full" onClick={()=>setOpen(true)}>{sw?'Mwongozo wa ombi':'Application guide'}</Button></div>
  <Dialog open={open&&eligible} onOpenChange={v=>{if(!v)dismiss()}}>
   <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl">
    <DialogHeader><DialogTitle>{guide.title}</DialogTitle><DialogDescription>{guide.description}</DialogDescription></DialogHeader>
    <div className="space-y-4">{guide.steps.map((step,i)=>{const Icon=icons[i];return <div key={step.key} className="flex items-start gap-3"><Icon className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden/><div><p className="font-semibold">{step.title}</p><p className="text-sm text-muted-foreground">{step.body}</p></div></div>})}</div>
    <Button className="min-h-touch rounded-full" onClick={dismiss}>{sw?'Nimeelewa':'Got it'}</Button>
   </DialogContent>
  </Dialog>
 </>;
}
