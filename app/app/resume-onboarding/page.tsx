'use client';
import { useEffect,useRef,useState } from 'react';
import { useRouter } from 'next/navigation';
import { Beef,Bike,Store,Stethoscope,ArrowRight,Loader2,CheckCircle2 } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { LanguageSwitcher } from '@/components/app/language-switcher';
import { SupportChatWidget } from '@/components/support/support-chat-widget';
import { useAuth } from '@/lib/auth-context';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';
import { signupIntent,signupIntentFromMetadata,signupDestination,type SignupIntent } from '@/lib/signup-journey';
import { supabase } from '@/lib/supabase';

const roles=[
 {id:'farmer',Icon:Beef,en:'Farmer',sw:'Mkulima',desc:'Set up your farm and start recording.',descSw:'Sanidi shamba na uanze kuweka rekodi.'},
 {id:'driver',Icon:Bike,en:'Driver',sw:'Dereva',desc:'Continue your driver and vehicle application.',descSw:'Endelea na ombi la dereva na gari.'},
 {id:'supplier',Icon:Store,en:'Supplier',sw:'Msambazaji',desc:'Continue your business and verification details.',descSw:'Endelea na taarifa za biashara na uthibitishaji.'},
 {id:'veterinarian',Icon:Stethoscope,en:'Veterinarian',sw:'Daktari wa mifugo',desc:'Continue your professional registration.',descSw:'Endelea na usajili wako wa kitaaluma.'},
] as const;
export default function ResumeOnboarding(){
 const {user,signOut}=useAuth();const {farm,farms,isOrgOwner,isSupplier,isVeterinarian,hasDriverProfile,isPlatformAdmin,isMarketplaceAdmin,loading,workspaceError}=useFarm();
 const {language}=usePreferences();const sw=language==='sw';const router=useRouter();const lock=useRef(false);
 const [choice,setChoice]=useState<SignupIntent|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const actualWorkspace=!!farm||farms.length>0||isOrgOwner||isSupplier||isVeterinarian||hasDriverProfile||isPlatformAdmin||isMarketplaceAdmin;
 useEffect(()=>{
   if(loading||workspaceError)return;
   if(actualWorkspace){router.replace(isPlatformAdmin||isMarketplaceAdmin?'/app/platform':hasDriverProfile?'/app/driver':isSupplier?'/app/supplier':isVeterinarian?'/app/vet':'/app/dashboard');return;}
   const hinted=signupIntent(new URLSearchParams(window.location.search).get('intent'));
   setChoice(signupIntentFromMetadata(user?.user_metadata)??hinted);
 },[loading,workspaceError,actualWorkspace,user?.id,isPlatformAdmin,isMarketplaceAdmin,hasDriverProfile,isSupplier,isVeterinarian,router]); // eslint-disable-line react-hooks/exhaustive-deps
 const resume=async()=>{
   if(!choice||!user||loading||workspaceError||actualWorkspace||lock.current)return;
   lock.current=true;setBusy(true);setError('');
   try{
    // Only save the chosen onboarding destination. No role, permission, identity document,
    // approval, or database profile is created by this recovery step.
    const {data,error}=await supabase.auth.updateUser({data:{dairiq_signup_intent:choice}});
    if(error||!data.user||data.user.id!==user.id||data.user.user_metadata?.dairiq_signup_intent!==choice)throw error??new Error('Could not confirm saved choice');
    router.replace(signupDestination(choice));
   }catch{setError(sw?'Hatukuweza kuhifadhi chaguo lako. Jaribu tena.':'We could not save your choice. Please try again.')}
   finally{setBusy(false);lock.current=false}
 };
 if(loading||actualWorkspace)return <div role="status" className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin"/></div>;
 return <div className="min-h-screen bg-background">
  <header className="border-b bg-card"><div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-4">
   <div className="flex items-center gap-2"><LogoMark className="h-10 w-10 rounded-xl"/><span className="font-display text-lg font-bold">DairiQ</span></div>
   <div className="flex flex-wrap items-center gap-2"><LanguageSwitcher/><Button variant="ghost" className="min-h-touch rounded-full" onClick={()=>void signOut().then(()=>window.location.assign('/signin'))}>{sw?'Toka':'Sign out'}</Button></div>
  </div></header>
  <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:py-10">
    <section className="rounded-2xl border bg-card p-5 shadow-sm"><p className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary"><CheckCircle2 className="h-5 w-5"/>{sw?'Akaunti yako ipo tayari':'Your account already exists'}</p>
     <h1 className="font-display text-2xl font-bold">{sw?'Endelea na usajili wako':'Pick up where you left off'}</h1>
     <p className="mt-2 text-sm text-muted-foreground">{sw?'Chagua aina ya akaunti utakayotumia. Hakuna haja ya kujisajili tena.':'Choose the account type you intended to register for. You do not need to sign up again. Saved details will remain available; you may need to re-enter anything that was never submitted.'}</p>
    </section>
    <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label={sw?'Aina ya akaunti':'Choose your account type'}>{roles.map(({id,Icon,en,sw:label,desc,descSw})=><button type="button" key={id} aria-pressed={choice===id} disabled={busy} onClick={()=>setChoice(id)} className={'flex min-h-24 items-start gap-3 rounded-2xl border p-4 text-left transition-colors '+(choice===id?'border-primary bg-primary/10':'bg-card hover:border-primary/40')}><Icon className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden/><div className="min-w-0 flex-1"><p className="font-display font-bold">{sw?label:en}</p><p className="text-sm text-muted-foreground">{sw?descSw:desc}</p></div>{choice===id&&<CheckCircle2 className="h-5 w-5 shrink-0 text-primary"/>}</button>)}</div>
    {error&&<p role="alert" className="rounded-xl border border-destructive/30 p-3 text-destructive">{error}</p>}
    <Button className="min-h-touch w-full rounded-full sm:w-auto" disabled={!choice||busy} onClick={()=>void resume()}>{busy?<Loader2 className="mr-2 h-4 w-4 animate-spin"/>:<ArrowRight className="mr-2 h-4 w-4"/>}{sw?'Endelea na ombi':'Continue application'}</Button>
  </main><SupportChatWidget/>
 </div>
}
