'use client';

import { useCallback } from 'react';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { useSection } from './use-supplier-data';
import { PortalError, PortalLoading } from './portal-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Phone } from 'lucide-react';
import { fetchOrderItems, fetchOrderPayments, formatMoney, formatDate, formatQuantity, type MarketplaceOrder } from '@/lib/marketplace';
import { buyerCallHref } from './portal-workflow';

export const detailPanel = 'space-y-3 rounded-[20px] border border-border bg-card p-4 shadow-sm sm:p-5';

export function OrderItems({ order }: { order: MarketplaceOrder }) {
  const { t } = usePreferences();
  const { reportError } = useSupplier();
  const items = useSection(useCallback(() => fetchOrderItems([order.id]), [order.id]), reportError);
  return (
    <section className={detailPanel}>
      <h2 className="font-display text-lg font-bold">{t('mp.orders.items')}</h2>
      {items.failed && <PortalError retry={items.reload} stale={items.data !== undefined} />}
      {items.data === undefined && !items.failed && <PortalLoading />}
      <div className="divide-y divide-border">
        {items.data?.map(line => <div key={line.id} className="flex items-start justify-between gap-3 py-3">
          <div><p className="font-semibold">{line.product_name}</p><p className="text-sm text-muted-foreground">{formatQuantity(line.quantity)} × {formatMoney(line.unit_price, order.currency)} {line.unit && t('mp.perUnit', { unit: line.unit })}</p>{line.promotion_name && <Badge variant="secondary">{line.promotion_name}</Badge>}</div>
          <div className="shrink-0 text-right"><p className="font-semibold tabular-nums">{formatMoney(line.line_total, order.currency)}</p>{Number(line.discount_amount) > 0 && <p className="text-xs text-primary">−{formatMoney(line.discount_amount, order.currency)}</p>}</div>
        </div>)}
      </div>
    </section>
  );
}

export function BuyerDetails({ order }: { order: MarketplaceOrder }) {
  const { t } = usePreferences();
  const collection = order.fulfilment_method === 'COLLECTION';
  // Buyer contact details are captured on the order itself. Do not request
  // another user's private profile: staging has no public profiles table.
  const phoneHref = buyerCallHref(order.delivery_contact_phone);
  return (
    <section className={detailPanel}>
      <h2 className="font-display text-lg font-bold">{t('mp.sord.buyer')}</h2>
      <p className="font-semibold text-sm">{t(collection ? 'mp.sui.collection' : 'mp.sui.delivery')}</p>
      <p className="text-sm">{collection ? t('mp.sui.collectAtSupplier') : order.delivery_address ?? '—'}</p>
      {!collection && order.delivery_instructions && <p className="text-sm text-muted-foreground">{order.delivery_instructions}</p>}
      {!collection && order.delivery_distance_km != null && <p className="text-sm text-muted-foreground">{t('mp.sui.roadDistance', { km: Number(order.delivery_distance_km).toFixed(2) })}</p>}
      {phoneHref
        ? <Button asChild variant="outline" className="min-h-11 rounded-full"><a href={phoneHref}><Phone className="mr-2 h-4 w-4" aria-hidden />{t('mp.sui.callBuyer')}</a></Button>
        : <p className="text-sm text-muted-foreground">{t('mp.sui.buyerPhoneUnavailable')}</p>}
    </section>
  );
}

export function PaymentDetails({ order }: { order: MarketplaceOrder }) {
  const { t } = usePreferences();
  const { reportError } = useSupplier();
  const payments = useSection(useCallback(() => fetchOrderPayments([order.id]), [order.id, order.payment_id, order.status]), reportError);
  const payment = payments.data?.find(value => value.status === 'SUCCEEDED') ?? payments.data?.[0];
  return (
    <section className={detailPanel}>
      <h2 className="font-display text-lg font-bold">{t('mp.orders.paymentTitle')}</h2>
      {payments.failed && <PortalError retry={payments.reload} stale={payments.data !== undefined} />}
      {payments.data === undefined && !payments.failed && <PortalLoading />}
      {payment ? <dl className="space-y-2 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">{t('mp.orders.paymentMethod')}</dt><dd>{payment.method}</dd></div>
        {payment.provider_ref && <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">{t('mp.orders.paymentRef')}</dt><dd className="font-mono text-xs">{payment.provider_ref}</dd></div>}
        <div className="flex justify-between"><dt className="text-muted-foreground">{t('mp.orders.paymentTitle')}</dt><dd><Badge variant="outline">{t(`mp.sui.payment.${payment.status}`, undefined, payment.status)}</Badge></dd></div>
        {payment.verified_at && <p className="text-xs text-muted-foreground">{t('mp.orders.paidOn', { date: formatDate(payment.verified_at) })}</p>}
      </dl> : payments.data !== undefined && !payments.failed && <p className="text-sm text-muted-foreground">{t('mp.orders.notPaid')}</p>}
    </section>
  );
}

export function OrderAmounts({ order }: { order: MarketplaceOrder }) {
  const { t } = usePreferences();
  return (
    <section className={detailPanel}>
      <h2 className="font-display text-lg font-bold">{t('mp.checkout.summaryTitle')}</h2>
      <dl className="space-y-2 text-sm">
        {([
          ['mp.basket.subtotal', order.subtotal], ['mp.basket.discount', -Number(order.discount_total)],
          [order.fulfilment_method === 'COLLECTION' ? 'mp.sui.collection' : 'mp.basket.delivery', order.delivery_fee],
          ['mp.basket.total', order.total_amount], ['mp.sord.commission', -Number(order.commission_amount)],
        ] as const).map(([key, value]) => <div key={key} className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">{t(key)}</dt><dd className="tabular-nums">{formatMoney(value, order.currency)}</dd></div>)}
      </dl>
      <div className="rounded-2xl bg-primary/10 p-4">
        <p className="text-sm text-muted-foreground">{t('mp.sord.yourEarnings')}</p><p className="font-display text-2xl font-bold tabular-nums">{formatMoney(order.supplier_payable, order.currency)}</p>
      </div>
    </section>
  );
}
