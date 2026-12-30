'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, CheckCircle2, AlertTriangle, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { validatePassword, passwordRules, passwordStrength } from '@/lib/password-rules';

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [verifying, setVerifying] = useState(true);
  const [tokenError, setTokenError] = useState('');
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const tokenHash = searchParams.get('token_hash');
    const type = searchParams.get('type');

    if (tokenHash && type === 'recovery') {
      // Exchange the recovery token for a session
      supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: 'recovery',
      }).then(({ error: verifyError }) => {
        if (verifyError) {
          console.error('[reset-password] recovery link verification failed', { code: verifyError.status ?? 'UNKNOWN' });
          setTokenError('This password reset link is no longer valid. Request a new one.');
          setVerifying(false);
          return;
        }
        setVerifying(false);
      });
    } else {
      // Check if we already have a session (e.g. user clicked the link while logged in,
      // or the token was already exchanged)
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session) {
          setVerifying(false);
        } else {
          setTokenError('Invalid or expired reset link. Please request a new one.');
          setVerifying(false);
        }
      });
    }
  }, [searchParams, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const ruleError = validatePassword(password);
    if (ruleError) { setError(ruleError); return; }
    if (password !== confirmPassword) { setError('Passwords do not match'); return; }
    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      console.error('[reset-password] password update failed', { code: updateError.status ?? 'UNKNOWN' });
      setError('We could not update your password. Request a new reset link and try again.');
      setLoading(false);
      return;
    }
    setSuccess(true);
    setLoading(false);
  };

  if (verifying) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (tokenError) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-primary/5 via-background to-accent/5">
        <div className="w-full max-w-md">
          <Link href="/" className="flex items-center gap-2 mb-8 justify-center group">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-lg shadow-md transition-transform group-hover:scale-105">
              <span className="font-display">Q</span>
            </div>
            <span className="font-display text-2xl font-bold tracking-tight">
              Dairi<span className="text-primary">Q</span>
            </span>
          </Link>
          <Card className="shadow-xl">
            <CardHeader className="text-center">
              <CardTitle className="font-display text-2xl">Link expired</CardTitle>
              <CardDescription>{tokenError}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button className="w-full" onClick={() => router.push('/signin')}>
                Back to sign in
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-gradient-to-br from-primary/5 via-background to-accent/5">
      <div className="w-full max-w-md">
        <Link href="/" className="flex items-center gap-2 mb-8 justify-center group">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-lg shadow-md transition-transform group-hover:scale-105">
            <span className="font-display">Q</span>
          </div>
          <span className="font-display text-2xl font-bold tracking-tight">
            Dairi<span className="text-primary">Q</span>
          </span>
        </Link>

        <Card className="shadow-xl">
          <CardHeader className="text-center">
            <CardTitle className="font-display text-2xl">Set a new password</CardTitle>
            <CardDescription>Choose a strong password for your account</CardDescription>
          </CardHeader>
          <CardContent>
            {success ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm text-success">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>Your password has been updated.</span>
                </div>
                <Button className="w-full" onClick={() => router.push('/signin')}>
                  Continue to sign in
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="new-password">New password</Label>
                  <Input
                    id="new-password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    disabled={loading}
                    autoFocus
                  />
                  {password && (
                    <PasswordHints password={password} />
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirm password</Label>
                  <Input
                    id="confirm-password"
                    type="password"
                    placeholder="••••••••"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    disabled={loading}
                  />
                </div>
                {error && (
                  <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>
                )}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Update password'}
                </Button>
              </form>
            )}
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

function PasswordHints({ password }: { password: string }) {
  const strength = passwordStrength(password);
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
          <div className={`h-full rounded-full transition-all ${strength.color}`} style={{ width: `${(strength.score / 5) * 100}%` }} />
        </div>
        <span className="text-xs text-muted-foreground shrink-0">{strength.label}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {passwordRules.map((rule) => {
          const passed = rule.test(password);
          return (
            <div key={rule.label} className={`flex items-center gap-1 text-xs ${passed ? 'text-success' : 'text-muted-foreground'}`}>
              {passed ? <CheckCircle2 className="h-3 w-3 shrink-0" /> : <AlertTriangle className="h-3 w-3 shrink-0 opacity-40" />}
              {rule.label}
            </div>
          );
        })}
      </div>
    </div>
  );
}
