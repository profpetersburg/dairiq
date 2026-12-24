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
import { AuthenticatorSetup } from '@/components/staff/authenticator-setup';
import { StaffReferralShare } from '@/components/staff/referral-share';
import { StaffOperationsWorkspace } from '@/components/staff/operations-workspace';
import { StaffSupportEscalations } from '@/components/staff/support-workspace';
import { StaffCRM } from '@/components/staff/crm';
import { StaffTeamAssignment } from '@/components/staff/team-assignment';
import { StaffSalesTargets } from '@/components/staff/sales-targets';
import { StaffSalesPerformance } from '@/components/staff/sales-performance';
import { StaffPayoutProfileReview } from '@/components/staff/payout-profiles';
import { CommissionLedger } from '@/components/staff/commission-ledger';
import { CommissionRuleEditor } from '@/components/staff/commission-rule-editor';
import { CommissionPreview, type StaffCommissionPreview } from '@/components/staff/commission-preview';
import { StaffSectionNavigation } from '@/components/staff/section-navigation';
import { StaffPortalBanner, StaffWorkspaceLayout } from '@/components/staff/workspace-shell';
import { ArrowLeft, UserPlus } from 'lucide-react';
import { adminStaffSections, type AdminStaffSection } from '@/lib/staff-workspace-sections';

