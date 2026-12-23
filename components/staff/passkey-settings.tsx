'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { canUseStaffPasskeys,listMyStaffPasskeys,registerMyStaffPasskey,deleteMyStaffPasskey,passkeyFailureMessage,type StaffPasskeyItem } from '@/lib/staff-passkeys';

export function StaffPasskeySettings({staffCode,disabled=false}:{staffCode:string;disabled?:boolean}){
  const [available,setAvailable]=useState(false);
  const [open,setOpen]=useState(false);
  const [items,setItems]=useState<StaffPasskeyItem[]|null>(null);
  const [busy,setBusy]=useState(false);
  const [confirmDelete,setConfirmDelete]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const running=useRef(false);
  const live=useRef(true);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{live.current=true;setAvailable(canUseStaffPasskeys());return()=>{live.current=false;controller.current?.abort();};},[]);

  const run=async(action:()=>Promise<void>)=>{
    if(running.current)return;running.current=true;setBusy(true);setError('');setNotice('');
    try{await action();}catch(e){if(live.current)setError(passkeyFailureMessage(e));}
    finally{running.current=false;if(live.current)setBusy(false);}
  };
  const load=async()=>{const result=await listMyStaffPasskeys(staffCode);if(live.current)setItems(result);};
  const register=()=>run(async()=>{
    controller.current?.abort();const active=new AbortController();controller.current=active;
    try{await registerMyStaffPasskey(staffCode,active.signal);if(live.current){setNotice('Passkey registered. Your authenticator remains required for staff access.');await load();}}
    finally{if(controller.current===active)controller.current=null;}
  });
  const remove=(id:string)=>run(async()=>{
    await deleteMyStaffPasskey(staffCode,id);
    if(live.current){setConfirmDelete(null);setNotice('Passkey removed. Password and authenticator sign-in remain available.');await load();}
  });
  if(!available)return null;
  return <section className="space-y-3 rounded-xl border p-4" aria-label="Optional staff passkeys">
    <h2 className="font-semibold">Passkeys (optional staging pilot)</h2>
    <p className="text-xs text-muted-foreground">Use your device’s Face ID, fingerprint, PIN, or security key to replace entering a password. Staff workspace access still requires the existing verified MFA/session gate. Some passkeys sync through your password manager.</p>
    {!open?<Button type="button" size="sm" variant="outline" disabled={disabled||busy} onClick={()=>{setOpen(true);void run(load);}}>Manage passkeys</Button>:<>
      <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={disabled||busy} onClick={()=>void register()}>Register a passkey</Button>
        <Button type="button" size="sm" variant="outline" disabled={disabled||busy} onClick={()=>void run(load)}>Refresh</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>{setOpen(false);setItems(null);setConfirmDelete(null);}}>Close</Button></div>
      {busy&&<p role="status" className="text-xs">Working with your device…</p>}
      {items?.length===0&&<p className="text-sm text-muted-foreground">No registered passkeys.</p>}
      {items?.map(item=><article key={item.id} className="space-y-2 rounded-lg border p-3"><p className="break-words font-medium">{item.friendly_name||'Registered passkey'}</p>
        <p className="text-xs text-muted-foreground">Added {new Date(item.created_at).toLocaleDateString()}{item.last_used_at?' · Last used '+new Date(item.last_used_at).toLocaleDateString():''}</p>
        {confirmDelete===item.id?<><p className="text-xs">Remove this credential from your DairiQ account? You can still sign in with your password and authenticator.</p><div className="flex gap-2"><Button size="sm" variant="destructive" disabled={busy||disabled} onClick={()=>void remove(item.id)}>Confirm removal</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>setConfirmDelete(null)}>Cancel</Button></div></>:<Button size="sm" variant="outline" disabled={disabled||busy} onClick={()=>setConfirmDelete(item.id)}>Remove passkey</Button>}
      </article>)}
    </>}
    {notice&&<p role="status" className="text-xs">{notice}</p>}{error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
