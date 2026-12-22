'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useFarm } from '@/lib/farm-context';
import { supabase } from '@/lib/supabase';
import { staffSessionIdentity } from '@/lib/staff-session-identity';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CommissionPreview, type StaffCommissionPreview } from '@/components/staff/commission-preview';

const staging = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') ===
  'https://qggzkwovufvxcqyuxzla.supabase.co';
const roles = {
  sales_agent: 'Sales agent', sales_manager: 'Sales manager', regional_manager: 'Regional manager',
  finance: 'Finance', operations: 'Operations', support: 'Support',
};
const employment = { permanent: 'Permanent', contract: 'Contract', commission_only: 'Commission only' };
type Staff = {
  id: string; staff_code: string; display_name: string; email: string | null;
  workspace_role: string; employment_type: string; territory: string | null;
  status: string; invitation_expires_at?: string | null; referral_code: string | null; revoked_at: string | null; deactivated_at: string | null;
};
type Directory = { cutoff: string; total: number; staff: Staff[] };
const pageSize = 100;
const emptyForm = { email: '', name: '', role: 'sales_agent', employment: 'permanent', territory: '' };

export default function StaffAdminPage() {
  const { isSuperAdmin } = useFarm();
  if (!staging || !isSuperAdmin) return <div className="mx-auto max-w-lg space-y-4 py-12">
    <h1 className="text-xl font-semibold">Super Admin access required</h1>
    <p>Staff administration is only available to authorised Super Admins on staging.</p>
    <Button asChild variant="outline"><Link href="/app/platform">Back to platform administration</Link></Button>
  </div>;
  return <StaffAdminDirectory />;
}

