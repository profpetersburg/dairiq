'use client';
import { useEffect,useRef,useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2,CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { supabase } from '@/lib/supabase';
import { KENYA_COUNTIES,townsForCounty } from '@/lib/kenya-locations';
import { parseFarmSignupDraft,farmDraftFromMetadata,preferFarmDraft,farmDraftFingerprint,shouldAutoFinishFarmDraft,farmSignupDestination,normalizeKenyanMobile,farmerContactPhone,FARMER_CONTACT_PHONE_KEY,type FarmSignupDraft } from '@/lib/signup-journey';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select,SelectContent,SelectItem,SelectTrigger,SelectValue } from '@/components/ui/select';

type Fields={name:string;county:string;town:string;contactPhone:string};
function readLocalDraft(key:string){try{return parseFarmSignupDraft(sessionStorage.getItem(key)?JSON.parse(sessionStorage.getItem(key)!):null)}catch{return null}}
function cacheDraft(key:string,draft:FarmSignupDraft){try{sessionStorage.setItem(key,JSON.stringify(draft))}catch{}}
function clearLocalDraft(key:string){try{sessionStorage.removeItem(key)}catch{}}

export default function FarmOnboarding(){
 const {user,signOut}=useAuth();const {farms,farm,refreshFarms,isPlatformAdmin,isSupplier,isVeterinarian,hasDriverProfile}=useFarm();
 const {language}=usePreferences();const sw=language==='sw';const router=useRouter();
 const cacheKey='dairiq-farm-setup-pending:'+user?.id;
 const [initial]=useState(()=>{
   const remote=parseFarmSignupDraft(user?.user_metadata?.dairiq_farm_setup);
   const draft=remote??farmDraftFromMetadata(user?.user_metadata,typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'');
   const local=typeof window==='undefined'?null:readLocalDraft(cacheKey);
   return {remote,draft:preferFarmDraft(draft,local)};
 });
 const draft=initial.draft;
 const initialCounty=KENYA_COUNTIES.find(v=>v.toLowerCase()===draft?.county.toLowerCase())??'';
 const initialTown=townsForCounty(initialCounty).find(v=>v.toLowerCase()===draft?.town.toLowerCase())??'';
 const [fields,setFields]=useState<Fields>({name:draft?.name??'',county:initialCounty,town:initialTown,contactPhone:draft?.contactPhone??farmerContactPhone(user?.user_metadata)});
 const fieldsRef=useRef(fields),id=useRef(draft?.id??'');
 const attempted=useRef(false),locked=useRef(false),dirty=useRef(Boolean(draft&&farmDraftFingerprint(draft)!==farmDraftFingerprint(initial.remote)));
 const lastSaved=useRef(farmDraftFingerprint(initial.remote)),queue=useRef<Promise<void>>(Promise.resolve()),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saveStatus,setSaveStatus]=useState<'idle'|'saving'|'saved'|'unsaved'>(initial.remote?'saved':'idle');
 const [recoveredOrgName,setRecoveredOrgName]=useState(false);
 const valid=Boolean(fields.name.trim()&&fields.name.trim().length<=200&&KENYA_COUNTIES.includes(fields.county)&&townsForCounty(fields.county).includes(fields.town)&&normalizeKenyanMobile(fields.contactPhone));
 const otherRole=isPlatformAdmin||isSupplier||isVeterinarian||hasDriverProfile;
 const cancelTimer=()=>{if(timer.current){clearTimeout(timer.current);timer.current=null}};
 const snapshot=(resumeOnly:boolean):FarmSignupDraft=>{
   if(!id.current)id.current=crypto.randomUUID();
   const f=fieldsRef.current;
   return {id:id.current,name:f.name.trim(),county:f.county,town:f.town,contactPhone:f.contactPhone,...(draft?.location?{location:draft.location}:{}),...(draft?.plan?{plan:draft.plan}:{}),...(draft?.cycle?{cycle:draft.cycle}:{}),resumeOnly,savedAt:new Date().toISOString()};
 };
 const persist=async(value:FarmSignupDraft)=>{
   if(!user)throw new Error('Not signed in');
   const fingerprint=farmDraftFingerprint(value);
   cacheDraft(cacheKey,value);
   setSaveStatus('saving');
   const work=queue.current.catch(()=>undefined).then(async()=>{
     if(lastSaved.current!==fingerprint){
       const {data,error}=await supabase.auth.updateUser({data:{dairiq_farm_setup:value}});
       if(error||data.user?.id!==user.id||farmDraftFingerprint(parseFarmSignupDraft(data.user?.user_metadata?.dairiq_farm_setup))!==fingerprint)throw error??new Error('Draft save could not be confirmed');
       lastSaved.current=fingerprint;
     }
     // Only clear the local pending data if a newer edit has not replaced it.
     if(farmDraftFingerprint(readLocalDraft(cacheKey))===fingerprint){clearLocalDraft(cacheKey);setSaveStatus('saved')}
   });
   queue.current=work;
   try{await work}catch(e){setSaveStatus('unsaved');throw e}
 };
 const update=(patch:Partial<Fields>)=>{
   fieldsRef.current={...fieldsRef.current,...patch};setFields(fieldsRef.current);dirty.current=true;
   const value=snapshot(true);cacheDraft(cacheKey,value);setSaveStatus('unsaved');
 };
 useEffect(()=>{
   if(!user||!dirty.current||locked.current||otherRole||farm||farms.length)return;
   cancelTimer();timer.current=setTimeout(()=>{if(!locked.current)void persist(snapshot(true)).catch(()=>undefined)},1200);
   return cancelTimer;
 },[fields,user?.id,otherRole,farm?.id,farms.length]); // eslint-disable-line react-hooks/exhaustive-deps
 // Prior signup versions sometimes created the organisation but not the farm. Only
 // prefill the known naming convention; the farmer confirms it before creation.
 useEffect(()=>{
   if(!user||fieldsRef.current.name||otherRole||farm||farms.length)return;
   let active=true;
   void supabase.from('organisations').select('id,name').eq('owner_user_id',user.id).eq('status','ACTIVE').limit(2).then(({data,error})=>{
    if(!active||error||dirty.current||fieldsRef.current.name||data?.length!==1)return;
    const label=typeof data[0]?.name==='string'?data[0].name:'';
    if(label.endsWith(' Organisation')&&label.slice(0,-13).trim()){update({name:label.slice(0,-13).trim()});setRecoveredOrgName(true)}
   });
   return()=>{active=false};
 },[user?.id,otherRole,farm?.id,farms.length]); // eslint-disable-line react-hooks/exhaustive-deps
 const save=async()=>{
  if(!user||!valid||locked.current||otherRole)return;
  if(farm||farms.length){router.replace(farmSignupDestination(draft));return}
  locked.current=true;cancelTimer();setBusy(true);setError('');
  try{
   const submitted=snapshot(false);
   // Persist before creation so a timeout or interrupted request can resume the exact same UUID.
   await persist(submitted);
   const contactPhone=normalizeKenyanMobile(submitted.contactPhone);
   if(!contactPhone)throw new Error('Invalid contact number');
   if(contactPhone!==farmerContactPhone(user.user_metadata)){
     const {data,error}=await supabase.auth.updateUser({data:{[FARMER_CONTACT_PHONE_KEY]:contactPhone}});
     if(error||data.user?.id!==user.id||farmerContactPhone(data.user?.user_metadata)!==contactPhone)throw error??new Error('Contact number could not be saved');
   }
   const {data:existing,error:lookupError}=await supabase.from('farms').select('id').eq('user_id',user.id).limit(1).maybeSingle();
   if(lookupError)throw lookupError;
   if(!existing){
    const {data:orgs,error:orgError}=await supabase.from('organisations').select('id').eq('owner_user_id',user.id).eq('status','ACTIVE').limit(2);
    if(orgError||!orgs)throw orgError??new Error('Organisation lookup failed');
    if(orgs.length>1){setError(sw?'Una zaidi ya shirika moja. Wasiliana na usaidizi kabla ya kuendelea.':'You have more than one existing organisation. Contact support to complete setup without creating a duplicate.');return}
    const {error:insertError}=await supabase.from('farms').insert({id:submitted.id,name:submitted.name,county:submitted.county,town:submitted.town,location:submitted.location||submitted.town,country:'Kenya',currency:'KES',timezone:'Africa/Nairobi',user_id:user.id,...(orgs.length===1?{org_id:orgs[0].id}:{})});
    if(insertError){
      const {data:confirmed,error:confirmError}=await supabase.from('farms').select('id').eq('id',submitted.id).eq('user_id',user.id).maybeSingle();
      if(confirmError||!confirmed)throw insertError;
    }
   }
   // Never overwrite an existing farm; clear only the recovery metadata after durable success.
   await supabase.auth.updateUser({data:{dairiq_farm_setup:null}});clearLocalDraft(cacheKey);
   await refreshFarms();router.replace(farmSignupDestination(submitted));
  }catch{setError(sw?'Haikuwezekana kukamilisha shamba. Jaribu tena.':'We could not finish farm setup. Please try again. Your entered details are still shown.')}
  finally{locked.current=false;setBusy(false)}
 };
 const saveAndExit=async()=>{
  if(!user||locked.current||otherRole)return;
  locked.current=true;cancelTimer();setBusy(true);setError('');
  try{await persist(snapshot(true));await signOut();window.location.assign('/signin?intent=farmer')}
  catch{setError(sw?'Hatukuweza kuhifadhi ombi. Jaribu tena kabla ya kutoka.':'We could not save your draft. Please retry before signing out.')}
  finally{locked.current=false;setBusy(false)}
 };
 useEffect(()=>{
  if(otherRole){router.replace('/app/dashboard');return}
  if(farm||farms.length){clearLocalDraft(cacheKey);router.replace(farmSignupDestination(draft));return}
  if(user&&shouldAutoFinishFarmDraft(draft,valid)&&!attempted.current&&!dirty.current){attempted.current=true;void save()}
 },[user?.id,otherRole,farms.length,farm?.id,draft,valid]); // eslint-disable-line react-hooks/exhaustive-deps
 if(otherRole||farm||farms.length)return <div role="status" className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin"/></div>;
 return <section className="mx-auto max-w-xl space-y-5 rounded-3xl border bg-card p-5 shadow-sm sm:p-8">
  <div><p className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary"><CheckCircle2 className="h-5 w-5"/>{sw?'Akaunti imeundwa':'Account created'}</p><h1 className="font-display text-2xl font-bold">{sw?'Sanidi shamba lako':'Set up your farm'}</h1><p className="mt-2 text-sm text-muted-foreground">{sw?'Kamilisha taarifa za shamba lako. Unaweza kuhifadhi na kuendelea baadaye.':'Complete your farm details. Changes are saved as a draft so you can continue later.'}</p></div>
  {recoveredOrgName&&<p className="rounded-xl border bg-primary/5 p-3 text-sm">{sw?'Jina limepatikana kutoka shirika lako. Lihakiki kabla ya kuendelea.':'We recovered this name from your existing organisation. Please check it before continuing.'}</p>}
  <form className="space-y-4" onSubmit={e=>{e.preventDefault();void save()}}>
    <div className="space-y-2"><Label htmlFor="farm-name">{sw?'Jina la shamba':'Farm name'}</Label><Input id="farm-name" value={fields.name} maxLength={200} onChange={e=>update({name:e.target.value})} disabled={busy} required/></div>
    <div className="space-y-2"><Label htmlFor="farm-county">{sw?'Kaunti':'County'}</Label><Select value={fields.county} disabled={busy} onValueChange={v=>update({county:v,town:''})}><SelectTrigger id="farm-county"><SelectValue placeholder={sw?'Chagua kaunti':'Select county'}/></SelectTrigger><SelectContent>{KENYA_COUNTIES.map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-2"><Label htmlFor="farm-town">{sw?'Mji':'Town'}</Label><Select value={fields.town} disabled={busy||!fields.county} onValueChange={v=>update({town:v})}><SelectTrigger id="farm-town"><SelectValue placeholder={sw?'Chagua mji':'Select town'}/></SelectTrigger><SelectContent>{townsForCounty(fields.county).map(v=><SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-2"><Label htmlFor="farm-contact-phone">{sw?'Nambari ya simu':'Mobile number'}</Label><Input id="farm-contact-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={fields.contactPhone} onChange={e=>update({contactPhone:e.target.value})} disabled={busy} placeholder="0712345678" required aria-describedby="farm-contact-help"/><p id="farm-contact-help" className="text-xs text-muted-foreground">{sw?'Weka nambari halali ya simu ya Kenya kwa mawasiliano ya akaunti.':'Enter a valid Kenyan mobile number for account communications.'}</p></div>
    {saveStatus!=='idle'&&<p role="status" className="text-sm text-muted-foreground">{saveStatus==='saved'?(sw?'Rasimu imehifadhiwa':'Draft saved on your account'):saveStatus==='saving'?(sw?'Inahifadhi rasimu…':'Saving draft…'):(sw?'Mabadiliko hayajahifadhiwa bado':'Changes not saved yet')}</p>}
    {error&&<p role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
    <Button className="min-h-touch w-full rounded-full" type="submit" disabled={busy||!valid}>{busy&&<Loader2 className="mr-2 h-4 w-4 animate-spin"/>}{busy?(sw?'Inahifadhi…':'Saving…'):(sw?'Fungua shamba langu':'Open my farm')}</Button>
    <Button className="min-h-touch w-full rounded-full" variant="outline" type="button" disabled={busy} onClick={()=>void saveAndExit()}>{sw?'Hifadhi na utoke':'Save and sign out'}</Button>
  </form>
 </section>
}
