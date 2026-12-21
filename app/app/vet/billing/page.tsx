'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CreditCard, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { usePaymentProviders, providerEnabled, PAYMENT_METHODS_UNAVAILABLE } from '@/lib/use-payment-providers';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { fetchMyVetClinics, fetchVetClinicMemberships, type VetClinic } from '@/lib/vet';

type BillingCycle = 'monthly' | 'annual';
type AccountType = 'INDIVIDUAL' | 'CLINIC';
type Subscription = {
  id: string;
  billing_account_id: string;
  status: string;
  billing_cycle: BillingCycle;
  currency: string;
  amount: number;
  trial_ends_at: string | null;
  current_period_ends_at: string | null;
  paid_through_at: string | null;
  grace_period_ends_at: string | null;
};
type PaymentTransaction = {
  id: string;
  subscription_id: string | null;
  provider_reference: string;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
  confirmed_at: string | null;
};
type BillingSettings = {
  currency: string;
  individual_monthly_fee: number;
  individual_annual_fee: number;
  clinic_monthly_fee: number;
  clinic_annual_fee: number;
};
type BillingAccount = {
  id: string;
  account_type: AccountType;
  clinic_id: string | null;
  status: string;
};
type VetSubscriptionNotification = {
  id: string;
  event_type: string;
  subject: string;
  body: string;
  status: string;
  created_at: string;
  read_at: string | null;
};

function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
}

