'use client';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog';
import { Milk,HeartPulse,Beef } from 'lucide-react';
import { usePreferences } from '@/lib/preferences-context';
import { useFarm } from '@/lib/farm-context';
export function FarmerWelcome(){const {language,tourOpen,completeTour}=usePreferences();const {farm}=useFarm();const sw=language==='sw';
 if(!farm)return null;
 const steps=sw?['Ongeza ng’ombe wako kwenye kundi.','Rekodi maziwa kila siku.','Fuatilia afya na uzalishaji kwenye dashibodi.']:['Add your cattle to the herd.','Record daily milk production.','Track health, breeding and farm performance from your dashboard.'];
 return <Dialog open={tourOpen} onOpenChange={v=>{if(!v)void completeTour()}}><DialogContent className="w-[calc(100%-2rem)] max-w-md rounded-2xl"><DialogHeader><DialogTitle>{sw?'Karibu kwenye shamba lako':'Welcome to your farm'}</DialogTitle><DialogDescription>{farm.name}</DialogDescription></DialogHeader><div className="space-y-4">{[Beef,Milk,HeartPulse].map((Icon,i)=><div key={i} className="flex gap-3"><Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden/><p className="text-sm">{steps[i]}</p></div>)}</div><Button className="min-h-touch rounded-full" onClick={()=>void completeTour()}>{sw?'Anza':'Get started'}</Button></DialogContent></Dialog>
}
