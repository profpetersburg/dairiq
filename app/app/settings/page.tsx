'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Loader2, Settings, LogOut, MapPin, Bike, Stethoscope, Shield, Users, Building2, Globe, Crown, AlertTriangle, CreditCard, Smartphone, CheckCircle2, Clock, Zap, XCircle, RefreshCw, History, ShieldCheck, KeyRound, Mail, MessageSquare, Ban, Sparkles, Apple } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { useFarm } from '@/lib/farm-context';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { validatePassword, passwordRules, passwordStrength } from '@/lib/password-rules';
import { LanguageSwitcher } from '@/components/app/language-switcher';
import { usePreferences } from '@/lib/preferences-context';
import { KENYA_COUNTIES, townsForCounty } from '@/lib/kenya-locations';
import { fetchMyDriverProfile, driverVerificationTone, type DeliveryDriver } from '@/lib/marketplace';
import { fetchMyVetProfile, vetStatusTone, type VetProfile } from '@/lib/vet';

const currencies = ['KES', 'USD', 'UGX', 'TZS', 'RWF', 'ZAR', 'GBP', 'EUR'];

export default function SettingsPage() {
  const { user, signOut, twoFactorRequired } = useAuth();
  const { t, startTour } = usePreferences();
  const { farms, farm, setFarm, refreshFarms, isAdmin, isOrgOwner, isPlatformAdmin, platformRole, role, organisation, isSupplier, isDriver, isVeterinarian, subscriptionAccessRestricted } = useFarm();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [driverProfile, setDriverProfile] = useState<DeliveryDriver | null>(null);
  const [driverProfileLoading, setDriverProfileLoading] = useState(false);
  const [driverProfileError, setDriverProfileError] = useState('');
  const [vetProfile, setVetProfile] = useState<VetProfile | null>(null);
  const [vetProfileLoading, setVetProfileLoading] = useState(false);
  const [vetProfileError, setVetProfileError] = useState('');
  const [farmName, setFarmName] = useState('');
  const [location, setLocation] = useState('');
  const [country, setCountry] = useState('Kenya');
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [currency, setCurrency] = useState('KES');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [subscription, setSubscription] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'card' | 'apple_pay'>('mpesa');
  const [applePayAvailable, setApplePayAvailable] = useState(false);
  const [phone, setPhone] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [payError, setPayError] = useState('');
  const [payStatus, setPayStatus] = useState<'idle' | 'pending' | 'success' | 'failed'>('idle');
  const [paystackCheckoutUrl, setPaystackCheckoutUrl] = useState<string | null>(null);
  const [activePaymentId, setActivePaymentId] = useState<string | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const paystackRef = useRef<string | null>(null);
  const paystackPaymentId = useRef<string | null>(null);
  const paystackVerifyTimer = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    try {
      setApplePayAvailable(Boolean((window as any).ApplePaySession?.canMakePayments?.()));
    } catch {
      setApplePayAvailable(false);
    }
  }, []);



  // 2FA state
  const [twoFactorStatus, setTwoFactorStatus] = useState<any>(null);
  const [twoFALoading, setTwoFALoading] = useState(false);
  const [twoFAError, setTwoFAError] = useState('');
  const [twoFAMessage, setTwoFAMessage] = useState('');
  const [twoFAStep, setTwoFAStep] = useState<'idle' | 'enrolling' | 'verify' | 'recovery' | 'disabling' | 'changing' | 'regenerating' | null>(null);
  const [twoFAMethod, setTwoFAMethod] = useState<'sms' | 'email'>('email');
  const [twoFAPhone, setTwoFAPhone] = useState('');
  const [twoFAChallengeId, setTwoFAChallengeId] = useState<string | null>(null);
  const [twoFAOtp, setTwoFAOtp] = useState('');
  const [twoFARecoveryCodes, setTwoFARecoveryCodes] = useState<string[]>([]);
  const [twoFADisablePassword, setTwoFADisablePassword] = useState('');
  const [twoFAChangeNewMethod, setTwoFAChangeNewMethod] = useState<'sms' | 'email'>('email');
  const [twoFAChangePhone, setTwoFAChangePhone] = useState('');
  const [twoFAResendSeconds, setTwoFAResendSeconds] = useState(0);
  const twoFATimerRef = useRef<NodeJS.Timeout | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelMessage, setCancelMessage] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [planChangeLoading, setPlanChangeLoading] = useState(false);
  const [planChangeMessage, setPlanChangeMessage] = useState('');
  const [planChangeError, setPlanChangeError] = useState('');

  useEffect(() => {
    if (!isDriver) return;
    let cancelled = false;
    setDriverProfileLoading(true);
    fetchMyDriverProfile()
      .then((profile) => { if (!cancelled) setDriverProfile(profile); })
      .catch((err: unknown) => {
        if (!cancelled) setDriverProfileError(err instanceof Error ? err.message : 'Could not load your driver profile.');
      })
      .finally(() => { if (!cancelled) setDriverProfileLoading(false); });
    return () => { cancelled = true; };
  }, [isDriver]);

  useEffect(() => {
    if (!isVeterinarian) return;
    let cancelled = false;
    setVetProfileLoading(true);
    fetchMyVetProfile()
      .then((profile) => { if (!cancelled) setVetProfile(profile); })
      .catch((err: unknown) => {
        if (!cancelled) setVetProfileError(err instanceof Error ? err.message : 'Could not load your veterinary profile.');
      })
      .finally(() => { if (!cancelled) setVetProfileLoading(false); });
    return () => { cancelled = true; };
  }, [isVeterinarian]);

  // Supplier, driver and veterinarian accounts are standalone portals: they
  // never own a farm or organisation subscription, so billing-related sections
  // are hidden.
  const isFarmMember = farms.length > 0 || !!farm;
  const isNonSubscriberAccount =
    (isSupplier || isDriver || isVeterinarian) && !isFarmMember && !isOrgOwner && !isPlatformAdmin;

  const fetchPaymentHistory = useCallback(async () => {
    if (isNonSubscriberAccount) return;
    const orgId = organisation?.id || farm?.org_id;
    if (!orgId) return;
    const { data } = await supabase
      .from('payments')
      .select('id, amount, currency, status, payment_method, billing_cycle, mpesa_receipt_number, created_at, completed_at, failure_reason, subscription_plans!payments_plan_id_fkey(name)')
      .eq('org_id', orgId)
      .order('created_at', { ascending: false })
      .limit(20);
    setPaymentHistory(data || []);
  }, [organisation, farm, isNonSubscriberAccount]);

  // Fetch 2FA status
  const fetchTwoFactorStatus = useCallback(async () => {
    if (!user) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ action: 'get_status' }),
      });
      const result = await response.json();
      setTwoFactorStatus(result);
      if (result.method) setTwoFAMethod(result.method);
      if (result.phone) setTwoFAPhone(result.phone);
    } catch {}
  }, [user]);

  useEffect(() => {
    fetchTwoFactorStatus();
  }, [fetchTwoFactorStatus]);

  // 2FA resend timer
  useEffect(() => {
    if (twoFAResendSeconds <= 0) return;
    twoFATimerRef.current = setInterval(() => {
      setTwoFAResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => { if (twoFATimerRef.current) clearInterval(twoFATimerRef.current); };
  }, [twoFAResendSeconds]);

  // 2FA helper: request OTP
  const requestTwoFAOtp = async (purpose: string, channel?: string, phone?: string, email?: string) => {
    setTwoFAError('');
    setTwoFAMessage('');
    if (!user) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'request_otp',
          userId: user.id,
          channel: channel || twoFAMethod,
          purpose,
          phone: phone || undefined,
          email: email || undefined,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
        return false;
      }
      setTwoFAChallengeId(result.challengeId);
      setTwoFAMessage(result.message || t('settings.err.codeSent'));
      setTwoFAResendSeconds(60);
      return true;
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.sendFailed'));
      return false;
    }
  };

  // 2FA: start enrollment
  const handleStartEnroll = () => {
    setTwoFAStep('enrolling');
    setTwoFAError('');
    setTwoFAMessage('');
    setTwoFAOtp('');
    setTwoFARecoveryCodes([]);
  };

  // 2FA: send OTP for enrollment
  const handleSendEnrollOtp = async () => {
    if (twoFAMethod === 'sms' && !twoFAPhone.trim()) {
      setTwoFAError(t('settings.err.enterPhone'));
      return;
    }
    const sent = await requestTwoFAOtp('enable', twoFAMethod, twoFAPhone, user?.email);
    if (sent) setTwoFAStep('verify');
  };

  // 2FA: verify enrollment OTP
  const handleVerifyEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFAChallengeId || twoFAOtp.length !== 6) return;
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'enable_2fa',
          challengeId: twoFAChallengeId,
          otp: twoFAOtp,
          method: twoFAMethod,
          phone: twoFAPhone || undefined,
          email: user?.email,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFARecoveryCodes(result.recoveryCodes || []);
        setTwoFAStep('recovery');
        setTwoFAMessage(t('settings.err.enabled'));
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.verifyFailed'));
    }
    setTwoFALoading(false);
  };

  // 2FA: start disable
  const handleStartDisable = () => {
    setTwoFAStep('disabling');
    setTwoFAError('');
    setTwoFAMessage('');
    setTwoFAOtp('');
    setTwoFADisablePassword('');
    requestTwoFAOtp('disable', twoFAMethod, undefined, user?.email);
  };

  // 2FA: confirm disable
  const handleConfirmDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFAChallengeId || !twoFAOtp || !twoFADisablePassword) return;
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'disable_2fa',
          challengeId: twoFAChallengeId,
          otp: twoFAOtp,
          password: twoFADisablePassword,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFAStep(null);
        setTwoFAMessage(t('settings.err.disabledMsg'));
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.disableFailed'));
    }
    setTwoFALoading(false);
  };

  // 2FA: start change method
  const handleStartChangeMethod = () => {
    setTwoFAStep('changing');
    setTwoFAError('');
    setTwoFAMessage('');
    setTwoFAOtp('');
    setTwoFAChangeNewMethod(twoFAMethod === 'sms' ? 'email' : 'sms');
    setTwoFAChangePhone('');
    requestTwoFAOtp('change_method', twoFAMethod, undefined, user?.email);
  };

  // 2FA: confirm change method
  const handleConfirmChangeMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFAChallengeId || !twoFAOtp) return;
    if (twoFAChangeNewMethod === 'sms' && !twoFAChangePhone.trim()) {
      setTwoFAError(t('settings.err.enterNewPhone'));
      return;
    }
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          action: 'change_method',
          challengeId: twoFAChallengeId,
          otp: twoFAOtp,
          newMethod: twoFAChangeNewMethod,
          phone: twoFAChangePhone || undefined,
          email: user?.email,
        }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFAStep(null);
        setTwoFAMessage(result.message || t('settings.err.methodChanged'));
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.changeFailed'));
    }
    setTwoFALoading(false);
  };

  // 2FA: regenerate recovery codes
  const handleRegenerateRecoveryCodes = async () => {
    setTwoFALoading(true);
    setTwoFAError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/auth-2fa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ action: 'regenerate_recovery_codes' }),
      });
      const result = await response.json();
      if (result.error) {
        setTwoFAError(result.error);
      } else if (result.success) {
        setTwoFARecoveryCodes(result.recoveryCodes || []);
        setTwoFAStep('recovery');
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || t('settings.err.regenFailed'));
    }
    setTwoFALoading(false);
  };

  // Load Paystack inline script once — kept for potential future inline use
  useEffect(() => {
    // Using window.open popup which supports 3D Secure bank authentication
    // that iframes block. No inline script needed.
  }, []);

  // Verify Paystack payment after popup closes
  const verifyPaystackPayment = useCallback(async (reference: string, paymentId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/paystack-verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ reference, paymentId }),
      });
      const result = await response.json();

      if (result.status === 'COMPLETED') {
        setPayStatus('success');
        setPayMessage(t('settings.err.paymentSuccess'));
        setPayLoading(false);
        const orgId = organisation?.id || farm?.org_id;
        if (orgId) {
          const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
          if (data) setSubscription(data);
        }
        await refreshFarms();
        await fetchPaymentHistory();
      } else if (result.status === 'FAILED') {
        setPayStatus('failed');
        setPayError(t('settings.err.paymentNotCompleted'));
        setPayLoading(false);
        await fetchPaymentHistory();
      } else {
        // Still pending — retry in 3 seconds
        paystackVerifyTimer.current = setTimeout(() => verifyPaystackPayment(reference, paymentId), 3000);
      }
    } catch {
      setPayStatus('failed');
      setPayError(t('settings.err.paymentNotCompleted'));
      setPayLoading(false);
    }
  }, [organisation, farm, fetchPaymentHistory, refreshFarms, t]);

  // Cleanup verify timer
  useEffect(() => {
    return () => { if (paystackVerifyTimer.current) clearTimeout(paystackVerifyTimer.current); };
  }, []);

  // Handle Paystack redirect back after full-page redirect checkout
  useEffect(() => {
    const paymentStatus = searchParams.get('payment');
    const reference = searchParams.get('reference');
    const pid = searchParams.get('pid');
    if (paymentStatus === 'success' && reference) {
      // Set up polling with the payment ID so status updates even if
      // server-side verification is slow
      if (pid) setActivePaymentId(pid);
      setPayStatus('pending');
      setPayMessage(t('settings.sub.cardRedirectHint'));
      verifyPaystackPayment(reference, pid || '');
      router.replace('/app/settings');
    } else if (paymentStatus === 'success') {
      // No reference — just refresh and show success
      setPayStatus('success');
      setPayMessage(t('settings.err.paymentSuccess'));
      const orgId = organisation?.id || farm?.org_id;
      if (orgId) {
        supabase
          .from('org_subscriptions')
          .select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)')
          .eq('org_id', orgId)
          .maybeSingle()
          .then(({ data }) => { if (data) setSubscription(data); });
        fetchPaymentHistory();
        refreshFarms();
      }
      router.replace('/app/settings');
    } else if (paymentStatus === 'cancelled') {
      setPayStatus('failed');
      setPayError(t('settings.err.paymentCancelled'));
      router.replace('/app/settings');
    }
  }, [searchParams, organisation, farm, fetchPaymentHistory, refreshFarms, router, t]);

  // Fetch subscription + plans
  useEffect(() => {
    const fetchSubscription = async () => {
      if (isNonSubscriberAccount) return;
      const orgId = organisation?.id || farm?.org_id;
      if (!orgId) return;
      const [subRes, plansRes] = await Promise.all([
        supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle(),
        supabase.from('subscription_plans').select('*').eq('is_active', true).order('monthly_price', { ascending: true }),
      ]);
      if (subRes.data) setSubscription(subRes.data);
      if (plansRes.data) {
        const availablePlans = subscriptionAccessRestricted
          ? plansRes.data.filter((plan) => Number(plan.monthly_price) > 0 || Number(plan.annual_price) > 0)
          : plansRes.data;
        setPlans(availablePlans);
      }
      await fetchPaymentHistory();
    };
    fetchSubscription();
  }, [farms, farm, organisation, fetchPaymentHistory, isNonSubscriberAccount, subscriptionAccessRestricted]);

  // If a scheduled change has reached renewal, preselect that tier for the next confirmed payment.
  useEffect(() => {
    const pendingEffectiveAt = subscription?.paid_through_at || subscription?.renews_at;
    if (!subscription?.pending_plan_id || !pendingEffectiveAt) return;
    if (new Date(pendingEffectiveAt).getTime() <= Date.now()) {
      setSelectedPlan(subscription.pending_plan_id);
      setBillingCycle(subscription.pending_billing_cycle === 'annual' ? 'annual' : 'monthly');
    }
  }, [subscription]);

  // Preselect the plan chosen on the pricing page
  useEffect(() => {
    const planParam = searchParams.get('plan');
    if (!planParam || plans.length === 0 || selectedPlan) return;
    if (!plans.some((p) => p.id === planParam)) return;
    setSelectedPlan(planParam);
    setBillingCycle(searchParams.get('cycle') === 'annual' ? 'annual' : 'monthly');
  }, [searchParams, plans, selectedPlan]);

  // Poll for payment status
  useEffect(() => {
    if (!activePaymentId || payStatus !== 'pending') return;
    const poll = async () => {
      const { data: payment } = await supabase
        .from('payments')
        .select('status, mpesa_receipt_number, failure_reason')
        .eq('id', activePaymentId)
        .maybeSingle();
      if (!payment) return;
      if (payment.status === 'COMPLETED') {
        setPayStatus('success');
        setPayMessage(t('settings.err.paymentSuccess'));
        setActivePaymentId(null);
        const orgId = organisation?.id || farm?.org_id;
        if (orgId) {
          const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
          if (data) setSubscription(data);
        }
        await refreshFarms();
        await fetchPaymentHistory();
      } else if (payment.status === 'FAILED' || payment.status === 'CANCELLED') {
        setPayStatus('failed');
        setPayError(payment.failure_reason || t('settings.err.paymentNotCompleted'));
        setActivePaymentId(null);
        await fetchPaymentHistory();
      }
    };
    pollRef.current = setInterval(poll, 3000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [activePaymentId, payStatus, organisation, farm, fetchPaymentHistory]);

  const handleAddFarm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!farmName.trim() || !user) return;
    if (country.trim().toLowerCase() === 'kenya' && (!county || !town)) {
      setError('Please select a county and town for the farm.');
      return;
    }
    setLoading(true);
    setError('');
    const orgId = organisation?.id || farm?.org_id;
    const { data, error } = await supabase
      .from('farms')
      .insert({
        name: farmName.trim(),
        location: location.trim() || town,
        country,
        county: county || null,
        town: town || null,
        currency,
        user_id: user.id,
        org_id: orgId,
      })
      .select('id, name, location, country, currency, org_id')
      .single();

    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      setFarmName('');
      setLocation('');
      setCounty('');
      setTown('');
      await refreshFarms();
      if (data) setFarm(data);
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.push('/');
  };

  const handlePayment = async () => {
    if (!selectedPlan) return;
    const orgId = organisation?.id || farm?.org_id || farms.find((f) => f.org_id)?.org_id;
    if (!orgId) return;
    const plan = plans.find((p) => p.id === selectedPlan);
    if (!plan) return;

    setPayLoading(true);
    setPayError('');
    setPayMessage('');
    setPayStatus('idle');
    setPaystackCheckoutUrl(null);

    const amount = billingCycle === 'annual' ? plan.annual_price : plan.monthly_price;

    if (amount === 0) {
      // Free plan — just activate directly
      const { error } = await supabase.rpc('activate_subscription', {
        p_org_id: orgId,
        p_plan_id: selectedPlan,
        p_billing_cycle: billingCycle,
        p_payment_method: 'free',
        p_amount: 0,
        p_currency: plan.currency,
      });
      if (error) {
        setPayError(error.message);
      } else {
        setPayMessage(t('settings.err.freePlanActive'));
        setPayStatus('success');
        const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
        if (data) setSubscription(data);
        await refreshFarms();
        await fetchPaymentHistory();
      }
      setPayLoading(false);
      return;
    }

    if (paymentMethod === 'mpesa' && !phone.trim()) {
      setPayError(t('settings.err.enterMpesaPhone'));
      setPayLoading(false);
      return;
    }

    if (paymentMethod === 'card' || paymentMethod === 'apple_pay') {
      // Full-page redirect to Paystack checkout — the only approach that
      // reliably supports 3D Secure bank authentication (which refuses to
      // load inside iframes / popup windows).
      setPayStatus('pending');
      setPayMessage(t('settings.sub.cardRedirectHint'));

      try {
        const { data: { session } } = await supabase.auth.getSession();
        // Detect the current origin so the edge function can build a
        // callback URL that returns to THIS environment.
        const callbackUrl = window.location.origin;
        const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/paystack-checkout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token || ''}`,
            'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
          },
          body: JSON.stringify({ orgId, planId: selectedPlan, billingCycle, callbackUrl }),
        });
        const result = await response.json();
        if (result.error) {
          setPayError(result.error);
          setPayStatus('failed');
          setPayLoading(false);
        } else if (result.url) {
          paystackRef.current = result.reference;
          paystackPaymentId.current = result.paymentId;
          // Set activePaymentId so the polling loop picks up the result
          // even if the redirect-back handler doesn't fire.
          setActivePaymentId(result.paymentId);

          // Keep the link available as a manual fallback if the popup is
          // blocked by the embedding sandbox.
          setPaystackCheckoutUrl(result.url);

          // Open Paystack checkout in a new tab. The hosted checkout page
          // sends X-Frame-Options: DENY, so it cannot load inside this
          // iframe — a popup gives it its own top-level browsing context
          // where the checkout and bank 3D Secure authentication work.
          const paystackWindow = window.open(result.url, '_blank');
          if (!paystackWindow) {
            // Popup blocked — show a clickable link so the user can open
            // the checkout manually.
            setPayMessage(t('settings.sub.cardPopupBlocked'));
            setPayLoading(false);
          }
        } else {
          setPayError(t('settings.err.cardStartFailed'));
          setPayStatus('failed');
          setPayLoading(false);
        }
      } catch (e: any) {
        setPayError(e.message || t('settings.err.cardFailed'));
        setPayStatus('failed');
        setPayLoading(false);
      }
      return;
    }

    // M-Pesa payment flow
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/process-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({
          orgId,
          planId: selectedPlan,
          billingCycle,
          phone: phone.trim(),
        }),
      });
      const result = await response.json();
      if (result.error) {
        setPayError(result.error);
        setPayStatus('failed');
      } else if (result.status === 'STK_SENT') {
        setPayStatus('pending');
        setPayMessage(result.message);
        setActivePaymentId(result.paymentId);
      } else if (result.status === 'FAILED') {
        setPayStatus('failed');
        setPayError(result.message || t('settings.err.paymentFailed'));
      } else {
        setPayError(result.message || t('settings.err.paymentFailed'));
        setPayStatus('failed');
      }
    } catch (e: any) {
      setPayError(e.message || t('settings.err.paymentFailed'));
      setPayStatus('failed');
    }
    setPayLoading(false);
  };

  return (
      <div className={`max-w-3xl mx-auto space-y-6 ${subscriptionAccessRestricted ? 'subscription-renewal-only' : ''}`}>
        {subscriptionAccessRestricted && (
          <style>{`
            .subscription-renewal-only > *:not(#subscription) {
              display: none !important;
            }
          `}</style>
        )}
      <div>
        <h1 className="font-display text-2xl font-bold">{t('settings.title')}</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {isNonSubscriberAccount ? t('settings.subtitle.portal') : t('settings.subtitle')}
        </p>
      </div>

      {/* Preferences */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t('prefs.title')}
          </CardTitle>
          <CardDescription>{t('prefs.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <LanguageSwitcher variant="full" />
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">{t('prefs.tour')}</p>
              <p className="text-sm text-muted-foreground">{t('prefs.tourHint')}</p>
            </div>
            <Button variant="outline" onClick={startTour} className="shrink-0">
              <Sparkles className="h-4 w-4 mr-1.5" />
              {t('prefs.restartTour')}
            </Button>
          </div>
        </CardContent>
      </Card>

      {isDriver && (
        <Card id="driver-profile" className="scroll-mt-24 overflow-hidden rounded-2xl border-primary/15 shadow-sm">
          <CardHeader className="border-b border-border/70 bg-muted/20">
            <CardTitle className="flex items-center gap-2">
              <Bike className="h-5 w-5 text-primary" /> Driver profile
            </CardTitle>
            <CardDescription>Manage your delivery-partner details and monitor your identity and vehicle verification.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5">
            {driverProfileLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading driver profile…</div>
            ) : driverProfileError ? (
              <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{driverProfileError}</div>
            ) : driverProfile ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{driverProfile.full_name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{driverProfile.phone} · {[driverProfile.base_town, driverProfile.base_county].filter(Boolean).join(', ') || 'Location not supplied'}</p>
                  </div>
                  <Badge variant="outline" className={cn('text-xs', driverVerificationTone(driverProfile.verification_status))}>
                    {driverProfile.verification_status.replaceAll('_', ' ')}
                  </Badge>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Vehicle</p><p className="mt-1 text-sm font-semibold">{driverProfile.vehicle_type.replaceAll('_', ' ')}</p></div>
                  <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Registration</p><p className="mt-1 text-sm font-semibold">{driverProfile.vehicle_registration || 'Not applicable'}</p></div>
                  <div className="rounded-xl bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Account status</p><p className="mt-1 text-sm font-semibold">{driverProfile.is_active ? 'Active' : 'Inactive'}</p></div>
                </div>
                {driverProfile.verification_notes && <p className="rounded-xl border border-warning/25 bg-warning/5 p-3 text-sm text-muted-foreground">{driverProfile.verification_notes}</p>}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
                  <p className="max-w-xl text-xs text-muted-foreground">Your verification status, administrator feedback, submitted details and expiry information are available in your driver profile.</p>
                  <Link href="/app/settings/driver-profile">
                    <Button className="rounded-xl"><ShieldCheck className="mr-2 h-4 w-4" /> View verification & profile</Button>
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">No driver application is linked to this account yet.</p>
                <Link href="/app/driver"><Button className="rounded-xl">Complete driver registration</Button></Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isVeterinarian && (
        <Card id="vet-profile" className="scroll-mt-24 overflow-hidden rounded-2xl border-primary/15 shadow-sm">
          <CardHeader className="border-b border-border/70 bg-muted/20">
            <CardTitle className="flex items-center gap-2"><Stethoscope className="h-5 w-5 text-primary" /> Veterinary profile & verification</CardTitle>
            <CardDescription>Manage your professional profile and access your verification application, review status and administrator feedback.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 p-5">
            {vetProfileLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading veterinary profile…</div>
            ) : vetProfileError ? (
              <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive" role="alert">{vetProfileError}</div>
            ) : vetProfile ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0"><p className="font-semibold">{vetProfile.full_name}</p><p className="mt-1 text-sm text-muted-foreground">{[vetProfile.phone, vetProfile.registration_number].filter(Boolean).join(' · ') || user?.email || 'Veterinary account'}</p></div>
                <Badge variant="outline" className={cn('text-xs', vetStatusTone(vetProfile.verification_status))}>{vetProfile.verification_status.replaceAll('_', ' ')}</Badge>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Your veterinary profile has not been completed yet.</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
              <p className="max-w-xl text-xs text-muted-foreground">Verification is managed here through your veterinary profile. You do not need a separate verification item in the main navigation.</p>
              <Link href="/app/vet/onboarding"><Button className="rounded-xl"><ShieldCheck className="mr-2 h-4 w-4" /> View profile & verification</Button></Link>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Farms */}
      {!isNonSubscriberAccount && (
      <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-primary" />
            {t('settings.farms.title')}
          </CardTitle>
          <CardDescription>{t('settings.farms.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {farms.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('settings.farms.empty')}</p>
          ) : (
            <div className="space-y-2">
              {farms.map((f) => (
                <div
                  key={f.id}
                  className={`flex items-center justify-between rounded-lg border p-3 cursor-pointer transition-colors ${
                    farm?.id === f.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
                  }`}
                  onClick={() => setFarm(f)}
                >
                  <div>
                    <p className="font-medium">{f.name}</p>
                    <p className="text-xs text-muted-foreground">{f.location || f.country} · {f.currency}</p>
                  </div>
                  {farm?.id === f.id && <Badge variant="default">{t('settings.farms.active')}</Badge>}
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddFarm} className="space-y-3 pt-3 border-t border-border">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="farmName">{t('settings.label.farmName')}</Label>
                <Input id="farmName" value={farmName} onChange={(e) => setFarmName(e.target.value)} placeholder="North Farm" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="country">{t('settings.label.country')}</Label>
                <Input id="country" value={country} onChange={(e) => { setCountry(e.target.value); setCounty(''); setTown(''); }} placeholder="Kenya" />
              </div>
              {country.trim().toLowerCase() === 'kenya' && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="farm-county">County</Label>
                    <Select value={county} onValueChange={(value) => { setCounty(value); setTown(''); }}>
                      <SelectTrigger id="farm-county"><SelectValue placeholder="Select county" /></SelectTrigger>
                      <SelectContent>
                        {KENYA_COUNTIES.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="farm-town">Town</Label>
                    <Select value={town} onValueChange={setTown} disabled={!county}>
                      <SelectTrigger id="farm-town"><SelectValue placeholder={county ? 'Select town' : 'Select county first'} /></SelectTrigger>
                      <SelectContent>
                        {townsForCounty(county).map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
              <div className="space-y-2">
                <Label htmlFor="location">Additional location details (optional)</Label>
                <Input id="location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Village, ward or farm area" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="currency">{t('settings.label.currency')}</Label>
                <Select value={currency} onValueChange={setCurrency}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {currencies.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
            <Button type="submit" disabled={loading || !farmName.trim()}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1.5" />}
              {t('settings.farms.addFarm')}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Your Roles & Access */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            {t('settings.roles.title')}
          </CardTitle>
          <CardDescription>{t('settings.roles.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Platform Role */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">{t('settings.roles.platform')}</span>
            </div>
            {platformRole ? (
              <Badge className="text-xs">
                <Crown className="h-3 w-3 mr-1" />
                {platformRole}
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground">{t('settings.roles.noPlatform')}</span>
            )}
          </div>

          {/* Organisation Role */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">{t('settings.roles.organisation')}</span>
            </div>
            {isOrgOwner ? (
              <Badge className="text-xs bg-warning/10 text-warning border-warning/20">
                <Crown className="h-3 w-3 mr-1" />
                {t('settings.roles.orgOwner')}
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground">{t('settings.roles.noOrg')}</span>
            )}
          </div>

          {/* Farm Role */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">{farm?.name || t('settings.roles.farmFallback')}</span>
            </div>
            {role ? (
              <Badge variant="outline" className="text-xs">{role}</Badge>
            ) : (
              <span className="text-xs text-muted-foreground">{t('settings.roles.noFarm')}</span>
            )}
          </div>

          {/* Role descriptions */}
          <div className="pt-2 border-t border-border space-y-1.5">
            {platformRole === 'SUPER_ADMIN' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.superAdmin')}</p>
            )}
            {platformRole === 'PLATFORM_SUPPORT' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.platformSupport')}</p>
            )}
            {platformRole === 'PLATFORM_BILLING' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.platformBilling')}</p>
            )}
            {isOrgOwner && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.orgOwner')}</p>
            )}
            {role === 'FARM_OWNER' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.farmOwner')}</p>
            )}
            {role === 'FARM_ADMIN' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.farmAdmin')}</p>
            )}
            {role === 'FARM_MANAGER' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.farmManager')}</p>
            )}
            {role === 'STAFF' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.staff')}</p>
            )}
            {role === 'VETERINARIAN' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.vet')}</p>
            )}
            {role === 'ACCOUNTANT' && (
              <p className="text-xs text-muted-foreground">{t('settings.roles.desc.accountant')}</p>
            )}
          </div>
        </CardContent>
      </Card>
      </>
      )}

      {/* Subscription */}
      {!isNonSubscriberAccount && (
      <Card id="subscription">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            {t('settings.sub.title')}
          </CardTitle>
          <CardDescription>{t('settings.sub.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {subscription ? (
            <>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="flex items-center gap-3">
                  {subscription.status === 'TRIAL' ? (
                    <Clock className="h-5 w-5 text-warning" />
                  ) : subscription.status === 'ACTIVE' ? (
                    <CheckCircle2 className="h-5 w-5 text-success" />
                  ) : subscription.status === 'CANCELLED' ? (
                    <Ban className="h-5 w-5 text-warning" />
                  ) : subscription.status === 'EXPIRED' ? (
                    <AlertTriangle className="h-5 w-5 text-destructive" />
                  ) : (
                    <CreditCard className="h-5 w-5 text-muted-foreground" />
                  )}
                  <div>
                    <p className="font-medium">
                      {subscription.subscription_plans?.name || t('settings.sub.noPlan')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('settings.sub.statusLabel')} <span className={cn(
                        'font-medium',
                        subscription.status === 'TRIAL' && 'text-warning',
                        subscription.status === 'ACTIVE' && 'text-success',
                        subscription.status === 'CANCELLED' && 'text-warning',
                        subscription.status === 'EXPIRED' && 'text-destructive',
                      )}>{subscription.status === 'CANCELLED' ? t('settings.sub.status.cancelled') : subscription.status === 'ACTIVE' ? t('settings.sub.status.active') : subscription.status === 'TRIAL' ? t('settings.sub.status.trial') : subscription.status === 'EXPIRED' ? t('settings.sub.status.expired') : subscription.status}</span>
                    </p>
                  </div>
                </div>
                {subscription.status === 'TRIAL' && subscription.trial_ends_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t('settings.sub.trialEnds')}</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.trial_ends_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('settings.sub.daysLeft', { days: Math.max(0, Math.ceil((new Date(subscription.trial_ends_at).getTime() - Date.now()) / 86400000)) })}
                    </p>
                  </div>
                )}
                {subscription.status === 'ACTIVE' && subscription.renews_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t('settings.sub.renews')}</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.paid_through_at || subscription.renews_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize">{subscription.billing_cycle === 'annual' ? t('settings.sub.cycle.annual') : t('settings.sub.cycle.monthly')}</p>
                  </div>
                )}
                {subscription.status === 'CANCELLED' && subscription.renews_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t('settings.sub.accessUntil')}</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.renews_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize">{subscription.billing_cycle === 'annual' ? t('settings.sub.cycle.annual') : t('settings.sub.cycle.monthly')}</p>
                  </div>
                )}
              </div>

              {subscription.status === 'CANCELLED' && (
                <div className="rounded-lg bg-warning/5 border border-warning/20 p-3">
                  <p className="text-sm font-medium text-warning">{t('settings.sub.cancelledTitle')}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('settings.sub.cancelledBody', { date: subscription.renews_at ? new Date(subscription.renews_at).toLocaleDateString() : t('settings.sub.endOfPeriod') })}
                  </p>
                </div>
              )}

              {subscription.status === 'EXPIRED' && (
                <div className="rounded-lg bg-destructive/5 border border-destructive/20 p-3">
                  <p className="text-sm font-medium text-destructive">{t('settings.sub.expiredTitle')}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t('settings.sub.expiredBody')}</p>
                </div>
              )}

              {subscription.status === 'ACTIVE' && subscription.grace_period_ends_at && (
                <div className="rounded-lg bg-warning/5 border border-warning/30 p-3">
                  <p className="text-sm font-medium text-warning">{t('sub.grace.title')}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('sub.grace.body', {
                      days: Math.max(0, Math.ceil(
                        (new Date(subscription.grace_period_ends_at).getTime() - Date.now()) / 86400000
                      )),
                    })}
                  </p>
                </div>
              )}

              {subscription.pending_plan_id && (
                <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 space-y-2">
                  <div>
                    <p className="text-sm font-medium">Plan change scheduled</p>
                    <p className="text-xs text-muted-foreground">
                      {plans.find((p) => p.id === subscription.pending_plan_id)?.name || 'Selected plan'} will take effect after the next successful renewal
                      {(subscription.paid_through_at || subscription.renews_at) ? ` on ${new Date(subscription.paid_through_at || subscription.renews_at).toLocaleDateString()}` : ''}.
                    </p>
                    {(() => {
                      const pending = plans.find((p) => p.id === subscription.pending_plan_id);
                      const limit = Number(pending?.entitlements?.max_animals?.limit);
                      return Number.isFinite(limit) && limit >= 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          New herd allowance: {limit.toLocaleString()} animals. Existing records will be retained if your herd is larger.
                        </p>
                      ) : null;
                    })()}
                  </div>
                  {isOrgOwner && <Button size="sm" variant="outline" disabled={planChangeLoading} onClick={async () => {
                    const orgId = organisation?.id || farm?.org_id || farms.find((f) => f.org_id)?.org_id;
                    if (!orgId) return;
                    setPlanChangeLoading(true); setPlanChangeError(''); setPlanChangeMessage('');
                    const { data, error } = await supabase.rpc('cancel_pending_plan_change', { p_org_id: orgId });
                    if (error || data?.success === false) setPlanChangeError(error?.message || data?.error || 'Could not cancel the scheduled plan change.');
                    else {
                      setPlanChangeMessage('Scheduled plan change cancelled.');
                      const { data: refreshed } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
                      if (refreshed) setSubscription(refreshed);
                    }
                    setPlanChangeLoading(false);
                  }}>Cancel scheduled change</Button>}
                </div>
              )}


              {subscription.status === 'ACTIVE' && isOrgOwner && (
                <div className="space-y-3 rounded-lg border border-border p-3">
                  <div>
                    <p className="text-sm font-semibold">Change subscription tier</p>
                    <p className="text-xs text-muted-foreground">Upgrades start after payment confirmation. Downgrades are scheduled for your next renewal.</p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {plans.filter((plan) => plan.id !== subscription.plan_id).map((plan) => (
                      <button key={plan.id} type="button" onClick={() => { setSelectedPlan(plan.id); setPlanChangeError(''); setPlanChangeMessage(''); }}
                        className={cn('rounded-lg border p-3 text-left transition-colors', selectedPlan === plan.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')}>
                        <p className="text-sm font-medium">{plan.name}</p>
                        <p className="mt-1 text-sm font-semibold">{plan.currency} {Number(plan.monthly_price).toLocaleString()}/mo</p>
                        <p className="text-xs text-muted-foreground">{Number(plan.annual_price).toLocaleString()} / year</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {plan.entitlements?.max_animals?.limit === -1 ? 'Unlimited herd' : `Up to ${Number(plan.entitlements?.max_animals?.limit || 0).toLocaleString()} animals`}
                        </p>
                      </button>
                    ))}
                  </div>
                  {selectedPlan && plans.some((p) => p.id === selectedPlan) && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Label>Billing cycle</Label>
                        <Button size="sm" variant={billingCycle === 'monthly' ? 'default' : 'outline'} onClick={() => setBillingCycle('monthly')}>Monthly</Button>
                        <Button size="sm" variant={billingCycle === 'annual' ? 'default' : 'outline'} onClick={() => setBillingCycle('annual')}>Annual</Button>
                      </div>
                      <Button className="w-full" disabled={planChangeLoading || payLoading} onClick={async () => {
                        const orgId = organisation?.id || farm?.org_id || farms.find((f) => f.org_id)?.org_id;
                        const target = plans.find((p) => p.id === selectedPlan);
                        const current = subscription.subscription_plans;
                        if (!orgId || !target || !current) return;
                        const targetMonthlyEquivalent = Number(billingCycle === 'annual' ? target.annual_price / 12 : target.monthly_price);
                        const currentMonthlyEquivalent = Number(subscription.billing_cycle === 'annual' ? current.annual_price / 12 : current.monthly_price);
                        const targetLimit = Number(target.entitlements?.max_animals?.limit ?? -1);
                        const currentLimit = Number(current.entitlements?.max_animals?.limit ?? -1);
                        const lowerCapacity = currentLimit === -1 ? targetLimit !== -1 : targetLimit !== -1 && targetLimit < currentLimit;
                        const sameCapacity = targetLimit === currentLimit;
                        const isDowngrade = lowerCapacity || (sameCapacity && targetMonthlyEquivalent < currentMonthlyEquivalent);
                        setPlanChangeError(''); setPlanChangeMessage('');
                        const pendingChangeDueAt = subscription.paid_through_at || subscription.renews_at;
                        const pendingChangeDue = subscription.pending_plan_id === selectedPlan && !!pendingChangeDueAt && new Date(pendingChangeDueAt).getTime() <= Date.now();
                        if (isDowngrade && !pendingChangeDue) {
                          setPlanChangeLoading(true);
                          const { data, error } = await supabase.rpc('schedule_plan_change', { p_org_id: orgId, p_plan_id: selectedPlan, p_billing_cycle: billingCycle });
                          if (error || data?.success === false) setPlanChangeError(error?.message || data?.error || 'Could not schedule the downgrade.');
                          else {
                            const farmId = farm?.id || farms.find((f) => f.org_id)?.id;
                            const { data: usage } = farmId
                              ? await supabase.rpc('get_farm_subscription_usage', { p_farm_id: farmId })
                              : { data: null };
                            const herdWarning = targetLimit !== -1 && Number(usage?.active_animals || 0) > targetLimit
                              ? ` Your current active herd is ${Number(usage.active_animals).toLocaleString()}, above the new allowance of ${targetLimit.toLocaleString()}. Existing records will be kept, but adding or reactivating animals will be blocked until the herd is within the new limit.`
                              : '';
                            setPlanChangeMessage((data?.message || 'Your downgrade is scheduled for the next renewal.') + herdWarning);
                            const { data: refreshed } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
                            if (refreshed) setSubscription(refreshed);
                          }
                          setPlanChangeLoading(false);
                        } else {
                          await handlePayment();
                        }
                      }}>
                        {planChangeLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {(() => {
                          const target = plans.find((p) => p.id === selectedPlan);
                          if (!target) return 'Continue';
                          const targetMonthlyEquivalent = Number(billingCycle === 'annual' ? target.annual_price / 12 : target.monthly_price);
                          const currentMonthlyEquivalent = Number(subscription.billing_cycle === 'annual' ? (subscription.subscription_plans?.annual_price || 0) / 12 : subscription.subscription_plans?.monthly_price || 0);
                          const targetLimit = Number(target.entitlements?.max_animals?.limit ?? -1);
                          const currentLimit = Number(subscription.subscription_plans?.entitlements?.max_animals?.limit ?? -1);
                          const lowerCapacity = currentLimit === -1 ? targetLimit !== -1 : targetLimit !== -1 && targetLimit < currentLimit;
                          const sameCapacity = targetLimit === currentLimit;
                          const lower = lowerCapacity || (sameCapacity && targetMonthlyEquivalent < currentMonthlyEquivalent);
                          const dueAt = subscription.paid_through_at || subscription.renews_at;
                          const due = subscription.pending_plan_id === selectedPlan && !!dueAt && new Date(dueAt).getTime() <= Date.now();
                          return due ? 'Pay and activate scheduled plan' : lower ? 'Schedule downgrade' : 'Upgrade and pay';
                        })()}
                      </Button>
                    </>
                  )}
                  {planChangeMessage && <p className="rounded-lg bg-success/10 px-3 py-2 text-sm text-success">{planChangeMessage}</p>}
                  {planChangeError && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{planChangeError}</p>}
                </div>
              )}

              {subscription.status === 'ACTIVE' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { setCancelConfirmOpen(true); setCancelError(''); setCancelMessage(''); }}
                  className="text-destructive hover:text-destructive hover:border-destructive/30 w-full"
                >
                  <Ban className="h-4 w-4 mr-1.5" />
                  {t('settings.sub.cancel')}
                </Button>
              )}

              {cancelMessage && <p className="text-sm text-warning bg-warning/10 rounded-lg px-3 py-2">{cancelMessage}</p>}
              {cancelError && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{cancelError}</p>}

              {cancelConfirmOpen && (
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4 space-y-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium text-destructive">{t('settings.sub.cancelConfirmTitle')}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {t('settings.sub.cancelConfirmBody', { date: subscription.renews_at ? new Date(subscription.renews_at).toLocaleDateString() : t('settings.sub.endOfPeriod') })}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={async () => {
                        const orgId = organisation?.id || farm?.org_id || farms.find((f) => f.org_id)?.org_id;
                        if (!orgId) return;
                        setCancelLoading(true);
                        setCancelError('');
                        setCancelMessage('');
                        try {
                          const { error } = await supabase.rpc('cancel_subscription', { p_org_id: orgId });
                          if (error) {
                            setCancelError(error.message);
                          } else {
                            setCancelConfirmOpen(false);
                            setCancelMessage(t('settings.err.cancelSuccess'));
                            const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
                            if (data) setSubscription(data);
                          }
                        } catch (e: any) {
                          setCancelError(e.message || t('settings.err.cancelFailed'));
                        }
                        setCancelLoading(false);
                      }}
                      disabled={cancelLoading}
                    >
                      {cancelLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4 mr-1.5" />}
                      {t('settings.sub.yesCancel')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCancelConfirmOpen(false)}
                      disabled={cancelLoading}
                    >
                      {t('settings.sub.keep')}
                    </Button>
                  </div>
                </div>
              )}

              {(subscription.status === 'TRIAL' || subscription.status === 'EXPIRED' || subscription.status === 'CANCELLED') && (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>{t('settings.sub.choosePlan')}</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {plans.map((plan) => (
                        <button
                          key={plan.id}
                          onClick={() => setSelectedPlan(plan.id)}
                          className={cn(
                            'rounded-lg border p-3 text-left transition-colors',
                            selectedPlan === plan.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                          )}
                        >
                          <p className="font-medium text-sm">{plan.name}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">{plan.description}</p>
                          <p className="text-sm font-medium mt-1">
                            {plan.currency} {plan.monthly_price.toLocaleString()}{t('settings.sub.perMo')}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {plan.currency} {plan.annual_price.toLocaleString()}{t('settings.sub.perYr')}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedPlan && (
                    <>
                      <div className="space-y-2">
                        <Label>{t('settings.sub.billingCycle')}</Label>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant={billingCycle === 'monthly' ? 'default' : 'outline'}
                            onClick={() => setBillingCycle('monthly')}
                          >
                            {t('settings.sub.monthly')}
                          </Button>
                          <Button
                            size="sm"
                            variant={billingCycle === 'annual' ? 'default' : 'outline'}
                            onClick={() => setBillingCycle('annual')}
                          >
                            {t('settings.sub.annual')} <span className="text-xs ml-1 opacity-70">{t('settings.sub.annualSave')}</span>
                          </Button>
                        </div>
                      </div>

                      {(() => {
                        const plan = plans.find((p) => p.id === selectedPlan);
                        const amount = billingCycle === 'annual' ? plan?.annual_price : plan?.monthly_price;
                        if (amount === 0) return null;
                        return (
                          <>
                            <div className="space-y-2">
                              <Label>{t('settings.sub.paymentMethod')}</Label>
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  size="sm"
                                  variant={paymentMethod === 'mpesa' ? 'default' : 'outline'}
                                  onClick={() => setPaymentMethod('mpesa')}
                                >
                                  <Smartphone className="h-4 w-4 mr-1.5" />{t('settings.sub.mpesa')}
                                </Button>
                                <Button
                                  size="sm"
                                  variant={paymentMethod === 'card' ? 'default' : 'outline'}
                                  onClick={() => setPaymentMethod('card')}
                                >
                                  <CreditCard className="h-4 w-4 mr-1.5" />{t('settings.sub.card')}
                                </Button>
                                {applePayAvailable && (
                                  <Button
                                    size="sm"
                                    variant={paymentMethod === 'apple_pay' ? 'default' : 'outline'}
                                    onClick={() => setPaymentMethod('apple_pay')}
                                    className={paymentMethod === 'apple_pay' ? 'bg-black text-white hover:bg-black/85' : undefined}
                                  >
                                    <Apple className="h-4 w-4 mr-1.5" />{t('settings.sub.applePay')}
                                  </Button>
                                )}
                              </div>
                            </div>

                            {paymentMethod === 'mpesa' && (
                              <div className="space-y-2">
                                <Label htmlFor="phone">{t('settings.sub.mpesaPhone')}</Label>
                                <Input
                                  id="phone"
                                  value={phone}
                                  onChange={(e) => setPhone(e.target.value)}
                                  placeholder="0712345678"
                                />
                              </div>
                            )}

                            <div className="rounded-lg bg-muted/50 p-3 flex items-center justify-between">
                              <span className="text-sm text-muted-foreground">{t('settings.sub.amountDue')}</span>
                              <span className="font-display text-lg font-bold">
                                {plan?.currency} {amount?.toLocaleString()}
                              </span>
                            </div>
                          </>
                        );
                      })()}

                      {/* Payment status indicator */}
                      {payStatus === 'pending' && (
                        <div className="rounded-lg border border-warning/20 bg-warning/5 p-3">
                          <div className="flex items-center gap-3">
                            <Loader2 className="h-5 w-5 text-warning animate-spin shrink-0" />
                            <div>
                              <p className="text-sm font-medium text-warning">
                                {paymentMethod === 'card' || paymentMethod === 'apple_pay' ? t('settings.sub.redirectingCheckout') : t('settings.sub.waitingMpesa')}
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {paymentMethod === 'card' || paymentMethod === 'apple_pay'
                                  ? t('settings.sub.cardRedirectHint')
                                  : t('settings.sub.mpesaPinHint')}
                              </p>
                            </div>
                          </div>
                          {paystackCheckoutUrl && (
                            <a
                              href={paystackCheckoutUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-3 flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                            >
                              <CreditCard className="h-4 w-4" />
                              {t('settings.sub.openCheckout')}
                            </a>
                          )}
                        </div>
                      )}
                      {payStatus === 'success' && (
                        <div className="flex items-center gap-3 rounded-lg border border-success/20 bg-success/5 p-3">
                          <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                          <div>
                            <p className="text-sm font-medium text-success">{t('settings.sub.paymentSuccess')}</p>
                          </div>
                        </div>
                      )}
                      {payStatus === 'failed' && (
                        <div className="flex items-center gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                          <XCircle className="h-5 w-5 text-destructive shrink-0" />
                          <div className="flex-1">
                            <p className="text-sm font-medium text-destructive">{t('settings.sub.paymentNotCompleted')}</p>
                            {payError && <p className="text-xs text-muted-foreground mt-0.5">{payError}</p>}
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => { setPayStatus('idle'); setPayError(''); setPayMessage(''); }}
                          >
                            <RefreshCw className="h-3.5 w-3.5 mr-1" /> {t('common.retry')}
                          </Button>
                        </div>
                      )}
                      {payStatus === 'idle' && payError && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{payError}</p>}
                      {payStatus === 'idle' && payMessage && <p className="text-sm text-success bg-success/10 rounded-lg px-3 py-2">{payMessage}</p>}

                      <Button onClick={handlePayment} disabled={payLoading || payStatus === 'pending' || (!selectedPlan)} className="w-full">
                        {payLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : (
                          (() => {
                            const plan = plans.find((p) => p.id === selectedPlan);
                            const amount = billingCycle === 'annual' ? plan?.annual_price : plan?.monthly_price;
                            if (amount === 0) return <Plus className="h-4 w-4 mr-1.5" />;
                            return paymentMethod === 'card' ? <CreditCard className="h-4 w-4 mr-1.5" /> : paymentMethod === 'apple_pay' ? <Apple className="h-4 w-4 mr-1.5" /> : <Smartphone className="h-4 w-4 mr-1.5" />;
                          })()
                        )}
                        {(() => {
                          const plan = plans.find((p) => p.id === selectedPlan);
                          const amount = billingCycle === 'annual' ? plan?.annual_price : plan?.monthly_price;
                          if (amount === 0) return t('settings.sub.activateFree');
                          return paymentMethod === 'card' ? t('settings.sub.payWithCard') : paymentMethod === 'apple_pay' ? t('settings.sub.payWithApplePay') : t('settings.sub.payWithMpesa');
                        })()}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t('settings.sub.loading')}</p>
          )}
        </CardContent>
      </Card>
      )}

      {/* Payment History */}
      {!isNonSubscriberAccount && paymentHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              {t('settings.payments.title')}
            </CardTitle>
            <CardDescription>{t('settings.payments.subtitle')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {paymentHistory.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {p.subscription_plans?.name || t('settings.payments.unknownPlan')}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-xs text-muted-foreground">
                      {new Date(p.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    {p.mpesa_receipt_number && (
                      <span className="text-xs text-muted-foreground">{t('settings.payments.receipt', { number: p.mpesa_receipt_number })}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-medium">{p.currency} {Number(p.amount).toLocaleString()}</span>
                  <Badge
                    variant={p.status === 'COMPLETED' ? 'default' : p.status === 'FAILED' || p.status === 'CANCELLED' ? 'destructive' : 'secondary'}
                    className="text-xs"
                  >
                    {p.status}
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Administration */}
      {!isNonSubscriberAccount && (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            {t('settings.admin.title')}
          </CardTitle>
          <CardDescription>{t('settings.admin.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {isAdmin && farm && (
            <Button variant="outline" asChild className="w-full justify-start">
              <Link href="/app/admin"><Shield className="h-4 w-4 mr-2" />{t('settings.admin.farmCentre')}</Link>
            </Button>
          )}
          {isOrgOwner && (
            <Button variant="outline" asChild className="w-full justify-start">
              <Link href="/app/organisation"><Building2 className="h-4 w-4 mr-2" />{t('settings.admin.orgAdmin')}</Link>
            </Button>
          )}
          {isPlatformAdmin && (
            <Button variant="outline" asChild className="w-full justify-start">
              <Link href="/app/platform"><Globe className="h-4 w-4 mr-2" />{t('settings.admin.platformAdmin')}</Link>
            </Button>
          )}
          {!isAdmin && !isOrgOwner && !isPlatformAdmin && (
            <p className="text-sm text-muted-foreground">{t('settings.admin.noAccess')}</p>
          )}
          {platformRole && (
            <div className="pt-2 border-t border-border">
              <Badge variant="outline" className="text-xs">
                <Crown className="h-3 w-3 mr-1" />
                {t('settings.admin.platformRole', { role: platformRole })}
              </Badge>
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {/* Two-Factor Authentication */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            {t('settings.twofa.title')}
          </CardTitle>
          <CardDescription>{t('settings.twofa.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {twoFAError && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
              <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
              <p className="text-sm text-destructive">{twoFAError}</p>
            </div>
          )}
          {twoFAMessage && !twoFAError && (
            <p className="text-sm text-success bg-success/10 rounded-lg px-3 py-2">{twoFAMessage}</p>
          )}

          {/* Status display */}
          {!twoFAStep && (
            <>
              {/* Mandatory 2FA notice */}
              {twoFactorRequired && !twoFactorStatus?.enabled && (
                <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/5 p-3">
                  <ShieldCheck className="h-5 w-5 text-warning shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-warning">{t('settings.twofa.requiredTitle')}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {t('settings.twofa.requiredBody')}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="flex items-center gap-3">
                  {twoFactorStatus?.enabled ? (
                    <CheckCircle2 className="h-5 w-5 text-success" />
                  ) : (
                    <XCircle className="h-5 w-5 text-muted-foreground" />
                  )}
                  <div>
                    <p className="font-medium">{twoFactorStatus?.enabled ? t('settings.twofa.enabled') : t('settings.twofa.disabled')}</p>
                    <p className="text-xs text-muted-foreground">
                      {twoFactorStatus?.enabled
                        ? t('settings.twofa.methodLine', { method: twoFactorStatus.method === 'sms' ? 'SMS' : t('settings.twofa.methodEmail') })
                        : t('settings.twofa.protectHint')}
                    </p>
                  </div>
                </div>
                {twoFactorStatus?.enabled ? (
                  <Badge variant="default" className="text-xs">{t('settings.twofa.active')}</Badge>
                ) : (
                  <Badge variant="secondary" className="text-xs">{t('settings.twofa.off')}</Badge>
                )}
              </div>

              {twoFactorStatus?.enabled ? (
                <div className="space-y-2">
                  {twoFactorStatus.method === 'sms' && twoFactorStatus.phone && (
                    <div className="flex items-center gap-2 text-sm">
                      <MessageSquare className="h-4 w-4 text-muted-foreground" />
                      <span className="text-muted-foreground">{t('settings.twofa.phone')}</span>
                      <span className="font-medium">{twoFactorStatus.phone}</span>
                    </div>
                  )}
                  {twoFactorStatus.method === 'email' && twoFactorStatus.email && (
                    <div className="flex items-center gap-2 text-sm">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <span className="text-muted-foreground">{t('settings.twofa.email')}</span>
                      <span className="font-medium">{twoFactorStatus.email}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-sm">
                    <KeyRound className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">{t('settings.twofa.recoveryRemaining')}</span>
                    <span className="font-medium">{twoFactorStatus?.recoveryCodesRemaining ?? 0}</span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button size="sm" variant="outline" onClick={handleStartChangeMethod}>
                      {t('settings.twofa.changeMethod')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={handleRegenerateRecoveryCodes} disabled={twoFALoading}>
                      {twoFALoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
                      {t('settings.twofa.regenerate')}
                    </Button>
                    <Button size="sm" variant="destructive" onClick={handleStartDisable}>
                      {t('settings.twofa.disable')}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button onClick={handleStartEnroll} className="w-full">
                  <ShieldCheck className="h-4 w-4 mr-1.5" />
                  {t('settings.twofa.enable')}
                </Button>
              )}
            </>
          )}

          {/* Enrollment step 1: choose method */}
          {twoFAStep === 'enrolling' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>{t('settings.twofa.chooseMethod')}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setTwoFAMethod('email')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAMethod === 'email' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <Mail className="h-4 w-4" />
                    <div>
                      <p className="text-sm font-medium">{t('settings.twofa.methodEmail')}</p>
                      <p className="text-xs text-muted-foreground">{user?.email}</p>
                    </div>
                  </button>
                  <button
                    onClick={() => setTwoFAMethod('sms')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAMethod === 'sms' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <MessageSquare className="h-4 w-4" />
                    <div>
                      <p className="text-sm font-medium">SMS</p>
                      <p className="text-xs text-muted-foreground">{t('settings.twofa.smsEnterPhone')}</p>
                    </div>
                  </button>
                </div>
              </div>

              {twoFAMethod === 'sms' && (
                <div className="space-y-2">
                  <Label htmlFor="2fa-phone">{t('settings.twofa.phoneLabel')}</Label>
                  <Input
                    id="2fa-phone"
                    value={twoFAPhone}
                    onChange={(e) => setTwoFAPhone(e.target.value)}
                    placeholder="0712345678"
                  />
                </div>
              )}

              <div className="flex gap-2">
                <Button variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); }} className="flex-1">{t('common.cancel')}</Button>
                <Button onClick={handleSendEnrollOtp} className="flex-1">{t('settings.twofa.sendCode')}</Button>
              </div>
            </div>
          )}

          {/* Enrollment step 2: verify OTP */}
          {twoFAStep === 'verify' && (
            <form onSubmit={handleVerifyEnroll} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {twoFAMethod === 'sms'
                  ? t('settings.twofa.enterCodePhone', { phone: twoFAPhone })
                  : t('settings.twofa.enterCodeEmail', { email: user?.email || '' })}
              </p>
              <Input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="______"
                value={twoFAOtp}
                onChange={(e) => setTwoFAOtp(e.target.value.replace(/\D/g, ''))}
                required
                className="text-center text-2xl tracking-[0.5em] font-bold"
                autoComplete="one-time-code"
              />
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep('enrolling'); setTwoFAError(''); }} className="flex-1">{t('settings.twofa.back')}</Button>
                <Button type="submit" disabled={twoFALoading || twoFAOtp.length !== 6} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.twofa.verifyEnable')}
                </Button>
              </div>
            </form>
          )}

          {/* Enrollment step 3: recovery codes */}
          {twoFAStep === 'recovery' && twoFARecoveryCodes.length > 0 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-warning/20 bg-warning/5 p-3">
                <p className="text-sm font-medium text-warning">{t('settings.twofa.saveCodesTitle')}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('settings.twofa.saveCodesBody')}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {twoFARecoveryCodes.map((code, i) => (
                  <div key={i} className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-center font-mono text-sm font-medium">
                    {code}
                  </div>
                ))}
              </div>
              <Button onClick={() => { setTwoFAStep(null); setTwoFARecoveryCodes([]); setTwoFAOtp(''); }} className="w-full">
                {t('settings.twofa.savedCodes')}
              </Button>
            </div>
          )}

          {/* Disable 2FA */}
          {twoFAStep === 'disabling' && (
            <form onSubmit={handleConfirmDisable} className="space-y-4">
              <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                <p className="text-sm font-medium text-destructive">{t('settings.twofa.disableConfirmTitle')}</p>
                <p className="text-xs text-muted-foreground mt-1">{t('settings.twofa.disableConfirmBody')}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="disable-password">{t('settings.twofa.currentPassword')}</Label>
                <Input
                  id="disable-password"
                  type="password"
                  value={twoFADisablePassword}
                  onChange={(e) => setTwoFADisablePassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="disable-otp">{t('settings.twofa.verificationCode')}</Label>
                <Input
                  id="disable-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="______"
                  value={twoFAOtp}
                  onChange={(e) => setTwoFAOtp(e.target.value.replace(/\D/g, ''))}
                  required
                  className="text-center text-2xl tracking-[0.5em] font-bold"
                  autoComplete="one-time-code"
                />
                <button
                  type="button"
                  onClick={() => requestTwoFAOtp('disable')}
                  disabled={twoFAResendSeconds > 0}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
                >
                  {twoFAResendSeconds > 0 ? t('settings.twofa.resendIn', { seconds: twoFAResendSeconds }) : t('settings.twofa.resendCode')}
                </button>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); setTwoFAOtp(''); setTwoFADisablePassword(''); }} className="flex-1">{t('common.cancel')}</Button>
                <Button type="submit" variant="destructive" disabled={twoFALoading || !twoFAOtp || !twoFADisablePassword} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.twofa.confirmDisable')}
                </Button>
              </div>
            </form>
          )}

          {/* Change method */}
          {twoFAStep === 'changing' && (
            <form onSubmit={handleConfirmChangeMethod} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {t('settings.twofa.changeSentHint', { method: twoFAMethod === 'sms' ? 'SMS' : t('settings.twofa.methodEmail') })}
              </p>
              <div className="space-y-2">
                <Label htmlFor="change-otp">{t('settings.twofa.currentCode')}</Label>
                <Input
                  id="change-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="______"
                  value={twoFAOtp}
                  onChange={(e) => setTwoFAOtp(e.target.value.replace(/\D/g, ''))}
                  required
                  className="text-center text-2xl tracking-[0.5em] font-bold"
                  autoComplete="one-time-code"
                />
              </div>
              <div className="space-y-2">
                <Label>{t('settings.twofa.newMethod')}</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTwoFAChangeNewMethod('email')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAChangeNewMethod === 'email' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <Mail className="h-4 w-4" />
                    <span className="text-sm font-medium">{t('settings.twofa.methodEmail')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTwoFAChangeNewMethod('sms')}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-3 text-left transition-colors',
                      twoFAChangeNewMethod === 'sms' ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <MessageSquare className="h-4 w-4" />
                    <span className="text-sm font-medium">SMS</span>
                  </button>
                </div>
              </div>
              {twoFAChangeNewMethod === 'sms' && (
                <div className="space-y-2">
                  <Label htmlFor="change-phone">{t('settings.twofa.newPhone')}</Label>
                  <Input
                    id="change-phone"
                    value={twoFAChangePhone}
                    onChange={(e) => setTwoFAChangePhone(e.target.value)}
                    placeholder="0712345678"
                    required
                  />
                </div>
              )}
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); setTwoFAOtp(''); }} className="flex-1">{t('common.cancel')}</Button>
                <Button type="submit" disabled={twoFALoading || twoFAOtp.length !== 6} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.twofa.confirmChange')}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Account */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-primary" />
            {t('settings.account.title')}
          </CardTitle>
          <CardDescription>{t('settings.account.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{t('settings.account.email')}</span>
            <span className="font-medium">{user?.email}</span>
          </div>
          <ChangePasswordSection />
          <Button variant="outline" onClick={handleSignOut} className="w-full">
            <LogOut className="h-4 w-4 mr-1.5" />
            {t('settings.account.signOut')}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function ChangePasswordSection() {
  const { t } = usePreferences();
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);
    const ruleError = validatePassword(newPassword);
    if (ruleError) { setError(ruleError); return; }
    if (newPassword !== confirmNewPassword) { setError(t('settings.err.passwordsMismatch')); return; }
    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    if (updateError) {
      setError(updateError.message);
      setLoading(false);
      return;
    }
    setSuccess(true);
    setNewPassword('');
    setConfirmNewPassword('');
    setLoading(false);
  };

  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm font-medium">{t('settings.account.changePassword')}</span>
      </div>
      {success && (
        <div className="flex items-center gap-2 text-xs text-success bg-success/10 rounded-lg px-3 py-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {t('settings.account.passwordUpdated')}
        </div>
      )}
      <form onSubmit={handleChange} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="settings-new-password" className="text-xs">{t('settings.account.newPassword')}</Label>
          <Input
            id="settings-new-password"
            type="password"
            placeholder="••••••••"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={loading}
            required
          />
          {newPassword && (
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center gap-2">
                <div className="flex-1 h-1 rounded-full bg-muted overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${passwordStrength(newPassword).color}`} style={{ width: `${(passwordStrength(newPassword).score / 5) * 100}%` }} />
                </div>
                <span className="text-xs text-muted-foreground shrink-0">{passwordStrength(newPassword).label}</span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                {passwordRules.map((rule) => {
                  const passed = rule.test(newPassword);
                  return (
                    <span key={rule.label} className={`flex items-center gap-0.5 text-xs ${passed ? 'text-success' : 'text-muted-foreground'}`}>
                      {passed ? <CheckCircle2 className="h-2.5 w-2.5 shrink-0" /> : <AlertTriangle className="h-2.5 w-2.5 shrink-0 opacity-40" />}
                      {rule.label}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="settings-confirm-password" className="text-xs">{t('settings.account.confirmPassword')}</Label>
          <Input
            id="settings-confirm-password"
            type="password"
            placeholder="•••••••••"
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            disabled={loading}
            required
          />
        </div>
        {error && <p className="text-xs text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
        <Button type="submit" size="sm" disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : t('settings.account.updatePassword')}
        </Button>
      </form>
    </div>
  );
}