function dateLabel(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

export default function VetBillingPage() {
  const { settings: paymentProviders, loading: providersLoading } = usePaymentProviders();
  const paystackEnabled = providerEnabled(paymentProviders, 'paystack');
  const unavailableMessage = providersLoading ? 'Loading payment methods…' : paymentProviders ? 'Veterinary subscriptions require Paystack, which is currently disabled.' : PAYMENT_METHODS_UNAVAILABLE;
  const { user } = useAuth();
  const { t } = usePreferences();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [clinics, setClinics] = useState<VetClinic[]>([]);
  const [clinicAdminIds, setClinicAdminIds] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<BillingAccount[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<PaymentTransaction[]>([]);
  const [subscriptionNotifications, setSubscriptionNotifications] = useState<VetSubscriptionNotification[]>([]);
  const [accountType, setAccountType] = useState<AccountType>('INDIVIDUAL');
  const [clinicId, setClinicId] = useState('');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [callbackNotice, setCallbackNotice] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { error: accountSetupError } = await supabase.rpc('ensure_vet_individual_billing_account');
      if (accountSetupError) throw accountSetupError;
      const [{ data: pricing, error: pricingError }, clinicList, { data: accountRows, error: accountError }] = await Promise.all([
        supabase.from('vet_platform_settings')
          .select('currency, individual_monthly_fee, individual_annual_fee, clinic_monthly_fee, clinic_annual_fee')
          .eq('id', 1).single(),
        fetchMyVetClinics(),
        supabase.from('vet_billing_accounts')
          .select('id, account_type, clinic_id, status')
          .eq('status', 'ACTIVE'),
      ]);
      if (pricingError) throw pricingError;
      if (accountError) throw accountError;
      setSettings(pricing as BillingSettings);
      const { data: notificationRows, error: notificationError } = await supabase
        .from('vet_subscription_notifications')
        .select('id, event_type, subject, body, status, created_at, read_at')
        .eq('user_id', user.id)
        .eq('channel', 'IN_APP')
        .order('created_at', { ascending: false })
        .limit(20);
      if (notificationError && !['42P01', 'PGRST205'].includes(notificationError.code)) throw notificationError;
      setSubscriptionNotifications((notificationRows ?? []) as VetSubscriptionNotification[]);
      setClinics(clinicList);
      const memberships = await Promise.all(clinicList.map((clinic) => fetchVetClinicMemberships(clinic.id)));
      const adminIds = clinicList.filter((clinic, index) =>
        memberships[index].some((membership) =>
          membership.user_id === user.id && membership.status === 'ACTIVE' &&
          ['OWNER', 'CLINIC_ADMIN'].includes(membership.role)
        )
      ).map((clinic) => clinic.id);
      setClinicAdminIds(adminIds);
      const allowedAccounts = (accountRows ?? []) as BillingAccount[];
      setAccounts(allowedAccounts);
      const accountIds = allowedAccounts.map((account) => account.id);
      if (accountIds.length) {
        const { data: subscriptionRows, error: subscriptionError } = await supabase
          .from('vet_subscriptions').select('*').in('billing_account_id', accountIds);
        if (subscriptionError) throw subscriptionError;
        setSubscriptions((subscriptionRows ?? []) as Subscription[]);
        const subscriptionIds = (subscriptionRows ?? []).map((row: { id: string }) => row.id);
        if (subscriptionIds.length) {
          const { data: paymentRows, error: paymentError } = await supabase
            .from('vet_payment_transactions')
            .select('id, subscription_id, provider_reference, amount, currency, status, created_at, confirmed_at')
            .in('subscription_id', subscriptionIds)
            .order('created_at', { ascending: false })
            .limit(50);
          if (paymentError) throw paymentError;
          setPaymentHistory((paymentRows ?? []) as PaymentTransaction[]);
        } else {
          setPaymentHistory([]);
        }
      } else {
        setSubscriptions([]);
        setPaymentHistory([]);
      }
      if (adminIds.length) setClinicId((current) => current || adminIds[0]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load veterinary billing');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('vet_subscription') !== 'success') return;
    const reference = params.get('reference');
    let cancelled = false;
    void (async () => {
      if (!reference) {
        setCallbackNotice('Returned from Paystack, but no payment reference was provided. Refresh status or contact support before trying another payment.');
        await load();
        return;
      }
      setCallbackNotice('Verifying your payment securely with Paystack…');
      try {
        const { data, error } = await supabase.functions.invoke('vet-payment-verify', { body: { reference } });
        if (error) throw error;
        if (cancelled) return;
        if (data?.status === 'COMPLETED') {
          setCallbackNotice('Payment confirmed. Your veterinary subscription has been updated.');
          toast.success('Veterinary subscription payment confirmed.');
        } else if (data?.status === 'FAILED') {
          setCallbackNotice('Paystack reports that this payment did not complete. You can retry once the status is refreshed.');
          toast.error('Payment was not completed.');
        } else {
          setCallbackNotice('Paystack is still processing this payment. Your subscription will update after confirmation; please do not pay again yet.');
        }
      } catch (error) {
        if (!cancelled) {
          setCallbackNotice(error instanceof Error ? error.message : 'Could not verify the payment. Please do not pay again while it is being checked.');
        }
      } finally {
        if (!cancelled) {
          const url = new URL(window.location.href);
          url.searchParams.delete('vet_subscription');
          url.searchParams.delete('reference');
          window.history.replaceState({}, '', url.toString());
          await load();
        }
      }
    })();
    return () => { cancelled = true; };
  }, [load]);

  const availableClinics = clinics.filter((clinic) => clinicAdminIds.includes(clinic.id) && clinic.status === 'ACTIVE');
  const currentAccount = accountType === 'INDIVIDUAL'
    ? accounts.find((account) => account.account_type === 'INDIVIDUAL')
    : accounts.find((account) => account.account_type === 'CLINIC' && account.clinic_id === clinicId);
  const visibleSubscription = currentAccount
    ? subscriptions.find((subscription) => subscription.billing_account_id === currentAccount.id)
    : undefined;
  const visiblePayments = visibleSubscription
    ? paymentHistory.filter((payment) => payment.subscription_id === visibleSubscription.id)
    : [];
  const amount = settings
    ? accountType === 'INDIVIDUAL'
      ? Number(billingCycle === 'annual' ? settings.individual_annual_fee : settings.individual_monthly_fee)
      : Number(billingCycle === 'annual' ? settings.clinic_annual_fee : settings.clinic_monthly_fee)
    : 0;
  const canCheckout = accountType === 'INDIVIDUAL' || (clinicId.length > 0 && availableClinics.some((clinic) => clinic.id === clinicId));

  const startCheckout = async () => {
    if (!canCheckout) return;
    if (!paystackEnabled) { toast.error(unavailableMessage); return; }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke('vet-subscription-checkout', {
        body: { accountType, billingCycle, ...(accountType === 'CLINIC' ? { clinicId } : {}) },
      });
      if (error) throw error;
      if (!data?.authorizationUrl) throw new Error(data?.error || 'Payment checkout could not be started');
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start subscription payment');
      setSaving(false);
    }
  };

  if (loading) return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-3 sm:space-y-6 sm:p-6">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />{t('common.back', 'Back to veterinary workspace')}</Link>
        </Button>
        <div className="flex items-center gap-2">
          <CreditCard className="h-6 w-6 text-leaf-700" />
          <h1 className="font-display text-xl font-bold sm:text-2xl">{t('vet.billing.title', 'Veterinary billing')}</h1>
        </div>
        <p className="text-sm text-muted-foreground">Manage your veterinary subscription and payment status.</p>
      </div>

      {callbackNotice && (
        <Card className="border-gold-500/30 bg-gold-50">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-gold-800">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />{callbackNotice}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Subscription overview</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {visibleSubscription ? (
            <div className="flex flex-col items-stretch justify-between gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:p-4">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant={visibleSubscription.status === 'ACTIVE' ? 'default' : 'secondary'}>{visibleSubscription.status}</Badge>
                  <span className="text-sm text-muted-foreground">{visibleSubscription.billing_cycle} billing</span>
                </div>
                <p className="mt-2 font-semibold">{money(Number(visibleSubscription.amount), visibleSubscription.currency)}</p>
                <p className="text-xs text-muted-foreground">Paid through: {dateLabel(visibleSubscription.paid_through_at)}</p>
                {visibleSubscription.grace_period_ends_at && <p className="text-xs text-muted-foreground">Grace period ends: {dateLabel(visibleSubscription.grace_period_ends_at)}</p>}
              </div>
              <Button variant="outline" size="sm" className="min-h-10 w-full sm:w-auto" onClick={() => void load()}><RefreshCw className="mr-2 h-4 w-4" />Refresh status</Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No veterinary subscription has been created for this account yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Subscription reminders</CardTitle></CardHeader>
        <CardContent>
          {subscriptionNotifications.length === 0 ? (
            <p className="text-sm text-muted-foreground">No subscription reminders at this time.</p>
          ) : (
            <div className="space-y-3">
              {subscriptionNotifications.map((notice) => (
                <div key={notice.id} className="flex flex-col items-start justify-between gap-3 border-b pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2"><p className="text-sm font-medium">{notice.subject}</p>{!notice.read_at && <Badge variant="secondary">New</Badge>}</div>
                    <p className="mt-1 text-sm text-muted-foreground">{notice.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{dateLabel(notice.created_at)}</p>
                  </div>
                  {!notice.read_at && <Button size="sm" variant="outline" className="min-h-10 w-full sm:w-auto" onClick={async () => {
                    const { error } = await supabase.from('vet_subscription_notifications')
                      .update({ read_at: new Date().toISOString() }).eq('id', notice.id).eq('user_id', user?.id ?? '');
                    if (error) toast.error('Could not mark reminder as read');
                    else setSubscriptionNotifications((current) => current.map((item) => item.id === notice.id ? { ...item, read_at: new Date().toISOString() } : item));
                  }}>Mark read</Button>}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Subscription payment history</CardTitle></CardHeader>
        <CardContent>
          {visiblePayments.length === 0 ? (
            <p className="text-sm text-muted-foreground">No subscription payment transactions are recorded for this account.</p>
          ) : (
            <><div className="space-y-3 sm:hidden">{visiblePayments.map((payment)=><article key={payment.id} className="rounded-xl border p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-muted-foreground">{dateLabel(payment.created_at)}</p><p className="mt-1 break-all font-mono text-xs">{payment.provider_reference.slice(-12)}</p></div><Badge variant={payment.status==='SUCCEEDED'?'default':'secondary'}>{payment.status}</Badge></div><p className="mt-3 font-semibold tabular-nums">{money(Number(payment.amount),payment.currency)}</p></article>)}</div><div className="hidden overflow-x-auto sm:block"><table className="w-full text-sm"><thead><tr className="border-b text-left text-muted-foreground"><th className="py-2 pr-3 font-medium">Date</th><th className="py-2 pr-3 font-medium">Reference</th><th className="py-2 pr-3 font-medium">Amount</th><th className="py-2 font-medium">Status</th></tr></thead><tbody>{visiblePayments.map((payment)=><tr key={payment.id} className="border-b last:border-0"><td className="py-3 pr-3">{dateLabel(payment.created_at)}</td><td className="py-3 pr-3 font-mono text-xs">{payment.provider_reference.slice(-12)}</td><td className="py-3 pr-3">{money(Number(payment.amount),payment.currency)}</td><td className="py-3"><Badge variant={payment.status==='SUCCEEDED'?'default':'secondary'}>{payment.status}</Badge></td></tr>)}</tbody></table></div></>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Choose a subscription</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="vet-account-type">Billing account</Label>
              <select id="vet-account-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={accountType} onChange={(event) => setAccountType(event.target.value as AccountType)}>
                <option value="INDIVIDUAL">Individual veterinarian</option>
                <option value="CLINIC">Veterinary clinic</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="vet-cycle">Billing cycle</Label>
              <select id="vet-cycle" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={billingCycle} onChange={(event) => setBillingCycle(event.target.value as BillingCycle)}>
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </select>
            </div>
          </div>

          {accountType === 'CLINIC' && (
            <div className="space-y-2">
              <Label htmlFor="vet-clinic">Clinic</Label>
              <select id="vet-clinic" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={clinicId} onChange={(event) => setClinicId(event.target.value)}>
                <option value="">Select an active clinic</option>
                {availableClinics.map((clinic) => <option key={clinic.id} value={clinic.id}>{clinic.display_name}</option>)}
              </select>
              {availableClinics.length === 0 && <p className="text-xs text-muted-foreground">An active clinic where you are an owner or administrator is required.</p>}
            </div>
          )}

          <div className="rounded-lg bg-muted/50 p-4">
            <p className="text-sm text-muted-foreground">Subscription price</p>
            <p className="mt-1 font-display text-2xl font-bold">{settings ? money(amount, settings.currency) : '—'}</p>
            <p className="text-xs text-muted-foreground">{billingCycle === 'annual' ? 'Billed annually' : 'Billed monthly'}. Prices are set by DairiQ platform administration.</p>
          </div>

          {paystackEnabled ? <Button className="min-h-11 w-full sm:w-auto" onClick={startCheckout} disabled={saving || !canCheckout || amount <= 0}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}
            Continue to secure Paystack checkout
          </Button> : <p role="status" className="text-sm text-muted-foreground">{unavailableMessage}</p>}
          {amount <= 0 && <p className="text-xs text-muted-foreground">This subscription price has not been configured. Contact DairiQ support.</p>}
          <p className="text-xs text-muted-foreground">Your subscription activates only after the payment provider confirms the payment. Returning from checkout alone does not activate access.</p>
        </CardContent>
      </Card>
    </div>
  );
}
