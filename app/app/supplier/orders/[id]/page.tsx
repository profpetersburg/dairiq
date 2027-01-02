'use client';

import { useCallback, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Check, Loader2, PackageOpen } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { useOrderData, useSection } from '@/components/supplier/use-supplier-data';
import { PortalError, PortalLoading } from '@/components/supplier/portal-state';
import { orderStep, nextSupplierStatus, canCancelOrder } from '@/components/supplier/order-workflow';
import { RejectOrderSheet } from '@/components/supplier/order-decision';
import { OrderItems, BuyerDetails, PaymentDetails, OrderAmounts, detailPanel } from '@/components/supplier/order-detail-content';
import { OrderDeliveryDetail } from '@/components/supplier/order-delivery-detail';
import { LivestockSupplierPanel } from '@/components/marketplace/livestock-reservation';
import { SupplierCollectionPanel } from '@/components/marketplace/collection-confirmation';
import { OrderChat } from '@/components/order/order-chat';
import { RefundRequestPanel } from '@/components/marketplace/refund-request-panel';
import { supabase } from '@/lib/supabase';
import { formatDate, orderStatusTone, type MarketplaceOrder } from '@/lib/marketplace';
import { toast } from 'sonner';

const steps = ['paid', 'accepted', 'preparing', 'ready', 'handedOver'];

