'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';
import type { PayoutAccount } from '@/lib/marketplace';

type SetupState = 'Not set up' | 'Pending verification' | 'Ready' | 'Needs attention';
type Bank = { code: string; name: string };
type SetupRequest = {
  id: string; business_name: string; bank_name: string; bank_code: string; account_last4: string;
  review_state: string; review_reason: string | null; reviewed_at: string | null;
  provider_state: string; note: string | null; matches_verified_account: boolean;
};
type Status = { enabled: boolean; configured?: boolean; mode?: 'test'|'live'; status?: SetupState; checkoutEnabled?: boolean; request?: SetupRequest | null };
type AdminRow = {
  id: string; supplier_id: string; business_name: string; review_state: string;
  existing_verified_account_id: string | null; reviewed_at: string | null; reviewed_by: string | null;
  review_reason: string | null;
  checkout_enabled: boolean; checkout_ready: boolean;
  destination: { bank_name: string; account_last4: string; provider_state: string; note: string | null };
};
type AdminStatus = {enabled: boolean; configured?: boolean; mode?: 'test'|'live'; modeMatches?: boolean; canManage?: boolean; rows?: AdminRow[]};
const section = 'space-y-4 rounded-[20px] border border-border bg-card p-4 shadow-sm sm:p-5';
const normalize=(value:string|null|undefined)=>value?.trim().replace(/\s+/g,' ').toLowerCase()??'';
async function setupCall<T>(body: Record<string, unknown>): Promise<T> {
  const {data}=await supabase.auth.getSession();
  if(!data.session?.access_token) throw new Error('Sign in again to continue.');
  const res=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/marketplace-paystack-setup`,{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${data.session.access_token}`},
    body:JSON.stringify(body),cache:'no-store',
  });
  const result=await res.json();
  if(!res.ok) throw new Error(typeof result?.error==='string'?result.error:'Settlement setup could not be confirmed.');
  return result as T;
}
const errorText=(e:unknown)=>e instanceof Error?e.message:'Settlement setup could not be confirmed.';

export function SupplierPaystackSetup({businessName,payoutAccount,online}:{
  businessName:string;payoutAccount:PayoutAccount|null;online:boolean;
}) {
  const [status,setStatus]=useState<Status|null>(null);
  const [list,setList]=useState<Bank[]>([]);
  const [editing,setEditing]=useState(false);
  const [name,setName]=useState('');
  const [bank,setBank]=useState('');
  const [number,setNumber]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const load=useCallback(async()=>{
    const res=await setupCall<Status>({action:'status'});
    setStatus(res);
  },[]);
  useEffect(()=>{void load().catch(()=>{/* A disabled/unavailable pilot must not change existing payout UX. */});},[load]);
  const edit=async()=>{
    if(lock.current||!online||!status?.configured)return;
    lock.current=true;setBusy(true);setError('');
    try {
      const {banks}=await setupCall<{banks:Bank[]}>({action:'banks'});
      setList(banks);
      setName(status.request?.business_name??businessName);
      const previous=status.request?.bank_code??(payoutAccount?.method==='BANK'?banks.find(b=>normalize(b.name)===normalize(payoutAccount.bank_name))?.code:undefined);
      setBank(banks.some(b=>b.code===previous)?previous??'':'');
      setNumber('');setConfirm(false);setEditing(true);
    } catch(e){setError(errorText(e));} finally{lock.current=false;setBusy(false);}
  };
  const save=async()=>{
    if(lock.current||!online||!confirm)return;
    lock.current=true;setBusy(true);setError('');
    try {
      const result=await setupCall<Status>({action:'submit',businessName:name.trim(),bankCode:bank,accountNumber:number.trim(),confirm:true});
      setStatus(result);setEditing(false);
    } catch(e){setError(errorText(e));} finally{setNumber('');setConfirm(false);lock.current=false;setBusy(false);}
  };
  const refresh=async()=>{
    if(lock.current||!online)return;
    lock.current=true;setBusy(true);setError('');
    try {setStatus(await setupCall<Status>({action:'refresh'}));}
    catch(e){setError(errorText(e));} finally{lock.current=false;setBusy(false);}
  };
  if(!status?.enabled)return null;
  const current=status.request;
  return <section className={section} aria-label="Paystack direct settlement setup">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg font-bold">Paystack direct settlement</h2>
      <Badge variant={status.status==='Ready'?'success':status.status==='Needs attention'?'danger':'warning'}>{status.status??'Not set up'}</Badge>
    </div>
    <p className="text-sm text-muted-foreground">{status.mode!=='live'&&'Staging test pilot only. '}Once activated by DairiQ, eligible collection sales are allocated to your verified Kenyan bank account by Paystack, not to your DairiQ withdrawal balance.</p>
    {status.status==='Ready'&&<p role="status" className="text-sm font-medium">{status.checkoutEnabled?'Bank split checkout is active.':'Bank verified — awaiting Super Admin activation. Your existing payment route remains available.'}</p>}
    {current&&<div className="rounded-xl bg-muted/50 p-3 text-sm space-y-1">
      <p className="font-semibold">{current.business_name}</p>
      <p>{current.bank_name} · ending {current.account_last4}</p>
      <p className="text-muted-foreground">{current.review_state==='PENDING'?'Awaiting DairiQ review':current.review_state==='REJECTED'?'Review not approved':'DairiQ review approved; provider verification is separate.'}</p>
      {current.matches_verified_account&&<p className="text-muted-foreground">Matches a verified bank account already on file.</p>}
      {current.review_reason&&<p className="text-muted-foreground">{current.review_reason}</p>}
      {current.note&&<p className="text-muted-foreground">{current.note}</p>}
    </div>}
    {!status.configured&&<p role="status" className="text-sm text-muted-foreground">The Paystack connection has not been configured yet.</p>}
    {editing?<div className="space-y-3">
      <p className="text-sm font-medium">{status.mode==='live'?'Enter your confirmed Kenyan business bank details.':'Use synthetic test details only — never enter a real bank account here.'}</p>
      {payoutAccount?.method==='BANK'&&<p className="text-xs text-muted-foreground">Bank details on file: {payoutAccount.bank_name} · {payoutAccount.account_number_masked}. Re-enter the complete account number because the existing number is stored only as a mask and hash.</p>}
      <Label htmlFor="split-business">Business name</Label>
      <Input id="split-business" value={name} maxLength={150} onChange={e=>setName(e.target.value)} disabled={busy}/>
      <Label htmlFor="split-bank">Kenyan settlement bank</Label>
      <select id="split-bank" value={bank} onChange={e=>setBank(e.target.value)} disabled={busy} className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
        <option value="">Select a Kenyan bank</option>
        {list.map(b=><option key={b.code} value={b.code}>{b.name}</option>)}
      </select>
      <Label htmlFor="split-account">Bank account number</Label>
      <Input id="split-account" value={number} inputMode="numeric" autoComplete="off" maxLength={20} onChange={e=>setNumber(e.target.value.replace(/\D/g,''))} disabled={busy}/>
      <p className="text-xs text-muted-foreground">Personal M-PESA numbers are not supported. Changing bank details pauses split checkout until the new destination is independently approved and verified.</p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy} className="mt-1"/>{status.mode==='live'?'I confirm these are my correct business and bank details for Paystack settlement.':'I confirm these are synthetic business and bank details for the staging test.'}</label>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy||!online||!confirm||name.trim().length<2||!bank||!/^[0-9]{6,20}$/.test(number)} onClick={()=>void save()}>Submit for approval</Button>
        <Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>{setEditing(false);setNumber('');setConfirm(false);}}>Cancel</Button>
      </div>
    </div>:<div className="flex flex-wrap gap-2">
      <Button className="min-h-11" disabled={busy||!online||!status.configured} onClick={()=>void edit()}>{current?'Confirm or change bank details':'Set up Paystack settlement'}</Button>
      {current?.review_state==='APPROVED'&&<Button variant="outline" className="min-h-11" disabled={busy||!online||!status.configured} onClick={()=>void refresh()}>Refresh verification</Button>}
    </div>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}

