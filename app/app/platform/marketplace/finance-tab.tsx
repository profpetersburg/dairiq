'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2, AlertTriangle, RotateCcw, Wallet, Download, TrendingDown,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchOrdersAwaitingRefund, fetchReconciliation, issueRefund,
  formatMoney, formatDate, orderStatusTone,
  type MarketplaceOrder, type ReconciliationRow,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

type Period = '30' | '90' | '365';

const PERIOD_DAYS: Record<Period, number> = { '30': 30, '90': 90, '365': 365 };

function periodStart(period: Period): string {
  const d = new Date();
  d.setDate(d.getDate() - PERIOD_DAYS[period]);
  return d.toISOString();
}

/**
 * Refund queue and supplier balance reconciliation. Separate from the commission and
 * supplier tabs because it answers a different question: what money moved, and what is
 * still owed. The server decides every amount; this screen only presents and confirms.
 */
export default function MarketplaceFinanceTab() {
  const { t } = usePreferences();

  const [period, setPeriod] = useState<Period>('90');
  const [rows, setRows] = useState<ReconciliationRow[]>([]);
  const [queue, setQueue] = useState<MarketplaceOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const [refunding, setRefunding] = useState<MarketplaceOrder | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const [balances, pending] = await Promise.all([
        fetchReconciliation(periodStart(period), new Date().toISOString()),
        fetchOrdersAwaitingRefund(),
      ]);
      setRows(balances);
      setQueue(pending);
    } catch {
      setFailed(true);
      setRows([]);
      setQueue([]);
    }
    setLoading(false);
  }, [period]);

  useEffect(() => {
    load();
  }, [load]);

  const totalsByCurrency = useMemo(() => {
    const map = new Map<string, {
      collected: number; commission: number; refunded: number;
      owed: number; settled: number; paidOut: number; outstanding: number;
    }>();
    for (const r of rows) {
      const cur = r.currency ?? 'KES';
      let acc = map.get(cur);
      if (!acc) {
        acc = { collected: 0, commission: 0, refunded: 0, owed: 0, settled: 0, paidOut: 0, outstanding: 0 };
        map.set(cur, acc);
      }
      acc.collected += Number(r.collected);
      acc.commission += Number(r.commission_earned);
      acc.refunded += Number(r.refunded);
      acc.owed += Number(r.net_payable);
      acc.settled += Number(r.settled);
      acc.paidOut += Number(r.paid_out);
      acc.outstanding += Number(r.outstanding);
    }
    return map;
  }, [rows]);

  const currencies = useMemo(() => Array.from(totalsByCurrency.keys()), [totalsByCurrency]);

  const openRefund = (order: MarketplaceOrder) => {
    setRefunding(order);
    setAmount('');
    setReason('');
  };

  const confirmRefund = async () => {
    if (!refunding) return;
    if (!reason.trim()) {
      toast.error(t('mp.fin.refundReasonRequired'));
      return;
    }
    const parsed = amount.trim() ? Number(amount) : null;
    if (parsed != null && (!Number.isFinite(parsed) || parsed <= 0)) {
      toast.error(t('mp.fin.refundFailed'));
      return;
    }
    setBusy(true);
    try {
      await issueRefund(refunding.id, parsed, reason);
      toast.success(t('mp.fin.refundDone'));
      setRefunding(null);
      await load();
    } catch {
      // The server's reason (already refunded, amount too large, nothing to refund) is
      // deliberately not surfaced; the operator gets one clear message.
      toast.error(t('mp.fin.refundFailed'));
    }
    setBusy(false);
  };

  const exportCsv = () => {
    const header = [
      t('mp.fin.colSupplier'), t('mp.fin.colOrders'), 'Currency',
      t('mp.fin.colCollected'), t('mp.fin.colCommission'), t('mp.fin.colRefunded'),
      t('mp.fin.colNetPayable'), t('mp.fin.colSettled'), t('mp.fin.colPaidOut'),
      t('mp.fin.colOutstanding'),
    ];
    const lines = rows.map((r) => [
      r.supplier_name, r.orders_count, r.currency ?? 'KES', r.collected,
      r.commission_earned, r.refunded, r.net_payable, r.settled, r.paid_out, r.outstanding,
    ]);
    const escape = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [header, ...lines].map((r) => r.map(escape).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `marketplace-reconciliation-${period}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t('mp.fin.exported'));
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">{t('mp.fin.title')}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.fin.subtitle')}</p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
              <SelectTrigger className="w-44" aria-label={t('mp.fin.period')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="30">{t('mp.fin.period30')}</SelectItem>
                <SelectItem value="90">{t('mp.fin.period90')}</SelectItem>
                <SelectItem value="365">{t('mp.fin.periodYear')}</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" disabled={rows.length === 0} onClick={exportCsv}>
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t('mp.fin.exportCsv')}
            </Button>
          </div>
        </CardHeader>
      </Card>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.fin.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.fin.reconTitle')}</CardTitle>
              <p className="text-xs text-muted-foreground">{t('mp.fin.reconBody')}</p>
            </CardHeader>
            <CardContent>
              {rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {t('mp.fin.reconEmpty')}
                </p>
              ) : (
                <div className="-mx-4 overflow-x-auto px-4">
                  <table className="w-full min-w-[880px] text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground">
                        <th className="pb-2 font-medium">{t('mp.fin.colSupplier')}</th>
                        <th className="pb-2 text-right font-medium">{t('mp.fin.colOrders')}</th>
                        <th className="pb-2 text-right font-medium">{t('mp.fin.colCollected')}</th>
                        <th className="pb-2 text-right font-medium">{t('mp.fin.colCommission')}</th>
                        <th className="pb-2 text-right font-medium">{t('mp.fin.colRefunded')}</th>
                        <th className="pb-2 text-right font-medium">{t('mp.fin.colNetPayable')}</th>
                        <th className="pb-2 text-right font-medium">{t('mp.fin.colPaidOut')}</th>
                        <th className="pb-2 text-right font-medium">{t('mp.fin.colOutstanding')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((r) => (
                        <tr key={r.supplier_id}>
                          <td className="py-2.5 pr-3 font-medium">{r.supplier_name}</td>
                          <td className="py-2.5 text-right tabular-nums">{r.orders_count}</td>
                          <td className="py-2.5 text-right tabular-nums">
                            {formatMoney(Number(r.collected), r.currency)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                            {formatMoney(Number(r.commission_earned), r.currency)}
                          </td>
                          <td
                            className={cn(
                              'py-2.5 text-right tabular-nums',
                              Number(r.refunded) > 0 && 'text-destructive'
                            )}
                          >
                            {Number(r.refunded) > 0
                              ? `−${formatMoney(Number(r.refunded), r.currency)}`
                              : formatMoney(0, r.currency)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums">
                            {formatMoney(Number(r.net_payable), r.currency)}
                          </td>
                          <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                            {formatMoney(Number(r.paid_out), r.currency)}
                          </td>
                          <td className="py-2.5 text-right font-semibold tabular-nums">
                            {formatMoney(Number(r.outstanding), r.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      {currencies.length === 1 ? (
                        <tr className="border-t-2 border-border">
                          <td className="pt-2.5 font-semibold">{t('mp.fin.totals')}</td>
                          <td />
                          {(() => {
                            const t1 = totalsByCurrency.get(currencies[0])!;
                            return (
                              <>
                                <td className="pt-2.5 text-right font-semibold tabular-nums">
                                  {formatMoney(t1.collected, currencies[0])}
                                </td>
                                <td className="pt-2.5 text-right font-semibold tabular-nums">
                                  {formatMoney(t1.commission, currencies[0])}
                                </td>
                                <td className="pt-2.5 text-right font-semibold tabular-nums">
                                  {formatMoney(t1.refunded, currencies[0])}
                                </td>
                                <td className="pt-2.5 text-right font-semibold tabular-nums">
                                  {formatMoney(t1.owed, currencies[0])}
                                </td>
                                <td className="pt-2.5 text-right font-semibold tabular-nums">
                                  {formatMoney(t1.paidOut, currencies[0])}
                                </td>
                                <td className="pt-2.5 text-right font-semibold tabular-nums">
                                  {formatMoney(t1.outstanding, currencies[0])}
                                </td>
                              </>
                            );
                          })()}
                        </tr>
                      ) : currencies.map((cur) => {
                        const t1 = totalsByCurrency.get(cur)!;
                        return (
                          <tr key={cur} className="border-t-2 border-border">
                            <td className="pt-2.5 font-semibold">{t('mp.fin.totals')} ({cur})</td>
                            <td />
                            <td className="pt-2.5 text-right font-semibold tabular-nums">
                              {formatMoney(t1.collected, cur)}
                            </td>
                            <td className="pt-2.5 text-right font-semibold tabular-nums">
                              {formatMoney(t1.commission, cur)}
                            </td>
                            <td className="pt-2.5 text-right font-semibold tabular-nums">
                              {formatMoney(t1.refunded, cur)}
                            </td>
                            <td className="pt-2.5 text-right font-semibold tabular-nums">
                              {formatMoney(t1.owed, cur)}
                            </td>
                            <td className="pt-2.5 text-right font-semibold tabular-nums">
                              {formatMoney(t1.paidOut, cur)}
                            </td>
                            <td className="pt-2.5 text-right font-semibold tabular-nums">
                              {formatMoney(t1.outstanding, cur)}
                            </td>
                          </tr>
                        );
                      })}
                    </tfoot>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className={cn(queue.length > 0 && 'border-warning/30')}>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <RotateCcw className="h-4 w-4 text-warning" />
                {t('mp.fin.refundQueueTitle')}
                {queue.length > 0 && (
                  <Badge variant="outline" className="border-warning/30 text-warning">
                    {queue.length}
                  </Badge>
                )}
              </CardTitle>
              <p className="text-xs text-muted-foreground">{t('mp.fin.refundQueueBody')}</p>
            </CardHeader>
            <CardContent>
              {queue.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-center">
                  <Wallet className="h-9 w-9 text-muted-foreground" />
                  <p className="font-medium">{t('mp.fin.refundQueueEmpty')}</p>
                  <p className="text-sm text-muted-foreground">{t('mp.fin.refundQueueClear')}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {queue.map((o) => (
                    <div
                      key={o.id}
                      className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium">
                            {t('mp.fin.orderRef', { number: o.order_number })}
                          </p>
                          <Badge variant="outline" className={cn('text-xs', orderStatusTone(o.status))}>
                            {t(`mp.status.${o.status}`)}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t('mp.fin.requestedOn', { date: formatDate(o.updated_at) })}
                          {' · '}
                          {formatMoney(Number(o.total_amount), o.currency)}
                        </p>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => openRefund(o)}>
                        <TrendingDown className="mr-1.5 h-3.5 w-3.5" />
                        {t('mp.fin.issueRefund')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {refunding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => !busy && setRefunding(null)}
          />
          <Card className="relative w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="font-semibold">{t('mp.fin.refundTitle')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('mp.fin.refundBody')}</p>
              </div>

              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                {t('mp.fin.orderRef', { number: refunding.order_number })} ·{' '}
                {t('mp.fin.refundFull', {
                  amount: formatMoney(Number(refunding.total_amount), refunding.currency),
                })}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="refund-amount">{t('mp.fin.refundAmount')}</Label>
                <Input
                  id="refund-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={amount}
                  placeholder={String(refunding.total_amount)}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="refund-reason">{t('mp.fin.refundReason')}</Label>
                <Textarea
                  id="refund-reason"
                  rows={3}
                  value={reason}
                  maxLength={1000}
                  placeholder={t('mp.fin.refundReasonPlaceholder')}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                <p className="text-xs text-destructive">{t('mp.fin.refundWarn')}</p>
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => setRefunding(null)}>
                  {t('common.cancel')}
                </Button>
                <Button disabled={busy} onClick={confirmRefund}>
                  {busy && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                  {t('mp.fin.refundConfirm')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
