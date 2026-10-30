'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, AlertTriangle, CheckCircle2, RotateCcw, XCircle, Clock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchDisputedOrders, resolveOrderDispute,
  formatMoney, formatDate,
  type DisputedOrder, type DisputeOutcome,
} from '@/lib/marketplace';

/**
 * The queue of orders buyers have flagged. Each one is stuck until an administrator
 * decides who was right, so the money is held rather than settled. Three outcomes are
 * offered: refund the buyer, dismiss the complaint and let the order settle, or void
 * the order outright. The supplier's payable is shown on every row so the cost of the
 * decision is visible before it is taken.
 */
export default function MarketplaceDisputesTab() {
  const { t } = usePreferences();

  const [rows, setRows] = useState<DisputedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState<DisputedOrder | null>(null);
  const [resolution, setResolution] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setRows(await fetchDisputedOrders());
    } catch {
      setFailed(true);
      setRows([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCase = (order: DisputedOrder) => {
    setActive(order);
    setResolution('');
  };

  const decide = async (outcome: DisputeOutcome) => {
    if (!active) return;
    setBusy(true);
    try {
      await resolveOrderDispute(active.id, outcome, resolution);
      toast.success(t(`mp.disputes.resolved.${outcome}`));
      setActive(null);
      await load();
    } catch {
      toast.error(t('mp.disputes.resolveFailed'));
    }
    setBusy(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">{t('mp.disputes.title')}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.disputes.subtitle')}</p>
          </div>
          <Badge variant="outline" className="text-xs">
            {t('mp.disputes.openCount', { count: String(rows.length) })}
          </Badge>
        </CardHeader>
      </Card>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
            <p className="flex-1 text-sm text-destructive">{t('mp.disputes.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {!failed && rows.length === 0 && (
        <EmptyState
          icon={CheckCircle2}
          title={t('mp.disputes.empty')}
          description={t('mp.disputes.emptyHint')}
          bordered={false}
          className="py-14"
        />
      )}

      <div className="space-y-3">
        {rows.map((order) => (
          <Card key={order.id}>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-mono text-sm font-medium" data-numeric>{order.order_number}</p>
                    <Badge variant="outline" className="border-danger-500/25 bg-danger-50 text-danger-700 text-xs">
                      {t('mp.status.DISPUTED')}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm">
                    <span className="text-muted-foreground">{t('mp.disputes.buyer')}: </span>
                    {order.buyer_name ?? t('mp.disputes.unknownParty')}
                    <span className="text-muted-foreground"> · {t('mp.disputes.supplier')}: </span>
                    {order.supplier_name ?? t('mp.disputes.unknownParty')}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" aria-hidden />
                    {t('mp.disputes.waiting', {
                      hours: String(Math.round(order.order_age_hours ?? 0)),
                    })}
                    <span>· {t('mp.disputes.raisedOn')} {formatDate(order.disputed_at)}</span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">{t('mp.disputes.orderTotal')}</p>
                  <p className="font-display text-lg font-bold tabular-nums" data-numeric>
                    {formatMoney(Number(order.total_amount), order.currency)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('mp.disputes.supplierPayable')}: {formatMoney(Number(order.supplier_payable), order.currency)}
                  </p>
                </div>
              </div>

              <div className="rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2">
                <p className="text-xs font-medium text-danger-900">{t('mp.disputes.reportedIssue')}</p>
                <p className="mt-0.5 text-sm text-danger-700">
                  {order.dispute_reason || t('mp.disputes.noReason')}
                </p>
              </div>

              <div className="flex justify-end">
                <Button size="sm" variant="outline" onClick={() => openCase(order)}>
                  {t('mp.disputes.review')}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setActive(null)} />
          <Card className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.disputes.decideTitle')}</CardTitle>
              <p className="text-sm text-muted-foreground">
                {t('mp.disputes.decideBody', { order: active.order_number })}
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 rounded-tile border border-border p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.disputes.buyer')}</span>
                  <span className="font-medium">{active.buyer_name ?? t('mp.disputes.unknownParty')}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.disputes.supplier')}</span>
                  <span className="font-medium">{active.supplier_name ?? t('mp.disputes.unknownParty')}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.disputes.orderTotal')}</span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(Number(active.total_amount), active.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.disputes.supplierPayable')}</span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(Number(active.supplier_payable), active.currency)}
                  </span>
                </div>
              </div>

              <div className="rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2">
                <p className="text-xs font-medium text-danger-900">{t('mp.disputes.reportedIssue')}</p>
                <p className="mt-0.5 text-sm text-danger-700">
                  {active.dispute_reason || t('mp.disputes.noReason')}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dispute-resolution">{t('mp.disputes.noteLabel')}</Label>
                <Textarea
                  id="dispute-resolution"
                  rows={3}
                  maxLength={500}
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  placeholder={t('mp.disputes.notePlaceholder')}
                />
                <p className="text-xs text-muted-foreground">{t('mp.disputes.noteHint')}</p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{t('mp.disputes.chooseOutcome')}</p>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => decide('REFUND')}
                  className="flex w-full items-start gap-3 rounded-tile border border-border p-3 text-left transition-colors hover:border-gold-500/40 hover:bg-gold-50 disabled:opacity-50"
                >
                  <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-gold-700" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{t('mp.disputes.outcomeRefund')}</span>
                    <span className="block text-xs text-muted-foreground">{t('mp.disputes.outcomeRefundHint')}</span>
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => decide('UPHOLD')}
                  className="flex w-full items-start gap-3 rounded-tile border border-border p-3 text-left transition-colors hover:border-leaf-200 hover:bg-leaf-50 disabled:opacity-50"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-leaf-700" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{t('mp.disputes.outcomeUphold')}</span>
                    <span className="block text-xs text-muted-foreground">{t('mp.disputes.outcomeUpholdHint')}</span>
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => decide('CANCEL')}
                  className="flex w-full items-start gap-3 rounded-tile border border-border p-3 text-left transition-colors hover:border-danger-500/40 hover:bg-danger-50 disabled:opacity-50"
                >
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-600" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{t('mp.disputes.outcomeCancel')}</span>
                    <span className="block text-xs text-muted-foreground">{t('mp.disputes.outcomeCancelHint')}</span>
                  </span>
                </button>
              </div>

              {busy && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  {t('mp.disputes.working')}
                </p>
              )}
            </CardContent>
            <div className="flex justify-end border-t border-border p-4">
              <Button variant="ghost" disabled={busy} onClick={() => setActive(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