export function AdminPaystackSetupQueue() {
  const [state,setState]=useState<AdminStatus|null>(null);
  const [selected,setSelected]=useState<AdminRow|null>(null);
  const [accountNumber,setAccountNumber]=useState('');
  const [reason,setReason]=useState('');
  const [checked,setChecked]=useState(false);
  const [activationReason,setActivationReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const load=useCallback(async()=>{
    const result=await setupCall<AdminStatus>({action:'admin-list'});
    setState(result);
  },[]);
  useEffect(()=>{void load().catch(()=>{/* Non-financial-admins and a disabled pilot see no queue. */});},[load]);
  const inspect=async(row:AdminRow)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setSelected(row);setReason('');setChecked(false);setAccountNumber('');
    try {const result=await setupCall<{accountNumber:string}>({action:'admin-inspect',requestId:row.id});setAccountNumber(result.accountNumber);}
    catch(e){setError(errorText(e));} finally{lock.current=false;setBusy(false);}
  };
  const act=async(row:AdminRow,action:'admin-review'|'admin-refresh',approve?:boolean)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try {
      await setupCall({action,requestId:row.id,approve,reason:reason.trim()});
      setSelected(null);setAccountNumber('');setChecked(false);setReason('');await load();
    } catch(e){setError(errorText(e));} finally{lock.current=false;setBusy(false);}
  };
  const activate=async(enabled:boolean,row?:AdminRow)=>{
    if(lock.current||!state?.canManage||activationReason.trim().length<5)return;
    lock.current=true;setBusy(true);setError('');
    try {
      await setupCall({action:row?'admin-set-supplier-activation':'admin-set-activation',enabled,
        supplierId:row?.supplier_id,requestId:row?.id,reason:activationReason.trim()});
      setActivationReason('');await load();
    }catch(e){setError(errorText(e));}finally{lock.current=false;setBusy(false);}
  };
  if(!state)return null;
  const canEnable=state.configured&&state.modeMatches;
  return <section aria-label="Paystack supplier settlement review" className={section}>
    <div className="flex flex-wrap justify-between items-center gap-2">
      <h2 className="font-display text-lg font-bold">Paystack bank split payments</h2>
      <Button variant="outline" size="sm" disabled={busy} onClick={()=>void load().catch(e=>setError(errorText(e)))}>Refresh list</Button>
    </div>
    <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-semibold">Bank split payments</p><p className="text-xs text-muted-foreground">{state.mode==='live'?'Production · Live Paystack':'Staging · Test Paystack'}</p></div>
        <Badge variant={state.enabled?'success':'warning'}>{state.enabled?'Enabled':'Disabled'}</Badge>
      </div>
      <p className="text-sm text-muted-foreground">Enabling allows supplier bank setup. Only individually activated suppliers use split checkout; existing payment attempts retain their original route.</p>
      {!state.modeMatches&&<p role="alert" className="text-sm text-destructive">Database and Paystack environment do not match. Activation is blocked.</p>}
      {state.canManage&&<>
        <Label htmlFor="split-activation-reason">Reason for activation change</Label>
        <Input id="split-activation-reason" value={activationReason} onChange={e=>setActivationReason(e.target.value)} maxLength={500} disabled={busy} placeholder="Enter the reason for enabling or disabling"/>
        <Button variant={state.enabled?'outline':'default'} disabled={busy||activationReason.trim().length<5||(!state.enabled&&!canEnable)} onClick={()=>void activate(!state.enabled)}>{state.enabled?'Disable bank split payments':'Enable bank split payments'}</Button>
      </>}
    </div>
    <p className="text-sm text-muted-foreground">Approve the confirmed {state.mode==='live'?'':'synthetic '}business and bank destination before provisioning. Approval alone is not provider verification. Previous allocations keep their original subaccount.</p>
    {!state.configured&&<p className="text-sm text-muted-foreground">The Paystack connection must be configured for provisioning.</p>}
    {!state.rows?.length&&<p className="text-sm text-muted-foreground">No supplier setup requests.</p>}
    {state.rows?.map(row=><article key={row.id} className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{row.business_name}</p><Badge variant={row.review_state==='REJECTED'?'danger':row.review_state==='APPROVED'&&row.destination.provider_state==='READY'?'success':'warning'}>{row.review_state==='APPROVED'?row.destination.provider_state:row.review_state}</Badge></div>
      <p className="text-sm">{row.destination.bank_name} · ending {row.destination.account_last4}</p>
      <p className="text-xs text-muted-foreground">Supplier {row.supplier_id}</p>
      {row.existing_verified_account_id&&<p className="text-xs text-muted-foreground">Matches a verified existing bank account.</p>}
      {row.reviewed_by&&<p className="text-xs text-muted-foreground">Reviewed by {row.reviewed_by} · {row.reviewed_at?new Date(row.reviewed_at).toLocaleString():''}</p>}
      {row.review_reason&&<p className="text-sm text-muted-foreground">{row.review_reason}</p>}
      {row.destination.note&&<p className="text-sm text-muted-foreground">{row.destination.note}</p>}
      {row.review_state==='PENDING'&&<Button variant="outline" disabled={busy||!state.enabled||!state.configured} onClick={()=>void inspect(row)}>Review bank details</Button>}
      {row.review_state==='APPROVED'&&<Button variant="outline" disabled={busy||!state.enabled||!state.configured} onClick={()=>void act(row,'admin-refresh')}>Provision / refresh verification</Button>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
        <p className="text-sm">Split checkout: <strong>{row.checkout_enabled?(state.enabled?(row.checkout_ready?'Active':'Held for bank verification'):'Paused globally'):'Not activated'}</strong></p>
        {state.canManage&&(row.checkout_enabled||row.checkout_ready)&&<Button size="sm" variant="outline"
          disabled={busy||activationReason.trim().length<5||(!row.checkout_enabled&&(!state.enabled||!canEnable||!row.checkout_ready))}
          onClick={()=>void activate(!row.checkout_enabled,row)}>{row.checkout_enabled?'Deactivate supplier':'Activate supplier'}</Button>}
      </div>
      {selected?.id===row.id&&<div className="space-y-3 rounded-xl bg-muted/50 p-3">
        <p className="text-sm">Confirmed bank account number: <strong>{accountNumber||'Unavailable'}</strong></p>
        <Label htmlFor="split-review-reason">Review reason</Label>
        <Input id="split-review-reason" value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} disabled={busy}/>
        <label className="flex gap-2 text-sm items-start"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)} disabled={busy||!accountNumber} className="mt-1"/>I have checked the {state.mode==='live'?'':'synthetic '}destination against the supplier&apos;s confirmed details and approve this version.</label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy||!checked||reason.trim().length<5||!accountNumber} onClick={()=>void act(row,'admin-review',true)}>Approve and provision</Button>
          <Button variant="outline" disabled={busy||reason.trim().length<5} onClick={()=>void act(row,'admin-review',false)}>Reject</Button>
          <Button variant="ghost" disabled={busy} onClick={()=>{setSelected(null);setAccountNumber('');setChecked(false);setReason('');}}>Close</Button>
        </div>
      </div>}
    </article>)}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>;
}
