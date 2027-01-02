'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, ArrowLeft, Check, CheckCircle2, AlertTriangle, Store, Bike, Stethoscope, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Logo } from '@/components/brand/logo';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { useAccountWorkspace } from '@/lib/use-account-workspace';
import { isCorporateStaffEmail } from '@/lib/account-workspace';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { KENYA_COUNTIES, townsForCounty } from '@/lib/kenya-locations';

const staffReferralsEnabled = ['https://qggzkwovufvxcqyuxzla.supabase.co', 'https://jnfnoaiacssshqjvzuag.supabase.co'].includes(process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') ?? '');

import { signupDestination, normalizeKenyanMobile, FARMER_CONTACT_PHONE_KEY, type SignupIntent } from '@/lib/signup-journey';

export default function SignUpPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [farmName, setFarmName] = useState('');
  const [farmCounty, setFarmCounty] = useState('');
  const [farmTown, setFarmTown] = useState('');
  const [farmerPhone, setFarmerPhone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const workspace = useAccountWorkspace(user?.id, user?.email);
  const [referral, setReferral] = useState(() => staffReferralsEnabled ? (searchParams.get('ref') ?? '') : '');
  const inviteToken = searchParams.get('invite');
  const planId = searchParams.get('plan');
  const cycleParam = searchParams.get('cycle');
  const intentParam = searchParams.get('intent');
  const intent: 'supplier' | 'driver' | 'veterinarian' | null =
    intentParam === 'supplier' || intentParam === 'driver' || intentParam === 'veterinarian'
      ? (intentParam as 'supplier' | 'driver' | 'veterinarian')
      : null;

  // Store the intended workspace and farm recovery draft before email confirmation.
  const signupRole: SignupIntent = intent ?? 'farmer';
  const afterSignupPath = inviteToken ? '/app/dashboard' : signupDestination(signupRole);

  useEffect(() => {
    if (user && workspace === 'staff') {
      router.replace('/staff/login');
      return;
    }
    if (user && workspace === 'public' && !loading) {
      if (inviteToken) {
        acceptInvitation(inviteToken);
      } else {
        router.push(afterSignupPath);
      }
    }
  }, [user, router, inviteToken, afterSignupPath, workspace, loading]);

  const acceptInvitation = async (token: string) => {
    setInviteStatus('Accepting your invitation...');
    const { data: result, error: rpcError } = await supabase
      .rpc('accept_farm_invitation', { p_token: token });

    if (rpcError) {
      setInviteStatus(null);
      console.error('[signup] invitation acceptance failed', { code: rpcError.code ?? 'UNKNOWN' });
      setError('We could not accept this invitation. Ask the farm owner to send a new invite link.');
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
    if (isCorporateStaffEmail(email)) {
      setError('DairiQ work emails are reserved for staff. Use Staff sign-in with your invitation, or register with a personal email.');
      return;
    }
    if (user) {
      setError('You are already signed in. Sign out before creating another account.');
      return;
    }
    setLoading(true);

    if (inviteToken) {
      // Invitation flow — sign up without creating a new farm
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) {
        console.error('[signup] invited signup failed', { code: error.status ?? 'UNKNOWN' });
        setError('We could not create your account with these details. Check your email address and password, then try again.');
        setLoading(false);
        return;
      }
      if (data.user) {
        const { error: welcomeError } = await supabase.functions.invoke('send-welcome-email', {
          body: { userId: data.user.id, email, accountType: 'farm team member' },
        });
        if (welcomeError) console.error('Welcome email could not be queued:', welcomeError);
        await acceptInvitation(inviteToken);
      }
      return;
    }

    // Normal signup — create account + org + farm
    if (!intent && (!farmName.trim() || farmName.trim().length > 200 || !farmCounty || !townsForCounty(farmCounty).includes(farmTown))) {
      setError('Please enter your farm name and select its county and town.');
      setLoading(false);
      return;
    }
    const contactPhone = normalizeKenyanMobile(farmerPhone);
    if (signupRole === 'farmer' && !contactPhone) {
      setError('Enter a valid Kenyan mobile number, for example 0712345678 or +254712345678.');
      setLoading(false);
      return;
    }
    // The code is an untrusted acquisition input, never an authorization claim.
    // Only the server's initial auth.users insert captures it; later metadata edits cannot.
    const code = staffReferralsEnabled ? referral.trim().toUpperCase() : '';
    let signupOptions: { data: Record<string, unknown> } = { data: {
      dairiq_signup_intent: signupRole,
      ...(signupRole === 'farmer' ? { [FARMER_CONTACT_PHONE_KEY]: contactPhone, dairiq_farm_setup: {
        id: crypto.randomUUID(), name: farmName.trim(), county: farmCounty, town: farmTown, contactPhone: contactPhone!,
        ...(planId ? {plan: planId} : {}), ...(cycleParam ? {cycle: cycleParam} : {}),
      } } : {}),
    } };
    if (code) {
      try {
        const result = await supabase.rpc('staff_validate_referral', { p_code: code });
        if (result.error || result.data !== true) {
          setError('Referral code could not be verified. Correct it or remove it to register without a referral.');
          setLoading(false);
          return;
        }
      } catch {
        setError('Referral verification is unavailable. Try again or remove the optional code.');
        setLoading(false);
        return;
      }
      signupOptions = { data: { ...signupOptions?.data, dairiq_staff_referral: { code, type: intent === 'veterinarian' ? 'vet' : intent ?? 'farmer' } } };
    }
    const { data, error } = await supabase.auth.signUp({ email, password, ...(signupOptions ? { options: signupOptions } : {}) });
    if (error) {
      console.error('[signup] signup failed', { code: error.status ?? 'UNKNOWN' });
      setError('We could not create your account with these details. Check your email address and password, then try again.');
      setLoading(false);
      return;
    }

    if (data.user) {
      const accountType = intent === 'supplier' ? 'supplier' : intent === 'driver' ? 'driver' : intent === 'veterinarian' ? 'veterinarian' : 'farm owner';
      const { error: welcomeError } = await supabase.functions.invoke('send-welcome-email', {
        body: { userId: data.user.id, email, accountType },
      });
      if (welcomeError) console.error('Welcome email could not be queued:', welcomeError);
    }

    // No browser writes to farm, organisation or vet profile are attempted before
    // a real session. The authenticated onboarding route resumes using saved data.
    setLoading(false);
    if (!data.session) { setConfirmEmail(true); return; }
    router.replace(afterSignupPath);
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-surface px-4 py-12">
      <div className="pointer-events-none absolute inset-0 bg-aurora opacity-70" aria-hidden="true" />
      <div className="relative w-full max-w-md animate-rise">
        <Link href="/" className="mb-8 flex items-center justify-center" aria-label="DairiQ home">
          <Logo />
        </Link>

        {confirmEmail && <Card className="mb-4 border-primary/30 bg-primary/5"><CardContent className="space-y-2 p-4"><p className="font-semibold">Check your email to confirm your account.</p><p className="text-sm">After confirming, sign in to continue. Your signup details are saved.</p><Link className="text-sm font-semibold text-primary underline" href={'/signin?intent='+signupRole}>Continue to sign-in</Link></CardContent></Card>}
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
              ) : intent === 'veterinarian' ? (
                <Stethoscope className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              ) : (
                <Bike className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              )}
              <span className="text-sm text-foreground">
                {intent === 'supplier'
                  ? 'Create your account first. Next you will add your business details for verification.'
                  : intent === 'veterinarian'
                    ? 'Create your account first. Next you will fill in your professional details for verification.'
                    : 'Create your account, complete your driver and vehicle details, then wait for verification.'}
              </span>
            </CardContent>
          </Card>
        )}

        <Card variant="elevated">
          <CardHeader className="text-center">
            <CardTitle className="text-2xl">
              {inviteToken
                ? 'Create Account & Accept Invite'
                : intent === 'supplier'
                  ? 'Start selling'
                  : intent === 'driver'
                    ? 'Become a driver'
                    : intent === 'veterinarian'
                      ? 'Join as a veterinarian'
                      : 'Start free'}
            </CardTitle>
            <CardDescription>
              {inviteToken
                ? 'Sign up to join the farm you were invited to'
                : intent === 'supplier'
                  ? 'Create your account, then complete business onboarding'
                  : intent === 'driver'
                    ? 'Step 1 of 3 · Create your account'
                    : intent === 'veterinarian'
                      ? 'Create your account, then complete your professional profile'
                      : 'Create your account and set up your farm'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {user && (workspace === 'error' || workspace === 'sign_in') && <p role="alert" className="mb-4 text-sm text-destructive">Could not verify your workspace. Refresh the page or sign in again.</p>}
            <form onSubmit={handleSubmit} className="space-y-4" hidden={confirmEmail}>
              {staffReferralsEnabled && !inviteToken && !planId && intent !== 'driver' && referral.trim() && (
                <div className="space-y-2">
                  <Label htmlFor="referral-account-type">Register as</Label>
                  <Select value={intent ?? 'farmer'} disabled={loading} onValueChange={value => {
                    const params = new URLSearchParams(searchParams.toString());
                    if (value === 'farmer') params.delete('intent'); else params.set('intent', value);
                    params.set('ref', referral.trim());
                    router.replace('/signup?' + params.toString());
                  }}>
                    <SelectTrigger id="referral-account-type"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="farmer">Farmer</SelectItem>
                      <SelectItem value="driver">Driver</SelectItem>
                      <SelectItem value="veterinarian">Veterinarian</SelectItem>
                      <SelectItem value="supplier">Supplier</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              {staffReferralsEnabled && !inviteToken && (
                <div className="space-y-2">
                  <Label htmlFor="staff-referral">Staff referral code (optional)</Label>
                  <Input id="staff-referral" value={referral} maxLength={32} autoComplete="off" spellCheck={false} disabled={loading}
                    onChange={event => setReferral(event.target.value.toUpperCase())} />
                  <p className="text-xs text-muted-foreground">Enter the code from your DairiQ representative when creating a new account.</p>
                </div>
              )}
              {!inviteToken && !intent && (
                <>
                <div className="space-y-2">
                  <Label htmlFor="farmName">Farm name</Label>
                  <Input
                    id="farmName"
                    type="text"
                    placeholder="Green Valley Dairy"
                    value={farmName}
                    onChange={(e) => setFarmName(e.target.value)}
                    disabled={loading}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="signup-farm-county">County</Label>
                  <Select value={farmCounty} onValueChange={(value) => { setFarmCounty(value); setFarmTown(''); }} disabled={loading}>
                    <SelectTrigger id="signup-farm-county"><SelectValue placeholder="Select county" /></SelectTrigger>
                    <SelectContent>
                      {KENYA_COUNTIES.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="signup-farm-town">Town</Label>
                  <Select value={farmTown} onValueChange={setFarmTown} disabled={loading || !farmCounty}>
                    <SelectTrigger id="signup-farm-town"><SelectValue placeholder={farmCounty ? 'Select town' : 'Select county first'} /></SelectTrigger>
                    <SelectContent>
                      {townsForCounty(farmCounty).map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="farmer-contact-phone">Mobile number</Label>
                  <Input id="farmer-contact-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30}
                    placeholder="0712345678 or +254712345678" value={farmerPhone}
                    onChange={e=>setFarmerPhone(e.target.value)} disabled={loading} required
                    aria-describedby="farmer-contact-phone-help" />
                  <p id="farmer-contact-phone-help" className="text-xs text-muted-foreground">Your Kenyan contact number for DairiQ account communications. This is not your M-Pesa or delivery number.</p>
                </div>
                </>
              )}
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder={intent ? 'you@example.com' : 'you@farm.com'}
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
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={6}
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
                    Creating account
                  </>
                ) : (
                  'Create Account'
                )}
              </Button>
            </form>

            {!inviteToken && (
              <>
                {!intent && (
                  <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                    <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                    Free for up to 10 animals
                  </div>
                )}
                <div
                  className={cn(
                    'flex items-center gap-2 text-xs text-muted-foreground',
                    intent ? 'mt-4' : 'mt-1'
                  )}
                >
                  <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  {intent === 'supplier'
                    ? 'Your listings go live after verification'
                    : intent === 'driver'
                      ? 'Your vehicle details are reviewed before your first delivery'
                      : intent === 'veterinarian'
                        ? 'Your credentials are reviewed before farms can appoint you'
                        : 'No credit card needed'}
                </div>
              </>
            )}

            <p className="mt-6 text-center text-sm text-muted-foreground">
              Already have an account?{' '}
              <Link
                href={inviteToken ? `/signin?invite=${inviteToken}` : `/signin?intent=${signupRole}`}
                className="font-medium text-primary hover:underline"
              >
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>

        <div className="mt-6 text-center">
          <Link href="/" className="inline-flex min-h-touch items-center gap-1.5 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
