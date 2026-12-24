'use client';

import { useEffect,useRef,useState } from 'react';
import { Fingerprint,ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle } from '@/components/ui/dialog';
import { mobileStaffPasskeyAvailable,listMyStaffPasskeys,registerMyStaffPasskey,passkeyFailureMessage } from '@/lib/staff-passkeys';

/** Optional enrollment only once the normal invitation, session and MFA gates say ready. */
export function StaffMobilePasskeySetup({staffCode,disabled=false}:{staffCode:string;disabled?:boolean}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const live=useRef(true),controller=useRef<AbortController|null>(null),running=useRef(false);
  const key='dairiq-mobile-passkey-setup-v1:'+staffCode;
  useEffect(()=>{
    live.current=true;
    let cancelled=false;
    const check=async()=>{
      try{if(localStorage.getItem(key))return;}catch{}
      if(!await mobileStaffPasskeyAvailable()||cancelled)return;
      // If provider setup is unavailable, never block the existing workspace or prompt.
      try{
        const existing=await listMyStaffPasskeys(staffCode);
        if(!cancelled&&existing.length===0)setOpen(true);
      }catch{}
    };
    void check();
    return()=>{cancelled=true;live.current=false;controller.current?.abort()};
  },[staffCode,key]);
  const dismiss=()=>{setOpen(false);try{localStorage.setItem(key,'1')}catch{}};
  const enable=async()=>{
    if(running.current||disabled)return;
    running.current=true;setBusy(true);setError('');
    const active=new AbortController();controller.current=active;
    try{await registerMyStaffPasskey(staffCode,active.signal);if(live.current)dismiss()}
    catch(e){if(live.current)setError(passkeyFailureMessage(e))}
    finally{running.current=false;if(controller.current===active)controller.current=null;if(live.current)setBusy(false)}
  };
  return <Dialog open={open} onOpenChange={value=>{if(!value&&!busy)dismiss()}}>
    <DialogContent className="max-h-[85vh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl">
      <DialogHeader><DialogTitle className="flex items-center gap-2"><Fingerprint className="h-5 w-5 text-primary" aria-hidden/>Set up mobile sign-in</DialogTitle>
        <DialogDescription>Your staff account is verified. Optionally use your phone's Face ID, fingerprint or device unlock instead of typing your password next time.</DialogDescription></DialogHeader>
      <div className="flex items-start gap-3 rounded-xl border bg-muted/30 p-3 text-sm"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden/><p>Your phone handles biometric verification. DairiQ never receives your face or fingerprint. Authenticator verification may still be required.</p></div>
      <p className="text-sm text-muted-foreground">You can enable or remove mobile sign-in later under Account settings. This step is optional.</p>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="grid gap-2"><Button className="min-h-touch rounded-full" disabled={busy||disabled} onClick={()=>void enable()}>{busy?'Working with your phone…':'Enable mobile sign-in'}</Button><Button className="min-h-touch rounded-full" variant="outline" disabled={busy} onClick={dismiss}>Not now</Button></div>
    </DialogContent>
  </Dialog>;
}