const staffEnabled = ['https://qggzkwovufvxcqyuxzla.supabase.co', 'https://jnfnoaiacssshqjvzuag.supabase.co'].includes(process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') ?? '');
const roles = {
  sales_agent: 'Sales agent', sales_manager: 'Sales manager', regional_manager: 'Regional manager',
  finance: 'Finance', operations: 'Operations', support: 'Support',
};
const employment = { permanent: 'Permanent', contract: 'Contract', commission_only: 'Commission only' };
type Staff = {
  id: string; staff_code: string; display_name: string; email: string | null;
  workspace_role: string; employment_type: string; territory: string | null; manager_id: string | null;
  status: string; invitation_email_status?: 'pending' | 'accepted' | 'failed' | 'unknown' | null; invitation_email_attempt_at?: string | null; invitation_expires_at?: string | null; invitation_retrievable?: boolean; referral_code: string | null; revoked_at: string | null; deactivated_at: string | null;
};
type Directory = { cutoff: string; total: number; staff: Staff[] };
const pageSize = 100;
const emptyForm = { email: '', name: '', role: 'sales_agent', employment: 'permanent', territory: '' };

export default function StaffAdminPage() {
  const { isSuperAdmin } = useFarm();
  if (!staffEnabled || !isSuperAdmin) return <div className="mx-auto max-w-lg space-y-4 py-12">
    <h1 className="text-xl font-semibold">Super Admin access required</h1>
    <p>Staff administration is only available to authorised Super Admins.</p>
    <Button asChild variant="outline"><Link href="/app/platform">Back to platform administration</Link></Button>
  </div>;
  return <StaffAdminDirectory />;
}

function StaffAdminDirectory() {
  const [data, setData] = useState<Directory | null>(null);
  const [section, setSection] = useState<AdminStaffSection>('directory');
  const [gate, setGate] = useState<'loading' | 'mfa' | 'ready' | 'denied'>('loading');
  const [offset, setOffset] = useState(0);
  const [form, setForm] = useState(emptyForm);
  const [cutoffDraft, setCutoffDraft] = useState('');
  const [invitation, setInvitation] = useState<{ staffId: string; code: string; expires_at: string; email: string } | null>(null);
  const [factorId, setFactorId] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [referralShareId, setReferralShareId] = useState<string | null>(null);
  const [editingTeam, setEditingTeam] = useState<string | null>(null);
  const [replaceStaff, setReplaceStaff] = useState<Staff | null>(null);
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
    setSection('directory');
    setGate('loading');
    setForm(emptyForm);
    setInvitation(null);
    setCutoffDraft('');
    setConfirmStaff(null);
    setReplaceStaff(null);
    setEditingTeam(null);
    setReferralShareId(null);
    setReview(null);
    setFactorId('');
    setSetupKey('');
    setQrCode('');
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
      if (!current) { setData(null); setReview(null); setInvitation(null); setSetupKey(''); setQrCode(''); setReplaceStaff(null); setGate('denied'); return; }
      const result = await supabase.rpc('staff_admin_directory', { p_limit: pageSize, p_offset: offset });
      if (seq !== serial.current) return;
      if (!result.error && result.data && Array.isArray(result.data.staff)) {
        setData(result.data as Directory);
        setInvitation(previous => previous && (result.data as Directory).staff.some(s => s.id === previous.staffId && s.status === 'invited' && Boolean(s.invitation_expires_at && Date.parse(s.invitation_expires_at) > Date.now())) ? previous : null);
        setGate('ready');
        setFactorId('');
        setCode('');
        setSetupKey('');
        setQrCode('');
        return;
      }
      setData(null);
      setReview(null);
      setInvitation(null);
      setReplaceStaff(null);
      setConfirmStaff(null);
      const role = await supabase.rpc('is_super_admin');
      if (seq !== serial.current) return;
      if (role.error || role.data !== true) { setGate('denied'); setSetupKey(''); setQrCode(''); return; }
      const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (seq !== serial.current) return;
      if (assurance.error || assurance.data?.currentLevel === 'aal2') {
        setGate('denied');
        setSetupKey(''); setQrCode('');
        setError('Could not verify administrator access. Sign in again or retry.');
        return;
      }
      setGate('mfa');
      const factors = await supabase.auth.mfa.listFactors();
      if (seq !== serial.current) return;
      if (factors.error) { setGate('denied'); setSetupKey(''); setQrCode(''); setError('Could not check authenticator. Retry.'); return; }
      setFactorId(old => old || factors.data.totp[0]?.id || '');
    } catch {
      if (seq === serial.current) { setData(null); setReview(null); setGate('denied'); setInvitation(null); setSetupKey(''); setQrCode(''); setReplaceStaff(null); setError('Could not load staff administration. Retry.'); }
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

  // Hide sensitive material on idle display or when it expires. Reopen requires a fresh guarded RPC.
  useEffect(() => {
    if (!invitation) return;
    const timer = window.setTimeout(() => setInvitation(null), Math.max(0, Math.min(60000, Date.parse(invitation.expires_at) - Date.now())));
    return () => window.clearTimeout(timer);
  }, [invitation]);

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
    setQrCode(result.data.totp.qr_code ?? '');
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
      setQrCode('');
      await refresh();
    });
  };

  const sendInvitation = async (staffId: string, valid: () => boolean, created = false) => {
    if (!valid()) return;
    const prefix = created ? 'Invitation created. ' : '';
    try {
      const result = await supabase.functions.invoke('send-staff-invite', { body: { staff_id: staffId } });
      if (!valid()) return;
      const status = result.error ? 'unknown' : result.data?.status;
      if (status === 'accepted') setMessage(prefix + 'Invitation email accepted for delivery.');
      else if (status === 'not_configured') setError(prefix + 'Email delivery is not configured. You can still view and privately share the code.');
      else if (status === 'rate_limited') setError(prefix + 'An email was recently requested. Wait before resending; check the recipient inbox first.');
      else if (status === 'legacy') setError(prefix + 'Replace the legacy invitation code before sending an email.');
      else if (status === 'unavailable') setError(prefix + 'This invitation is no longer available. Refresh the directory.');
      else if (status === 'failed') setError(prefix + 'Email could not be sent. You can resend or share the code privately.');
      else setError(prefix + 'Email delivery could not be confirmed. Check the recipient inbox before resending.');
    } catch {
      if (valid()) setError(prefix + 'Email delivery could not be confirmed. Check the recipient inbox before resending.');
    }
  };

  const resendInvitation = (staff: Staff) => void act(async valid => {
    await sendInvitation(staff.id, valid);
    if (valid()) await refresh();
  });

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
    setInvitation({ staffId: result.data.staff_id, code: result.data.code, expires_at: result.data.expires_at, email: form.email.trim() });
    setForm(emptyForm);
    await sendInvitation(result.data.staff_id, valid, true);
    if (valid()) { if (offset !== 0) setOffset(0); else await refresh(); }
  });

  const revealInvitation = (staff: Staff, replaceLegacy = false) => void act(async valid => {
    setInvitation(null);
    const result = await supabase.rpc('staff_admin_reveal_invitation', { p_staff_id: staff.id, p_replace_legacy: replaceLegacy });
    if (!valid()) return;
    if (result.error) { if (result.error.code === '42501') await refresh(); throw new Error('Invitation lookup failed'); }
    if (result.data?.status === 'legacy') { setReplaceStaff(staff); return; }
    setReplaceStaff(null);
    if (result.data?.status !== 'ready' || !result.data.code) {
      setError('This invitation is expired, used, cancelled or unavailable. Refresh the directory.'); await refresh(); return;
    }
    setInvitation({ staffId: staff.id, code: result.data.code, expires_at: result.data.expires_at, email: result.data.email });
    if (replaceLegacy) { setMessage('Replacement code created. The old code no longer works.'); await refresh(); }
  });

  const openReview = (staff: Staff) => void act(async valid => {
    setInvitation(null); setReplaceStaff(null); setEditingTeam(null); setReferralShareId(null); setConfirmStaff(null);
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

  return <div className="mx-auto w-full max-w-shell space-y-5">
    <StaffPortalBanner title="Staff management" subtitle="Manage staff access, sales, commissions and service workspaces." label="Super Admin"
      actions={<Button asChild variant="outline" className="min-h-touch border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"><Link href="/app/platform"><ArrowLeft aria-hidden="true" className="mr-2 h-4 w-4"/>Platform administration</Link></Button>} />
    {error && <p role="alert" className="rounded-lg border border-destructive p-3 text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="rounded-lg border p-3 text-sm">{message}</p>}
    {gate === 'loading' && <p role="status">Checking administrator access…</p>}
    {gate === 'denied' && <div className="rounded-xl border p-4 space-y-3">
      <p>A verified platform Super Admin session or authenticator verification is required.</p>
      <Button variant="outline" disabled={busy} onClick={() => void refresh()}>Check access again</Button>
    </div>}
    {gate === 'mfa' && <div className="max-w-lg space-y-4 rounded-xl border p-4">
      <h2 className="font-semibold">Verify administrator access</h2>
      <p className="text-sm text-muted-foreground">Your current session has not been verified for Staff Management. Sign in again through the regular DairiQ platform to reuse its verification, or complete the authenticator fallback below.</p>
      <Button variant="outline" disabled={busy} onClick={()=>void act(async()=>{const result=await supabase.auth.signOut({scope:'local'});if(result.error)throw result.error;window.location.assign('/signin')})}>Verify via platform sign-in</Button>
      {!factorId ? <Button disabled={busy} onClick={enroll}>Set up authenticator fallback</Button> :
        <form className="space-y-3" onSubmit={verify}>
          {setupKey && <AuthenticatorSetup setupKey={setupKey} qrCode={qrCode} />}
          <Label htmlFor="admin-mfa-code">Authenticator code</Label>
          <Input id="admin-mfa-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value)} required />
          <Button disabled={busy || code.length !== 6}>Verify</Button>
        </form>}
    </div>}
    {gate === 'ready' && data && <>
      <StaffWorkspaceLayout admin label={adminStaffSections.find(item=>item.id===section)?.label || 'Staff management'}
        navigation={<StaffSectionNavigation sections={adminStaffSections} active={section} disabled={busy} onChange={next => {
        if (next === section) return;
        setInvitation(null); setReplaceStaff(null); setEditingTeam(null); setReferralShareId(null); setReview(null); setConfirmStaff(null);
        setSection(next);
      }} />}>
      {section === 'operations' && <StaffOperationsWorkspace admin onUnauthorized={refresh} />}
      {section === 'support' && <StaffSupportEscalations onUnauthorized={refresh} />}
      {section === 'crm' && <StaffCRM admin onUnauthorized={refresh} />}
      {section === 'performance' && <StaffSalesPerformance admin onUnauthorized={refresh} />}
      {section === 'targets' && <StaffSalesTargets admin onUnauthorized={refresh} />}
      {section === 'rules' && <CommissionRuleEditor onUnauthorized={refresh} onChanged={() => setReview(null)} />}
      {section === 'directory' && <>
      {review ? <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{review.staff.display_name} · {review.staff.staff_code}</h2><Button variant="ghost" disabled={busy} onClick={() => setReview(null)}>Back to staff directory</Button></div>
        <CommissionPreview preview={review.preview} onRefresh={() => openReview(review.staff)} onCapture={captureReview} busy={busy} />
        <StaffPayoutProfileReview key={'destination:'+review.staff.id} staffId={review.staff.id} onUnauthorized={refresh} />
        <CommissionLedger key={review.staff.id} staffId={review.staff.id} snapshotCount={review.preview.snapshotCount} onUnauthorized={refresh} />
      </div> : <>
        <form className="space-y-3 rounded-xl border bg-card p-4" onSubmit={event => { event.preventDefault(); if (form.name.trim() && form.email.trim()) invite(); }}>
          <h2 className="flex items-center gap-2 font-semibold"><UserPlus aria-hidden="true" className="h-5 w-5 text-primary"/>Add staff member</h2>
          <p className="text-sm text-muted-foreground">Invite every staff member, including people who already have a DairiQ account. Access starts only after they accept and verify their authenticator.</p>
          <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="staff-name">Full name</Label><Input id="staff-name" maxLength={150} required value={form.name} onChange={e => setForm(f => ({...f,name:e.target.value}))}/></div>
          <div className="space-y-1"><Label htmlFor="staff-email">Work email</Label><Input id="staff-email" type="email" maxLength={254} required value={form.email} onChange={e => setForm(f => ({...f,email:e.target.value}))}/></div>
          <div className="space-y-1"><Label htmlFor="staff-role">Staff role</Label><select id="staff-role" className="w-full rounded-md border bg-background p-2 text-sm" value={form.role} onChange={e => setForm(f => ({...f,role:e.target.value}))}>{Object.entries(roles).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="space-y-1"><Label htmlFor="staff-employment">Employment type</Label><select id="staff-employment" className="w-full rounded-md border bg-background p-2 text-sm" value={form.employment} onChange={e => setForm(f => ({...f,employment:e.target.value}))}>{Object.entries(employment).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="space-y-1"><Label htmlFor="staff-territory">Territory (optional)</Label><Input id="staff-territory" maxLength={150} value={form.territory} onChange={e => setForm(f => ({...f,territory:e.target.value}))}/></div>
          </div>
          <div className="flex flex-wrap gap-2"><Button className="w-full sm:w-auto" disabled={busy || !form.name.trim() || !form.email.trim()} type="submit"><UserPlus aria-hidden="true" className="mr-2 h-4 w-4"/>Create &amp; send invitation</Button></div>

        </form>
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Staff directory ({data.total})</h2>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void refresh()}>Refresh</Button>
        </div>
        {!data.staff.length && <p className="text-sm text-muted-foreground">No staff records on this page.</p>}
        {data.staff.map(s => <article key={s.id} className="flex min-w-0 flex-col gap-3 rounded-tile border bg-background p-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary font-display text-sm font-bold text-secondary-foreground">{s.display_name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase() || 'DQ'}</span>
              <p className="min-w-0 flex-1 break-words font-semibold">{s.display_name}</p>
              <span className={'rounded-full border px-2.5 py-1 text-xs font-semibold capitalize '+(s.status==='active'?'border-primary/30 bg-primary/10 text-primary':s.status==='invited'?'border-warning/60 bg-warning/15 text-foreground':'bg-muted text-muted-foreground')}>{s.status}</span>
            </div>
            <p className="text-sm break-words">{s.email || 'Auth identity removed'} · {roles[s.workspace_role as keyof typeof roles] || s.workspace_role}</p>
            <p className="text-xs text-muted-foreground break-all">{s.staff_code} · {s.territory || 'No territory'} · {employment[s.employment_type as keyof typeof employment] || s.employment_type}</p>
            {['sales_agent','sales_manager','regional_manager'].includes(s.workspace_role) && <p className="text-xs text-muted-foreground">Reports to: {s.manager_id ? data.staff.find(manager => manager.id === s.manager_id)?.display_name || 'Assigned manager' : 'Unassigned'}</p>}
            {editingTeam === s.id && <StaffTeamAssignment key={s.id} staffId={s.id} staffName={s.display_name} onCancel={() => setEditingTeam(null)} onSaved={async () => { setEditingTeam(null); await refresh(); setMessage('Reporting line saved.'); }} />}
            {s.status === 'invited' && s.invitation_expires_at && <p className="text-xs">{Date.parse(s.invitation_expires_at) <= Date.now() ? 'Invitation expired; cancel and reissue' : 'Invited · awaiting activation'}</p>}
            {s.status === 'invited' && <p className="text-xs text-muted-foreground">Email: {s.invitation_email_status === 'accepted' ? 'Accepted for delivery' : s.invitation_email_status === 'failed' ? 'Send failed' : s.invitation_email_status === 'pending' || s.invitation_email_status === 'unknown' ? 'Delivery unconfirmed' : 'Not requested'}{s.invitation_email_attempt_at ? ' · ' + new Date(s.invitation_email_attempt_at).toLocaleString('en-KE', {timeZone:'Africa/Nairobi'}) + ' EAT' : ''}</p>}
            {s.referral_code && <p className="text-xs break-all">Referral: {s.referral_code}{s.revoked_at ? ' (disabled)' : ' (active)'}</p>}
            {s.status==='active' && s.referral_code && !s.revoked_at && referralShareId===s.id && <StaffReferralShare key={s.referral_code} referral={s.referral_code} compact disabled={busy} />}
        {invitation?.staffId === s.id && <section role="region" aria-label="Invitation code" className="space-y-2 rounded-lg border p-3 text-sm">
          <p className="font-medium">Invitation code for {invitation.email}</p>
          <p>Share privately with the staff member. They can open <Link className="underline" href="/staff/login">Staff sign-in</Link> to sign in with an existing account or create a new account, accept the invitation and verify their authenticator. An email is requested when an invitation is created. You can resend from the directory without changing the code or expiry.</p>
          <p>Expires: {new Date(invitation.expires_at).toLocaleString('en-KE', {timeZone:'Africa/Nairobi'})} EAT. The code hides after one minute; you can reopen it while pending.</p>
          <code className="block break-all rounded border p-2">{invitation.code}</code>
          <Button type="button" variant="outline" size="sm" onClick={() => void navigator.clipboard.writeText(invitation.code).then(() => setMessage('Invitation code copied.')).catch(() => setError('Copy not available. Select and copy the code.'))}>Copy code</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setInvitation(null)}>Hide code</Button>
        </section>}
        {replaceStaff?.id === s.id && <section role="alertdialog" aria-label="Replace legacy invitation" className="space-y-2 rounded-lg border p-3 text-sm">
          <p>Replace the invitation code for {replaceStaff.display_name}? The old code will stop working. The original expiry remains unchanged.</p>
          <Button type="button" disabled={busy} onClick={() => revealInvitation(replaceStaff,true)}>Replace code</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setReplaceStaff(null)}>Cancel</Button>
        </section>}

          </div>
          <div className="flex flex-wrap gap-2 border-t pt-3">
            {s.status === 'invited' && s.invitation_expires_at && Date.parse(s.invitation_expires_at) > Date.now() && <Button size="sm" variant="outline" disabled={busy} onClick={() => revealInvitation(s)}>{s.invitation_retrievable ? 'View invitation code' : 'Replace legacy code'}</Button>}
            {s.status === 'invited' && s.invitation_retrievable && s.invitation_expires_at && Date.parse(s.invitation_expires_at) > Date.now() && <Button size="sm" variant="outline" disabled={busy} onClick={() => resendInvitation(s)}>{s.invitation_email_attempt_at ? 'Resend invitation email' : 'Send invitation email'}</Button>}
            {s.status !== 'deactivated' && ['sales_agent','sales_manager','regional_manager'].includes(s.workspace_role) && <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditingTeam(s.id)}>Reporting line</Button>}
            {s.status==='active' && s.referral_code && !s.revoked_at && <Button size="sm" variant="outline" disabled={busy} onClick={() => setReferralShareId(current=>current===s.id?null:s.id)}>{referralShareId===s.id?'Hide QR':'Referral QR'}</Button>}
            {s.status !== 'invited' && <Button size="sm" variant="outline" disabled={busy} onClick={() => openReview(s)}>Commissions</Button>}
            {s.status !== 'deactivated' && <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmStaff(s)}>{s.status === 'invited' ? 'Cancel invitation' : 'Deactivate'}</Button>}
          </div>
        </article>)}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={busy || offset === 0} onClick={() => { setInvitation(null); setReplaceStaff(null); setEditingTeam(null); setReferralShareId(null); setOffset(n => Math.max(0,n-pageSize)); }}>Previous</Button>
          <Button variant="outline" size="sm" disabled={busy || offset+pageSize >= data.total} onClick={() => { setInvitation(null); setReplaceStaff(null); setEditingTeam(null); setReferralShareId(null); setOffset(n => n+pageSize); }}>Next</Button>
        </div>
      </section>
      {confirmStaff && <section role="alertdialog" aria-label="Confirm staff deactivation" className="space-y-3 rounded-xl border border-destructive p-4">
        <h2 className="font-semibold">{confirmStaff.status === 'invited' ? 'Cancel invitation for' : 'Deactivate'} {confirmStaff.display_name}?</h2>
        <p className="text-sm">Staff workspace access and new referrals will be disabled immediately. Historical records are retained. Reactivation is not supported in this release.</p>
        <div className="flex gap-2"><Button variant="destructive" disabled={busy} onClick={deactivate}>Confirm deactivation</Button><Button variant="outline" disabled={busy} onClick={() => setConfirmStaff(null)}>Cancel</Button></div>
      </section>}
      </>}
      </>}
      {section === 'settings' && <form className="space-y-3 self-start rounded-xl border bg-card p-4" onSubmit={changeCutoff}>
          <h2 className="font-semibold">Daily session expiry</h2>
          <p className="text-sm text-muted-foreground">Current cut-off: {data.cutoff?.slice(0,5)} East Africa Time. Changing the cut-off applies to staff workspace sessions.</p>
          <Label htmlFor="staff-cutoff">New cut-off (EAT)</Label>
          <Input id="staff-cutoff" type="time" required value={cutoffDraft || data.cutoff?.slice(0,5) || '21:00'} onChange={e => setCutoffDraft(e.target.value)}/>
          <Button disabled={busy || !cutoffDraft} type="submit">Save cut-off</Button>
        </form>}
      </StaffWorkspaceLayout>
    </>}
  </div>;
}
