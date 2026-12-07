'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Building2, Loader2, Save, Settings2, ShieldAlert, Wallet } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth-context';

type Settings = {
  currency: string;
  individual_monthly_fee: number;
  individual_annual_fee: number;
  clinic_monthly_fee: number;
  clinic_annual_fee: number;
  consultation_commission_percent: number;
  grace_period_days: number;
  payout_fee_up_to_1500: number;
  payout_fee_up_to_20000: number;
  payout_fee_above_20000: number;
  bank_payout_fee_up_to_10000: number;
  bank_payout_fee_up_to_50000: number;
  bank_payout_fee_up_to_999999: number;
  bank_payout_fee_above_999999: number;
};

const initialSettings: Settings = {
  currency: 'KES',
  individual_monthly_fee: 0,
  individual_annual_fee: 0,
  clinic_monthly_fee: 0,
  clinic_annual_fee: 0,
  consultation_commission_percent: 0,
  grace_period_days: 7,
  payout_fee_up_to_1500: 20,
  payout_fee_up_to_20000: 40,
  payout_fee_above_20000: 60,
  bank_payout_fee_up_to_10000: 80,
  bank_payout_fee_up_to_50000: 120,
  bank_payout_fee_up_to_999999: 140,
  bank_payout_fee_above_999999: 350,
};

