'use client';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';
import { KENYA_COUNTIES,townsForCounty } from '@/lib/kenya-locations';
import { useFarm, type Farm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

export function FarmDetailsEditor({farm}:{farm:Farm}){
 const {refreshFarms,isAdmin}=useFarm();const {language}=usePreferences();const sw=language==='sw';
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [name,setName]=useState(farm.name),[county,setCounty]=useState(farm.county??''),[town,setTown]=useState(farm.town??'');
 const [location,setLocation]=useState(farm.location===farm.town?'':farm.location??'');
 const kenya=farm.country?.trim().toLowerCase()==='kenya';
 const missing=kenya&&(!farm.county||!farm.town);
 const valid=!!name.trim()&&name.trim().length<=200&&(!kenya||(KENYA_COUNTIES.includes(county)&&townsForCounty(county).includes(town)));
 if(!isAdmin)return null;
 const save=async(e:React.FormEvent)=>{e.preventDefault();if(!valid||busy)return;setBusy(true);setError('');
 try{
  const {data,error}=await supabase.from('farms').update({name:name.trim(),...(kenya?{county,town,location:location.trim()||town}:{location:location.trim()})}).eq('id',farm.id).select('id').single();
  if(error||!data)throw error??new Error('No farm updated');
  await refreshFarms();setOpen(false);toast.success(sw?'Taarifa zimehifadhiwa':'Farm details saved');
 }catch{setError(sw?'Imeshindikana kuhifadhi taarifa.':'Could not save farm details. Try again.')}finally{setBusy(false)}};
 return <section id="farm-details" className="scroll-mt-24 rounded-xl border bg-muted/20 p-4 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold">{farm.name}</p><p className="text-sm text-muted-foreground">{missing?(sw?'Chagua kaunti na mji wa shamba lako.':'County and town have not been recorded. Complete your existing farm details here.'):(sw?'Badilisha taarifa za shamba hili.':'Manage the details of your active farm.')}</p></div><Button type="button" variant="outline" className="min-h-touch rounded-full" onClick={()=>setOpen(v=>!v)}>{open?(sw?'Funga':'Close'):missing?(sw?'Kamilisha taarifa':'Complete farm details'):(sw?'Hariri taarifa':'Edit farm details')}</Button></div>
  {open&&<form className="grid gap-3 sm:grid-cols-2" onSubmit={save}>
   <div className="space-y-2 sm:col-span-2"><Label htmlFor="edit-farm-name">{sw?'Jina la shamba':'Farm name'}</Label><Input id="edit-farm-name" value={name} onChange={e=>setName(e.target.value)} maxLength={200} required/></div>
   {kenya&&<><div className="space-y-2"><Label htmlFor="edit-farm-county">{sw?'Kaunti':'County'}</Label><Select value={county} onValueChange={v=>{setCounty(v);setTown('')}}><SelectTrigger id="edit-farm-county"><SelectValue placeholder="Select county"/></SelectTrigger><SelectContent>{KENYA_COUNTIES.map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label htmlFor="edit-farm-town">{sw?'Mji':'Town'}</Label><Select value={town} disabled={!county} onValueChange={setTown}><SelectTrigger id="edit-farm-town"><SelectValue placeholder="Select town"/></SelectTrigger><SelectContent>{townsForCounty(county).map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div></>}
   <div className="space-y-2 sm:col-span-2"><Label htmlFor="edit-farm-location">{sw?'Mahali zaidi (si lazima)':'Additional location details (optional)'}</Label><Input id="edit-farm-location" value={location} onChange={e=>setLocation(e.target.value)}/></div>
   {error&&<p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
   <Button type="submit" className="min-h-touch rounded-full sm:col-span-2" disabled={!valid||busy}>{busy?(sw?'Inahifadhi…':'Saving…'):(sw?'Hifadhi taarifa':'Save farm details')}</Button>
  </form>}
 </section>
}
