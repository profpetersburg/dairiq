'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Loader2, AlertTriangle, RefreshCw, Download, ShoppingCart, Wallet,
  Truck, Store, Activity, Trophy, CheckCircle2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchMarketplaceReport, formatMoney, formatDate, type MarketplaceReport,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

type Period = '7' | '30' | '90';

function periodStart(period: Period): string {
  const d = new Date();
  d.setDate(d.getDate() - Number(period));
  return d.toISOString();
}

/** A single labelled figure, used across the report sections. */
function Stat({
  label, value, tone, hint,
}: {
  label: string;
  value: string;
  tone?: 'default' | 'good' | 'warn' | 'bad';
  hint?: string;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-1 font-display text-xl font-bold tabular-nums',
          tone === 'good' && 'text-success',
          tone === 'warn' && 'text-warning',
          tone === 'bad' && 'text-destructive'
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Section({
  icon: Icon, title, body, children,
}: {
  icon: typeof ShoppingCart;
  title: string;
  body?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="h-4 w-4 text-primary" />
          {title}
        </CardTitle>
        {body && <p className="text-xs text-muted-foreground">{body}</p>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/**
 * Phase 5 reporting. One server call returns the whole operating picture, so the screen
 * never has to stitch several queries together and risk showing inconsistent numbers.
 */
export default function MarketplaceReportsTab() {
  const { t } = usePreferences();

  const [period, setPeriod] = useState<Period>('30');
  const [report, setReport] = useState<MarketplaceReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setReport(await fetchMarketplaceReport(periodStart(period), new Date().toISOString()));
    } catch {
      setFailed(true);
      setReport(null);
    }
    setLoading(false);
  }, [period]);

  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = () => {
    if (!report) return;
    const rows: [string, string | number][] = [
      [t('mp.rep.funnelPlaced'), report.funnel.placed],
      [t('mp.rep.funnelPaid'), report.funnel.paid],
      [t('mp.rep.funnelAccepted'), report.funnel.accepted],
      [t('mp.rep.funnelDispatched'), report.funnel.dispatched],
      [t('mp.rep.funnelDelivered'), report.funnel.delivered],
      [t('mp.rep.funnelCancelled'), report.funnel.cancelled],
      [t('mp.rep.funnelRefunded'), report.funnel.refunded],
      [t('mp.rep.funnelDisputed'), report.funnel.disputed],
      [t('mp.rep.gmv'), report.money.gmv],
      [t('mp.rep.productRevenue'), report.money.product_revenue],
      [t('mp.rep.discountsGiven'), report.money.discounts_given],
      [t('mp.rep.deliveryFees'), report.money.delivery_fees],
      [t('mp.rep.commission'), report.money.commission],
      [t('mp.rep.supplierPayable'), report.money.supplier_payable],
      [t('mp.rep.refunded'), report.money.refunded],
      [t('mp.rep.aov'), report.money.average_order_value],
      [t('mp.rep.deliveredCount'), report.delivery.delivered_count],
      [t('mp.rep.avgHoursDeliver'), report.delivery.average_hours_to_deliver],
      [t('mp.rep.avgHoursAccept'), report.delivery.average_hours_supplier_accept],
      [t('mp.rep.onTime'), report.delivery.on_time_hint],
      [t('mp.rep.supTotal'), report.suppliers.total],
      [t('mp.rep.supApproved'), report.suppliers.approved],
      [t('mp.rep.supPending'), report.suppliers.pending_verification],
      [t('mp.rep.supSuspended'), report.suppliers.suspended],
      [t('mp.rep.supNoPayout'), report.suppliers.awaiting_payout_account],
      [t('mp.rep.catPublished'), report.catalogue.published],
      [t('mp.rep.catOutOfStock'), report.catalogue.out_of_stock],
      [t('mp.rep.catLowStock'), report.catalogue.low_stock],
      [t('mp.rep.notifBacklog'), report.health.notification_backlog],
      [t('mp.rep.notifFailed'), report.health.notification_failed],
      [t('mp.rep.stuckPaid'), report.health.orders_stuck_paid],
      [t('mp.rep.stuckDispatched'), report.health.orders_stuck_dispatched],
      [t('mp.rep.refundsWaiting'), report.health.refunds_awaiting_decision],
      [t('mp.rep.payoutsPending'), report.health.payout_accounts_pending],
      [t('mp.rep.lowRatings'), report.health.unanswered_low_ratings],
    ];
    const escape = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = rows.map((r) => r.map(escape).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `marketplace-report-${period}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t('mp.rep.exported'));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed || !report) {
    return (
      <Card className="border-destructive/30 bg-destructive/5">
        <CardContent className="flex items-center gap-3 p-4">
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          <p className="flex-1 text-sm text-destructive">{t('mp.rep.loadFailed')}</p>
          <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
        </CardContent>
      </Card>
    );
  }

  const { funnel, money, delivery, suppliers, catalogue, health, top_suppliers } = report;
  const currency = money.currency;
  const conversion = funnel.placed > 0
    ? Math.round((funnel.delivered / funnel.placed) * 100)
    : 0;

  const funnelRows: { key: string; value: number }[] = [
    { key: 'mp.rep.funnelPlaced', value: funnel.placed },
    { key: 'mp.rep.funnelPaid', value: funnel.paid },
    { key: 'mp.rep.funnelAccepted', value: funnel.accepted },
    { key: 'mp.rep.funnelDispatched', value: funnel.dispatched },
    { key: 'mp.rep.funnelDelivered', value: funnel.delivered },
    { key: 'mp.rep.funnelCancelled', value: funnel.cancelled },
    { key: 'mp.rep.funnelRefunded', value: funnel.refunded },
    { key: 'mp.rep.funnelDisputed', value: funnel.disputed },
  ];

  const attention: { key: string; value: number }[] = [
    { key: 'mp.rep.stuckPaid', value: health.orders_stuck_paid },
    { key: 'mp.rep.stuckDispatched', value: health.orders_stuck_dispatched },
    { key: 'mp.rep.refundsWaiting', value: health.refunds_awaiting_decision },
    { key: 'mp.rep.payoutsPending', value: health.payout_accounts_pending },
    { key: 'mp.rep.lowRatings', value: health.unanswered_low_ratings },
    { key: 'mp.rep.notifBacklog', value: health.notification_backlog },
    { key: 'mp.rep.notifFailed', value: health.notification_failed },
  ].filter((row) => row.value > 0);

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">{t('mp.rep.title')}</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">{t('mp.rep.subtitle')}</p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
              <SelectTrigger className="w-40" aria-label={t('mp.rep.period')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">{t('mp.rep.period7')}</SelectItem>
                <SelectItem value="30">{t('mp.rep.period30')}</SelectItem>
                <SelectItem value="90">{t('mp.rep.period90')}</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={load}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              {t('mp.rep.refresh')}
            </Button>
            <Button size="sm" variant="outline" onClick={exportCsv}>
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t('mp.rep.exportCsv')}
            </Button>
          </div>
        </CardHeader>
      </Card>

      <Section icon={ShoppingCart} title={t('mp.rep.sectionFunnel')} body={t('mp.rep.funnelBody')}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {funnelRows.map((row) => (
            <Stat key={row.key} label={t(row.key)} value={String(row.value)} />
          ))}
        </div>
        {funnel.placed > 0 && (
          <div className="mt-4">
            <p className="mb-1.5 text-xs text-muted-foreground">
              {t('mp.rep.conversion', { pct: conversion })}
            </p>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-500"
                style={{ width: `${conversion}%` }}
              />
            </div>
          </div>
        )}
      </Section>

      <Section icon={Wallet} title={t('mp.rep.sectionMoney')} body={t('mp.rep.moneyBody')}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t('mp.rep.gmv')} value={formatMoney(Number(money.gmv), currency)} />
          <Stat label={t('mp.rep.productRevenue')} value={formatMoney(Number(money.product_revenue), currency)} />
          <Stat label={t('mp.rep.commission')} value={formatMoney(Number(money.commission), currency)} tone="good" />
          <Stat label={t('mp.rep.aov')} value={formatMoney(Number(money.average_order_value), currency)} />
          <Stat label={t('mp.rep.discountsGiven')} value={formatMoney(Number(money.discounts_given), currency)} />
          <Stat label={t('mp.rep.deliveryFees')} value={formatMoney(Number(money.delivery_fees), currency)} />
          <Stat
            label={t('mp.rep.refunded')}
            value={formatMoney(Number(money.refunded), currency)}
            tone={Number(money.refunded) > 0 ? 'bad' : 'default'}
          />
          <Stat label={t('mp.rep.supplierPayable')} value={formatMoney(Number(money.supplier_payable), currency)} />
        </div>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section icon={Truck} title={t('mp.rep.sectionDelivery')} body={t('mp.rep.deliveryBody')}>
          <div className="grid grid-cols-2 gap-3">
            <Stat label={t('mp.rep.deliveredCount')} value={String(delivery.delivered_count)} />
            <Stat
              label={t('mp.rep.onTime')}
              value={String(delivery.on_time_hint)}
              tone="good"
            />
            <Stat
              label={t('mp.rep.avgHoursDeliver')}
              value={t('mp.rep.hours', { value: delivery.average_hours_to_deliver })}
            />
            <Stat
              label={t('mp.rep.avgHoursAccept')}
              value={t('mp.rep.hours', { value: delivery.average_hours_supplier_accept })}
            />
          </div>
        </Section>

        <Section icon={Store} title={t('mp.rep.sectionSuppliers')}>
          <div className="grid grid-cols-2 gap-3">
            <Stat label={t('mp.rep.supTotal')} value={String(suppliers.total)} />
            <Stat label={t('mp.rep.supApproved')} value={String(suppliers.approved)} tone="good" />
            <Stat
              label={t('mp.rep.supPending')}
              value={String(suppliers.pending_verification)}
              tone={suppliers.pending_verification > 0 ? 'warn' : 'default'}
            />
            <Stat
              label={t('mp.rep.supNoPayout')}
              value={String(suppliers.awaiting_payout_account)}
              tone={suppliers.awaiting_payout_account > 0 ? 'warn' : 'default'}
            />
            <Stat label={t('mp.rep.catPublished')} value={String(catalogue.published)} />
            <Stat
              label={t('mp.rep.catOutOfStock')}
              value={String(catalogue.out_of_stock)}
              tone={catalogue.out_of_stock > 0 ? 'warn' : 'default'}
            />
            <Stat label={t('mp.rep.catLowStock')} value={String(catalogue.low_stock)} />
            <Stat
              label={t('mp.rep.supSuspended')}
              value={String(suppliers.suspended)}
              tone={suppliers.suspended > 0 ? 'bad' : 'default'}
            />
          </div>
        </Section>
      </div>

      <Section icon={Activity} title={t('mp.rep.sectionHealth')} body={t('mp.rep.healthBody')}>
        {attention.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-success/30 bg-success/5 px-3 py-4">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />
            <p className="text-sm text-success">{t('mp.rep.healthClear')}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {attention.map((row) => (
              <div
                key={row.key}
                className={cn(
                  'flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5',
                  row.key === 'mp.rep.notifFailed'
                    ? 'border-destructive/30 bg-destructive/5'
                    : 'border-warning/30 bg-warning/5'
                )}
              >
                <p className="text-sm">{t(row.key)}</p>
                <Badge
                  variant="outline"
                  className={cn(
                    'shrink-0 tabular-nums',
                    row.key === 'mp.rep.notifFailed'
                      ? 'border-destructive/30 text-destructive'
                      : 'border-warning/30 text-warning'
                  )}
                >
                  {row.value}
                </Badge>
              </div>
            ))}
          </div>
        )}
        {health.notification_oldest_pending && (
          <p className="mt-3 text-xs text-muted-foreground">
            {t('mp.rep.notifOldest')}: {formatDate(health.notification_oldest_pending)}
          </p>
        )}
      </Section>

      <Section icon={Trophy} title={t('mp.rep.sectionTop')} body={t('mp.rep.topBody')}>
        {top_suppliers.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('mp.rep.topEmpty')}</p>
        ) : (
          <div className="-mx-4 overflow-x-auto px-4">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-medium">{t('mp.fin.colSupplier')}</th>
                  <th className="pb-2 text-right font-medium">{t('mp.rep.topOrders')}</th>
                  <th className="pb-2 text-right font-medium">{t('mp.rep.topGmv')}</th>
                  <th className="pb-2 text-right font-medium">{t('mp.rep.topCommission')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {top_suppliers.map((s) => (
                  <tr key={s.supplier_id}>
                    <td className="py-2.5 pr-3 font-medium">{s.supplier_name}</td>
                    <td className="py-2.5 text-right tabular-nums">{s.orders}</td>
                    <td className="py-2.5 text-right tabular-nums">
                      {formatMoney(Number(s.gmv), currency)}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                      {formatMoney(Number(s.commission), currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}
