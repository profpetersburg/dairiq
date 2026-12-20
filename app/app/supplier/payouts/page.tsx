'use client';

import { useCallback, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowDownToLine, CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { SupplierMpesaWithdrawals } from '@/components/marketplace/paystack-mpesa-withdrawals';
import { SupplierPaystackSetup } from '@/components/marketplace/paystack-split-setup';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { useOrderData, useSection } from '@/components/supplier/use-supplier-data';
import { validPayoutAmount } from '@/components/supplier/portal-workflow';
import { PortalError, PortalLoading } from '@/components/supplier/portal-state';
import {
  fetchSupplierSettlements, fetchSupplierPayouts, fetchPayoutAccounts,
  fetchSupplierAvailableBalance, requestSupplierPayout,
  formatMoney, formatDate,
} from '@/lib/marketplace';

type ProviderSplitSale = {
  order_number: string; gross_minor: number; supplier_minor: number; commission_minor: number;
  processing_fee_minor: number | null; fee_bearer: string; payment_state: string; settlement_state: string;
  created_at: string;
};
async function fetchProviderSplitSales(): Promise<ProviderSplitSale[]> {
  const { data, error } = await supabase.rpc('my_marketplace_paystack_split_sales');
  if (error) throw error;
  return (data ?? []) as ProviderSplitSale[];
}

const panel = 'space-y-4 rounded-[20px] border border-border bg-card p-4 shadow-sm sm:p-5';
const tones: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  PAID: 'success', AVAILABLE: 'info', PROCESSING: 'info', APPROVED: 'info',
  PENDING: 'warning', HELD: 'warning', FAILED: 'danger', REJECTED: 'danger', REVERSED: 'neutral',
};

