'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';

type Gate =
  | { status: 'sign_in' | 'not_authorized' | 'reauthenticate' | 'mfa_required' }
  | { status: 'ready'; staff: { staffCode: string; displayName: string; workspaceRole: string }; expiresAt: string };

const isStaging = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') ===
  'https://qggzkwovufvxcqyuxzla.supabase.co';

const roleLabels: Record<string, string> = {
  sales_agent: 'Sales agent', sales_manager: 'Sales manager', regional_manager: 'Regional manager',
  finance: 'Finance', operations: 'Operations', support: 'Support', super_admin: 'Super Admin',
};

export function StaffSignIn() {
  const [gate, setGate] = useState<Gate>({ status: 'sign_in' });
  const [loading, setLoading] = useState(isStaging);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [factorId, setFactorId] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [code, setCode] = useState('');
  const [factorLookupFailed, setFactorLookupFailed] = useState(false);
  const [factorLoading, setFactorLoading] = useState(true);
  const [factorRefresh, setFactorRefresh] = useState(0);
  const revision = useRef(0);
  const busyRef = useRef(false);

  const refresh = useCallback(async () => {
    const id = ++revision.current;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (id !== revision.current) return;
      if (!session) { setGate({ status: 'sign_in' }); return; }
      const { data, error: readError } = await supabase.rpc('get_my_staff_workspace');
      if (id !== revision.current) return;
      if (readError || !data?.status) throw new Error('Could not check staff access');
      setGate(data as Gate);
    } catch {
      if (id === revision.current) {
        setGate({ status: 'sign_in' });
        setError('Could not check staff access. Try again.');
      }
    } finally { if (id === revision.current) setLoading(false); }
  }, []);

  useEffect(() => {
    if (!isStaging) return;
    void refresh();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        ++revision.current;
        setGate({ status: 'sign_in' });
        setFactorId('');
        setSetupKey('');
        setCode('');
        setLoading(false);
      }
    });
    return () => { ++revision.current; subscription.unsubscribe(); };
  }, [refresh]);

  useEffect(() => {
    if (gate.status !== 'ready') return;
    const recheck = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(recheck, 30000);
    const untilExpiry = Math.max(0, Date.parse(gate.expiresAt) - Date.now());
    const expiryTimer = window.setTimeout(() => {
      ++revision.current;
      setGate({ status: 'reauthenticate' });
    }, untilExpiry + 500);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(expiryTimer);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, [gate, refresh]);

  useEffect(() => {
    if (gate.status !== 'mfa_required') return;
    let current = true;
    setFactorLookupFailed(false);
    setFactorLoading(true);
    void supabase.auth.mfa.listFactors().then(({ data, error: factorError }) => {
      if (!current) return;
      if (factorError) { setFactorLookupFailed(true); return; }
      setFactorId(data.totp[0]?.id ?? '');
    }).catch(() => { if (current) setFactorLookupFailed(true); })
      .finally(() => { if (current) setFactorLoading(false); });
    return () => { current = false; };
  }, [gate.status, factorRefresh]);

  const run = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch { setError('That didn’t work. Check your details and try again.'); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const signIn = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      setPassword('');
      if (signInError) { setError('Could not sign in with those details.'); return; }
      await refresh();
    });
  };

  const setup = () => run(async () => {
    const { data, error: setupError } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
    if (setupError || !data?.totp?.secret) throw new Error('Could not enroll factor');
    setFactorId(data.id);
    setSetupKey(data.totp.secret);
  });

  const verify = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!factorId || !/^\d{6}$/.test(code)) return;
      const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      setCode('');
      if (verifyError) { setError('The authenticator code did not verify. Try a new code.'); return; }
      setSetupKey('');
      await refresh();
    });
  };

  const signOut = () => run(async () => {
    ++revision.current;
    setGate({ status: 'sign_in' });
    setFactorId('');
    setSetupKey('');
    setCode('');
    const { error: logoutError } = await supabase.auth.signOut({ scope: 'local' });
    if (logoutError) throw logoutError;
  });

  return (
    <main className="mx-auto flex min-h-[85dvh] max-w-md flex-col justify-center gap-5 px-5 py-10">
      <h1 className="text-3xl font-semibold">DairiQ Staff</h1>
      {!isStaging ? <p>Staff sign-in is not available here.</p> : loading ? <p role="status">Checking staff access…</p> :
        gate.status === 'ready' ? <>
          <p>Welcome, {gate.staff.displayName}.</p>
          <p>{roleLabels[gate.staff.workspaceRole] ?? 'Staff'} · {gate.staff.staffCode}</p>
          <p className="text-sm text-muted-foreground">Sales and commissions aren’t connected to this workspace yet.</p>
          <Button variant="outline" disabled={busy} onClick={() => void signOut()}>Sign out</Button>
        </> : gate.status === 'not_authorized' ? <>
          <p>This account doesn’t have active staff access. Ask your DairiQ administrator to confirm your invitation.</p>
          <Button variant="outline" disabled={busy} onClick={() => void signOut()}>Use another account</Button>
        </> : gate.status === 'reauthenticate' ? <>
          <p>Your daily staff session expired. Sign out and sign back in to continue.</p>
          <Button disabled={busy} onClick={() => void signOut()}>Sign out</Button>
        </> : gate.status === 'mfa_required' ? <>
          <p>Verify with an authenticator app to open your staff workspace.</p>
          {factorLoading ? <p role="status">Checking your authenticator…</p> : factorLookupFailed ? <Button variant="outline" disabled={busy} onClick={() => setFactorRefresh((value) => value + 1)}>Check authenticator again</Button> : !factorId ?
            <Button disabled={busy} onClick={() => void setup()}>Set up authenticator</Button> :
            <form className="space-y-4" onSubmit={verify}>
              {setupKey && <div className="space-y-2"><p className="text-sm">Add a time-based entry in your authenticator app and enter this setup key. Don’t share it.</p><code className="block break-all rounded border p-3">{setupKey}</code></div>}
              <Label htmlFor="staff-code">Authenticator code</Label>
              <Input id="staff-code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} required />
              <Button disabled={busy || code.length !== 6}>Verify code</Button>
            </form>}
          <Button variant="outline" disabled={busy} onClick={() => void signOut()}>Sign out</Button>
        </> : <form className="space-y-4" onSubmit={signIn}>
          <p className="text-sm text-muted-foreground">For invited DairiQ staff. Use your existing DairiQ account.</p>
          <div className="space-y-2"><Label htmlFor="staff-email">Work email</Label><Input id="staff-email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="staff-password">Password</Label><Input id="staff-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></div>
          <Button disabled={busy} className="w-full">Sign in</Button>
        </form>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Link href="/signin" className="text-sm underline">Back to regular sign-in</Link>
    </main>
  );
}
