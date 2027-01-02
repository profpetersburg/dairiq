'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, Loader2, Settings, MapPin, Bike, Stethoscope, Shield, Users, Building2, Globe, Crown, AlertTriangle, CreditCard, Smartphone, CheckCircle2, Clock, XCircle, RefreshCw, History, ShieldCheck, Ban, Sparkles } from 'lucide-react';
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
import { usePaymentProviders, providerEnabled, PAYMENT_METHODS_UNAVAILABLE, PAYMENT_PROVIDER_DISABLED } from '@/lib/use-payment-providers';
import { supabase } from '@/lib/supabase';
import { planHerdLimit, planHerdEligibility, planFarmLimit, planFarmEligibility, planChangeNeedsSchedule, freeActivationError } from '@/lib/subscription-renewal';
import { createSubscriptionVerificationGate, classifySubscriptionVerification, type CheckMode } from '@/lib/subscription-payment-recovery';
import { useAuth } from '@/lib/auth-context';
import { FarmDetailsEditor } from '@/components/app/farm-details-editor';
import { useFarm } from '@/lib/farm-context';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { FarmerContactSettings } from '@/components/account/farmer-contact-settings';
import { AccountSecuritySettings } from '@/components/account/account-security-settings';
import { SubscriptionPaymentOptions } from '@/components/account/subscription-payment-options';
import { hostedSubscriptionCheckoutUrl, pendingSubscriptionCheckoutUrl, type PendingCheckout } from '@/lib/subscription-hosted-checkout';
import { LanguageSwitcher } from '@/components/app/language-switcher';
import { usePreferences } from '@/lib/preferences-context';
import { KENYA_COUNTIES, townsForCounty } from '@/lib/kenya-locations';
import { fetchMyDriverProfile, driverVerificationTone, type DeliveryDriver } from '@/lib/marketplace';
import { fetchMyVetProfile, vetStatusTone, type VetProfile } from '@/lib/vet';

const currencies = ['KES', 'USD', 'UGX', 'TZS', 'RWF', 'ZAR', 'GBP', 'EUR'];

