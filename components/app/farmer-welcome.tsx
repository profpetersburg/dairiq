'use client';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog';
import { Milk,HeartPulse,Beef,Wheat,Wallet } from 'lucide-react';
import { usePreferences } from '@/lib/preferences-context';
import { useFarm } from '@/lib/farm-context';
import { getOnboardingTour } from '@/lib/onboarding-tour-content';
export function FarmerWelcome(){
 const {language,tourOpen,completeTour}=usePreferences();
 const {farm,canAccessFinance}=useFarm();
 const sw=language==='sw';
 if(!farm)return null;
 const guide=getOnboardingTour('farmer',language,canAccessFinance);
 const icons={herd:Beef,milk:Milk,health:HeartPulse,feed:Wheat,finance:Wallet};
 return <Dialog open={tourOpen} onOpenChange={v=>{if(!v)void completeTour()}}>
  <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl">
   <DialogHeader><DialogTitle>{guide.title}</DialogTitle><DialogDescription>{farm.name} · {guide.description}</DialogDescription></DialogHeader>
   <div className="space-y-4">{guide.steps.map(step=>{const Icon=icons[step.key as keyof typeof icons];return <div key={step.key} className="flex items-start gap-3"><Icon className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden/><div><p className="font-semibold">{step.title}</p><p className="text-sm text-muted-foreground">{step.body}</p></div></div>})}</div>
   <Button className="min-h-touch rounded-full" onClick={()=>void completeTour()}>{sw?'Anza':'Get started'}</Button>
  </DialogContent>
 </Dialog>;
}