function StaffAdminDirectory() {
  const [data, setData] = useState<Directory | null>(null);
  const [gate, setGate] = useState<'loading' | 'mfa' | 'ready' | 'denied'>('loading');
  const [offset, setOffset] = useState(0);
  const [form, setForm] = useState(emptyForm);
  const [cutoffDraft, setCutoffDraft] = useState('');
  const [invitation, setInvitation] = useState<{ code: string; expires_at: string; email: string } | null>(null);
  const [factorId, setFactorId] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirmStaff, setConfirmStaff] = useState<Staff | null>(null);
  const [review, setReview] = useState<{ staff: Staff; preview: StaffCommissionPreview } | null>(null);
  const identity = useRef<string | null>(null);
  const epoch = useRef(0);
  const serial = useRef(0);
  const busyRef = useRef(false);

  const clear = useCallback(() => {
    ++epoch.current;
    ++serial.current;
    setData(null);
    setGate('loading');
    setForm(emptyForm);
    setInvitation(null);
    setCutoffDraft('');
    setConfirmStaff(null);
    setReview(null);
    setFactorId('');
    setSetupKey('');
    setCode('');
    setError('');
    setMessage('');
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++serial.current;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (seq !== serial.current) return;
      const current = staffSessionIdentity(session);
      if (!current) { setData(null); setReview(null); setGate('denied'); return; }
      const result = await supabase.rpc('staff_admin_directory', { p_limit: pageSize, p_offset: offset });
      if (seq !== serial.current) return;
      if (!result.error && result.data && Array.isArray(result.data.staff)) {
        setData(result.data as Directory);
        setGate('ready');
        setFactorId('');
        setCode('');
        setSetupKey('');
        return;
      }
      setData(null);
      setReview(null);
      setInvitation(null);
      setConfirmStaff(null);
      const role = await supabase.rpc('is_super_admin');
      if (seq !== serial.current) return;
      if (role.error || role.data !== true) { setGate('denied'); return; }
      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (seq !== serial.current) return;
      if (assurance.error || assurance.data?.currentLevel === 'aal2') {
        setGate('denied');
        setError('Could not verify administrator access. Sign in again or retry.');
        return;
      }
      setGate('mfa');
      const factors = await supabase.auth.mfa.listFactors();
      if (seq !== serial.current) return;
      if (factors.error) { setGate('denied'); setError('Could not check authenticator. Retry.'); return; }
      setFactorId(old => old || factors.data.totp[0]?.id || '');
    } catch {
      if (seq === serial.current) { setData(null); setReview(null); setGate('denied'); setError('Could not load staff administration. Retry.'); }
    }
  }, [offset]);

  useEffect(() => {
    let refreshTimer: number | undefined;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = staffSessionIdentity(session);
      if (next === identity.current) return;
      identity.current = next;
      clear();
      setOffset(0);
      // No Supabase call inside the auth callback.
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void refresh(), 0);
    });
    void refresh();
    return () => { ++serial.current; window.clearTimeout(refreshTimer); subscription.unsubscribe(); };
  }, [clear, refresh]);

  useEffect(() => {
    const recheck = () => { if (!document.hidden && !busyRef.current) void refresh(); };
    const timer = window.setInterval(recheck, 30000);
    document.addEventListener('visibilitychange', recheck);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', recheck); };
  }, [refresh]);

  const act = async (fn: (valid: () => boolean) => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    const started = epoch.current;
    const valid = () => started === epoch.current;
    try { await fn(valid); }
    catch { if (valid()) setError('The action could not be completed. Check account details and authentication, then retry.'); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const enroll = () => void act(async valid => {
    const result = await supabase.auth.mfa.enroll({ factorType: 'totp' });
    if (!valid()) return;
    if (result.error || !result.data?.totp?.secret) throw new Error('Enrollment failed');
    setFactorId(result.data.id);
    setSetupKey(result.data.totp.secret);
  });

  const verify = (e: FormEvent) => {
    e.preventDefault();
    if (!factorId || !/^\d{6}$/.test(code)) return;
    void act(async valid => {
      const result = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (!valid()) return;
      setCode('');
      if (result.error) { setError('Code did not verify. Enter a new authenticator code.'); return; }
      setSetupKey('');
      await refresh();
    });
  };

  const provision = (e: FormEvent) => {
    e.preventDefault();
    void act(async valid => {
      const result = await supabase.rpc('staff_admin_provision_existing', {
        p_email: form.email.trim(), p_name: form.name.trim(), p_role: form.role,
        p_employment: form.employment, p_territory: form.territory.trim() || null,
      });
      if (!valid()) return;
      if (result.error) {
        setError(result.error.code === '23505' ? 'This account already has a staff record.' : 'Use an eligible, verified, non-platform account. Check the details and try again.');
        if (result.error.code === '42501') await refresh();
        return;
      }
      setForm(emptyForm);
      setMessage('Staff account linked. The staff member must use authenticator MFA to sign in.');
      if (offset !== 0) setOffset(0); else await refresh();
    });
  };

  const invite = () => void act(async valid => {
    setInvitation(null);
    const result = await supabase.rpc('staff_admin_invite', {
      p_email: form.email.trim(), p_name: form.name.trim(), p_role: form.role,
      p_employment: form.employment, p_territory: form.territory.trim() || null,
    });
    if (!valid()) return;
    if (result.error || !result.data?.code) {
      setError(result.error?.code === '23505' ? 'A pending invitation already exists. Cancel it before issuing another.' : 'Could not create invitation. Check account details and administrator access.');
      if (result.error?.code === '42501') await refresh();
      return;
    }
    setInvitation({ code: result.data.code, expires_at: result.data.expires_at, email: form.email.trim() });
    setForm(emptyForm);
    if (offset !== 0) setOffset(0); else await refresh();
  });

  const openReview = (staff: Staff) => void act(async valid => {
    setReview(null);
    const result = await supabase.rpc('staff_admin_commission_preview', { p_staff_id: staff.id });
    if (!valid()) return;
    if (result.error || !result.data) { if (result.error?.code === '42501') await refresh(); throw new Error('Preview failed'); }
    setReview({ staff, preview: result.data as StaffCommissionPreview });
  });

  const captureReview = () => {
    if (!review) return;
    const staff = review.staff;
    void act(async valid => {
      const result = await supabase.rpc('staff_admin_capture_commission_review', { p_staff_id: staff.id });
      if (!valid()) return;
      if (result.error || !result.data?.summary) { if (result.error?.code === '42501') await refresh(); throw new Error('Review capture failed'); }
      setReview({ staff, preview: result.data.summary as StaffCommissionPreview });
      setMessage(`Captured ${result.data.captured} new non-payable review snapshot(s).`);
    });
  };

  const deactivate = () => {
    if (!confirmStaff) return;
    const staffId = confirmStaff.id;
    void act(async valid => {
      const result = await supabase.rpc('staff_admin_deactivate', { p_staff_id: staffId });
      if (!valid()) return;
      if (result.error) { await refresh(); throw new Error('Deactivation failed'); }
      setConfirmStaff(null);
      setInvitation(null);
      setMessage(result.data === true ? 'Staff access and referral code disabled. Historical attribution retained.' : 'This staff record is already inactive or cannot be changed.');
      await refresh();
    });
  };

  const changeCutoff = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{2}:\d{2}$/.test(cutoffDraft)) return;
    void act(async valid => {
      const result = await supabase.rpc('staff_admin_set_cutoff', { p_cutoff: cutoffDraft });
      if (!valid()) return;
      if (result.error) { await refresh(); throw new Error('Cutoff failed'); }
      setCutoffDraft('');
      setMessage('Daily staff session cut-off updated.');
      await refresh();
    });
  };

  return <div className="mx-auto max-w-6xl space-y-5">
    <div className="space-y-2">
      <Button asChild variant="ghost" size="sm"><Link href="/app/platform">Back to platform administration</Link></Button>
      <h1 className="font-display text-2xl font-bold">Staff management</h1>
      <p className="text-sm text-muted-foreground">Manage staff access, referral codes and session controls.</p>
    </div>
    {error && <p role="alert" className="rounded-lg border border-destructive p-3 text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="rounded-lg border p-3 text-sm">{message}</p>}
    {gate === 'loading' && <p role="status">Checking administrator access…</p>}
    {gate === 'denied' && <div className="rounded-xl border p-4 space-y-3">
      <p>A verified Super Admin session with authenticator MFA is required.</p>
      <Button variant="outline" disabled={busy} onClick={() => void refresh()}>Check access again</Button>
    </div>}
    {gate === 'mfa' && <div className="max-w-lg space-y-4 rounded-xl border p-4">
      <h2 className="font-semibold">Verify administrator access</h2>
      <p className="text-sm text-muted-foreground">Use your authenticator app before opening staff records.</p>
      {!factorId ? <Button disabled={busy} onClick={enroll}>Set up authenticator</Button> :
        <form className="space-y-3" onSubmit={verify}>
          {setupKey && <div className="space-y-1"><p className="text-sm">Add a time-based entry using this setup key. Do not share it.</p><code className="block break-all rounded border p-2">{setupKey}</code></div>}
          <Label htmlFor="admin-mfa-code">Authenticator code</Label>
          <Input id="admin-mfa-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} required />
          <Button disabled={busy || code.length !== 6}>Verify</Button>
        </form>}
    </div>}
    {gate === 'ready' && data && <>
      <div className="grid gap-4 md:grid-cols-2">
        <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={provision}>
          <h2 className="font-semibold">Add staff member</h2>
          <p className="text-sm text-muted-foreground">Issue an invitation for a new staff member, or link an already verified DairiQ account.</p>
          <div className="space-y-1"><Label htmlFor="staff-name">Full name</Label><Input id="staff-name" maxLength={150} required value={form.name} onChange={e => setForm(f => ({...f,name:e.target.value}))}/></div>
          <div className="space-y-1"><Label htmlFor="staff-email">Work email</Label><Input id="staff-email" type="email" maxLength={254} required value={form.email} onChange={e => setForm(f => ({...f,email:e.target.value}))}/></div>
          <div className="space-y-1"><Label htmlFor="staff-role">Staff role</Label><select id="staff-role" className="w-full rounded-md border bg-background p-2 text-sm" value={form.role} onChange={e => setForm(f => ({...f,role:e.target.value}))}>{Object.entries(roles).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="space-y-1"><Label htmlFor="staff-employment">Employment type</Label><select id="staff-employment" className="w-full rounded-md border bg-background p-2 text-sm" value={form.employment} onChange={e => setForm(f => ({...f,employment:e.target.value}))}>{Object.entries(employment).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="space-y-1"><Label htmlFor="staff-territory">Territory (optional)</Label><Input id="staff-territory" maxLength={150} value={form.territory} onChange={e => setForm(f => ({...f,territory:e.target.value}))}/></div>
          <div className="flex flex-wrap gap-2"><Button disabled={busy || !form.name.trim() || !form.email.trim()} type="button" onClick={invite}>Create invitation</Button><Button variant="outline" disabled={busy} type="submit">Link verified account</Button></div>
          {invitation && <div className="space-y-2 rounded-lg border p-3 text-sm">
            <p className="font-medium">Invitation created for {invitation.email}</p>
            <p>Privately share this code with the employee at their work email. They can open <Link className="underline" href="/staff/login">Staff sign-in</Link> to create their account and verify MFA. The code expires in 72 hours and is not retrievable after leaving this page. No email has been sent automatically.</p>
            <code className="block break-all rounded border p-2">{invitation.code}</code>
            <Button type="button" variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(invitation.code).then(() => setMessage('Invitation code copied.')).catch(() => setError('Copy not available. Select and copy the code.'))}>Copy code</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setInvitation(null)}>Hide code</Button>
          </div>}
        </form>
        <form className="space-y-3 self-start rounded-xl border bg-card p-4" onSubmit={changeCutoff}>
          <h2 className="font-semibold">Daily session expiry</h2>
          <p className="text-sm text-muted-foreground">Current cut-off: {data.cutoff?.slice(0,5)} East Africa Time. Changing the cut-off applies to staff workspace sessions.</p>
          <Label htmlFor="staff-cutoff">New cut-off (EAT)</Label>
          <Input id="staff-cutoff" type="time" required value={cutoffDraft || data.cutoff?.slice(0,5) || '21:00'} onChange={e => setCutoffDraft(e.target.value)}/>
          <Button disabled={busy || !cutoffDraft} type="submit">Save cut-off</Button>
        </form>
      </div>
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Staff directory ({data.total})</h2>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void refresh()}>Refresh</Button>
        </div>
        {!data.staff.length && <p className="text-sm text-muted-foreground">No staff records on this page.</p>}
        {data.staff.map(s => <article key={s.id} className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="font-medium break-words">{s.display_name} <span className="text-xs text-muted-foreground">· {s.status}</span></p>
            <p className="text-sm break-words">{s.email || 'Auth identity removed'} · {roles[s.workspace_role as keyof typeof roles] || s.workspace_role}</p>
            <p className="text-xs text-muted-foreground break-all">{s.staff_code} · {s.territory || 'No territory'} · {employment[s.employment_type as keyof typeof employment] || s.employment_type}</p>
            {s.status === 'invited' && s.invitation_expires_at && <p className="text-xs">{Date.parse(s.invitation_expires_at) <= Date.now() ? 'Invitation expired; cancel and reissue' : 'Invited · awaiting activation'}</p>}
            {s.referral_code && <p className="text-xs break-all">Referral: {s.referral_code}{s.revoked_at ? ' (disabled)' : ' (active)'}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {s.status !== 'invited' && <Button size="sm" variant="outline" disabled={busy} onClick={() => openReview(s)}>Commission preview</Button>}
            {s.status !== 'deactivated' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmStaff(s)}>{s.status === 'invited' ? 'Cancel invitation' : 'Deactivate'}</Button>}
          </div>
        </article>)}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={busy || offset === 0} onClick={() => setOffset(n => Math.max(0,n-pageSize))}>Previous</Button>
          <Button variant="outline" size="sm" disabled={busy || offset+pageSize >= data.total} onClick={() => setOffset(n => n+pageSize)}>Next</Button>
        </div>
      </section>
      {review && <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{review.staff.display_name} · {review.staff.staff_code}</h2><Button variant="ghost" disabled={busy} onClick={() => setReview(null)}>Close</Button></div>
        <CommissionPreview preview={review.preview} onRefresh={() => openReview(review.staff)} onCapture={captureReview} busy={busy} />
      </div>}
      {confirmStaff && <section role="alertdialog" aria-label="Confirm staff deactivation" className="space-y-3 rounded-xl border border-destructive p-4">
        <h2 className="font-semibold">{confirmStaff.status === 'invited' ? 'Cancel invitation for' : 'Deactivate'} {confirmStaff.display_name}?</h2>
        <p className="text-sm">Staff workspace access and new referrals will be disabled immediately. Historical records are retained. Reactivation is not supported in this release.</p>
        <div className="flex gap-2"><Button variant="destructive" disabled={busy} onClick={deactivate}>Confirm deactivation</Button><Button variant="outline" disabled={busy} onClick={() => setConfirmStaff(null)}>Cancel</Button></div>
      </section>}
    </>}
  </div>;
}