function OrderDetails({ order, refresh, stale }: { order: MarketplaceOrder; refresh: () => Promise<void>; stale: boolean }) {
  const { t } = usePreferences();
  const { acting, online, failed, transition } = useOrderData();
  const [rejecting, setRejecting] = useState(false);
  const [confirmReady, setConfirmReady] = useState(false);
  const [error, setError] = useState(false);
  const collection = order.fulfilment_method === 'COLLECTION';
  const next = nextSupplierStatus(order.status);
  const step = orderStep(order.status);
  const cancellable = canCancelOrder(order.status);
  const blocked = !online || failed || acting || stale;
  const label = next === 'ACCEPTED' ? 'mp.sord.accept' : next === 'PREPARING' ? 'mp.sord.prepare' : collection ? 'mp.sui.markReadyCollection' : 'mp.sui.markReadyDriver';
  const status = order.status === 'PENDING_PAYMENT' && order.livestock_reserved_until ? 'mp.livestock.reservation' : order.status === 'DISPATCHED' ? collection ? 'mp.sui.readyCollection' : 'mp.sui.readyDriver'
    : collection && order.status === 'DELIVERED' ? 'mp.sui.collected' : `mp.status.${order.status}`;
  const advance = async () => {
    if (!next || blocked) return;
    setError(false);
    if (await transition(order, next)) {
      toast.success(t('mp.sord.advanced'));
      setConfirmReady(false);
      await refresh();
    } else setError(true);
  };

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm text-muted-foreground">{t('mp.sord.detailTitle')}</p><h1 className="font-display text-2xl font-bold">{order.order_number}</h1><p className="text-sm text-muted-foreground">{formatDate(order.created_at)} · {t(collection ? 'mp.sui.collection' : 'mp.sui.delivery')}</p></div>
        <Badge variant="outline" className={orderStatusTone(order.status)}>{t(status)}</Badge>
      </header>
      {step >= 0 && <section className={detailPanel}>
        <h2 className="font-display text-lg font-bold">{t('mp.sui.orderProgress')}</h2>
        <ol className="grid grid-cols-5 gap-1" aria-label={t('mp.sui.orderProgress')}>
          {steps.map((name, index) => <li key={name} className="flex flex-col items-center gap-1 text-center" aria-current={index === step ? 'step' : undefined}>
            <span className={`grid h-8 w-8 place-items-center rounded-full text-xs font-bold ${index <= step ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{index < step ? <Check className="h-4 w-4" aria-hidden /> : index + 1}</span><span className="text-xs leading-tight">{t(collection && name === "handedOver" ? "mp.sui.collected" : `mp.sui.step.${name}`)}</span>
          </li>)}
        </ol>
      </section>}
      {order.livestock_reserved_until && ['PENDING_PAYMENT','PAID','ACCEPTED','PREPARING'].includes(order.status) && <LivestockSupplierPanel key={order.id} order={order} disabled={blocked} refresh={refresh} />}
      {order.status === 'PENDING_PAYMENT' && !order.livestock_reserved_until && <p role="status" className="rounded-xl border border-warning/30 p-3 text-sm">{t('mp.sord.awaitingPayment')}</p>}
      {order.status === 'CANCELLED' && order.cancellation_reason && <p role="status" className="rounded-xl border border-destructive/30 p-3 text-sm">{t('mp.orders.cancelled')}: {order.cancellation_reason}</p>}
      <RefundRequestPanel orderId={order.id} orderStatus={order.status} totalAmount={Number(order.total_amount)} currency={order.currency} mode="supplier" />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <OrderItems order={order} />
          <BuyerDetails order={order} />
          <PaymentDetails order={order} />
          {order.fulfilment_method === 'DELIVERY' && <OrderDeliveryDetail order={order} />}
        </div>
        <aside className="space-y-4">
          <OrderAmounts order={order} />
          {cancellable && <Button variant="outline" className="min-h-11 w-full rounded-full text-destructive" disabled={blocked} onClick={() => setRejecting(true)}>{t(order.status === 'DISPATCHED' ? 'mp.orders.cancel' : 'mp.sui.reject')}</Button>}
        </aside>
      </div>
      <OrderChat orderId={order.id} />
      {collection && order.status === 'DISPATCHED' && <SupplierCollectionPanel key={order.id} orderId={order.id} disabled={blocked} onComplete={refresh} />}
      {next && !order.livestock_reserved_until && <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 rounded-[20px] border border-border bg-card/95 p-3 shadow-lg backdrop-blur sm:bottom-4">
        {error && <p role="alert" className="mb-2 text-sm text-destructive">{t('mp.sord.actionFailed')}</p>}
        <Button className="min-h-14 w-full rounded-full" disabled={blocked} onClick={() => next === 'DISPATCHED' ? setConfirmReady(true) : void advance()}>{acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t(label)}</Button>
      </div>}
      <RejectOrderSheet order={order} open={rejecting} onClose={() => { setRejecting(false); void refresh(); }} />
      <Dialog open={confirmReady} onOpenChange={value => { if (!acting) setConfirmReady(value); }}>
        <DialogContent className="max-w-[calc(100%-2rem)] rounded-[20px] sm:max-w-md">
          <DialogHeader><DialogTitle>{t(label)}</DialogTitle><DialogDescription>{t(collection ? 'mp.sui.readyCollectionHint' : 'mp.sui.readyDriverHint')}</DialogDescription></DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{t('mp.sord.actionFailed')}</p>}
          <Button className="h-14 rounded-full" disabled={blocked} onClick={() => void advance()}>{t('mp.sui.confirmReady')}</Button>
          <Button variant="outline" className="min-h-11 rounded-full" disabled={acting} onClick={() => setConfirmReady(false)}>{t('common.cancel')}</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function SupplierOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { supplier, reportError } = useSupplier();
  const { t } = usePreferences();
  const { data } = useOrderData();
  const supplierId = supplier?.id;
  const record = useSection(useCallback(async () => {
    if (!id || !supplierId) return null;
    const { data: result, error } = await supabase.from('marketplace_orders').select('*').eq('id', id).eq('supplier_id', supplierId).maybeSingle();
    if (error) throw error;
    return result as MarketplaceOrder | null;
  }, [id, supplierId]), reportError);
  const live = data?.orders.find(order => order.id === id && order.supplier_id === supplierId);
  const original = record.data?.id === id ? record.data : undefined;
  const order = live && (!original || Date.parse(live.updated_at) >= Date.parse(original.updated_at)) ? live : original;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Button asChild variant="ghost" className="min-h-11 rounded-full"><Link href="/app/supplier/orders"><ArrowLeft className="mr-2 h-4 w-4" aria-hidden />{t('mp.sord.title')}</Link></Button>
      {record.failed && <PortalError retry={record.reload} stale={Boolean(order)} />}
      {!order && record.data === undefined && !record.failed && <PortalLoading />}
      {!order && record.data === null && !record.failed && <EmptyState icon={PackageOpen} title={t('mp.sui.orderNotFound')} bordered={false} />}
      {order && <OrderDetails key={order.id} order={order} refresh={record.reload} stale={record.failed} />}
    </div>
  );
}
