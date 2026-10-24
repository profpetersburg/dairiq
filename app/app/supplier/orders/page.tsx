'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Loader2, AlertTriangle, ShoppingCart, ArrowRight, Truck, PackageOpen,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierOrders, fetchOrderItems, formatMoney, formatDate, orderStatusTone,
  SUPPLIER_NEXT_STATUS, type MarketplaceOrder, type OrderItem, type OrderStatus,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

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
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<MarketplaceOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const load = async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    try {
      const rows = await fetchSupplierOrders(supplier.id);
      setOrders(rows);
      setItems(await fetchOrderItems(rows.map((o) => o.id)));
    } catch {
      setFailed(true);
      setOrders([]);
      setItems([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
  }, [supplier]);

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
    setActing(null);
  };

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

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <ShoppingCart className="h-6 w-6 text-primary" />
          {t('mp.sord.title')}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.sord.subtitle')}</p>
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

      {orders.length === 0 && !failed ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <PackageOpen className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">{t('mp.sord.empty')}</p>
            <p className="text-sm text-muted-foreground">{t('mp.sord.emptyHint')}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => {
            const lines = itemsByOrder.get(order.id) ?? [];
            const next = SUPPLIER_NEXT_STATUS[order.status];
            const isAwaitingPayment = order.status === 'PENDING_PAYMENT';
            const canReject = ['PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED'].includes(order.status);
            return (
              <Card key={order.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-semibold">{order.order_number}</p>
                      <p className="text-xs text-muted-foreground">
                        {t('mp.orders.placedOn', { date: formatDate(order.created_at) })}
                      </p>
                    </div>
                    <Badge variant="outline" className={cn('text-xs', orderStatusTone(order.status))}>
                      {t(`mp.status.${order.status}`)}
                    </Badge>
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

                  {order.delivery_address && (
                    <p className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                      <Truck className="mr-1 inline h-3 w-3" />
                      {order.delivery_address}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                    <div className="text-sm">
                      <span className="text-muted-foreground">{t('mp.sord.yourEarnings')}: </span>
                      <span className="font-display font-bold tabular-nums">
                        {formatMoney(order.supplier_payable, order.currency)}
                      </span>
                    </div>

                    {isAwaitingPayment ? (
                      <p className="text-xs text-muted-foreground">{t('mp.sord.awaitingPayment')}</p>
                    ) : (
                      <div className="flex items-center gap-2">
                        {canReject && (
                          <Button
                            size="sm"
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
                            disabled={acting === order.id}
                            onClick={() => advance(order, next)}
                          >
                            {acting === order.id ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ArrowRight className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            {t(`mp.sord.${SUPPLIER_ADVANCE_KEY[next]}`)}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setRejecting(null)} />
          <Card className="relative w-full max-w-md">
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
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setRejecting(null)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  disabled={acting === rejecting.id}
                  onClick={() => advance(rejecting, 'CANCELLED', rejectReason || undefined)}
                >
                  {acting === rejecting.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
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
