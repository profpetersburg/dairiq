'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Loader2, Settings, LogOut, MapPin, Shield, Users, Building2, Globe, Crown, AlertTriangle, CreditCard, Smartphone, CheckCircle2, Clock, Zap, XCircle, RefreshCw, History, ShieldCheck, KeyRound, Mail, MessageSquare, Trash2, Star, Ban, Sparkles } from 'lucide-react';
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

const currencies = ['KES', 'USD', 'UGX', 'TZS', 'RWF', 'ZAR', 'GBP', 'EUR'];

export default function SettingsPage() {
  const { user, signOut, twoFactorRequired } = useAuth();
  const { t, startTour } = usePreferences();
  const { farms, farm, setFarm, refreshFarms, isAdmin, isOrgOwner, isPlatformAdmin, platformRole, role, organisation } = useFarm();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [farmName, setFarmName] = useState('');
  const [location, setLocation] = useState('');
  const [country, setCountry] = useState('Kenya');
  const [currency, setCurrency] = useState('KES');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [subscription, setSubscription] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'card'>('mpesa');
  const [phone, setPhone] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [payError, setPayError] = useState('');
  const [payStatus, setPayStatus] = useState<'idle' | 'pending' | 'success' | 'failed'>('idle');
  const [activePaymentId, setActivePaymentId] = useState<string | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const pollRef = useRef<NodeJS.Timeout | null>(null);

  // Saved cards state
  const [savedCards, setSavedCards] = useState<any[]>([]);
  const [cardsLoading, setCardsLoading] = useState(false);
  const [cardActionLoading, setCardActionLoading] = useState(false);
  const [cardMessage, setCardMessage] = useState('');
  const [cardError, setCardError] = useState('');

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

  const fetchPaymentHistory = useCallback(async () => {
    const orgId = organisation?.id || farm?.org_id;
    if (!orgId) return;
    const { data } = await supabase
      .from('payments')
      .select('id, amount, currency, status, payment_method, billing_cycle, mpesa_receipt_number, created_at, completed_at, failure_reason, subscription_plans!payments_plan_id_fkey(name)')
      .eq('org_id', orgId)
      .order('created_at', { ascending: false })
      .limit(20);
    setPaymentHistory(data || []);
  }, [organisation, farm]);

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
      setTwoFAMessage(result.message || 'Verification code sent.');
      setTwoFAResendSeconds(60);
      return true;
    } catch (e: any) {
      setTwoFAError(e.message || 'Failed to send verification code');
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
      setTwoFAError('Please enter your phone number');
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
        setTwoFAMessage('Two-factor authentication enabled!');
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || 'Verification failed');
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
        setTwoFAMessage('Two-factor authentication has been disabled.');
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || 'Failed to disable 2FA');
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
      setTwoFAError('Please enter a phone number for the new method');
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
        setTwoFAMessage(result.message || 'Two-factor method changed.');
        await fetchTwoFactorStatus();
      }
    } catch (e: any) {
      setTwoFAError(e.message || 'Failed to change method');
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
      setTwoFAError(e.message || 'Failed to regenerate recovery codes');
    }
    setTwoFALoading(false);
  };

  // Fetch saved cards
  const fetchSavedCards = useCallback(async () => {
    const orgId = organisation?.id || farm?.org_id;
    if (!orgId) return;
    setCardsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/stripe-customer?action=get_cards&orgId=${orgId}`, {
        headers: {
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
      });
      const result = await response.json();
      if (result.cards) setSavedCards(result.cards);
    } catch {}
    setCardsLoading(false);
  }, [organisation, farm]);

  useEffect(() => {
    fetchSavedCards();
  }, [fetchSavedCards]);

  // Handle Stripe redirect back (success or cancelled)
  useEffect(() => {
    const paymentStatus = searchParams.get('payment');
    const cardAdded = searchParams.get('card_added');
    if (cardAdded === 'success') {
      setCardMessage('Card added successfully.');
      fetchSavedCards();
      router.replace('/app/settings');
    } else if (cardAdded === 'cancelled') {
      setCardError('Card addition was cancelled.');
      router.replace('/app/settings');
    }
    if (paymentStatus === 'success') {
      setPayStatus('success');
      setPayMessage('Payment successful. Your subscription is now active.');
      // Refresh subscription data
      const orgId = organisation?.id || farm?.org_id;
      if (orgId) {
        supabase
          .from('org_subscriptions')
          .select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)')
          .eq('org_id', orgId)
          .maybeSingle()
          .then(({ data }) => { if (data) setSubscription(data); });
        fetchPaymentHistory();
      }
      // Clean up URL
      router.replace('/app/settings');
    } else if (paymentStatus === 'cancelled') {
      setPayStatus('failed');
      setPayError('Payment was cancelled. You can try again anytime.');
      router.replace('/app/settings');
    }
  }, [searchParams, organisation, farm, fetchPaymentHistory, fetchSavedCards, router]);

  // Fetch subscription + plans
  useEffect(() => {
    const fetchSubscription = async () => {
      const orgId = organisation?.id || farm?.org_id;
      if (!orgId) return;
      const [subRes, plansRes] = await Promise.all([
        supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle(),
        supabase.from('subscription_plans').select('*').eq('is_active', true).order('monthly_price', { ascending: true }),
      ]);
      if (subRes.data) setSubscription(subRes.data);
      if (plansRes.data) setPlans(plansRes.data);
      await fetchPaymentHistory();
    };
    fetchSubscription();
  }, [farms, farm, organisation, fetchPaymentHistory]);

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
        setPayMessage('Payment successful. Your subscription is now active.');
        setActivePaymentId(null);
        const orgId = organisation?.id || farm?.org_id;
        if (orgId) {
          const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
          if (data) setSubscription(data);
        }
        await fetchPaymentHistory();
      } else if (payment.status === 'FAILED' || payment.status === 'CANCELLED') {
        setPayStatus('failed');
        setPayError(payment.failure_reason || 'Payment was not completed. Please try again.');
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
    setLoading(true);
    setError('');
    const orgId = organisation?.id || farm?.org_id;
    const { data, error } = await supabase
      .from('farms')
      .insert({
        name: farmName.trim(),
        location: location.trim(),
        country,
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
      await refreshFarms();
      if (data) setFarm(data);
      setLoading(false);
    }
  };

  const handleAddCard = async () => {
    const orgId = organisation?.id || farm?.org_id;
    if (!orgId) return;
    setCardActionLoading(true);
    setCardError('');
    setCardMessage('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/stripe-customer?action=add_card`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ orgId }),
      });
      const result = await response.json();
      if (result.error) {
        setCardError(result.error);
      } else if (result.url) {
        window.location.href = result.url;
      }
    } catch (e: any) {
      setCardError(e.message || 'Failed to add card');
    }
    setCardActionLoading(false);
  };

  const handleRemoveCard = async (paymentMethodId: string) => {
    const orgId = organisation?.id || farm?.org_id;
    if (!orgId) return;
    setCardActionLoading(true);
    setCardError('');
    setCardMessage('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/stripe-customer?action=remove_card`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ orgId, paymentMethodId }),
      });
      const result = await response.json();
      if (result.error) {
        setCardError(result.error);
      } else {
        setCardMessage('Card removed.');
        await fetchSavedCards();
      }
    } catch (e: any) {
      setCardError(e.message || 'Failed to remove card');
    }
    setCardActionLoading(false);
  };

  const handleSetDefaultCard = async (paymentMethodId: string) => {
    const orgId = organisation?.id || farm?.org_id;
    if (!orgId) return;
    setCardActionLoading(true);
    setCardError('');
    setCardMessage('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/stripe-customer?action=set_default_card`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`,
          'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
        },
        body: JSON.stringify({ orgId, paymentMethodId }),
      });
      const result = await response.json();
      if (result.error) {
        setCardError(result.error);
      } else {
        setCardMessage('Default card updated.');
        await fetchSavedCards();
      }
    } catch (e: any) {
      setCardError(e.message || 'Failed to set default card');
    }
    setCardActionLoading(false);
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
        setPayMessage('Your free plan is now active!');
        setPayStatus('success');
        const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
        if (data) setSubscription(data);
        await fetchPaymentHistory();
      }
      setPayLoading(false);
      return;
    }

    if (paymentMethod === 'mpesa' && !phone.trim()) {
      setPayError('Please enter your M-Pesa phone number');
      setPayLoading(false);
      return;
    }

    if (paymentMethod === 'card') {
      // Card payment — create a Stripe Checkout Session and redirect
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/stripe-checkout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token || ''}`,
            'apikey': process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
          },
          body: JSON.stringify({ orgId, planId: selectedPlan, billingCycle }),
        });
        const result = await response.json();
        if (result.error) {
          setPayError(result.error);
          setPayStatus('failed');
        } else if (result.url) {
          setPayStatus('pending');
          setPayMessage('Redirecting to Stripe checkout...');
          window.location.href = result.url;
        } else {
          setPayError('Failed to start card payment. Please try again.');
          setPayStatus('failed');
        }
      } catch (e: any) {
        setPayError(e.message || 'Card payment failed');
        setPayStatus('failed');
      }
      setPayLoading(false);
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
        setPayError(result.message || 'Payment failed');
      } else {
        setPayError(result.message || 'Payment failed');
        setPayStatus('failed');
      }
    } catch (e: any) {
      setPayError(e.message || 'Payment failed');
      setPayStatus('failed');
    }
    setPayLoading(false);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Settings</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Manage your farms and account</p>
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

      {/* Farms */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-primary" />
            Your Farms
          </CardTitle>
          <CardDescription>Switch between farms or add new ones</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {farms.length === 0 ? (
            <p className="text-sm text-muted-foreground">No farms yet. Create one below.</p>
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
                  {farm?.id === f.id && <Badge variant="default">Active</Badge>}
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddFarm} className="space-y-3 pt-3 border-t border-border">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="farmName">Farm Name</Label>
                <Input id="farmName" value={farmName} onChange={(e) => setFarmName(e.target.value)} placeholder="North Farm" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="location">Location</Label>
                <Input id="location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Eldoret" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="country">Country</Label>
                <Input id="country" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Kenya" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="currency">Currency</Label>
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
              Add Farm
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Your Roles & Access */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Your Roles & Access
          </CardTitle>
          <CardDescription>Your access level across the platform, organisation, and farm</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Platform Role */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">Platform</span>
            </div>
            {platformRole ? (
              <Badge className="text-xs">
                <Crown className="h-3 w-3 mr-1" />
                {platformRole}
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground">No platform access</span>
            )}
          </div>

          {/* Organisation Role */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">Organisation</span>
            </div>
            {isOrgOwner ? (
              <Badge className="text-xs bg-warning/10 text-warning border-warning/20">
                <Crown className="h-3 w-3 mr-1" />
                Organisation Owner
              </Badge>
            ) : (
              <span className="text-xs text-muted-foreground">No organisation role</span>
            )}
          </div>

          {/* Farm Role */}
          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm font-medium">{farm?.name || 'Farm'}</span>
            </div>
            {role ? (
              <Badge variant="outline" className="text-xs">{role}</Badge>
            ) : (
              <span className="text-xs text-muted-foreground">No farm role</span>
            )}
          </div>

          {/* Role descriptions */}
          <div className="pt-2 border-t border-border space-y-1.5">
            {platformRole === 'SUPER_ADMIN' && (
              <p className="text-xs text-muted-foreground">Super Admin: Full platform control — all organisations, farms, subscriptions, and configuration.</p>
            )}
            {platformRole === 'PLATFORM_SUPPORT' && (
              <p className="text-xs text-muted-foreground">Platform Support: View organisations, use support mode, view support-related info.</p>
            )}
            {platformRole === 'PLATFORM_BILLING' && (
              <p className="text-xs text-muted-foreground">Platform Billing: Manage subscriptions, payments, credits, and plans.</p>
            )}
            {isOrgOwner && (
              <p className="text-xs text-muted-foreground">Organisation Owner: Manage org settings, members, farms, subscription, and billing.</p>
            )}
            {role === 'FARM_OWNER' && (
              <p className="text-xs text-muted-foreground">Farm Owner: Full farm control — users, settings, animals, data quality, and audit.</p>
            )}
            {role === 'FARM_ADMIN' && (
              <p className="text-xs text-muted-foreground">Farm Admin: Manage users, data quality, validation, and operations. Cannot transfer ownership or change billing.</p>
            )}
            {role === 'FARM_MANAGER' && (
              <p className="text-xs text-muted-foreground">Farm Manager: Operational management — herd, milk, health, breeding, and reports.</p>
            )}
            {role === 'STAFF' && (
              <p className="text-xs text-muted-foreground">Staff: Record milk, health, breeding observations. No finance or admin access.</p>
            )}
            {role === 'VETERINARIAN' && (
              <p className="text-xs text-muted-foreground">Veterinarian: Health, treatments, medications, vaccinations, and medical history.</p>
            )}
            {role === 'ACCOUNTANT' && (
              <p className="text-xs text-muted-foreground">Accountant: Income, expenses, sales, and financial reports only.</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Subscription */}
      <Card id="subscription">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            Subscription
          </CardTitle>
          <CardDescription>Manage your Dairiq plan and billing</CardDescription>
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
                      {subscription.subscription_plans?.name || 'No plan'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Status: <span className={cn(
                        'font-medium',
                        subscription.status === 'TRIAL' && 'text-warning',
                        subscription.status === 'ACTIVE' && 'text-success',
                        subscription.status === 'CANCELLED' && 'text-warning',
                        subscription.status === 'EXPIRED' && 'text-destructive',
                      )}>{subscription.status === 'CANCELLED' ? 'Cancelled' : subscription.status}</span>
                    </p>
                  </div>
                </div>
                {subscription.status === 'TRIAL' && subscription.trial_ends_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Trial ends</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.trial_ends_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {Math.max(0, Math.ceil((new Date(subscription.trial_ends_at).getTime() - Date.now()) / 86400000))} days left
                    </p>
                  </div>
                )}
                {subscription.status === 'ACTIVE' && subscription.renews_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Renews</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.renews_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize">{subscription.billing_cycle}</p>
                  </div>
                )}
                {subscription.status === 'CANCELLED' && subscription.renews_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Access until</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.renews_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize">{subscription.billing_cycle}</p>
                  </div>
                )}
              </div>

              {subscription.status === 'CANCELLED' && (
                <div className="rounded-lg bg-warning/5 border border-warning/20 p-3">
                  <p className="text-sm font-medium text-warning">Subscription cancelled</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    You have access until {subscription.renews_at ? new Date(subscription.renews_at).toLocaleDateString() : 'the end of your billing period'}. Resubscribe anytime by choosing a plan below.
                  </p>
                </div>
              )}

              {subscription.status === 'EXPIRED' && (
                <div className="rounded-lg bg-destructive/5 border border-destructive/20 p-3">
                  <p className="text-sm font-medium text-destructive">Your subscription has expired</p>
                  <p className="text-xs text-muted-foreground mt-1">Choose a plan below to continue using Dairiq without interruption.</p>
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
                  Cancel Subscription
                </Button>
              )}

              {cancelMessage && <p className="text-sm text-warning bg-warning/10 rounded-lg px-3 py-2">{cancelMessage}</p>}
              {cancelError && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{cancelError}</p>}

              {cancelConfirmOpen && (
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4 space-y-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium text-destructive">Cancel subscription?</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Your subscription will remain active until {subscription.renews_at ? new Date(subscription.renews_at).toLocaleDateString() : 'the end of your billing period'}, after which it will expire. You can resubscribe at any time.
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
                            setCancelMessage('Subscription cancelled. You will keep access until the end of your billing period.');
                            const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
                            if (data) setSubscription(data);
                          }
                        } catch (e: any) {
                          setCancelError(e.message || 'Failed to cancel subscription');
                        }
                        setCancelLoading(false);
                      }}
                      disabled={cancelLoading}
                    >
                      {cancelLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4 mr-1.5" />}
                      Yes, cancel subscription
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCancelConfirmOpen(false)}
                      disabled={cancelLoading}
                    >
                      Keep subscription
                    </Button>
                  </div>
                </div>
              )}

              {(subscription.status === 'TRIAL' || subscription.status === 'EXPIRED' || subscription.status === 'CANCELLED') && (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>Choose a Plan</Label>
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
                            {plan.currency} {plan.monthly_price.toLocaleString()}/mo
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {plan.currency} {plan.annual_price.toLocaleString()}/yr
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedPlan && (
                    <>
                      <div className="space-y-2">
                        <Label>Billing Cycle</Label>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant={billingCycle === 'monthly' ? 'default' : 'outline'}
                            onClick={() => setBillingCycle('monthly')}
                          >
                            Monthly
                          </Button>
                          <Button
                            size="sm"
                            variant={billingCycle === 'annual' ? 'default' : 'outline'}
                            onClick={() => setBillingCycle('annual')}
                          >
                            Annual <span className="text-xs ml-1 opacity-70">(Save ~17%)</span>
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
                              <Label>Payment Method</Label>
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  variant={paymentMethod === 'mpesa' ? 'default' : 'outline'}
                                  onClick={() => setPaymentMethod('mpesa')}
                                >
                                  <Smartphone className="h-4 w-4 mr-1.5" />M-Pesa
                                </Button>
                                <Button
                                  size="sm"
                                  variant={paymentMethod === 'card' ? 'default' : 'outline'}
                                  onClick={() => setPaymentMethod('card')}
                                >
                                  <CreditCard className="h-4 w-4 mr-1.5" />Card
                                </Button>
                              </div>
                            </div>

                            {paymentMethod === 'mpesa' && (
                              <div className="space-y-2">
                                <Label htmlFor="phone">M-Pesa Phone Number</Label>
                                <Input
                                  id="phone"
                                  value={phone}
                                  onChange={(e) => setPhone(e.target.value)}
                                  placeholder="0712345678"
                                />
                              </div>
                            )}

                            <div className="rounded-lg bg-muted/50 p-3 flex items-center justify-between">
                              <span className="text-sm text-muted-foreground">Amount due</span>
                              <span className="font-display text-lg font-bold">
                                {plan?.currency} {amount?.toLocaleString()}
                              </span>
                            </div>
                          </>
                        );
                      })()}

                      {/* Payment status indicator */}
                      {payStatus === 'pending' && (
                        <div className="flex items-center gap-3 rounded-lg border border-warning/20 bg-warning/5 p-3">
                          <Loader2 className="h-5 w-5 text-warning animate-spin shrink-0" />
                          <div>
                            <p className="text-sm font-medium text-warning">
                              {paymentMethod === 'card' ? 'Redirecting to secure checkout...' : 'Waiting for M-Pesa payment...'}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {paymentMethod === 'card'
                                ? 'You will be redirected to Stripe to complete your card payment.'
                                : 'Check your phone and enter your M-Pesa PIN to complete the payment.'}
                            </p>
                          </div>
                        </div>
                      )}
                      {payStatus === 'success' && (
                        <div className="flex items-center gap-3 rounded-lg border border-success/20 bg-success/5 p-3">
                          <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                          <div>
                            <p className="text-sm font-medium text-success">Payment successful. Your subscription is now active.</p>
                          </div>
                        </div>
                      )}
                      {payStatus === 'failed' && (
                        <div className="flex items-center gap-3 rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                          <XCircle className="h-5 w-5 text-destructive shrink-0" />
                          <div className="flex-1">
                            <p className="text-sm font-medium text-destructive">Payment was not completed.</p>
                            {payError && <p className="text-xs text-muted-foreground mt-0.5">{payError}</p>}
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => { setPayStatus('idle'); setPayError(''); setPayMessage(''); }}
                          >
                            <RefreshCw className="h-3.5 w-3.5 mr-1" /> Retry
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
                            return paymentMethod === 'card' ? <CreditCard className="h-4 w-4 mr-1.5" /> : <Smartphone className="h-4 w-4 mr-1.5" />;
                          })()
                        )}
                        {(() => {
                          const plan = plans.find((p) => p.id === selectedPlan);
                          const amount = billingCycle === 'annual' ? plan?.annual_price : plan?.monthly_price;
                          if (amount === 0) return 'Activate Free Plan';
                          return paymentMethod === 'card' ? 'Pay with Card' : 'Pay with M-Pesa';
                        })()}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Loading subscription details...</p>
          )}
        </CardContent>
      </Card>

      {/* Saved Cards */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            Saved Cards
          </CardTitle>
          <CardDescription>Manage your saved payment cards for faster checkout</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {cardMessage && <p className="text-sm text-success bg-success/10 rounded-lg px-3 py-2">{cardMessage}</p>}
          {cardError && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{cardError}</p>}

          {cardsLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading saved cards...
            </div>
          ) : savedCards.length === 0 ? (
            <p className="text-sm text-muted-foreground">No saved cards yet. Add a card for faster checkout.</p>
          ) : (
            <div className="space-y-2">
              {savedCards.map((card) => (
                <div key={card.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-12 items-center justify-center rounded-md bg-muted text-xs font-bold uppercase">
                      {card.brand === 'visa' ? 'VISA' : card.brand === 'mastercard' ? 'MC' : card.brand === 'amex' ? 'AMEX' : card.brand?.slice(0, 4) || 'CARD'}
                    </div>
                    <div>
                      <p className="text-sm font-medium">•••• {card.last4}</p>
                      <p className="text-xs text-muted-foreground">{String(card.expMonth).padStart(2, '0')}/{String(card.expYear).slice(-2)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {card.isDefault && (
                      <Badge className="text-xs mr-1"><Star className="h-3 w-3 mr-0.5" />Default</Badge>
                    )}
                    {!card.isDefault && (
                      <Button size="sm" variant="ghost" onClick={() => handleSetDefaultCard(card.id)} disabled={cardActionLoading} className="text-xs">
                        Set default
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => handleRemoveCard(card.id)} disabled={cardActionLoading} className="text-destructive hover:text-destructive">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <Button variant="outline" onClick={handleAddCard} disabled={cardActionLoading} className="w-full">
            {cardActionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1.5" />}
            Add Card
          </Button>
        </CardContent>
      </Card>

      {/* Payment History */}
      {paymentHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              Payment History
            </CardTitle>
            <CardDescription>Your recent payment transactions</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {paymentHistory.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    {p.subscription_plans?.name || 'Unknown plan'}
                  </p>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-xs text-muted-foreground">
                      {new Date(p.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    {p.mpesa_receipt_number && (
                      <span className="text-xs text-muted-foreground">Receipt: {p.mpesa_receipt_number}</span>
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
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            Administration
          </CardTitle>
          <CardDescription>Access your admin areas based on your roles</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {isAdmin && farm && (
            <Button variant="outline" asChild className="w-full justify-start">
              <Link href="/app/admin"><Shield className="h-4 w-4 mr-2" />Farm Admin Centre</Link>
            </Button>
          )}
          {isOrgOwner && (
            <Button variant="outline" asChild className="w-full justify-start">
              <Link href="/app/organisation"><Building2 className="h-4 w-4 mr-2" />Organisation Admin</Link>
            </Button>
          )}
          {isPlatformAdmin && (
            <Button variant="outline" asChild className="w-full justify-start">
              <Link href="/app/platform"><Globe className="h-4 w-4 mr-2" />Platform Administration</Link>
            </Button>
          )}
          {!isAdmin && !isOrgOwner && !isPlatformAdmin && (
            <p className="text-sm text-muted-foreground">You don't have admin access to any area. Ask your farm owner or organisation owner to invite you.</p>
          )}
          {platformRole && (
            <div className="pt-2 border-t border-border">
              <Badge variant="outline" className="text-xs">
                <Crown className="h-3 w-3 mr-1" />
                Platform Role: {platformRole}
              </Badge>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Two-Factor Authentication */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Two-Factor Authentication
          </CardTitle>
          <CardDescription>Add an extra layer of security to your account</CardDescription>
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
                    <p className="text-sm font-medium text-warning">2FA Required by Your Administrator</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      An administrator has made two-factor authentication mandatory for your account. You&apos;ll be prompted for a verification code on every login. Enrolling here lets you choose your preferred delivery method (SMS or email) and generates recovery codes for backup access.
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
                    <p className="font-medium">{twoFactorStatus?.enabled ? 'Enabled' : 'Disabled'}</p>
                    <p className="text-xs text-muted-foreground">
                      {twoFactorStatus?.enabled
                        ? `Method: ${twoFactorStatus.method === 'sms' ? 'SMS' : 'Email'}`
                        : 'Protect your account with a verification code'}
                    </p>
                  </div>
                </div>
                {twoFactorStatus?.enabled ? (
                  <Badge variant="default" className="text-xs">Active</Badge>
                ) : (
                  <Badge variant="secondary" className="text-xs">Off</Badge>
                )}
              </div>

              {twoFactorStatus?.enabled ? (
                <div className="space-y-2">
                  {twoFactorStatus.method === 'sms' && twoFactorStatus.phone && (
                    <div className="flex items-center gap-2 text-sm">
                      <MessageSquare className="h-4 w-4 text-muted-foreground" />
                      <span className="text-muted-foreground">Phone:</span>
                      <span className="font-medium">{twoFactorStatus.phone}</span>
                    </div>
                  )}
                  {twoFactorStatus.method === 'email' && twoFactorStatus.email && (
                    <div className="flex items-center gap-2 text-sm">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <span className="text-muted-foreground">Email:</span>
                      <span className="font-medium">{twoFactorStatus.email}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 text-sm">
                    <KeyRound className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">Recovery codes remaining:</span>
                    <span className="font-medium">{twoFactorStatus?.recoveryCodesRemaining ?? 0}</span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button size="sm" variant="outline" onClick={handleStartChangeMethod}>
                      Change method
                    </Button>
                    <Button size="sm" variant="outline" onClick={handleRegenerateRecoveryCodes} disabled={twoFALoading}>
                      {twoFALoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
                      Regenerate recovery codes
                    </Button>
                    <Button size="sm" variant="destructive" onClick={handleStartDisable}>
                      Disable 2FA
                    </Button>
                  </div>
                </div>
              ) : (
                <Button onClick={handleStartEnroll} className="w-full">
                  <ShieldCheck className="h-4 w-4 mr-1.5" />
                  Enable two-factor authentication
                </Button>
              )}
            </>
          )}

          {/* Enrollment step 1: choose method */}
          {twoFAStep === 'enrolling' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Choose your verification method</Label>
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
                      <p className="text-sm font-medium">Email</p>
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
                      <p className="text-xs text-muted-foreground">Enter phone number</p>
                    </div>
                  </button>
                </div>
              </div>

              {twoFAMethod === 'sms' && (
                <div className="space-y-2">
                  <Label htmlFor="2fa-phone">Phone number</Label>
                  <Input
                    id="2fa-phone"
                    value={twoFAPhone}
                    onChange={(e) => setTwoFAPhone(e.target.value)}
                    placeholder="0712345678"
                  />
                </div>
              )}

              <div className="flex gap-2">
                <Button variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); }} className="flex-1">Cancel</Button>
                <Button onClick={handleSendEnrollOtp} className="flex-1">Send verification code</Button>
              </div>
            </div>
          )}

          {/* Enrollment step 2: verify OTP */}
          {twoFAStep === 'verify' && (
            <form onSubmit={handleVerifyEnroll} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Enter the 6-digit code sent to your {twoFAMethod === 'sms' ? `phone (${twoFAPhone})` : `email (${user?.email})`}.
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
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep('enrolling'); setTwoFAError(''); }} className="flex-1">Back</Button>
                <Button type="submit" disabled={twoFALoading || twoFAOtp.length !== 6} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Verify and enable'}
                </Button>
              </div>
            </form>
          )}

          {/* Enrollment step 3: recovery codes */}
          {twoFAStep === 'recovery' && twoFARecoveryCodes.length > 0 && (
            <div className="space-y-4">
              <div className="rounded-lg border border-warning/20 bg-warning/5 p-3">
                <p className="text-sm font-medium text-warning">Save your recovery codes</p>
                <p className="text-xs text-muted-foreground mt-1">
                  These codes can be used to access your account if you lose your phone or email access. Each code can only be used once. Store them in a safe place — they won&apos;t be shown again.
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
                I&apos;ve saved my recovery codes
              </Button>
            </div>
          )}

          {/* Disable 2FA */}
          {twoFAStep === 'disabling' && (
            <form onSubmit={handleConfirmDisable} className="space-y-4">
              <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                <p className="text-sm font-medium text-destructive">Are you sure you want to disable two-factor authentication?</p>
                <p className="text-xs text-muted-foreground mt-1">This will reduce your account security. You&apos;ll need your current password and a verification code to confirm.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="disable-password">Current password</Label>
                <Input
                  id="disable-password"
                  type="password"
                  value={twoFADisablePassword}
                  onChange={(e) => setTwoFADisablePassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="disable-otp">Verification code</Label>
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
                  {twoFAResendSeconds > 0 ? `Resend in ${twoFAResendSeconds}s` : 'Resend code'}
                </button>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); setTwoFAOtp(''); setTwoFADisablePassword(''); }} className="flex-1">Cancel</Button>
                <Button type="submit" variant="destructive" disabled={twoFALoading || !twoFAOtp || !twoFADisablePassword} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm disable'}
                </Button>
              </div>
            </form>
          )}

          {/* Change method */}
          {twoFAStep === 'changing' && (
            <form onSubmit={handleConfirmChangeMethod} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                A verification code was sent to your current method ({twoFAMethod === 'sms' ? 'SMS' : 'email'}). Enter it to authorize the change.
              </p>
              <div className="space-y-2">
                <Label htmlFor="change-otp">Current verification code</Label>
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
                <Label>New method</Label>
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
                    <span className="text-sm font-medium">Email</span>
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
                  <Label htmlFor="change-phone">New phone number</Label>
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
                <Button type="button" variant="outline" onClick={() => { setTwoFAStep(null); setTwoFAError(''); setTwoFAOtp(''); }} className="flex-1">Cancel</Button>
                <Button type="submit" disabled={twoFALoading || twoFAOtp.length !== 6} className="flex-1">
                  {twoFALoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm change'}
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
            Account
          </CardTitle>
          <CardDescription>Your account information and password</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Email</span>
            <span className="font-medium">{user?.email}</span>
          </div>
          <ChangePasswordSection />
          <Button variant="outline" onClick={handleSignOut} className="w-full">
            <LogOut className="h-4 w-4 mr-1.5" />
            Sign out
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function ChangePasswordSection() {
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
    if (newPassword !== confirmNewPassword) { setError('Passwords do not match'); return; }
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
        <span className="text-sm font-medium">Change password</span>
      </div>
      {success && (
        <div className="flex items-center gap-2 text-xs text-success bg-success/10 rounded-lg px-3 py-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Password updated successfully.
        </div>
      )}
      <form onSubmit={handleChange} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="settings-new-password" className="text-xs">New password</Label>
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
          <Label htmlFor="settings-confirm-password" className="text-xs">Confirm new password</Label>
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
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Update password'}
        </Button>
      </form>
    </div>
  );
}
