'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ArrowLeft, CheckCircle2, AlertTriangle, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';

export default function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, twoFactorChecked, twoFactorRequired } = useAuth();
  const inviteToken = searchParams.get('invite');

  useEffect(() => {
    // Only redirect after 2FA status has been fully determined
    if (user && twoFactorChecked) {
      if (twoFactorRequired) {
        router.push(`/app/verify-2fa?uid=${user.id}`);
      } else {
        if (inviteToken) {
          acceptInvitation(inviteToken);
        } else {
          router.push('/app/dashboard');
        }
      }
    }
  }, [user, twoFactorChecked, twoFactorRequired, router, inviteToken]);

  const acceptInvitation = async (token: string) => {
    setInviteStatus('Accepting your invitation...');
    const { data: result, error: rpcError } = await supabase
      .rpc('accept_farm_invitation', { p_token: token });

    if (rpcError) {
      setInviteStatus(null);
      setError('Failed to accept invitation: ' + rpcError.message);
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
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setLoading(false);
    } else if (data.user && inviteToken) {
      await acceptInvitation(inviteToken);
      setLoading(false);
    }
    // For non-invite logins, the useEffect will handle the redirect
    // based on 2FA status (triggered by onAuthStateChange)
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-primary/5 via-background to-accent/5">
      <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} />
      <div className="w-full max-w-md">
        <Link href="/" className="flex items-center gap-2 mb-8 justify-center group">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-lg shadow-md transition-transform group-hover:scale-105">
            <span className="font-display">Q</span>
          </div>
          <span className="font-display text-2xl font-bold tracking-tight">
            Dairi<span className="text-primary">Q</span>
          </span>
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

        <Card className="shadow-xl">
          <CardHeader className="text-center">
            <CardTitle className="font-display text-2xl">Welcome back</CardTitle>
            <CardDescription>Sign in to your farm dashboard</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="you@farm.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="•••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={loading}
                />
              </div>
              {error && (
                <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>
              )}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Sign In'}
              </Button>
            </form>

            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="text-sm text-primary hover:underline"
              >
                Forgot your password?
              </button>
            </div>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              Don&apos;t have an account?{' '}
              <Link href={inviteToken ? `/signup?invite=${inviteToken}` : '/signup'} className="font-medium text-primary hover:underline">
                Sign up free
              </Link>
            </p>
          </CardContent>
        </Card>

        <div className="mt-6 text-center">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to home
          </Link>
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
            {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send reset link'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
