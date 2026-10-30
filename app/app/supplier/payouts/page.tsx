'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, AlertTriangle, Wallet, CreditCard, Info, ShieldCheck, Clock,
  ArrowDownToLine,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierSettlements, fetchSupplierPayouts, fetchPayoutAccounts,
  fetchSupplierAvailableBalance, requestSupplierPayout,
  formatMoney, formatDate,
  type Settlement, type PayoutRecord, type PayoutAccount,
  type SupplierAvailableBalance,
} from '@/lib/marketplace';

const SETTLEMENT_TONE: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  PAID: 'success',
  AVAILABLE: 'info',
  PROCESSING: 'info',
  PENDING: 'warning',
  HELD: 'warning',
  FAILED: 'danger',
  REVERSED: 'neutral',
};

const PAYOUT_TONE: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  PAID: 'success',
  PENDING: 'warning',
  PROCESSING: 'info',
  FAILED: 'danger',
  REVERSED: 'neutral',
};

export default function SupplierPayoutsPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [balance, setBalance] = useState<SupplierAvailableBalance | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [payoutOpen, setPayoutOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutError, setPayoutError] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);

  const load = async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    try {
      const [s, p, a, b] = await Promise.all([
        fetchSupplierSettlements(supplier.id),
        fetchSupplierPayouts(supplier.id),
        fetchPayoutAccounts(supplier.id),
        fetchSupplierAvailableBalance(),
      ]);
      setSettlements(s);
      setPayouts(p);
      setAccounts(a);
      setBalance(b);
    } catch {
      setFailed(true);
      setSettlements([]);
      setPayouts([]);
      setAccounts([]);
      setBalance(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
  }, [supplier]);

  const account = accounts.find((a) => a.is_default) ?? accounts[0] ?? null;
  const availableAmount = balance?.available ?? 0;
  const currency = balance?.currency ?? 'KES';
  const canRequestPayout = availableAmount > 0 && account?.status === 'VERIFIED';

  const openPayoutDialog = () => {
    setPayoutAmount('');
    setPayoutError('');
    setPayoutOpen(true);
  };

  const submitPayout = async () => {
    setPayoutError('');
    const amount = Number(payoutAmount);
    if (!amount || amount <= 0 || amount > availableAmount) {
      setPayoutError(t('mp.pay.payoutInvalidAmount'));
      return;
    }
    setPayoutBusy(true);
    try {
      await requestSupplierPayout(amount, account?.id ?? null);
      toast.success(t('mp.pay.payoutRequestSent'));
      setPayoutOpen(false);
      await load();
    } catch {
      setPayoutError(t('mp.pay.payoutRequestFailed'));
    }
    setPayoutBusy(false);
  };

  if (supplierLoading || loading) {
    return (
      <div className="flex items-center justify-center py-20" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  if (!supplier) {
    return (
      <EmptyState
        icon={Wallet}
        title={t('mp.pay.title')}
        description={t('mp.sup.getStartedBody')}
        bordered={false}
        className="mx-auto max-w-2xl py-12"
      />
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={t('mp.pay.title')} description={t('mp.pay.subtitle')} />

      {failed && (
        <Card className="border-danger-500/25 bg-danger-50" role="alert">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-danger-600" aria-hidden />
            <p className="flex-1 text-sm text-danger-700">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {/* Available balance + payout request */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('mp.pay.availableBalance')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-success/20 bg-success/5 p-4">
              <p className="text-xs text-muted-foreground">{t('mp.pay.availableBalance')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-success">
                {formatMoney(availableAmount, currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{t('mp.pay.availableHint')}</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-4">
              <p className="text-xs text-muted-foreground">{t('mp.pay.pendingBalance')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-muted-foreground">
                {formatMoney(balance?.pending ?? 0, currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{t('mp.pay.pendingHint')}</p>
            </div>
            <div className="rounded-lg border border-gold-500/30 bg-gold-50 p-4">
              <p className="text-xs text-gold-700">{t('mp.pay.disputedBalance')}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-gold-700">
                {formatMoney(balance?.disputed ?? 0, currency)}
              </p>
              <p className="mt-1 text-xs text-gold-700">{t('mp.pay.disputedHint')}</p>
            </div>
          </div>

          {(balance?.disputed ?? 0) > 0 && (
            <div className="flex items-start gap-2 rounded-tile border border-gold-500/30 bg-gold-50 px-3 py-2.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-700" aria-hidden />
              <p className="text-xs text-gold-900">{t('mp.pay.disputedNote')}</p>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-tile border border-border bg-muted/40 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">{t('mp.pay.settledTotal')}</p>
              <p className="text-sm font-semibold tabular-nums">
                {formatMoney(balance?.settled_total ?? 0, currency)}
              </p>
            </div>
            <div className="flex items-center justify-between rounded-tile border border-border bg-muted/40 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">{t('mp.pay.paidTotal')}</p>
              <p className="text-sm font-semibold tabular-nums">
                {formatMoney(balance?.paid_total ?? 0, currency)}
              </p>
            </div>
          </div>

          {availableAmount <= 0 && (
            <p className="text-sm text-muted-foreground">{t('mp.pay.payoutNoBalance')}</p>
          )}
          {account && account.status !== 'VERIFIED' && availableAmount > 0 && (
            <p className="text-sm text-muted-foreground">{t('mp.pay.payoutNoAccount')}</p>
          )}

          <Button onClick={openPayoutDialog} disabled={!canRequestPayout}>
            <ArrowDownToLine className="mr-1.5 h-4 w-4" />
            {t('mp.pay.requestPayout')}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('mp.pay.accountTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {account ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">{account.account_holder_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {account.method === 'BANK'
                      ? `${account.bank_name ?? ''}${account.bank_branch ? ` · ${account.bank_branch}` : ''} · ${account.account_number_masked ?? ''}`
                      : `${account.mobile_provider ?? ''} · ${account.mobile_number_masked ?? ''}`}
                  </p>
                </div>
                <Badge
                  variant={
                    account.status === 'VERIFIED'
                      ? 'success'
                      : account.status === 'REJECTED'
                        ? 'danger'
                        : 'warning'
                  }
                  className="text-xs"
                >
                  {t(`mp.onb.payoutStatus.${account.status}`)}
                </Badge>
              </div>

              {account.status !== 'VERIFIED' && (
                <div className="flex items-start gap-2 rounded-tile border border-gold-500/30 bg-gold-50 px-3 py-2.5">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold-700" aria-hidden />
                  <p className="text-xs text-gold-700">{t('mp.pay.accountPending')}</p>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t('mp.pay.accountMissing')}</p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/app/supplier/onboarding">
                <CreditCard className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {account ? t('mp.pay.updateAccount') : t('mp.onb.savePayout')}
              </Link>
            </Button>
          </div>

          <div className="flex items-start gap-2 rounded-tile border border-border bg-muted/40 px-3 py-2.5">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <p className="text-xs text-muted-foreground">{t('mp.pay.manualNote')}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('mp.pay.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          {settlements.length === 0 ? (
            <EmptyState icon={Wallet} title={t('mp.pay.empty')} description={t('mp.pay.emptyHint')} bordered={false} className="py-10" />
          ) : (
            <div className="space-y-3">
              {settlements.map((s) => (
                <div key={s.id} className="rounded-tile border border-border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">
                        {formatDate(s.period_start)} — {formatDate(s.period_end)}
                      </p>
                      <p className="text-xs text-muted-foreground">{s.currency}</p>
                    </div>
                    <Badge
                      variant={SETTLEMENT_TONE[s.status] ?? 'neutral'}
                      className="text-xs"
                    >
                      {t(`mp.pay.settlementStatus.${s.status}`)}
                    </Badge>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                    <div>
                      <p className="text-xs text-muted-foreground">{t('mp.pay.grossSales')}</p>
                      <p className="tabular-nums">{formatMoney(s.gross_sales, s.currency)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">{t('mp.pay.commission')}</p>
                      <p className="tabular-nums">−{formatMoney(s.commission_total, s.currency)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">{t('mp.pay.refunds')}</p>
                      <p className="tabular-nums">−{formatMoney(s.refund_total, s.currency)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">{t('mp.pay.netPayable')}</p>
                      <p className="font-display font-bold tabular-nums" data-numeric>
                        {formatMoney(s.net_payable, s.currency)}
                      </p>
                    </div>
                  </div>

                  {s.hold_reason && (
                    <p className="mt-2.5 flex items-start gap-1.5 rounded-md border border-gold-500/30 bg-gold-50 px-2.5 py-1.5 text-xs text-gold-700">
                      <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                      {t('mp.pay.holdNote', { reason: s.hold_reason })}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('mp.pay.payoutHistory')}</CardTitle>
        </CardHeader>
        <CardContent>
          {payouts.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('mp.pay.empty')}</p>
          ) : (
            <div className="space-y-2">
              {payouts.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-tile border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium tabular-nums">
                      {formatMoney(p.amount, p.currency)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {p.method} · {formatDate(p.paid_at ?? p.created_at)}
                      {p.provider_ref ? ` · ${p.provider_ref}` : ''}
                    </p>
                    {p.failure_reason && (
                      <p className="mt-1 text-xs text-danger-600">{p.failure_reason}</p>
                    )}
                  </div>
                  <Badge
                    variant={PAYOUT_TONE[p.status] ?? 'neutral'}
                    className="text-xs"
                  >
                    {t(`mp.pay.payoutStatus.${p.status}`)}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Payout request dialog */}
      <Dialog open={payoutOpen} onOpenChange={setPayoutOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('mp.pay.payoutRequestTitle')}</DialogTitle>
            <DialogDescription>{t('mp.pay.payoutRequestBody')}</DialogDescription>
          </DialogHeader>

          {payoutError && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-sm text-destructive">
              {payoutError}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="payout-amount">{t('mp.pay.payoutAmount')}</Label>
            <Input
              id="payout-amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              max={availableAmount}
              placeholder={t('mp.pay.payoutAmountPlaceholder')}
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t('mp.pay.payoutMaxHint', { amount: formatMoney(availableAmount, currency) })}
            </p>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setPayoutOpen(false)}>
              {t('mp.pay.payoutCancel')}
            </Button>
            <Button disabled={payoutBusy} onClick={submitPayout}>
              {payoutBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {t('mp.pay.payoutSubmit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
