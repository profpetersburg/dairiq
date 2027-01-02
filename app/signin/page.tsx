'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ArrowLeft, CheckCircle2, AlertTriangle, Mail, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Logo } from '@/components/brand/logo';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { useAccountWorkspace } from '@/lib/use-account-workspace';

import { signupIntent, signupDestination } from '@/lib/signup-journey';
import { subscriptionReminderRequested, SUBSCRIPTION_REMINDER_PATH, SUBSCRIPTION_REMINDER_QUERY } from '@/lib/subscription-reminder-route';

export default function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, twoFactorChecked, twoFactorRequired } = useAuth();
  const inviteToken = searchParams.get('invite');
  const selectedIntent = inviteToken ? null : signupIntent(searchParams.get('intent'));
  const driverIntent = selectedIntent === 'driver';
  const reminderDestination = subscriptionReminderRequested(searchParams.get('destination'), selectedIntent, inviteToken);
  const workspace = useAccountWorkspace(user?.id, user?.email);

  useEffect(() => {
    // Skip the session redirect while an explicit sign-out from the 2FA page is
    // still completing — otherwise the user gets bounced straight back.
    let signingOut = false;
    try { signingOut = sessionStorage.getItem('dairiq-signing-out') === '1'; } catch {}

    // Only redirect after 2FA status has been fully determined
    if (user && !signingOut && workspace === 'staff') {
      router.replace('/staff/login');
      return;
    }
    if (user && twoFactorChecked && !signingOut && workspace === 'public') {
      if (twoFactorRequired) {
        router.push(`/app/verify-2fa?uid=${user.id}${selectedIntent ? '&intent='+selectedIntent : reminderDestination ? '&'+SUBSCRIPTION_REMINDER_QUERY : ''}`);
      } else {
        if (inviteToken) {
          acceptInvitation(inviteToken);
        } else {
          router.push(reminderDestination ? SUBSCRIPTION_REMINDER_PATH : signupDestination(selectedIntent));
        }
      }
    }
  }, [user, twoFactorChecked, twoFactorRequired, router, inviteToken, workspace, selectedIntent, reminderDestination]);

  const acceptInvitation = async (token: string) => {
    setInviteStatus('Accepting your invitation...');
    const { data: result, error: rpcError } = await supabase
      .rpc('accept_farm_invitation', { p_token: token });

    if (rpcError) {
      console.error('[signin] invitation acceptance failed', { code: rpcError.code ?? 'UNKNOWN' });
      setInviteStatus(null);
      setError('We could not accept this invitation. Ask the farm owner to send a new invite.');
      return;
    }

    if (result && result.success === false) {
      setInviteStatus(null);
      setError(result.error || 'Invalid or expired invitation link.');
      return;
    }

    setInviteStatus(`Success! You've joined ${result?.farm_name || 'the farm'}.`);
    setTimeout(() => router.push('/app/dashboard'), 1500);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      console.error('[signin] sign-in failed', { code: error.status ?? 'UNKNOWN' });
      setError('That email and password combination did not work. Please try again.');
      setLoading(false);
    } else {
      setLoading(false);
    }
    // The authenticated workspace and 2FA checks above own every redirect,
    // including farm invitations.
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-surface px-4 py-10">
      <div className="pointer-events-none absolute inset-0 bg-aurora opacity-70" aria-hidden="true" />
      <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} />
      <div className="relative w-full max-w-md animate-rise">
        <Link href="/" className="mb-8 flex items-center justify-center" aria-label="DairiQ home">
          <Logo />
        </Link>

        {inviteToken && (
          <Card className="mb-4 border-primary/30 bg-primary/5">
            <CardContent className="pt-4 pb-4">
              <div className="flex items-center gap-2 text-sm">
                {inviteStatus ? (
                  <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-primary shrink-0" />
                )}
                <span className="text-foreground">
                  {inviteStatus || 'You have a pending invitation. Sign in to accept it, or create a new account if you don\'t have one.'}
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        <Card variant="elevated">
          <CardHeader className="text-center">
            <CardTitle className="text-2xl">{driverIntent ? 'Driver sign-in' : selectedIntent === 'supplier' ? 'Supplier sign-in' : selectedIntent === 'veterinarian' ? 'Veterinarian sign-in' : 'Welcome back'}</CardTitle>
            <CardDescription>{driverIntent ? 'Continue your driver application or open your driver workspace' : 'Sign in to your DairiQ account'}</CardDescription>
          </CardHeader>
          <CardContent>
            {user && (workspace === 'error' || workspace === 'sign_in') && <p role="alert" className="mb-4 text-sm text-destructive">Could not verify your workspace. Refresh the page or sign in again.</p>}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@farm.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    disabled={loading}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                >
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Signing in
                  </>
                ) : (
                  'Sign In'
                )}
              </Button>
            </form>

            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="rounded text-sm font-medium text-primary hover:underline"
              >
                Forgot your password?
              </button>
            </div>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              Don&apos;t have an account?{' '}
              <Link href={inviteToken ? `/signup?invite=${inviteToken}` : selectedIntent ? '/signup?intent='+selectedIntent : '/signup'} className="font-medium text-primary hover:underline">
                Sign up free
              </Link>
            </p>
          </CardContent>
        </Card>

        <div className="mt-6 text-center">
          <Link href="/" className="inline-flex min-h-touch items-center gap-1.5 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to home
          </Link>
          {['https://qggzkwovufvxcqyuxzla.supabase.co', 'https://jnfnoaiacssshqjvzuag.supabase.co'].includes(process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') ?? '') && (
            <Link href="/staff/login" className="ml-4 text-sm text-muted-foreground underline">Staff sign-in</Link>
          )}
        </div>
      </div>
    </div>
  );
}

function ForgotPasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) { setError('Enter your email address'); return; }
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/send-password-reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ email: email.trim() }),
      });
      const result = await response.json();
      if (!response.ok || result.error) {
        setError(result.error || result.message || 'Failed to send reset email');
        setLoading(false);
        return;
      }
      setSent(true);
      setLoading(false);
    } catch {
      setError('Failed to send reset email. Please try again.');
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) { setSent(false); setEmail(''); setError(''); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Reset your password
          </DialogTitle>
        </DialogHeader>
        {sent ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Check your email for a password reset link.</span>
            </div>
            <p className="text-sm text-muted-foreground">
              The link expires in 1 hour. If you don&apos;t see the email, check your spam folder.
            </p>
            <Button className="w-full" onClick={() => onOpenChange(false)}>Close</Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Enter your account email and we&apos;ll send you a link to set a new password.
            </p>
            <div className="space-y-2">
              <Label htmlFor="reset-email">Email</Label>
              <Input
                id="reset-email"
                type="email"
                placeholder="you@farm.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
              />
            </div>
            {error && (
              <p
                role="alert"
                className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Send reset link'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
