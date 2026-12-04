'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CreditCard, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';
import { usePreferences } from '@/lib/preferences-context';
import { fetchMyVetClinics, fetchVetClinicMemberships, type VetClinic } from '@/lib/vet';

type BillingCycle = 'monthly' | 'annual';
type AccountType = 'INDIVIDUAL' | 'CLINIC';
type Subscription = {
  id: string;
  status: string;
  billing_cycle: BillingCycle;
  currency: string;
  amount: number;
  trial_ends_at: string | null;
  current_period_ends_at: string | null;
  paid_through_at: string | null;
  grace_period_ends_at: string | null;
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

function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
}

function dateLabel(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

export default function VetBillingPage() {
  const { user } = useAuth();
  const { t } = usePreferences();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [clinics, setClinics] = useState<VetClinic[]>([]);
  const [clinicAdminIds, setClinicAdminIds] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<BillingAccount[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [accountType, setAccountType] = useState<AccountType>('INDIVIDUAL');
  const [clinicId, setClinicId] = useState('');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [callbackNotice, setCallbackNotice] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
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
      } else {
        setSubscriptions([]);
      }
      if (!clinicId && adminIds.length) setClinicId(adminIds[0]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load veterinary billing');
    } finally {
      setLoading(false);
    }
  }, [user, clinicId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('vet_subscription') === 'success') {
      setCallbackNotice('Payment submitted. Your subscription will become active once Paystack confirms the payment.');
      void load();
    }
  }, [load]);

  const availableClinics = clinics.filter((clinic) => clinicAdminIds.includes(clinic.id) && clinic.status === 'ACTIVE');
  const currentAccount = accountType === 'INDIVIDUAL'
    ? accounts.find((account) => account.account_type === 'INDIVIDUAL')
    : accounts.find((account) => account.account_type === 'CLINIC' && account.clinic_id === clinicId);
  const currentSubscription = currentAccount
    ? subscriptions.find((subscription) => subscription.id && accounts.some((account) => account.id === currentAccount.id) &&
      // subscription rows are loaded by account id; the account id is resolved below
      subscription.id === subscription.id)
    : undefined;
  const visibleSubscription = currentAccount
    ? subscriptions.find((subscription) => (subscription as Subscription & { billing_account_id?: string }).billing_account_id === currentAccount.id)
    : undefined;
  const amount = settings
    ? accountType === 'INDIVIDUAL'
      ? Number(billingCycle === 'annual' ? settings.individual_annual_fee : settings.individual_monthly_fee)
      : Number(billingCycle === 'annual' ? settings.clinic_annual_fee : settings.clinic_monthly_fee)
    : 0;
  const canCheckout = accountType === 'INDIVIDUAL' || (clinicId.length > 0 && availableClinics.some((clinic) => clinic.id === clinicId));

  const startCheckout = async () => {
    if (!canCheckout) return;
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
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href="/app/vet"><ArrowLeft className="mr-2 h-4 w-4" />{t('common.back', 'Back to veterinary workspace')}</Link>
        </Button>
        <div className="flex items-center gap-2">
          <CreditCard className="h-6 w-6 text-leaf-700" />
          <h1 className="font-display text-2xl font-bold">{t('vet.billing.title', 'Veterinary billing')}</h1>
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant={visibleSubscription.status === 'ACTIVE' ? 'default' : 'secondary'}>{visibleSubscription.status}</Badge>
                  <span className="text-sm text-muted-foreground">{visibleSubscription.billing_cycle} billing</span>
                </div>
                <p className="mt-2 font-semibold">{money(Number(visibleSubscription.amount), visibleSubscription.currency)}</p>
                <p className="text-xs text-muted-foreground">Paid through: {dateLabel(visibleSubscription.paid_through_at)}</p>
                {visibleSubscription.grace_period_ends_at && <p className="text-xs text-muted-foreground">Grace period ends: {dateLabel(visibleSubscription.grace_period_ends_at)}</p>}
              </div>
              <Button variant="outline" size="sm" onClick={() => void load()}><RefreshCw className="mr-2 h-4 w-4" />Refresh status</Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No veterinary subscription has been created for this account yet.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Choose a subscription</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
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

          <Button onClick={startCheckout} disabled={saving || !canCheckout || amount <= 0}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}
            Continue to secure Paystack checkout
          </Button>
          {amount <= 0 && <p className="text-xs text-muted-foreground">This subscription price has not been configured. Contact DairiQ support.</p>}
          <p className="text-xs text-muted-foreground">Your subscription activates only after the payment provider confirms the payment. Returning from checkout alone does not activate access.</p>
        </CardContent>
      </Card>
    </div>
  );
}
