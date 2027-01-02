'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Loader2, Store, Truck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDate, formatMoney, orderStatusTone, type MarketplaceOrder } from '@/lib/marketplace';
import { usePreferences } from '@/lib/preferences-context';
import { useOrderData } from './use-supplier-data';
import { canReject, nextSupplierStatus, orderStep } from './order-workflow';
import { RejectOrderSheet } from './order-decision';
import { toast } from 'sonner';

const steps = ['paid', 'accepted', 'preparing', 'ready', 'handedOver'];

export function OrderCard({ order }: { order: MarketplaceOrder }) {
  const { t } = usePreferences();
  const { data, online, acting, failed, transition } = useOrderData();
  const [rejecting, setRejecting] = useState(false);
  const [confirmReady, setConfirmReady] = useState(false);
  const [error, setError] = useState(false);
  const collection = order.fulfilment_method === 'COLLECTION';
  const FulfilmentIcon = collection ? Store : Truck;
  const step = orderStep(order.status);
  const lines = data?.items.filter(line => line.order_id === order.id) ?? [];
  const journey = data?.journeys.find(row => row.order_id === order.id);
  const refund = data?.refunds.find(row => row.order_id === order.id);
  const next = order.livestock_reserved_until ? null : nextSupplierStatus(order.status);
  const blocked = acting || !online || failed;
  const href = `/app/supplier/orders/${order.id}`;
  const statusKey = order.status === 'PENDING_PAYMENT' && order.livestock_reserved_until ? 'mp.livestock.reservation' : order.status === 'DISPATCHED'
    ? collection ? 'mp.sui.readyCollection' : 'mp.sui.readyDriver'
    : collection && order.status === 'DELIVERED' ? 'mp.sui.collected'
      : `mp.status.${order.status}`;
  const actionKey = next === 'ACCEPTED' ? 'mp.sord.accept'
    : next === 'PREPARING' ? 'mp.sord.prepare' : collection ? 'mp.sui.markReadyCollection' : 'mp.sui.markReadyDriver';
  const advance = async () => {
    if (!next) return;
    setError(false);
    if (await transition(order, next)) {
      setConfirmReady(false);
      toast.success(t('mp.sord.advanced'));
    } else setError(true);
  };

  return (
    <article className="space-y-4 rounded-[20px] border border-border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Link href={href} className="min-w-0 rounded-lg hover:text-primary">
          <h2 className="font-display text-base font-bold">{order.order_number}</h2>
          <p className="text-xs text-muted-foreground">{formatDate(order.created_at)}</p>
        </Link>
        <Badge variant="outline" className={orderStatusTone(order.status)}>{t(statusKey)}</Badge>
      </div>
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><FulfilmentIcon className="h-4 w-4 text-primary" aria-hidden />{t(collection ? 'mp.sui.collection' : 'mp.sui.delivery')}</div>
      {step >= 0 && (
        <ol className="grid grid-cols-5 gap-1" aria-label={t('mp.sui.orderProgress')}>
          {steps.map((label, index) => (
            <li key={label} aria-current={index === step ? 'step' : undefined} className="flex flex-col items-center gap-1 text-center">
              <span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-bold ${index <= step ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                {index < step ? <Check className="h-4 w-4" aria-hidden /> : index + 1}
              </span>
              <span className="text-xs leading-tight">{t(`mp.sui.step.${label}`)}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="space-y-2 rounded-2xl bg-muted/50 p-3">
        {lines.slice(0, 3).map(line => <div key={line.id} className="flex justify-between gap-2 text-sm"><span>{line.product_name} × {line.quantity}</span><span className="shrink-0 tabular-nums">{formatMoney(line.line_total, order.currency)}</span></div>)}
        {lines.length > 3 && <Link href={href} className="text-sm font-medium text-primary">{t('mp.sui.moreItems', { count: lines.length - 3 })}</Link>}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <span className="text-sm text-muted-foreground">{t('mp.sord.yourEarnings')}</span>
          <strong className="font-display text-xl tabular-nums">{formatMoney(order.supplier_payable, order.currency)}</strong>
        </div>
      </div>
      {!collection && order.delivery_address && <p className="text-sm text-muted-foreground">{order.delivery_address}</p>}
      {!collection && journey && ['TO_SUPPLIER', 'AT_SUPPLIER', 'TO_BUYER', 'AT_BUYER'].includes(journey.journey_stage) && (
        <p className="rounded-xl bg-primary/10 p-3 text-sm text-primary">{t(journey.journey_stage === 'TO_SUPPLIER' && journey.status === 'ACCEPTED' ? 'mp.sui.driverAccepted' : `mp.sui.journey.${journey.journey_stage}`)}</p>
      )}
      {refund && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/30 bg-muted p-3">
        <div><p className="text-sm font-semibold">{t('mp.sui.refund')} · {t(`mp.status.${order.status}`)}</p><p className="text-sm">{formatMoney(refund.requested_amount, refund.currency)}</p></div>
        <Button variant="outline" asChild className="min-h-11 rounded-full"><Link href={href}>{t('mp.sui.reviewRefund')}</Link></Button>
      </div>}
      {order.status === 'PENDING_PAYMENT' && <p className="text-sm text-muted-foreground">{t(order.livestock_reserved_until ? 'mp.livestock.supplierReserved' : 'mp.sord.awaitingPayment')}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{t('mp.sord.actionFailed')}</p>}
      <div className="flex flex-wrap gap-2">
        {canReject(order.status) && <Button variant="outline" className="min-h-11 flex-1 rounded-full" disabled={blocked} onClick={() => setRejecting(true)}>{t('mp.sui.reject')}</Button>}
        {next && <Button className="min-h-14 h-auto flex-[2] whitespace-normal rounded-full" disabled={blocked} onClick={() => next === 'DISPATCHED' ? setConfirmReady(true) : void advance()}>{acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t(actionKey)}</Button>}
        <Button variant={next ? 'ghost' : 'outline'} asChild className="min-h-11 w-full rounded-full"><Link href={href}>{t('mp.sord.detailTitle')}<ArrowRight className="ml-2 h-4 w-4" aria-hidden /></Link></Button>
      </div>
      <RejectOrderSheet order={order} open={rejecting} onClose={() => setRejecting(false)} />
      <Dialog open={confirmReady} onOpenChange={value => { if (!acting) setConfirmReady(value); }}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-[20px] sm:max-w-md">
          <DialogHeader><DialogTitle>{t(actionKey)}</DialogTitle><DialogDescription>{t(collection ? 'mp.sui.readyCollectionHint' : 'mp.sui.readyDriverHint')}</DialogDescription></DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{t('mp.sord.actionFailed')}</p>}
          <Button className="h-14 rounded-full" disabled={blocked} onClick={() => void advance()}>{t('mp.sui.confirmReady')}</Button>
          <Button variant="outline" className="min-h-11 rounded-full" disabled={acting} onClick={() => setConfirmReady(false)}>{t('common.cancel')}</Button>
        </DialogContent>
      </Dialog>
    </article>
  );
}
