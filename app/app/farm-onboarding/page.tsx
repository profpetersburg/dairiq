'use client';
import { useEffect,useRef,useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2,CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';
import { KENYA_COUNTIES,townsForCounty } from '@/lib/kenya-locations';
import { parseFarmSignupDraft,farmSignupDestination } from '@/lib/signup-journey';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';

export default function FarmOnboarding(){
 const {user}=useAuth();const {farms,farm,refreshFarms,isPlatformAdmin,isSupplier,isVeterinarian,hasDriverProfile}=useFarm();
 const {language}=usePreferences();const sw=language==='sw';const router=useRouter();
 const [draft]=useState(()=>parseFarmSignupDraft(user?.user_metadata?.dairiq_farm_setup));
 const [name,setName]=useState(draft?.name??''); const [county,setCounty]=useState(draft?.county??''); const [town,setTown]=useState(draft?.town??'');
 const id=useRef(draft?.id??'');const attempted=useRef(false),locked=useRef(false);
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const valid=Boolean(name.trim()&&name.trim().length<=200&&KENYA_COUNTIES.includes(county)&&townsForCounty(county).includes(town));
 const otherRole=isPlatformAdmin||isSupplier||isVeterinarian||hasDriverProfile;
 const save=async()=>{
  if(!user||!valid||locked.current||otherRole)return;
  if(farm||farms.length){router.replace(farmSignupDestination(draft));return}
  locked.current=true;setBusy(true);setError('');
  try{
   // The existing farms BEFORE INSERT trigger creates the organisation in the same
   // transaction. Keep a stable UUID from signup to prevent duplicate retry inserts.
   if(!id.current)id.current=crypto.randomUUID();
   const {data:existing,error:lookupError}=await supabase.from('farms').select('id').eq('user_id',user.id).limit(1).maybeSingle();
   if(lookupError)throw lookupError;
   if(!existing){
    const {error:insertError}=await supabase.from('farms').insert({id:id.current,name:name.trim(),county,town,location:town,country:'Kenya',currency:'KES',timezone:'Africa/Nairobi',user_id:user.id});
    if(insertError){
      const {data:confirmed,error:confirmError}=await supabase.from('farms').select('id').eq('id',id.current).eq('user_id',user.id).maybeSingle();
      if(confirmError||!confirmed)throw insertError;
    }
   }
   // Metadata is a recovery draft, not a source of permissions. Clear the draft
   // once a durable farm exists; never update or overwrite an existing farm.
   if(draft)await supabase.auth.updateUser({data:{dairiq_farm_setup:null}});
   await refreshFarms();
   router.replace(farmSignupDestination(draft));
  }catch{setError(sw?'Haikuwezekana kuhifadhi shamba. Taarifa zako zimehifadhiwa hapa; jaribu tena.':'We could not finish farm setup. Your details are still here; please try again.')}
  finally{locked.current=false;setBusy(false)}
 };
 useEffect(()=>{
  if(otherRole){router.replace('/app/dashboard');return}
  if(farm||farms.length){router.replace(farmSignupDestination(draft));return}
  if(user&&draft&&valid&&!attempted.current){attempted.current=true;void save()}
 },[user?.id,otherRole,farms.length,farm?.id,draft,valid]); // eslint-disable-line react-hooks/exhaustive-deps
 if(otherRole||farm||farms.length)return <div role="status" className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin"/></div>;
 return <section className="mx-auto max-w-xl space-y-5 rounded-3xl border bg-card p-5 shadow-sm sm:p-8">
  <div><p className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary"><CheckCircle2 className="h-5 w-5"/>{sw?'Akaunti imeundwa':'Account created'}</p><h1 className="font-display text-2xl font-bold">{sw?'Sanidi shamba lako':'Set up your farm'}</h1><p className="mt-2 text-sm text-muted-foreground">{sw?'Taarifa hizi zitatumika kwenye dashibodi yako.':'Your signup details will be used to create your farm and open your dashboard.'}</p></div>
  <form className="space-y-4" onSubmit={e=>{e.preventDefault();void save()}}>
    <div className="space-y-2"><Label htmlFor="farm-name">{sw?'Jina la shamba':'Farm name'}</Label><Input id="farm-name" value={name} maxLength={200} onChange={e=>setName(e.target.value)} disabled={busy} required/></div>
    <div className="space-y-2"><Label htmlFor="farm-county">{sw?'Kaunti':'County'}</Label><Select value={county} disabled={busy} onValueChange={v=>{setCounty(v);setTown('')}}><SelectTrigger id="farm-county"><SelectValue placeholder={sw?'Chagua kaunti':'Select county'}/></SelectTrigger><SelectContent>{KENYA_COUNTIES.map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-2"><Label htmlFor="farm-town">{sw?'Mji':'Town'}</Label><Select value={town} disabled={busy||!county} onValueChange={setTown}><SelectTrigger id="farm-town"><SelectValue placeholder={sw?'Chagua mji':'Select town'}/></SelectTrigger><SelectContent>{townsForCounty(county).map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
    {error&&<p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
    <Button className="min-h-touch w-full rounded-full" type="submit" disabled={busy||!valid}>{busy&&<Loader2 className="mr-2 h-4 w-4 animate-spin"/>}{busy?(sw?'Inahifadhi…':'Creating your farm…'):(sw?'Fungua shamba langu':'Open my farm')}</Button>
  </form>
 </section>
}
