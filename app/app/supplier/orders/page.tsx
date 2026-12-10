'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Loader2, AlertTriangle, ShoppingCart, ArrowRight, Truck, PackageOpen,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { playNotificationSound } from '@/lib/notification-sound';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import { PushNotifications } from '@/components/driver/push-notifications';
import {
  fetchSupplierOrders, fetchOrderItems, formatMoney, formatDate, orderStatusTone,
  SUPPLIER_NEXT_STATUS, type MarketplaceOrder, type OrderItem, type OrderStatus,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

type SupplierRefundSummary = { id: string; order_id: string; status: string; requested_amount: number; currency: string };

async function fetchSupplierRefundSummaries(orderIds: string[]): Promise<Record<string, SupplierRefundSummary>> {
  if (!orderIds.length) return {};
  const { data, error } = await supabase
    .from('marketplace_refund_cases')
    .select('id, order_id, status, requested_amount, currency, created_at')
    .in('order_id', orderIds)
    .order('created_at', { ascending: false });
  if (error) throw error;
  const latest: Record<string, SupplierRefundSummary> = {};
  for (const row of data ?? []) {
    if (!latest[row.order_id]) latest[row.order_id] = row as SupplierRefundSummary;
  }
  return latest;
}

const SUPPLIER_ADVANCE_KEY: Record<string, string> = {
  ACCEPTED: 'accept',
  PREPARING: 'prepare',
  DISPATCHED: 'dispatch',
  OUT_FOR_DELIVERY: 'outForDelivery',
  DELIVERED: 'deliver',
};

export default function SupplierOrdersPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [refundCases, setRefundCases] = useState<Record<string, SupplierRefundSummary>>({});
  const [journeys, setJourneys] = useState<Record<string, { status: string; journey_stage: string }>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const actingRef = useRef<string | null>(null);
  const [rejecting, setRejecting] = useState<MarketplaceOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const pendingSupplierOrder = orders.find((order) => order.status === 'PAID' && rejecting?.id !== order.id) ?? null;

  const load = async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    try {
      const rows = await fetchSupplierOrders(supplier.id);
      setOrders(rows);
      setItems(await fetchOrderItems(rows.map((o) => o.id)));
      setRefundCases(await fetchSupplierRefundSummaries(rows.map((o) => o.id)));
      if (rows.length) {
        const { data: assignments, error: assignmentError } = await supabase
          .from('delivery_assignments')
          .select('order_id, status, journey_stage, created_at')
          .in('order_id', rows.map((order) => order.id))
          .order('created_at', { ascending: false });
        if (assignmentError) throw assignmentError;
        const latest: Record<string, { status: string; journey_stage: string }> = {};
        for (const assignment of assignments ?? []) {
          if (!latest[assignment.order_id]) {
            latest[assignment.order_id] = { status: assignment.status, journey_stage: assignment.journey_stage };
          }
        }
        setJourneys(latest);
      } else {
        setJourneys({});
        setRefundCases({});
      }
    } catch {
      setFailed(true);
      setOrders([]);
      setItems([]);
      setRefundCases({});
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
  }, [supplier]);

  // Keep the supplier order list current as the buyer payment and driver journey progress.
  useEffect(() => {
    if (!supplier?.id) return;
    const refresh = async () => {
      try {
        const rows = await fetchSupplierOrders(supplier.id);
        setOrders(rows);
        setItems(await fetchOrderItems(rows.map((order) => order.id)));
        setRefundCases(await fetchSupplierRefundSummaries(rows.map((order) => order.id)));
        if (rows.length) {
          const { data: assignments, error: assignmentError } = await supabase
            .from('delivery_assignments')
            .select('order_id, status, journey_stage, created_at')
            .in('order_id', rows.map((order) => order.id))
            .order('created_at', { ascending: false });
          if (assignmentError) throw assignmentError;
          const latest: Record<string, { status: string; journey_stage: string }> = {};
          for (const assignment of assignments ?? []) {
            if (!latest[assignment.order_id]) {
              latest[assignment.order_id] = { status: assignment.status, journey_stage: assignment.journey_stage };
            }
          }
          setJourneys(latest);
        } else {
          setJourneys({});
          setRefundCases({});
        }
      } catch {
        setFailed(true);
      }
    };
    const refreshTimer = window.setInterval(() => { void refresh(); }, 15000);
    const onNewOrder = () => { void refresh(); };
    window.addEventListener('dairiq:supplier-new-order', onNewOrder);
    const channel = supabase
      .channel(`supplier-order-status:${supplier.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'marketplace_orders',
        filter: `supplier_id=eq.${supplier.id}`,
      }, () => { void refresh(); })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'delivery_assignments',
        filter: `supplier_id=eq.${supplier.id}`,
      }, () => { void refresh(); })
      .subscribe();
    return () => {
      window.removeEventListener('dairiq:supplier-new-order', onNewOrder);
      window.clearInterval(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [supplier?.id]);

  // Unlike driver offers, a paid supplier order has no response deadline. Keep the
  // decision prompt and reminder sound active until the supplier accepts or rejects it.
  useEffect(() => {
    if (!pendingSupplierOrder) return;
    const alert = () => playNotificationSound('supplier');
    alert();
    const repeat = window.setInterval(alert, 4000);
    return () => window.clearInterval(repeat);
  }, [pendingSupplierOrder?.id]);

  const itemsByOrder = useMemo(() => {
    const map = new Map<string, OrderItem[]>();
    for (const item of items) {
      const list = map.get(item.order_id) ?? [];
      list.push(item);
      map.set(item.order_id, list);
    }
    return map;
  }, [items]);

  const advance = async (order: MarketplaceOrder, next: OrderStatus, reason?: string) => {
    if (actingRef.current) return;
    actingRef.current = order.id;
    setActing(order.id);
    const { error } = await supabase.rpc('transition_order_status', {
      p_order_id: order.id,
      p_new_status: next,
      p_reason: reason ?? null,
    });
    if (error) {
      toast.error(t('mp.sord.actionFailed'));
    } else {
      toast.success(t('mp.sord.advanced'));
      setRejecting(null);
      setRejectReason('');
      await load();
    }
    actingRef.current = null;
    setActing(null);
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
        icon={ShoppingCart}
        title={t('mp.sord.title')}
        description={t('mp.sup.getStartedBody')}
        bordered={false}
        className="mx-auto max-w-2xl py-12"
      />
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={t('mp.sord.title')} description={t('mp.sord.subtitle')} />

      <PushNotifications audience="supplier" />

      {failed && (
        <Card className="border-danger-500/25 bg-danger-50" role="alert">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-danger-600" aria-hidden />
            <p className="flex-1 text-sm text-danger-700">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      <Dialog open={Boolean(pendingSupplierOrder)} onOpenChange={() => { /* Supplier action is required; this prompt is intentionally persistent. */ }}>
        <DialogContent
          className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-lg"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          {pendingSupplierOrder && (
            <>
              <DialogHeader>
                <DialogTitle>New paid marketplace order</DialogTitle>
                <DialogDescription>
                  Order {pendingSupplierOrder.order_number} is waiting for your decision. This order does not expire; it will remain here until you accept or reject it.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Order total</span>
                  <strong>{formatMoney(pendingSupplierOrder.total_amount, pendingSupplierOrder.currency)}</strong>
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">Your earnings</span>
                  <strong>{formatMoney(pendingSupplierOrder.supplier_payable, pendingSupplierOrder.currency)}</strong>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {pendingSupplierOrder.fulfilment_method === 'COLLECTION' ? 'Buyer will collect the order.' : 'Delivery will be arranged by DairiQ after you prepare the goods.'}
                </p>
              </div>
              <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:gap-2">
                <Button variant="outline" onClick={() => setRejecting(pendingSupplierOrder)}>
                  Reject order
                </Button>
                <Button disabled={acting === pendingSupplierOrder.id} onClick={() => void advance(pendingSupplierOrder, 'ACCEPTED')}>
                  {acting === pendingSupplierOrder.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                  Accept order
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {orders.length === 0 && !failed ? (
        <EmptyState
          icon={PackageOpen}
          title={t('mp.sord.empty')}
          description={t('mp.sord.emptyHint')}
          bordered={false}
          className="py-14"
        />
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const lines = itemsByOrder.get(order.id) ?? [];
            const next = SUPPLIER_NEXT_STATUS[order.status];
            const isAwaitingPayment = order.status === 'PENDING_PAYMENT';
            const canReject = ['PAID', 'ACCEPTED', 'PREPARING'].includes(order.status);
            return (
              <Card key={order.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-semibold" data-numeric>{order.order_number}</p>
                      <p className="text-xs text-muted-foreground">
                        {t('mp.orders.placedOn', { date: formatDate(order.created_at) })}
                      </p>
                    </div>
                    <Badge variant="secondary" className="text-xs">{order.fulfilment_method === 'COLLECTION' ? 'Self-collection' : 'Delivery'}</Badge>
                    <Badge variant="outline" className={cn('text-xs', orderStatusTone(order.status))}>
                      {order.fulfilment_method === 'COLLECTION' && order.status === 'DISPATCHED' ? 'Ready for collection'
                        : order.fulfilment_method === 'COLLECTION' && order.status === 'DELIVERED' ? 'Collected'
                        : order.fulfilment_method === 'DELIVERY' && order.status === 'DISPATCHED' ? 'Ready for driver collection'
                        : order.fulfilment_method === 'DELIVERY' && order.status === 'OUT_FOR_DELIVERY' ? 'Dispatched'
                        : t(`mp.status.${order.status}`)}
                    </Badge>
                    {journeys[order.id]?.journey_stage === 'TO_SUPPLIER' && (
                      <Badge variant="outline" className="text-xs border-brand-200 bg-brand-50 text-brand-700">
                        {journeys[order.id]?.status === 'IN_TRANSIT' ? 'Driver heading to collection point' : 'Driver accepted — awaiting departure'}
                      </Badge>
                    )}
                    {journeys[order.id]?.journey_stage === 'AT_SUPPLIER' && (
                      <Badge variant="outline" className="text-xs border-brand-200 bg-brand-50 text-brand-700">Driver at collection point</Badge>
                    )}
                    {journeys[order.id]?.journey_stage === 'TO_BUYER' && (
                      <Badge variant="outline" className="text-xs border-brand-200 bg-brand-50 text-brand-700">Driver collected order — heading to buyer</Badge>
                    )}
                    {refundCases[order.id] && (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="border-amber-400 text-amber-800">Refund {refundCases[order.id].status.replaceAll('_', ' ')}</Badge>
                          <span className="text-xs text-amber-900">{formatMoney(refundCases[order.id].requested_amount, refundCases[order.id].currency)} requested</span>
                        </div>
                        <Link href={`/app/supplier/orders/${order.id}`} className="inline-flex h-9 items-center rounded-md border border-border bg-background px-3 text-sm font-medium hover:bg-muted">
                          Review refund
                        </Link>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {lines.map((line) => (
                      <div key={line.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate text-muted-foreground">
                          {line.product_name} × {line.quantity}
                        </span>
                        <span className="shrink-0 tabular-nums">{formatMoney(line.line_total)}</span>
                      </div>
                    ))}
                  </div>

                  {order.fulfilment_method === 'COLLECTION' ? (
                    <p className="rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-xs text-brand-800">Buyer collection — no driver required</p>
                  ) : order.delivery_address && (
                    <p className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                      <Truck className="mr-1 inline h-3 w-3" aria-hidden />
                      {order.delivery_address}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <div className="text-sm">
                      <span className="text-muted-foreground">{t('mp.sord.yourEarnings')}: </span>
                      <span className="font-display font-bold tabular-nums" data-numeric>
                        {formatMoney(order.supplier_payable, order.currency)}
                      </span>
                    </div>

                    {isAwaitingPayment ? (
                      <p className="text-xs text-muted-foreground">{t('mp.sord.awaitingPayment')}</p>
                    ) : (
                      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                        {canReject && (
                          <Button
                            size="sm"
                            className="min-h-touch w-full sm:w-auto"
                            variant="outline"
                            disabled={acting === order.id}
                            onClick={() => setRejecting(order)}
                          >
                            {t('mp.orders.cancel')}
                          </Button>
                        )}
                        {next && (
                          <Button
                            size="sm"
                            className="min-h-touch w-full sm:w-auto"
                            disabled={acting === order.id}
                            onClick={() => advance(order, next)}
                          >
                            {acting === order.id ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                            ) : (
                              <ArrowRight className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                            )}
                            {order.fulfilment_method === 'COLLECTION' && next === 'DISPATCHED' ? 'Mark ready for collection' : order.fulfilment_method === 'COLLECTION' && next === 'DELIVERED' ? 'Mark collected' : t(`mp.sord.${SUPPLIER_ADVANCE_KEY[next]}`)}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {rejecting && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto p-2 sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setRejecting(null)} />
          <Card className="relative my-2 max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto">
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="font-semibold">{t('mp.orders.cancel')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('mp.orders.cancelPrompt')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reject-reason">{t('mp.orders.cancelReason')}</Label>
                <Textarea
                  id="reject-reason"
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button className="w-full sm:w-auto" variant="ghost" onClick={() => setRejecting(null)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  variant="destructive"
                  disabled={acting === rejecting.id}
                  onClick={() => advance(rejecting, 'CANCELLED', rejectReason || undefined)}
                >
                  {acting === rejecting.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                  {t('mp.orders.cancel')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