export default function SupplierPayoutsPage() {
  const { t } = usePreferences();
  const { supplier, reportError } = useSupplier();
  const { online } = useOrderData();
  const supplierId = supplier?.id ?? '';
  const settlements = useSection(useCallback(() => fetchSupplierSettlements(supplierId), [supplierId]), reportError);
  const payouts = useSection(useCallback(() => fetchSupplierPayouts(supplierId), [supplierId]), reportError);
  const accounts = useSection(useCallback(() => fetchPayoutAccounts(supplierId), [supplierId]), reportError);
  const balance = useSection(fetchSupplierAvailableBalance, reportError);
  const providerSales = useSection(fetchProviderSplitSales, reportError);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const account = accounts.data?.find(value => value.is_default) ?? accounts.data?.[0] ?? null;
  const available = balance.data?.available ?? 0;
  const currency = balance.data?.currency ?? 'KES';
  const canRequest = online && !balance.failed && !accounts.failed && balance.data != null && available > 0 && account?.status === 'VERIFIED';
  const accountDetail = account?.method === 'BANK'
    ? [account.bank_name, account.bank_branch, account.account_number_masked].filter(Boolean).join(' · ')
    : [account?.mobile_provider, account?.mobile_number_masked].filter(Boolean).join(' · ');

  const submit = async () => {
    if (lock.current || !canRequest || !account) return;
    setError('');
    const value = Number(amount);
    if (!validPayoutAmount(value, available)) {
      setError(t('mp.pay.payoutInvalidAmount'));
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      // Financial writes are not automatically retried: the server is authoritative.
      await requestSupplierPayout(value, account.id);
      toast.success(t('mp.pay.payoutRequestSent'));
      setOpen(false);
      await Promise.all([balance.reload(), payouts.reload(), settlements.reload()]);
    } catch (reason) {
      reportError(reason);
      setError(t('mp.pay.payoutRequestFailed'));
      await Promise.all([balance.reload(), payouts.reload()]);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  if (!supplier) return null;
  const money = (value: number | undefined) => value == null ? '—' : formatMoney(value, currency);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold">{t('mp.pay.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('mp.pay.subtitle')}</p>
      </header>
      {balance.failed && <PortalError retry={balance.reload} stale={balance.data != null} />}
      <section className="space-y-4 rounded-[20px] bg-primary p-5 text-primary-foreground shadow-sm">
        <p className="text-sm font-medium opacity-90">{t('mp.pay.availableBalance')}</p>
        <p className="font-display text-3xl font-bold tabular-nums sm:text-4xl">{balance.data ? money(available) : '—'}</p>
        <p className="text-sm opacity-90">{t('mp.pay.availableHint')}</p>
        <Button className="min-h-14 w-full rounded-full" disabled={!canRequest || busy} onClick={() => { setAmount(''); setError(''); setOpen(true); }}><ArrowDownToLine className="mr-2 h-5 w-5" aria-hidden />{t('mp.pay.requestPayout')}</Button>
        {balance.data && available <= 0 && <p className="text-sm opacity-90">{t('mp.pay.payoutNoBalance')}</p>}
      </section>
      {balance.data === undefined && !balance.failed && <PortalLoading />}
      <section className={panel}>
        <dl className="grid grid-cols-2 gap-4">
          {([
            ['mp.pay.pendingBalance', balance.data?.pending],
            ['mp.pay.disputedBalance', balance.data?.disputed],
            ['mp.pay.settledTotal', balance.data?.settled_total],
            ['mp.pay.paidTotal', balance.data?.paid_total],
          ] as const).map(([key, value]) => <div key={key} className="rounded-2xl bg-muted/50 p-3"><dt className="text-xs text-muted-foreground">{t(key)}</dt><dd className="mt-1 font-display text-lg font-bold tabular-nums">{money(value)}</dd></div>)}
        </dl>
        {(balance.data?.disputed ?? 0) > 0 && <p role="status" className="rounded-xl border border-warning/30 p-3 text-sm">{t('mp.pay.disputedNote')}</p>}
      </section>
      <SupplierMpesaWithdrawals businessName={supplier.legal_name} online={online} />
      <SupplierPaystackSetup businessName={supplier.legal_name} payoutAccount={accounts.data?.find(value => value.method === 'BANK' && value.status === 'VERIFIED') ?? accounts.data?.find(value => value.method === 'BANK') ?? account} online={online} />
      {providerSales.data && providerSales.data.length > 0 && <section className={panel}>
        <h2 className="font-display text-lg font-bold">Paystack direct settlement — test pilot</h2>
        <p className="text-sm text-muted-foreground">These allocations are excluded from your DairiQ withdrawable balance. A verified payment does not mean that Paystack has settled it into your bank account.</p>
        {providerSales.data.map(sale => <article key={sale.order_number} className="space-y-2 rounded-2xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{sale.order_number}</p><Badge variant={sale.payment_state === 'VERIFIED' ? 'info' : 'warning'}>{sale.payment_state === 'VERIFIED' ? 'Payment verified' : sale.payment_state}</Badge></div>
          <dl className="grid grid-cols-2 gap-3">
            <div><dt className="text-xs text-muted-foreground">Checkout total</dt><dd className="font-semibold">{formatMoney(Number(sale.gross_minor) / 100, 'KES')}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Supplier allocation</dt><dd className="font-semibold">{formatMoney(Number(sale.supplier_minor) / 100, 'KES')}</dd></div>
            <div><dt className="text-xs text-muted-foreground">DairiQ commission</dt><dd>{formatMoney(Number(sale.commission_minor) / 100, 'KES')}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Processing fee (DairiQ bears)</dt><dd>{sale.processing_fee_minor == null ? 'Not verified' : formatMoney(Number(sale.processing_fee_minor) / 100, 'KES')}</dd></div>
          </dl>
          <p className="text-sm text-muted-foreground">Settlement: {sale.settlement_state === 'UNVERIFIED' ? 'Not verified by Paystack' : sale.settlement_state}</p>
        </article>)}
      </section>}
      <section className={panel}>
        <h2 className="font-display text-lg font-bold">{t('mp.pay.accountTitle')}</h2>
        {accounts.failed && <PortalError retry={accounts.reload} stale={accounts.data !== undefined} />}
        {accounts.data === undefined && !accounts.failed && <PortalLoading />}
        {account && <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-muted/50 p-3">
          <div><p className="font-semibold">{account.account_holder_name}</p><p className="text-sm text-muted-foreground">{accountDetail}</p></div>
          <Badge variant={account.status === 'VERIFIED' ? 'success' : account.status === 'REJECTED' ? 'danger' : 'warning'}>{t(`mp.onb.payoutStatus.${account.status}`)}</Badge>
        </div>}
        {account && account.status !== 'VERIFIED' && <p className="text-sm text-muted-foreground">{t('mp.pay.accountPending')}</p>}
        {!account && accounts.data !== undefined && !accounts.failed && <p className="text-sm text-muted-foreground">{t('mp.pay.accountMissing')}</p>}
        {accounts.data !== undefined && <Button asChild variant="outline" className="min-h-11 rounded-full"><Link href="/app/supplier/onboarding"><CreditCard className="mr-2 h-4 w-4" aria-hidden />{account ? t('mp.pay.updateAccount') : t('mp.onb.savePayout')}</Link></Button>}
        <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />{t('mp.pay.manualNote')}</p>
      </section>
      <section className={panel}>
        <h2 className="font-display text-lg font-bold">{t('mp.pay.payoutHistory')}</h2>
        {payouts.failed && <PortalError retry={payouts.reload} stale={payouts.data !== undefined} />}
        {payouts.data === undefined && !payouts.failed && <PortalLoading />}
        {payouts.data?.length === 0 && !payouts.failed && <p className="py-4 text-sm text-muted-foreground">{t('mp.pay.empty')}</p>}
        <div className="divide-y divide-border">
          {payouts.data?.map(payout => <div key={payout.id} className="flex min-h-14 flex-wrap justify-between gap-3 py-3">
            <div><p className="font-semibold tabular-nums">{formatMoney(payout.amount, payout.currency)}</p><p className="text-xs text-muted-foreground">{t(`mp.sui.method.${payout.method}`, undefined, payout.method)} · {formatDate(payout.paid_at ?? payout.created_at)}{payout.provider_ref && ` · ${payout.provider_ref}`}</p>{payout.failure_reason && <p className="text-sm text-destructive">{payout.failure_reason}</p>}</div>
            <Badge variant={tones[payout.status] ?? 'neutral'}>{t(`mp.pay.payoutStatus.${payout.status}`)}</Badge>
          </div>)}
        </div>
      </section>
      <section className={panel}>
        <h2 className="font-display text-lg font-bold">{t('mp.sui.settlements')}</h2>
        {settlements.failed && <PortalError retry={settlements.reload} stale={settlements.data !== undefined} />}
        {settlements.data === undefined && !settlements.failed && <PortalLoading />}
        {settlements.data?.length === 0 && !settlements.failed && <p className="text-sm text-muted-foreground">{t('mp.pay.emptyHint')}</p>}
        {settlements.data?.map(settlement => <article key={settlement.id} className="space-y-3 rounded-2xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{formatDate(settlement.period_start)} — {formatDate(settlement.period_end)}</p><Badge variant={tones[settlement.status] ?? 'neutral'}>{t(`mp.pay.settlementStatus.${settlement.status}`)}</Badge></div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([
              ['mp.pay.grossSales', settlement.gross_sales], ['mp.pay.commission', settlement.commission_total],
              ['mp.pay.refunds', settlement.refund_total], ['mp.pay.netPayable', settlement.net_payable],
            ] as const).map(([key, value]) => <div key={key}><dt className="text-xs text-muted-foreground">{t(key)}</dt><dd className="font-semibold tabular-nums">{formatMoney(value, settlement.currency)}</dd></div>)}
          </dl>
          {settlement.hold_reason && <p className="text-sm text-muted-foreground">{t('mp.pay.holdNote', { reason: settlement.hold_reason })}</p>}
        </article>)}
      </section>
      <Sheet open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
        <SheetContent side="bottom" className="mx-auto max-h-[95dvh] max-w-lg space-y-4 overflow-y-auto rounded-t-[20px] pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <SheetHeader><SheetTitle>{t('mp.pay.payoutRequestTitle')}</SheetTitle><SheetDescription>{t('mp.pay.payoutRequestBody')}</SheetDescription></SheetHeader>
          {account && <div className="rounded-xl bg-muted/50 p-3"><p className="text-sm font-semibold">{account.account_holder_name}</p><p className="text-sm text-muted-foreground">{accountDetail}</p></div>}
          <Label htmlFor="payout-amount">{t('mp.pay.payoutAmount')}</Label>
          <Input id="payout-amount" type="number" inputMode="decimal" min="0.01" step="0.01" max={available} value={amount} className="min-h-11" onChange={event => setAmount(event.target.value)} />
          <p className="text-sm text-muted-foreground">{t('mp.pay.payoutMaxHint', { amount: money(available) })}</p>
          <Button variant="outline" className="min-h-11 rounded-full" disabled={busy || !canRequest} onClick={() => setAmount(String(available))}>{t('mp.sui.maxAmount')}</Button>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="min-h-14 w-full rounded-full" disabled={busy || !canRequest} onClick={() => void submit()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t('mp.pay.payoutSubmit')}</Button>
        </SheetContent>
      </Sheet>
    </div>
  );
}
