'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogoMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { LanguageSwitcher } from '@/components/app/language-switcher';
import { SupportChatWidget } from '@/components/support/support-chat-widget';
import { useFarm } from '@/lib/farm-context';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';

export function OnboardingShell({ role, approved=false, children }: {role:'supplier'|'veterinarian'|'farmer'; approved?:boolean; children:React.ReactNode}) {
 const { signOut }=useAuth(); const {farm,farms,isOrgOwner,isSupplier,isVeterinarian,hasDriverProfile,isPlatformAdmin}=useFarm();
 const canChooseRole=!farm&&!farms.length&&!isOrgOwner&&!isSupplier&&!isVeterinarian&&!hasDriverProfile&&!isPlatformAdmin; const { language,t }=usePreferences(); const pathname=usePathname(); const sw=language==='sw';
 const root=role==='supplier'?'/app/supplier':role==='veterinarian'?'/app/vet':'/app/farm-onboarding';
 const title=role==='supplier'?(sw?'Kuwa msambazaji':'Become a supplier'):role==='veterinarian'?(sw?'Kuwa daktari wa mifugo':'Become a veterinarian'):(sw?'Sanidi shamba lako':'Set up your farm');
 return <div className="min-h-screen bg-background"><header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur-md">
  <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
   <div className="flex items-center gap-3"><LogoMark className="h-10 w-10 rounded-xl"/><div><p className="font-display font-bold">{title}</p><p className="text-xs text-muted-foreground">DairiQ</p></div></div>
   <nav aria-label={sw?'Hatua za usajili':'Onboarding navigation'} className="flex flex-wrap items-center gap-2">
    {role!=='farmer'&&<><Button asChild variant={pathname===root+'/onboarding'?'default':'outline'} className="min-h-touch rounded-full"><Link href={root+'/onboarding'}>{sw?'Ombi':'Application'}</Link></Button>
    <Button asChild variant={pathname===root+'/settings'?'default':'outline'} className="min-h-touch rounded-full"><Link href={root+'/settings'}>{sw?'Mipangilio':'Settings'}</Link></Button>
    {approved&&<Button asChild variant="ghost" className="min-h-touch rounded-full"><Link href={root}>{sw?'Dashibodi':'Workspace'}</Link></Button>}</>}
    {canChooseRole&&<Button asChild variant="ghost" className="min-h-touch rounded-full"><Link href="/app/resume-onboarding">{sw?'Badilisha aina ya akaunti':'Change account type'}</Link></Button>}
    <LanguageSwitcher/>{role!=='farmer'&&<Button variant="ghost" className="min-h-touch rounded-full" onClick={()=>void signOut().then(()=>window.location.assign('/signin?intent='+role))}>{t('shell.signOut')}</Button>}
   </nav>
  </div></header><main className="mx-auto max-w-5xl px-4 py-5 sm:px-6">{children}</main><SupportChatWidget/></div>;
}
