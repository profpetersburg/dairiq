'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ArrowLeft, Check, CheckCircle2, AlertTriangle, Store, Bike } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';

export default function SignUpPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [farmName, setFarmName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const inviteToken = searchParams.get('invite');
  const planId = searchParams.get('plan');
  const cycleParam = searchParams.get('cycle');
  const intentParam = searchParams.get('intent');
  const intent: 'supplier' | 'driver' | null =
    intentParam === 'supplier' || intentParam === 'driver' ? intentParam : null;

  // Where a new account lands. An invitation wins over a plan, which wins over the
  // role the person picked on the join page.
  const afterSignupPath = inviteToken
    ? '/app/dashboard'
    : planId
      ? `/app/settings?plan=${encodeURIComponent(planId)}${cycleParam ? `&cycle=${cycleParam}` : ''}`
      : intent === 'supplier'
        ? '/app/supplier/onboarding'
        : intent === 'driver'
          ? '/app/driver'
          : '/app/dashboard';

  useEffect(() => {
    if (user) {
      if (inviteToken) {
        acceptInvitation(inviteToken);
      } else {
        router.push(afterSignupPath);
      }
    }
  }, [user, router, inviteToken, afterSignupPath]);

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

    if (inviteToken) {
      // Invitation flow — sign up without creating a new farm
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }
      if (data.user) {
        await acceptInvitation(inviteToken);
      }
      return;
    }

    // Normal signup — create account + org + farm
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }

    if (data.user && farmName) {
      const { data: orgData, error: orgError } = await supabase
        .from('organisations')
        .insert({ name: farmName.trim() + ' Organisation', owner_user_id: data.user.id })
        .select('id')
        .single();

      if (orgError) {
        setError('Account created but organisation setup failed. You can complete setup later.');
        setLoading(false);
        return;
      }

      const { error: farmError } = await supabase
        .from('farms')
        .insert({ name: farmName, user_id: data.user.id, org_id: orgData.id });
      if (farmError) {
        setError('Account created but farm setup failed. You can add your farm later.');
      }
    }

    router.push(afterSignupPath);
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-gradient-to-br from-primary/5 via-background to-accent/5">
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
                  {inviteStatus || 'You have a pending invitation. Create an account to accept it.'}
                </span>
              </div>
            </CardContent>
          </Card>
        )}

        {intent && !inviteToken && (
          <Card className="mb-4 border-primary/30 bg-primary/5">
            <CardContent className="flex items-start gap-2.5 pt-4 pb-4">
              {intent === 'supplier' ? (
                <Store className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              ) : (
                <Bike className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              )}
              <span className="text-sm text-foreground">
                {intent === 'supplier'
                  ? 'Create your account first. Next you will add your business details for verification.'
                  : 'Create your account first. Next you will fill in your vehicle and licence details.'}
              </span>
            </CardContent>
          </Card>
        )}

        <Card className="shadow-xl">
          <CardHeader className="text-center">
            <CardTitle className="font-display text-2xl">
              {inviteToken
                ? 'Create Account & Accept Invite'
                : intent === 'supplier'
                  ? 'Start selling'
                  : intent === 'driver'
                    ? 'Start delivering'
                    : 'Start free'}
            </CardTitle>
            <CardDescription>
              {inviteToken
                ? 'Sign up to join the farm you were invited to'
                : intent === 'supplier'
                  ? 'Create your account, then complete business onboarding'
                  : intent === 'driver'
                    ? 'Create your account, then register your vehicle'
                    : 'Create your account and set up your farm'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {!inviteToken && (
                <div className="space-y-2">
                  <Label htmlFor="farmName">
                    {intent === 'supplier' ? 'Farm or business name' : 'Farm name'}
                  </Label>
                  <Input
                    id="farmName"
                    type="text"
                    placeholder="Green Valley Dairy"
                    value={farmName}
                    onChange={(e) => setFarmName(e.target.value)}
                    disabled={loading}
                  />
                </div>
              )}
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
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={6}
                  disabled={loading}
                />
              </div>
              {error && (
                <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>
              )}
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Create Account'}
              </Button>
            </form>

            {!inviteToken && (
              <>
                <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                  <Check className="h-3.5 w-3.5 text-success" />
                  Free for up to 10 animals
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <Check className="h-3.5 w-3.5 text-success" />
                  No credit card needed
                </div>
              </>
            )}

            <p className="mt-6 text-center text-sm text-muted-foreground">
              Already have an account?{' '}
              <Link href={inviteToken ? `/signin?invite=${inviteToken}` : '/signin'} className="font-medium text-primary hover:underline">
                Sign in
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