export default function VetBillingAdminPage() {
  const { user } = useAuth();
  const [authorised, setAuthorised] = useState(false);
  const [checking, setChecking] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<Settings>(initialSettings);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const load = async () => {
      setChecking(true);
      try {
        const { data: isAdmin, error: roleError } = await supabase.rpc('is_platform_super_admin');
        if (roleError) throw roleError;
        if (!active) return;
        if (!isAdmin) {
          setAuthorised(false);
          return;
        }
        const { data, error } = await supabase.from('vet_platform_settings')
          .select('currency, individual_monthly_fee, individual_annual_fee, clinic_monthly_fee, clinic_annual_fee, consultation_commission_percent, grace_period_days, payout_fee_up_to_1500, payout_fee_up_to_20000, payout_fee_above_20000, bank_payout_fee_up_to_10000, bank_payout_fee_up_to_50000, bank_payout_fee_up_to_999999, bank_payout_fee_above_999999')
          .eq('id', 1).single();
        if (error) throw error;
        if (active) {
          setSettings({
            currency: data.currency,
            individual_monthly_fee: Number(data.individual_monthly_fee),
            individual_annual_fee: Number(data.individual_annual_fee),
            clinic_monthly_fee: Number(data.clinic_monthly_fee),
            clinic_annual_fee: Number(data.clinic_annual_fee),
            consultation_commission_percent: Number(data.consultation_commission_percent),
            grace_period_days: Number(data.grace_period_days),
            payout_fee_up_to_1500: Number(data.payout_fee_up_to_1500),
            payout_fee_up_to_20000: Number(data.payout_fee_up_to_20000),
            payout_fee_above_20000: Number(data.payout_fee_above_20000),
            bank_payout_fee_up_to_10000: Number(data.bank_payout_fee_up_to_10000),
            bank_payout_fee_up_to_50000: Number(data.bank_payout_fee_up_to_50000),
            bank_payout_fee_up_to_999999: Number(data.bank_payout_fee_up_to_999999),
            bank_payout_fee_above_999999: Number(data.bank_payout_fee_above_999999),
          });
          setAuthorised(true);
        }
      } catch (error) {
        if (active) toast.error(error instanceof Error ? error.message : 'Could not load veterinary billing settings');
      } finally {
        if (active) setChecking(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [user]);

  const update = (key: keyof Settings, value: string) => {
    setSettings((current) => ({
      ...current,
      [key]: key === 'currency' ? value.toUpperCase().slice(0, 3) : Number(value),
    }));
  };

  const save = async () => {
    if (!/^[A-Z]{3}$/.test(settings.currency) ||
        [settings.individual_monthly_fee, settings.individual_annual_fee, settings.clinic_monthly_fee,
          settings.clinic_annual_fee, settings.consultation_commission_percent, settings.grace_period_days,
          settings.payout_fee_up_to_1500, settings.payout_fee_up_to_20000, settings.payout_fee_above_20000,
          settings.bank_payout_fee_up_to_10000, settings.bank_payout_fee_up_to_50000, settings.bank_payout_fee_up_to_999999, settings.bank_payout_fee_above_999999]
          .some((value) => !Number.isFinite(value) || value < 0) ||
        settings.consultation_commission_percent > 100 || settings.grace_period_days > 60) {
      toast.error('Check the currency, prices, commission and grace-period values');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc('update_vet_platform_settings', {
        p_currency: settings.currency,
        p_individual_monthly_fee: settings.individual_monthly_fee,
        p_individual_annual_fee: settings.individual_annual_fee,
        p_clinic_monthly_fee: settings.clinic_monthly_fee,
        p_clinic_annual_fee: settings.clinic_annual_fee,
        p_consultation_commission_percent: settings.consultation_commission_percent,
        p_grace_period_days: Math.trunc(settings.grace_period_days),
      });
      if (error) throw error;
      const { error: payoutFeeError } = await supabase.rpc('update_vet_payout_fee_settings', {
        p_fee_up_to_1500: settings.payout_fee_up_to_1500,
        p_fee_up_to_20000: settings.payout_fee_up_to_20000,
        p_fee_above_20000: settings.payout_fee_above_20000,
      });
      if (payoutFeeError) throw payoutFeeError;
      const { error: bankFeeError } = await supabase.rpc('update_vet_bank_payout_fee_settings', {
        p_fee_up_to_10000: settings.bank_payout_fee_up_to_10000,
        p_fee_up_to_50000: settings.bank_payout_fee_up_to_50000,
        p_fee_up_to_999999: settings.bank_payout_fee_up_to_999999,
        p_fee_above_999999: settings.bank_payout_fee_above_999999,
      });
      if (bankFeeError) throw bankFeeError;
      toast.success('Veterinary billing and payout fee settings saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save billing settings');
    } finally {
      setSaving(false);
    }
  };

  if (checking) return <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  if (!authorised) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
        <ShieldAlert className="mb-4 h-10 w-10 text-danger-600" />
        <h1 className="font-display text-xl font-semibold">Platform administrator access required</h1>
        <p className="mt-2 text-sm text-muted-foreground">These settings are restricted to DairiQ platform super administrators.</p>
      </div>
    );
  }

  const fields: { key: Exclude<keyof Settings, 'currency'>; label: string; step?: string; max?: number }[] = [
    { key: 'individual_monthly_fee', label: 'Individual vet — monthly fee', step: '0.01' },
    { key: 'individual_annual_fee', label: 'Individual vet — annual fee', step: '0.01' },
    { key: 'clinic_monthly_fee', label: 'Clinic — monthly fee', step: '0.01' },
    { key: 'clinic_annual_fee', label: 'Clinic — annual fee', step: '0.01' },
    { key: 'consultation_commission_percent', label: 'DairiQ consultation commission (%)', step: '0.01', max: 100 },
    { key: 'grace_period_days', label: 'Subscription grace period (days)', step: '1', max: 60 },
    { key: 'payout_fee_up_to_1500', label: 'Paystack M-Pesa withdrawal fee · up to KES 1,500', step: '1' },
    { key: 'payout_fee_up_to_20000', label: 'Paystack M-Pesa withdrawal fee · KES 1,501–20,000', step: '1' },
    { key: 'payout_fee_above_20000', label: 'Paystack M-Pesa withdrawal fee · above KES 20,000', step: '1' },
    { key: 'bank_payout_fee_up_to_10000', label: 'Bank transfer fee · up to KES 10,000', step: '1' },
    { key: 'bank_payout_fee_up_to_50000', label: 'Bank transfer fee · KES 10,001–50,000', step: '1' },
    { key: 'bank_payout_fee_up_to_999999', label: 'Bank transfer fee · KES 50,001–999,999', step: '1' },
    { key: 'bank_payout_fee_above_999999', label: 'Bank transfer fee · KES 1,000,000 and above', step: '1' },
  ];

  return (
    <div className="mx-auto max-w-[90rem] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2"><Link href="/app/platform/vet-admin"><ArrowLeft className="mr-2 h-4 w-4" />Back to Vet Admin</Link></Button>
        <div className="flex items-center gap-2">
          <Settings2 className="h-6 w-6 text-leaf-700" />
          <h1 className="font-display text-2xl font-bold">Veterinary platform billing</h1>
        </div>
        <p className="text-sm text-muted-foreground">Configure veterinarian and clinic subscription pricing, consultation commission, M-Pesa and bank payout processing fees, and grace period.</p>
        <div className="pt-2">
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><Link href="/app/vet/admin/clinics"><Building2 className="mr-2 h-4 w-4" />Clinic approvals</Link></Button>
            <Button asChild variant="outline"><Link href="/app/vet/admin/payout-requests"><Wallet className="mr-2 h-4 w-4" />Payout requests</Link></Button><Button asChild variant="outline"><Link href="/app/vet/admin/payouts"><Wallet className="mr-2 h-4 w-4" />Legacy payout reconciliation</Link></Button>
          </div>
        </div>
      </div>
      <Card className="rounded-2xl border-border/80 shadow-[0_1px_3px_rgba(15,61,46,0.035)]">
        <CardHeader><CardTitle>Commercial settings</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs space-y-2">
            <Label htmlFor="vet-currency">Billing currency (ISO 4217)</Label>
            <Input id="vet-currency" value={settings.currency} onChange={(event) => update('currency', event.target.value)} maxLength={3} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((field) => (
              <div key={field.key} className="space-y-2">
                <Label htmlFor={field.key}>{field.label}</Label>
                <Input
                  id={field.key}
                  type="number"
                  min="0"
                  max={field.max}
                  step={field.step}
                  value={settings[field.key]}
                  onChange={(event) => update(field.key, event.target.value)}
                />
              </div>
            ))}
          </div>
          <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
            Paystack Kenya transfer fees are prefilled separately: M-Pesa KES 20 / 40 / 60 and bank KES 80 / 120 / 140 / 350 by withdrawal band. Confirm your merchant-specific rates with Paystack; each payout request saves its fee snapshot.
          </div>
          <div className="flex justify-end">
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Save billing settings
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Changes affect new subscription checkouts, future consultation invoices and new payout requests. Existing invoices and submitted payout requests retain their original fee snapshots.</p>
        </CardContent>
      </Card>
    </div>
  );
}
