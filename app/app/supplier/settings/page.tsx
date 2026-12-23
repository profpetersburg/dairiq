'use client';
import { AccountSecuritySettings } from '@/components/account/account-security-settings';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
export default function PartnerSettings(){const {signOut}=useAuth();const {language}=usePreferences();return <section className="mx-auto max-w-3xl space-y-4"><h1 className="font-display text-2xl font-bold">{language==='sw'?'Mipangilio ya akaunti':'Account settings'}</h1><AccountSecuritySettings driverStyle onSignOut={async()=>{await signOut();window.location.assign('/signin');}}/></section>}
