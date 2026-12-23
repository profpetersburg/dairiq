'use client';
import { useEffect,useState } from 'react';
import { ClipboardCheck, ShieldCheck, BellRing } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog';
import { usePreferences } from '@/lib/preferences-context';
import { pendingPartnerTour } from '@/lib/signup-journey';
export function PartnerPendingGuide({role,id,status}:{role:'supplier'|'veterinarian';id:string;status:string}) {
 const {language}=usePreferences(), sw=language==='sw';const [open,setOpen]=useState(false);
 const key='dairiq-'+role+'-pending-guide-v1:'+id;
 useEffect(()=>{if(!pendingPartnerTour(role,status)){setOpen(false);return}try{if(localStorage.getItem(key))return}catch{}setOpen(true)},[role,status,key]);
 const dismiss=()=>{setOpen(false);try{localStorage.setItem(key,'1')}catch{}};
 const steps=sw?['Kagua maelezo na hati ulizotuma.','Fuatilia hali ya uthibitishaji na maoni kwenye ombi lako.','Dashibodi kamili itapatikana baada ya idhini.']:['Review your submitted details and documents.','Track verification and any feedback in your application.','Your full workspace opens once approval is confirmed.'];
 return <Dialog open={open&&pendingPartnerTour(role,status)} onOpenChange={v=>{if(!v)dismiss()}}><DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl"><DialogHeader><DialogTitle>{sw?'Ombi limepokelewa':'Application submitted'}</DialogTitle><DialogDescription>{sw?'Ombi lako linasubiri uthibitishaji.':'Your application is pending verification. Here is what happens next.'}</DialogDescription></DialogHeader><div className="space-y-4">{[ClipboardCheck,ShieldCheck,BellRing].map((Icon,i)=><div key={i} className="flex items-start gap-3"><Icon className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden/><p className="text-sm">{steps[i]}</p></div>)}</div><Button className="min-h-touch rounded-full" onClick={dismiss}>{sw?'Nimeelewa':'Got it'}</Button></DialogContent></Dialog>;
}
