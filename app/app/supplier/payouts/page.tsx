'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, AlertTriangle, Wallet, CreditCard, Info, ShieldCheck, Clock,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierSettlements, fetchSupplierPayouts, fetchPayoutAccounts,
  formatMoney, formatDate,
  type Settlement, type PayoutRecord, type PayoutAccount,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

const SETTLEMENT_TONE: Record<string, string> = {
  PAID: 'border-success/20 text-success',
  AVAILABLE: 'border-primary/20 text-primary',
  PROCESSING: 'border-primary/20 text-primary',
  PENDING: 'border-warning/20 text-warning',
  HELD: 'border-warning/20 text-warning',
  FAILED: 'border-destructive/20 text-destructive',
  REVERSED: 'border-border text-muted-foreground',
};

const PAYOUT_TONE: Record<string, string> = {
  PAID: 'border-success/20 text-success',
  PENDING: 'border-warning/20 text-warning',
  PROCESSING: 'border-primary/20 text-primary',
  FAILED: 'border-destructive/20 text-destructive',
  REVERSED: 'border-border text-muted-foreground',
};

export default function SupplierPayoutsPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [accounts, setAccounts] = useState<PayoutAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    try {
      const [s, p, a] = await Promise.all([
        fetchSupplierSettlements(supplier.id),
        fetchSupplierPayouts(supplier.id),
        fetchPayoutAccounts(supplier.id),
      ]);
      setSettlements(s);
      setPayouts(p);
      setAccounts(a);
    } catch {
      setFailed(true);
      setSettlements([]);
      setPayouts([]);
      setAccounts([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
  }, [supplier]);

  if (supplierLoading || loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!supplier) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          {t('mp.sup.getStartedBody')}
        </CardContent>
      </Card>
    );
  }

  const account = accounts.find((a) => a.is_default) ?? accounts[0] ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Wallet className="h-6 w-6 text-primary" />
          {t('mp.pay.title')}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.pay.subtitle')}</p>
      </div>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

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
                  variant="outline"
                  className={cn(
                    'text-xs',
                    account.status === 'VERIFIED'
                      ? 'border-success/20 text-success'
                      : account.status === 'REJECTED'
                        ? 'border-destructive/20 text-destructive'
                        : 'border-warning/20 text-warning'
                  )}
                >
                  {t(`mp.onb.payoutStatus.${account.status}`)}
                </Badge>
              </div>

              {account.status !== 'VERIFIED' && (
                <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2.5">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                  <p className="text-xs text-warning">{t('mp.pay.accountPending')}</p>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t('mp.pay.accountMissing')}</p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/app/supplier/onboarding">
                <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                {account ? t('mp.pay.updateAccount') : t('mp.onb.savePayout')}
              </Link>
            </Button>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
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
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Wallet className="h-9 w-9 text-muted-foreground" />
              <p className="font-medium">{t('mp.pay.empty')}</p>
              <p className="max-w-sm text-sm text-muted-foreground">{t('mp.pay.emptyHint')}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {settlements.map((s) => (
                <div key={s.id} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">
                        {formatDate(s.period_start)} — {formatDate(s.period_end)}
                      </p>
                      <p className="text-xs text-muted-foreground">{s.currency}</p>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn('text-xs', SETTLEMENT_TONE[s.status] ?? '')}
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
                      <p className="font-display font-bold tabular-nums">
                        {formatMoney(s.net_payable, s.currency)}
                      </p>
                    </div>
                  </div>

                  {s.hold_reason && (
                    <p className="mt-2.5 flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning/5 px-2.5 py-1.5 text-xs text-warning">
                      <Info className="mt-0.5 h-3 w-3 shrink-0" />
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
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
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
                      <p className="mt-1 text-xs text-destructive">{p.failure_reason}</p>
                    )}
                  </div>
                  <Badge
                    variant="outline"
                    className={cn('text-xs', PAYOUT_TONE[p.status] ?? '')}
                  >
                    {t(`mp.pay.payoutStatus.${p.status}`)}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