export default function SettingsPage() {
  const { user, signOut } = useAuth();
  const { t, startTour } = usePreferences();
  const { farms, farm, setFarm, refreshFarms, isAdmin, isOrgOwner, isPlatformAdmin, platformRole, role, organisation, isSupplier, isDriver, isVeterinarian, subscriptionAccessRestricted, subscription: entitlementSubscription, farmCapacity } = useFarm();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [driverProfile, setDriverProfile] = useState<DeliveryDriver | null>(null);
  const [driverProfileLoading, setDriverProfileLoading] = useState(false);
  const [driverProfileError, setDriverProfileError] = useState('');
  const [vetProfile, setVetProfile] = useState<VetProfile | null>(null);
  const [vetProfileLoading, setVetProfileLoading] = useState(false);
  const [vetProfileError, setVetProfileError] = useState('');
  const [farmName, setFarmName] = useState('');
  const [country, setCountry] = useState('Kenya');
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [currency, setCurrency] = useState('KES');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [subscription, setSubscription] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [herdUsage, setHerdUsage] = useState<{orgId: string; count: number} | null>(null);
  const subscriptionOrgId = organisation?.id || farm?.org_id;
  const activeHerd = herdUsage?.orgId === subscriptionOrgId ? herdUsage?.count ?? null : null;
  const capacity = farmCapacity?.org_id===subscriptionOrgId && farm?.org_id===subscriptionOrgId ? farmCapacity : null;
  const activeFarms=typeof capacity?.active_farms==='number'?capacity.active_farms:null;
  const canAddFarm=capacity?.can_add===true && !subscriptionAccessRestricted;
  const eligiblePlan = (plan: any) => planHerdEligibility(plan, activeHerd) && planFarmEligibility(plan, activeFarms);
  const farmAllowance=(plan:any)=>planFarmLimit(plan)===-1?t('settings.farms.unlimited'):t('settings.farms.allowance',{count:planFarmLimit(plan)});
  // Server entitlement, not a client-side price assumption, determines ongoing Starter access.
  const perpetualStarter = entitlementSubscription?.perpetual_starter === true && !subscriptionAccessRestricted &&
    entitlementSubscription.org_id === subscriptionOrgId && subscription?.org_id === subscriptionOrgId && subscription?.subscription_plans?.name === 'Starter';
  const starterNeedsEligiblePlan = entitlementSubscription?.starter_eligibility_required === true && subscriptionAccessRestricted &&
    entitlementSubscription.org_id === subscriptionOrgId && subscription?.org_id === subscriptionOrgId && subscription?.subscription_plans?.name === 'Starter';
  const subscriptionDisplayStatus = perpetualStarter ? 'ACTIVE' : starterNeedsEligiblePlan ? 'STARTER_INELIGIBLE' : subscription?.status;
  const planAllowance = (plan: any) => {
    const limit = planHerdLimit(plan);
    return limit === null ? t('settings.eligibility.herdUnknown') : limit === -1 ? t('settings.eligibility.herdUnlimited') : t('settings.eligibility.herdLimit', {count:limit.toLocaleString()});
  };
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'card'>('mpesa'); // 'card' selects the Paystack-hosted M-PESA/card flow.
  const [phone, setPhone] = useState('');
  const [payLoading, setPayLoading] = useState(false);
  const [payMessage, setPayMessage] = useState('');
  const [payError, setPayError] = useState('');
  const [recoveryChecking, setRecoveryChecking] = useState(false);
  const [payStatus, setPayStatus] = useState<'idle' | 'pending' | 'success' | 'failed'>('idle');
  const { settings: paymentProviders, loading: providersLoading } = usePaymentProviders();
  const mpesaEnabled = providerEnabled(paymentProviders, 'mpesa');
  const paystackEnabled = providerEnabled(paymentProviders, 'paystack');
  const selectedProviderEnabled = paymentMethod === 'mpesa' ? mpesaEnabled : paystackEnabled;
  useEffect(() => {
    if (payLoading || payStatus === 'pending' || selectedProviderEnabled) return;
    if (mpesaEnabled) setPaymentMethod('mpesa');
    else if (paystackEnabled) setPaymentMethod('card');
  }, [payLoading, payStatus, selectedProviderEnabled, mpesaEnabled, paystackEnabled]);
  const paymentPlan = plans.find(p => p.id === selectedPlan);
  const paidPlanSelected = !!paymentPlan && Number(billingCycle === 'annual' ? paymentPlan.annual_price : paymentPlan.monthly_price) > 0;
  const [pendingCheckout, setPendingCheckout] = useState<PendingCheckout | null>(null);
  const [activePaymentId, setActivePaymentId] = useState<string | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const [paystackAttempt, setPaystackAttempt] = useState<{ id: string; reference: string; scope: string } | null>(null);
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [recoveryLookupLoading, setRecoveryLookupLoading] = useState(true);
  const recoveryScope = user?.id && subscriptionOrgId ? user.id + ':' + subscriptionOrgId : '';
  const recoveryScopeRef = useRef(recoveryScope);
  recoveryScopeRef.current = recoveryScope;
  const attemptRef = useRef(paystackAttempt);
  attemptRef.current = paystackAttempt;
  const gateRef = useRef<{ key: string; gate: ReturnType<typeof createSubscriptionVerificationGate> } | null>(null);
  const paymentControlsLocked = payLoading || recoveryLookupLoading || verificationBusy || payStatus === 'pending' || recoveryChecking;
  const checkoutLink = pendingSubscriptionCheckoutUrl(pendingCheckout, {
    scope: recoveryScope, paymentId: paystackAttempt?.id, planId: selectedPlan, billingCycle,
    paystackEnabled, pending: payStatus === 'pending', eligible: eligiblePlan(paymentPlan),
  });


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

  const reminderSource = searchParams.get('destination') === 'subscription';
  const reminderCardReady = subscription !== null;
  useEffect(() => {
    if (!reminderSource || !subscriptionOrgId || isNonSubscriberAccount || !reminderCardReady) return;
    const frame = requestAnimationFrame(() => document.getElementById('subscription')?.scrollIntoView({block:'start'}));
    return () => cancelAnimationFrame(frame);
  }, [reminderSource, subscriptionOrgId, isNonSubscriberAccount, reminderCardReady]);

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

  // Restore a pending hosted payment on a fresh session, even when a checkout
  // was closed without a callback. Read only the current authorised org.
  useEffect(() => {
    if (!recoveryScope || !subscriptionOrgId || isNonSubscriberAccount) {
      setRecoveryLookupLoading(false); return;
    }
    let cancelled = false;
    setRecoveryLookupLoading(true);
    setPaystackAttempt(null); setRecoveryChecking(false); setActivePaymentId(null);
    setPendingCheckout(null); setPayStatus('idle'); setPayLoading(false); setVerificationBusy(false);
    gateRef.current = null;
    async function discover() {
      try {
        const { data, error } = await supabase.from('payments')
          .select('id,paystack_reference,plan_id,billing_cycle')
          .eq('org_id',subscriptionOrgId).eq('provider','paystack')
          .in('status',['PENDING','PROCESSING']).order('created_at',{ascending:false}).limit(1).maybeSingle();
        if (cancelled || recoveryScopeRef.current !== recoveryScope || error || !data) return;
        setRecoveryChecking(true); setPaymentMethod('card'); setPayStatus('pending');
        setPayMessage(t('settings.sub.checkingPrevious'));
        if (data.plan_id) setSelectedPlan(data.plan_id);
        if (data.billing_cycle) setBillingCycle(data.billing_cycle === 'annual' ? 'annual' : 'monthly');
        if (data.paystack_reference) {
          setActivePaymentId(data.id);
          setPaystackAttempt({id:data.id,reference:data.paystack_reference,scope:recoveryScope});
        }
      } finally { if (!cancelled && recoveryScopeRef.current === recoveryScope) setRecoveryLookupLoading(false); }
    }
    void discover().catch(() => {});
    return () => { cancelled = true; };
    // Language changes and background farm refreshes must not restart recovery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recoveryScope, subscriptionOrgId, isNonSubscriberAccount]);

  // Verify the exact attempt through the existing server-side reconciliation.
  // A provider outage, ongoing response or network error stays pending.
  const verifyPaystackPayment = useCallback(async (attempt: NonNullable<typeof paystackAttempt>, mode: CheckMode) => {
    if (!attempt.scope || attempt.scope !== recoveryScopeRef.current) return;
    const key = attempt.scope + ':' + attempt.reference;
    if (gateRef.current?.key !== key) gateRef.current = {key,gate:createSubscriptionVerificationGate()};
    const gate = gateRef.current.gate;
    if (!gate.begin(mode)) return;
    const stillCurrent = () => recoveryScopeRef.current === attempt.scope && attemptRef.current?.reference === attempt.reference && attemptRef.current?.scope === attempt.scope;
    setVerificationBusy(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || !stillCurrent()) return;
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/paystack-verify`, {
        method: 'POST',
        headers: {'Content-Type':'application/json', Authorization:`Bearer ${session.access_token}`, apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''},
        body: JSON.stringify({reference:attempt.reference,paymentId:attempt.id || undefined}),
        signal: controller.signal,
      });
      const result = await response.json();
      if (!stillCurrent()) return;
      const decision = classifySubscriptionVerification(response.ok, result);
      if (decision === 'completed' || decision === 'failed') {
        setPaystackAttempt(null); setActivePaymentId(null); setPendingCheckout(null);
        setRecoveryChecking(false); setPayLoading(false);
        setPayStatus(decision === 'completed' ? 'success' : 'failed');
        if (decision === 'completed') {
          setPayError(''); setPayMessage(t('settings.err.paymentSuccess'));
          const {data} = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id',subscriptionOrgId).maybeSingle();
          if (recoveryScopeRef.current === attempt.scope && data) setSubscription(data);
          await refreshFarms();
        } else {
          setPayError(t('settings.err.paymentNotCompleted'));
          setPayMessage(t('settings.sub.previousPaymentReady'));
        }
        await fetchPaymentHistory();
      } else {
        setRecoveryChecking(true); setPayStatus('pending'); setPayLoading(false);
        setPayMessage(result?.message?.includes('requires review') ? result.message : t('settings.sub.checkingPrevious'));
      }
    } catch {
      if (stillCurrent()) {
        setRecoveryChecking(true); setPayStatus('pending'); setPayLoading(false);
        setPayMessage(t('settings.sub.checkingPrevious'));
      }
    } finally {
      window.clearTimeout(timeout);
      gate.finish();
      if (recoveryScopeRef.current === attempt.scope && gateRef.current?.gate === gate) setVerificationBusy(false);
    }
  }, [subscriptionOrgId, refreshFarms, fetchPaymentHistory, t]);

  // Local timer only: the gate allows five increasingly spaced automatic
  // verification calls, and pauses when hidden. Returning to the app can
  // request a check immediately subject to the gate. No continuous DB polling.
  useEffect(() => {
    if (!paystackAttempt || paystackAttempt.scope !== recoveryScope) return;
    const key = paystackAttempt.scope + ':' + paystackAttempt.reference;
    if (gateRef.current?.key !== key) gateRef.current = {key,gate:createSubscriptionVerificationGate()};
    const tick = () => { if (document.visibilityState === 'visible') void verifyPaystackPayment(paystackAttempt, 'automatic'); };
    const onReturn = () => { if (document.visibilityState === 'visible') void verifyPaystackPayment(paystackAttempt, 'return'); };
    const timer = window.setInterval(tick, 5000);
    window.addEventListener('focus',onReturn);
    window.addEventListener('pageshow',onReturn);
    document.addEventListener('visibilitychange',onReturn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus',onReturn);
      window.removeEventListener('pageshow',onReturn);
      document.removeEventListener('visibilitychange',onReturn);
    };
  }, [paystackAttempt, recoveryScope, verifyPaystackPayment]);

  // A return URL is not proof of payment, including a user-cancelled checkout.
  // Wait for discovery first so the stored attempt remains the source of truth.
  useEffect(() => {
    const paymentStatus = searchParams.get('payment');
    if (!recoveryScope || recoveryLookupLoading || (paymentStatus !== 'success' && paymentStatus !== 'cancelled')) return;
    const reference = searchParams.get('reference');
    const pid = searchParams.get('pid');
    setPaymentMethod('card'); setRecoveryChecking(true); setPayStatus('pending');
    setPayMessage(t('settings.sub.checkingPrevious'));
    if (reference && !attemptRef.current) {
      if (pid) setActivePaymentId(pid);
      setPaystackAttempt({id:pid || '',reference,scope:recoveryScope});
    }
    router.replace('/app/settings');
  }, [searchParams, recoveryScope, recoveryLookupLoading, router, t]);

  // Fetch subscription + plans
  useEffect(() => {
    let cancelled = false;
    const fetchSubscription = async () => {
      if (isNonSubscriberAccount) return;
      const orgId = organisation?.id || farm?.org_id;
      if (!orgId) return;
      const farmId = farm?.id || farms.find(f => f.org_id === orgId)?.id;
      setHerdUsage(prev => prev?.orgId === orgId ? prev : null);
      const [subRes, plansRes, usageRes] = await Promise.all([
        supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle(),
        supabase.from('subscription_plans').select('*').eq('is_active', true).order('monthly_price', { ascending: true }),
        farmId ? supabase.rpc('get_farm_subscription_usage', { p_farm_id: farmId }) : Promise.resolve({data:null,error:null}),
      ]);
      if (cancelled) return;
      if (!subRes.error) setSubscription(subRes.data || {status:'NONE'});
      setPlans(plansRes.error ? [] : plansRes.data || []);
      const count = usageRes.data?.active_animals;
      setHerdUsage(!usageRes.error && typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? {orgId, count} : null);
      await fetchPaymentHistory();
    };
    fetchSubscription();
    return () => { cancelled = true; };
  }, [farms, farm, organisation, fetchPaymentHistory, isNonSubscriberAccount, subscriptionAccessRestricted]);

  // If a scheduled change has reached renewal, preselect that tier for the next confirmed payment.
  useEffect(() => {
    if (paymentControlsLocked || selectedPlan) return;
    const pendingEffectiveAt = subscription?.paid_through_at || subscription?.renews_at;
    if (!subscription?.pending_plan_id || !pendingEffectiveAt) return;
    if (new Date(pendingEffectiveAt).getTime() <= Date.now()) {
      setSelectedPlan(subscription.pending_plan_id);
      setBillingCycle(subscription.pending_billing_cycle === 'annual' ? 'annual' : 'monthly');
    }
  }, [subscription, paymentControlsLocked, selectedPlan]);

  // Preselect the plan chosen on the pricing page
  useEffect(() => {
    const planParam = searchParams.get('plan');
    if (paymentControlsLocked || !planParam || plans.length === 0 || selectedPlan) return;
    if (!plans.some((p) => p.id === planParam)) return;
    setSelectedPlan(planParam);
    setBillingCycle(searchParams.get('cycle') === 'annual' ? 'annual' : 'monthly');
  }, [searchParams, plans, selectedPlan, paymentControlsLocked]);

  // Poll for payment status
  useEffect(() => {
    if (!activePaymentId || payStatus !== 'pending' || paymentMethod === 'card' || paystackAttempt) return;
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
      } else if (payment.failure_reason?.startsWith('RECONCILIATION_REQUIRED:')) {
        setRecoveryChecking(true); setPayStatus('idle'); setPayMessage(t('settings.eligibility.reconciliation')); setPayLoading(false); return;
      } else if (payment.status === 'FAILED' || payment.status === 'CANCELLED') {
        setPayStatus('failed');
        setPayError(payment.failure_reason || t('settings.err.paymentNotCompleted'));
        setActivePaymentId(null);
        await fetchPaymentHistory();
      }
    };
    pollRef.current = setInterval(poll, 3000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [activePaymentId, payStatus, paymentMethod, paystackAttempt, organisation, farm, fetchPaymentHistory]);

  const handleAddFarm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!farmName.trim() || !user || !canAddFarm || !subscriptionOrgId) return;
    if (!country.trim() || !town.trim() || (country.trim().toLowerCase() === 'kenya' && (!KENYA_COUNTIES.includes(county) || !townsForCounty(county).includes(town)))) {
      setError('Please select the country and town, and county for a Kenyan farm.');
      return;
    }
    setLoading(true);
    setError('');
    const orgId = subscriptionOrgId;
    const { data, error } = await supabase
      .from('farms')
      .insert({
        name: farmName.trim(),
        location: town.trim(),
        country: country.trim(),
        county: country.trim().toLowerCase() === 'kenya' ? county : null,
        town: town.trim(),
        currency,
        user_id: user.id,
        org_id: orgId,
      })
      .select('id, name, location, country, currency, county, town, org_id, timezone')
      .single();

    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      setFarmName('');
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

  const applyPreviousPaymentResult = async (result: { status?: string; message?: string }, orgId: string) => {
    if (result.status === 'PREVIOUS_PAYMENT_CHECKING') {
      setRecoveryChecking(true); setPayStatus('idle'); setPayError(''); setPayMessage(result.message || 'We’re checking your previous payment');
      return true;
    }
    if (result.status === 'COMPLETED') {
      setRecoveryChecking(false); setPayStatus('success'); setPayError(''); setPayMessage(result.message || 'Your previous payment was confirmed. No new payment was started.');
      setActivePaymentId(null); setPendingCheckout(null);
      setPaystackAttempt(null);
      const { data } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
      if (data) setSubscription(data);
      await refreshFarms(); await fetchPaymentHistory();
      return true;
    }
    return false;
  };

  // This action is verification-only: it cannot initiate an STK request,
  // even when the previous Paystack attempt is confirmed abandoned.
  const checkPreviousPayment = async () => {
    const orgId = organisation?.id || farm?.org_id || farms.find(f => f.org_id)?.org_id;
    if (!orgId || payLoading || verificationBusy || recoveryLookupLoading) return;
    if (paystackAttempt) { await verifyPaystackPayment(paystackAttempt, 'manual'); return; }
    setPayLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL || ''}/functions/v1/process-payment`, {
        method: 'POST', headers: {'Content-Type':'application/json', Authorization:`Bearer ${session?.access_token || ''}`, apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''},
        body: JSON.stringify({ action:'check_previous', orgId }),
      });
      const result = await response.json();
      if (await applyPreviousPaymentResult(result,orgId)) return;
      if (response.ok && result.status === 'READY') {
        setRecoveryChecking(false); setPayStatus('idle'); setPayError(''); setActivePaymentId(null); setPendingCheckout(null);
        setPaystackAttempt(null);
        setPayMessage(t('settings.sub.noUnresolvedPayment'));
        await fetchPaymentHistory();
      } else {
        setRecoveryChecking(true); setPayMessage('We’re checking your previous payment');
      }
    } catch {
      setRecoveryChecking(true); setPayMessage('We’re checking your previous payment');
    } finally { setPayLoading(false); }
  };
  const previousPaymentNotice = (recoveryChecking || !!paystackAttempt || (paymentMethod === 'card' && payStatus === 'pending')) && (
    <div role="status" className="rounded-lg border border-border bg-muted/50 p-3 space-y-2">
      <p className="text-sm font-medium">{checkoutLink ? t('settings.sub.checkoutReady') : payMessage || t('settings.sub.checkingPrevious')}</p>
      <p className="text-xs text-muted-foreground">{checkoutLink ? t('settings.sub.checkoutExistingHint') : t('settings.sub.waitBeforeRetry')}</p>
      <div className="flex flex-wrap items-center gap-2"><Button variant="outline" size="sm" disabled={payLoading || verificationBusy || recoveryLookupLoading} onClick={() => void checkPreviousPayment()}>{(payLoading || verificationBusy) && <Loader2 className="mr-1 h-4 w-4 animate-spin"/>}{t('settings.sub.checkStatus')}</Button></div>
    </div>
  );

  const handlePayment = async () => {
    if (!selectedPlan || payLoading || payStatus === 'pending' || recoveryChecking || recoveryLookupLoading || verificationBusy) return;
    const orgId = organisation?.id || farm?.org_id || farms.find((f) => f.org_id)?.org_id;
    if (!orgId) return;
    const plan = plans.find((p) => p.id === selectedPlan);
    if (!plan || !eligiblePlan(plan)) {
      setPayError(t('settings.eligibility.requireEligible'));
      return;
    }

    setPayLoading(true);
    setPayError('');
    setPayMessage('');
    setPayStatus('idle');
    setPendingCheckout(null);

    const amount = Number(billingCycle === 'annual' ? plan.annual_price : plan.monthly_price);
    try {
      const { data: decision, error: decisionError } = await supabase.rpc('subscription_plan_eligibility', { p_org_id: orgId, p_plan_id: selectedPlan, p_billing_cycle: billingCycle });
      if (decisionError || decision?.eligible !== true || decision.action !== 'activate') {
        setPayError(decisionError?.message || decision?.error || 'Schedule this downgrade for the end of your paid period.');
        setPayLoading(false); setPayStatus('failed'); return;
      }
    } catch { setPayError('Could not verify plan eligibility. Please try again.'); setPayLoading(false); setPayStatus('failed'); return; }

    if (amount === 0) {
      // Free renewals never enter a payment-provider checkout.
      let confirmed = false;
      try {
        const { data, error } = await supabase.rpc('activate_subscription', {
          p_org_id: orgId,
          p_plan_id: selectedPlan,
          p_billing_cycle: billingCycle,
          p_payment_method: 'free',
          p_amount: 0,
          p_currency: plan.currency,
        });
        const activationError = freeActivationError(data, error, t('settings.err.freeActivationFailed'));
        if (activationError) {
          setPayError(activationError);
          if (activationError.includes('previous payment is unresolved')) {
            setRecoveryChecking(true); setPayMessage(activationError);
          }
          setPayStatus('failed');
          return;
        }
        confirmed = true;
        setPayMessage(t('settings.err.freePlanActive'));
        setPayStatus('success');
        const { data: refreshed } = await supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', orgId).maybeSingle();
        if (refreshed) setSubscription(refreshed);
        await refreshFarms();
        await fetchPaymentHistory();
      } catch (error) {
        if (confirmed) {
          // A reload failure after confirmed activation is not a failed renewal.
          setPayMessage(t('settings.err.freePlanRefresh'));
        } else {
          setPayError(freeActivationError(null, error, t('settings.err.freeActivationFailed')) ?? t('settings.err.freeActivationFailed'));
          setPayStatus('failed');
        }
      } finally {
        setPayLoading(false);
      }
      return;
    }

    if (!selectedProviderEnabled) {
      setPayError(paymentProviders ? PAYMENT_PROVIDER_DISABLED : PAYMENT_METHODS_UNAVAILABLE);
      setPayLoading(false);
      return;
    }
    if (paymentMethod === 'mpesa' && !phone.trim()) {
      setPayError(t('settings.err.enterMpesaPhone'));
      setPayLoading(false);
      return;
    }

    if (paymentMethod === 'card') {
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
        if (recoveryScopeRef.current !== recoveryScope) return;
        if (await applyPreviousPaymentResult(result, orgId)) { setPayLoading(false); return; }
        if (result.error) {
          setPayError(result.error);
          setPayStatus('failed');
          setPayLoading(false);
        } else if (typeof result.url === 'string' && typeof result.reference === 'string' && typeof result.paymentId === 'string') {
          setActivePaymentId(result.paymentId);
          setPaystackAttempt({id:result.paymentId, reference:result.reference, scope:recoveryScope});
          setRecoveryChecking(true);
          setPayLoading(false);

          // Use a full-page redirect instead of an asynchronous window.open:
          // Safari/PWA popup restrictions do not apply to ordinary navigation.
          const checkoutUrl = hostedSubscriptionCheckoutUrl(result.url);
          if (checkoutUrl) {
            setPendingCheckout({url:checkoutUrl,scope:recoveryScope,paymentId:result.paymentId,planId:selectedPlan,billingCycle});
            setPayMessage(t('settings.sub.checkoutReady'));
            // A preview iframe cannot host Paystack/3DS. Its explicit link
            // targets the top-level page using the tap's user activation.
            if (window.self === window.top) {
              try { window.location.assign(checkoutUrl); }
              catch { setPayMessage(t('settings.sub.checkoutOpenHelp')); }
            }
          } else {
            // An invalid/missing hosted URL is not proof that the attempt failed.
            setPayMessage(t('settings.sub.checkingPrevious'));
          }
        } else {
          setRecoveryChecking(true); setPayStatus('pending');
          setPayMessage(t('settings.sub.checkingPrevious'));
          setPayLoading(false);
        }
      } catch (e: any) {
        // A lost initialization response is not proof of failed collection.
        setRecoveryChecking(true); setPayStatus('pending');
        setPayMessage(t('settings.sub.checkingPrevious'));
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
      if (await applyPreviousPaymentResult(result, orgId)) { setPayLoading(false); return; }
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
          {(isFarmMember||isPlatformAdmin)&&<div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">{t('prefs.tour')}</p>
              <p className="text-sm text-muted-foreground">{t('prefs.tourHint')}</p>
            </div>
            <Button variant="outline" onClick={startTour} className="shrink-0">
              <Sparkles className="h-4 w-4 mr-1.5" />
              {t('prefs.restartTour')}
            </Button>
          </div>}
        </CardContent>
      </Card>

      {user && isFarmMember && !isPlatformAdmin && !isSupplier && !isDriver && !isVeterinarian && <FarmerContactSettings key={user.id} />}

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
                <div className="min-w-0"><p className="font-semibold">{vetProfile.full_name || 'Veterinary professional'}</p><p className="mt-1 text-sm text-muted-foreground">{[vetProfile.phone, vetProfile.registration_number].filter(Boolean).join(' · ') || user?.email || 'Veterinary account'}</p></div>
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
                    <p className="text-xs text-muted-foreground">{[f.town || f.location, f.county, f.country].filter(Boolean).filter((value,index,all)=>all.indexOf(value)===index).join(', ')} · {f.currency}</p>
                  </div>
                  {farm?.id === f.id && <Badge variant="default">{t('settings.farms.active')}</Badge>}
                </div>
              ))}
            </div>
          )}

          {farm&&isAdmin&&<FarmDetailsEditor key={farm.id} farm={farm}/>}
          {capacity?.can_manage && <div id="add-farm" className="rounded-xl border border-border p-3 space-y-2">
            <p className="text-sm font-semibold">{capacity.max_farms===-1 ? t('settings.farms.usageUnlimited',{count:capacity.active_farms??0}) : t('settings.farms.usage',{count:capacity.active_farms??0,limit:capacity.max_farms??'—'})}</p>
            <p className="text-xs text-muted-foreground">{capacity.plan_name || t('settings.farms.planUnavailable')}</p>
            {!canAddFarm && <><p className="text-sm text-muted-foreground">{capacity.has_access?t('settings.farms.limitReached'):t('settings.farms.planRequired')}</p><Link href="/app/settings#subscription"><Button variant="outline" size="sm">{t('settings.farms.viewPlans')}</Button></Link></>}
          </div>}
          {canAddFarm && <details open={farmName.length>0 || searchParams.get('destination')==='add-farm'} className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">{t('settings.farms.addFarm')}</summary>
          <form onSubmit={handleAddFarm} className="space-y-3 pt-3">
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
              {country.trim().toLowerCase() !== 'kenya' && (
                <div className="space-y-2">
                  <Label htmlFor="farm-town">Town / city</Label>
                  <Input id="farm-town" value={town} onChange={(e) => setTown(e.target.value)} maxLength={120} required />
                </div>
              )}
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
            <Button type="submit" disabled={loading || !farmName.trim() || !canAddFarm}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1.5" />}
              {t('settings.farms.addFarm')}
            </Button>
          </form></details>}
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
          {previousPaymentNotice}
          {subscription ? (
            <>
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div className="flex items-center gap-3">
                  {subscriptionDisplayStatus === 'TRIAL' ? (
                    <Clock className="h-5 w-5 text-warning" />
                  ) : subscriptionDisplayStatus === 'ACTIVE' ? (
                    <CheckCircle2 className="h-5 w-5 text-success" />
                  ) : subscriptionDisplayStatus === 'CANCELLED' ? (
                    <Ban className="h-5 w-5 text-warning" />
                  ) : subscriptionDisplayStatus === 'EXPIRED' || starterNeedsEligiblePlan ? (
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
                        subscriptionDisplayStatus === 'TRIAL' && 'text-warning',
                        subscriptionDisplayStatus === 'ACTIVE' && 'text-success',
                        subscriptionDisplayStatus === 'CANCELLED' && 'text-warning',
                        (subscriptionDisplayStatus === 'EXPIRED' || starterNeedsEligiblePlan) && 'text-destructive',
                      )}>{starterNeedsEligiblePlan ? t('settings.sub.starterNeedsPlan') : subscriptionDisplayStatus === 'CANCELLED' ? t('settings.sub.status.cancelled') : subscriptionDisplayStatus === 'ACTIVE' ? t('settings.sub.status.active') : subscriptionDisplayStatus === 'TRIAL' ? t('settings.sub.status.trial') : subscriptionDisplayStatus === 'EXPIRED' ? t('settings.sub.status.expired') : subscriptionDisplayStatus}</span>
                    </p>
                  </div>
                </div>
                {subscriptionDisplayStatus === 'TRIAL' && subscription.trial_ends_at && (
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
                {perpetualStarter && (
                  <div className="text-right">
                    <p className="text-sm font-medium text-success">{t('settings.sub.starterFree')}</p>
                    <p className="text-xs text-muted-foreground">{t('settings.sub.noRenewalRequired')}</p>
                  </div>
                )}
                {!perpetualStarter && subscriptionDisplayStatus === 'ACTIVE' && subscription.renews_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t('settings.sub.renews')}</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.paid_through_at || subscription.renews_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize">{subscription.billing_cycle === 'annual' ? t('settings.sub.cycle.annual') : t('settings.sub.cycle.monthly')}</p>
                  </div>
                )}
                {subscriptionDisplayStatus === 'CANCELLED' && subscription.renews_at && (
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">{t('settings.sub.accessUntil')}</p>
                    <p className="text-sm font-medium">
                      {new Date(subscription.renews_at).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-muted-foreground capitalize">{subscription.billing_cycle === 'annual' ? t('settings.sub.cycle.annual') : t('settings.sub.cycle.monthly')}</p>
                  </div>
                )}
              </div>

              {subscriptionDisplayStatus === 'CANCELLED' && (
                <div className="rounded-lg bg-warning/5 border border-warning/20 p-3">
                  <p className="text-sm font-medium text-warning">{t('settings.sub.cancelledTitle')}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('settings.sub.cancelledBody', { date: subscription.renews_at ? new Date(subscription.renews_at).toLocaleDateString() : t('settings.sub.endOfPeriod') })}
                  </p>
                </div>
              )}

              {starterNeedsEligiblePlan && (
                <div className="rounded-lg bg-warning/5 border border-warning/20 p-3">
                  <p className="text-sm font-medium text-warning">{t('settings.sub.starterNeedsPlan')}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t('sub.restriction.starterBody')}</p>
                </div>
              )}

              {subscriptionDisplayStatus === 'EXPIRED' && (
                <div className="rounded-lg bg-destructive/5 border border-destructive/20 p-3">
                  <p className="text-sm font-medium text-destructive">{t('settings.sub.expiredTitle')}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t('settings.sub.expiredBody')}</p>
                </div>
              )}

              {!perpetualStarter && subscriptionDisplayStatus === 'ACTIVE' && subscription.grace_period_ends_at && (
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
                      const limit = planHerdLimit(pending);
                      return limit !== null && limit >= 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          New herd allowance: {limit.toLocaleString()} animals. Your herd must still qualify when the plan activates.
                        </p>
                      ) : null;
                    })()}
                  </div>
                  <Button size="sm" variant="outline" disabled={planChangeLoading} onClick={async () => {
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
                  }}>Cancel scheduled change</Button>
                </div>
              )}


              {['ACTIVE','CANCELLED'].includes(subscriptionDisplayStatus) && !subscriptionAccessRestricted && (
                <div className="space-y-3 rounded-lg border border-border p-3">
                  <div>
                    <p className="text-sm font-semibold">{t(perpetualStarter ? 'settings.sub.changePlan' : 'settings.eligibility.renewChange')}</p>
                    <p className="text-xs text-muted-foreground">{activeHerd === null ? t('settings.eligibility.herdChecking') : t('settings.eligibility.herdCount', {count:activeHerd.toLocaleString()})}</p>
                    <p className="text-xs text-muted-foreground">{perpetualStarter ? t('settings.sub.starterChangeInfo') : 'Upgrades start after payment confirmation. Downgrades are scheduled for your next renewal.'}</p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {plans.map((plan) => (
                      <button key={plan.id} type="button" disabled={paymentControlsLocked || !eligiblePlan(plan) || (perpetualStarter && plan.id === subscription.plan_id)} onClick={() => { setSelectedPlan(plan.id); setPlanChangeError(''); setPlanChangeMessage(''); }}
                        className={cn('rounded-lg border p-3 text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed', selectedPlan === plan.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50')}>
                        <p className="text-sm font-medium">{plan.name}</p>
                        <p className="mt-1 text-sm font-semibold">{plan.currency} {Number(plan.monthly_price).toLocaleString()}/mo</p>
                        <p className="text-xs text-muted-foreground">{Number(plan.annual_price).toLocaleString()} / year</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {planAllowance(plan)} · {farmAllowance(plan)}{plan.id === subscription.plan_id ? ' · Current plan' : ''}
                          {!eligiblePlan(plan) && activeHerd !== null && <span className="block text-destructive">{t('settings.farms.planIneligible')}</span>}
                        </p>
                      </button>
                    ))}
                  </div>
                  {selectedPlan && !(perpetualStarter && selectedPlan === subscription.plan_id) && plans.some((p) => p.id === selectedPlan && eligiblePlan(p)) && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Label>Billing cycle</Label>
                        <Button size="sm" variant={billingCycle === 'monthly' ? 'default' : 'outline'} disabled={paymentControlsLocked} onClick={() => setBillingCycle('monthly')}>Monthly</Button>
                        <Button size="sm" variant={billingCycle === 'annual' ? 'default' : 'outline'} disabled={paymentControlsLocked} onClick={() => setBillingCycle('annual')}>Annual</Button>
                      </div>
                      {paidPlanSelected && !planChangeNeedsSchedule(paymentPlan, subscription.subscription_plans, subscription, billingCycle) && <SubscriptionPaymentOptions
                        method={paymentMethod} onMethodChange={setPaymentMethod}
                        mpesaEnabled={mpesaEnabled} paystackEnabled={paystackEnabled}
                        providersLoading={providersLoading} locked={paymentControlsLocked} checkoutUrl={checkoutLink}
                        phone={phone} onPhoneChange={setPhone} phoneId="upgrade-payment-phone"
                        planName={paymentPlan.name} currency={paymentPlan.currency || 'KES'}
                        amount={Number(billingCycle === 'annual' ? paymentPlan.annual_price : paymentPlan.monthly_price)}
                        billingCycle={billingCycle} t={t}
                      />}
                      {!checkoutLink && <Button className="min-h-12 w-full rounded-xl font-semibold" disabled={planChangeLoading || payLoading || recoveryLookupLoading || verificationBusy || payStatus === 'pending' || recoveryChecking || !eligiblePlan(paymentPlan) || (paidPlanSelected && !planChangeNeedsSchedule(paymentPlan, subscription.subscription_plans, subscription, billingCycle) && !selectedProviderEnabled)} onClick={async () => {
                        const orgId = organisation?.id || farm?.org_id || farms.find((f) => f.org_id)?.org_id;
                        const target = plans.find((p) => p.id === selectedPlan);
                        const current = subscription.subscription_plans;
                        if (!orgId || !target || !current) return;
                        if (!eligiblePlan(target)) return;
                        const isDowngrade = planChangeNeedsSchedule(target, current, subscription, billingCycle);
                        setPlanChangeError(''); setPlanChangeMessage('');
                        if (isDowngrade) {
                          setPlanChangeLoading(true);
                          const { data, error } = await supabase.rpc('schedule_plan_change', { p_org_id: orgId, p_plan_id: selectedPlan, p_billing_cycle: billingCycle });
                          if (error || data?.success === false) setPlanChangeError(error?.message || data?.error || 'Could not schedule the downgrade.');
                          else {
                            setPlanChangeMessage(data?.message || 'Your downgrade is scheduled for the next renewal. Eligibility will be checked again then.');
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
                          if (target.id === subscription.plan_id) return t('settings.eligibility.renewNow');
                          return planChangeNeedsSchedule(target, subscription.subscription_plans, subscription, billingCycle) ? t('settings.eligibility.scheduleDowngrade') : Number(billingCycle === 'annual' ? target.annual_price : target.monthly_price) === 0 ? t('settings.eligibility.activateFree') : t('settings.eligibility.upgradePay');
                        })()}
                      </Button>}
                    </>
                  )}
                  {payStatus === 'pending' && paymentMethod === 'mpesa' && !recoveryChecking && <div className="space-y-2 text-sm text-muted-foreground"><p>Payment is awaiting confirmation.</p></div>}
                  {payError && <p role="alert" className="text-sm text-destructive">{payError}</p>}
                  {payMessage && !previousPaymentNotice && <p role="status" className="text-sm text-muted-foreground">{payMessage}</p>}
                  {planChangeMessage && <p className="rounded-lg bg-success/10 px-3 py-2 text-sm text-success">{planChangeMessage}</p>}
                  {planChangeError && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{planChangeError}</p>}
                </div>
              )}

              {!perpetualStarter && subscriptionDisplayStatus === 'ACTIVE' && !subscriptionAccessRestricted && (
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

              {cancelConfirmOpen && !perpetualStarter && (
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
                          const { data, error } = await supabase.rpc('cancel_subscription', { p_org_id: orgId });
                          if (error || data?.success !== true) {
                            setCancelError(error?.message || data?.error || t('settings.err.cancelFailed'));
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

              {(subscriptionAccessRestricted || subscriptionDisplayStatus === 'TRIAL' || subscriptionDisplayStatus === 'EXPIRED' || subscriptionDisplayStatus === 'NONE') && (
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label>{t('settings.sub.choosePlan')}</Label>
                    <p className="text-xs text-muted-foreground">{activeHerd === null ? t('settings.eligibility.herdChecking') : t('settings.eligibility.herdChoose', {count:activeHerd.toLocaleString()})}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {plans.map((plan) => (
                        <button
                          key={plan.id}
                          disabled={paymentControlsLocked || !eligiblePlan(plan)}
                          onClick={() => setSelectedPlan(plan.id)}
                          className={cn(
                            'rounded-lg border p-3 text-left transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
                            selectedPlan === plan.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                          )}
                        >
                          <p className="font-medium text-sm">{plan.name}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">{plan.description}</p>
                          <p className="text-xs text-muted-foreground">{planAllowance(plan)} · {farmAllowance(plan)}</p>
                          {!eligiblePlan(plan) && activeHerd !== null && <p className="text-xs text-destructive">{t('settings.eligibility.herdIneligible')}</p>}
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

                  {selectedPlan && eligiblePlan(paymentPlan) && (
                    <>
                      <div className="space-y-2">
                        <Label>{t('settings.sub.billingCycle')}</Label>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant={billingCycle === 'monthly' ? 'default' : 'outline'}
                            disabled={paymentControlsLocked} onClick={() => setBillingCycle('monthly')}
                          >
                            {t('settings.sub.monthly')}
                          </Button>
                          <Button
                            size="sm"
                            variant={billingCycle === 'annual' ? 'default' : 'outline'}
                            disabled={paymentControlsLocked} onClick={() => setBillingCycle('annual')}
                          >
                            {t('settings.sub.annual')} <span className="text-xs ml-1 opacity-70">{t('settings.sub.annualSave')}</span>
                          </Button>
                        </div>
                      </div>

                      {paidPlanSelected && <SubscriptionPaymentOptions
                        method={paymentMethod} onMethodChange={setPaymentMethod}
                        mpesaEnabled={mpesaEnabled} paystackEnabled={paystackEnabled}
                        providersLoading={providersLoading} locked={paymentControlsLocked} checkoutUrl={checkoutLink}
                        phone={phone} onPhoneChange={setPhone} phoneId="subscription-payment-phone"
                        planName={paymentPlan.name} currency={paymentPlan.currency || 'KES'}
                        amount={Number(billingCycle === 'annual' ? paymentPlan.annual_price : paymentPlan.monthly_price)}
                        billingCycle={billingCycle} t={t}
                      />}
                      {/* Payment status indicator */}
                      {payStatus === 'pending' && paymentMethod === 'mpesa' && !recoveryChecking && (
                        <div className="rounded-lg border border-warning/20 bg-warning/5 p-3">
                          <div className="flex items-center gap-3">
                            <Loader2 className="h-5 w-5 text-warning animate-spin shrink-0" />
                            <div>
                              <p className="text-sm font-medium text-warning">
                                {t('settings.sub.waitingMpesa')}
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {t('settings.sub.mpesaPinHint')}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}
                      {payStatus === 'success' && (
                        <div className="flex items-center gap-3 rounded-lg border border-success/20 bg-success/5 p-3">
                          <CheckCircle2 className="h-5 w-5 text-success shrink-0" />
                          <div>
                            <p className="text-sm font-medium text-success">{paidPlanSelected ? t('settings.sub.paymentSuccess') : payMessage || t('settings.err.freePlanActive')}</p>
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

                      {!checkoutLink && <Button onClick={handlePayment} disabled={payLoading || recoveryLookupLoading || verificationBusy || payStatus === 'pending' || recoveryChecking || (!selectedPlan) || !eligiblePlan(paymentPlan) || (paidPlanSelected && !selectedProviderEnabled)} className="min-h-12 w-full rounded-xl font-semibold">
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
                          if (amount === 0) return t(plan?.id === subscription?.plan_id ? 'settings.sub.renewFree' : 'settings.sub.activateFree');
                          return paymentMethod === 'card' ? t('settings.sub.payWithCard') : t('settings.sub.payWithMpesa');
                        })()}
                      </Button>}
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

      <AccountSecuritySettings onSignOut={handleSignOut} />
    </div>
  );
}

