'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  PackageOpen, Loader2, AlertTriangle, RotateCcw, ChevronRight,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';
import { useBasket, type BasketLine } from '@/lib/marketplace-basket';
import {
  fetchMyOrders, fetchOrderItems, formatMoney, formatDate, orderStatusTone,
  type MarketplaceOrder, type OrderItem,
} from '@/lib/marketplace';

export default function MyOrdersPage() {
  const { t } = usePreferences();
  const { user } = useAuth();
  const { addItem, replaceBasket } = useBasket();

  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reordering, setReordering] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setFailed(false);
    try {
      const rows = await fetchMyOrders(user.id);
      setOrders(rows);
      setItems(await fetchOrderItems(rows.map((o) => o.id)));
    } catch {
      setFailed(true);
      setOrders([]);
      setItems([]);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`buyer-order-status:${user.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'marketplace_orders',
        filter: `buyer_user_id=eq.${user.id}`,
      }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.id, load]);

  const itemsByOrder = useMemo(() => {
    const map = new Map<string, OrderItem[]>();
    for (const item of items) {
      const list = map.get(item.order_id) ?? [];
      list.push(item);
      map.set(item.order_id, list);
    }
    return map;
  }, [items]);

  /**
   * Reorder rebuilds the basket from the purchase snapshot. Prices are re-read from the
   * live catalogue rather than copied from the old order, so a repeat order always
   * reflects today's price and availability.
   */
  const reorder = async (order: MarketplaceOrder) => {
    setReordering(order.id);
    try {
      const lines = itemsByOrder.get(order.id) ?? [];
      const { browseProducts } = await import('@/lib/marketplace');
      let skipped = 0;
      const resolved: { product: Omit<BasketLine, 'quantity'>; quantity: number }[] = [];

      for (const line of lines) {
        if (!line.product_id) {
          skipped += 1;
          continue;
        }
        const [current] = await browseProducts({ productId: line.product_id, limit: 1 });
        if (!current || current.stock_available <= 0) {
          skipped += 1;
          continue;
        }
        const productData = {
          productId: current.id,
          supplierId: current.supplier_id,
          supplierName: current.supplier_name ?? '',
          name: current.name,
          unit: current.unit,
          packSize: current.pack_size,
          unitPrice: Number(current.effective_price),
          imagePath: current.image_path,
          minOrderQty: current.min_order_qty,
          maxOrderQty: current.max_order_qty,
          stockAvailable: current.stock_available,
          currency: current.currency,
        };
        resolved.push({ product: productData, quantity: line.quantity });
      }

      if (resolved.length === 0) {
        toast.error(t('mp.orders.reorderPartial'));
        setReordering(null);
        return;
      }

      // Restore original quantities, capped by current stock
      const first = resolved[0];
      const firstQty = Math.min(first.quantity, first.product.stockAvailable);
      replaceBasket(first.product, firstQty);
      for (const item of resolved.slice(1)) {
        const qty = Math.min(item.quantity, item.product.stockAvailable);
        addItem(item.product, qty);
      }

      toast.success(
        skipped > 0 ? t('mp.orders.reorderPartial') : t('mp.orders.reorderAdded')
      );
    } catch {
      toast.error(t('mp.loadFailed'));
    }
    setReordering(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={t('mp.orders.title')} description={t('mp.orders.subtitle')} />

      {failed && (
        <Card className="border-danger-500/25 bg-danger-50" role="alert">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-danger-600" aria-hidden />
            <p className="flex-1 text-sm text-danger-700">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      {!failed && orders.length === 0 && (
        <EmptyState
          icon={PackageOpen}
          title={t('mp.orders.empty')}
          description={t('mp.orders.emptyHint')}
          action={
            <Link href="/app/marketplace">
              <Button>{t('mp.basket.continueShopping')}</Button>
            </Link>
          }
          bordered={false}
          className="py-14"
        />
      )}

      {orders.map((order) => {
        const lines = itemsByOrder.get(order.id) ?? [];
        const count = lines.length;
        return (
          <Card key={order.id} className="transition-shadow duration-300 ease-smooth hover:shadow-lg">
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-sm font-semibold">{order.order_number}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('mp.orders.placedOn', { date: formatDate(order.created_at) })}
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={orderStatusTone(order.status)}
                >
                  {order.fulfilment_method === 'COLLECTION' && order.status === 'DISPATCHED' ? 'Ready for collection'
                    : order.fulfilment_method === 'COLLECTION' && order.status === 'DELIVERED' ? 'Collected'
                    : order.fulfilment_method === 'DELIVERY' && order.status === 'DISPATCHED' ? 'Awaiting driver collection'
                    : order.fulfilment_method === 'DELIVERY' && order.status === 'OUT_FOR_DELIVERY' ? 'Dispatched'
                    : t(`mp.status.${order.status}`)}
                </Badge>
              </div>

              <div className="space-y-1.5">
                {lines.slice(0, 3).map((line) => (
                  <div key={line.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-muted-foreground">
                      {line.product_name} × {line.quantity}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatMoney(line.line_total, order.currency)}</span>
                  </div>
                ))}
                {count > 3 && (
                  <p className="text-xs text-muted-foreground">
                    + {count - 3} {t('mp.orders.itemsCountMany', { count: count - 3 })}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{order.fulfilment_method === 'COLLECTION' ? 'Collection progress' : 'Delivery progress'}</p>
                  <span className="text-xs font-medium text-primary">{order.status === 'CANCELLED' ? 'Cancelled' : order.status === 'DELIVERED' ? (order.fulfilment_method === 'COLLECTION' ? 'Collected' : 'Delivered') : order.status === 'OUT_FOR_DELIVERY' ? 'On the way' : order.status === 'DISPATCHED' ? (order.fulfilment_method === 'COLLECTION' ? 'Ready for collection' : 'Driver assignment') : order.status === 'PROCESSING' || order.status === 'CONFIRMED' ? 'Being prepared' : 'Order received'}</span>
                </div>
                {order.status === 'CANCELLED' ? (
                  <p className="text-sm text-muted-foreground">This order was cancelled. Open the order details if you need more information.</p>
                ) : (
                  <div className="grid grid-cols-4 gap-1.5">
                    {(order.fulfilment_method === 'COLLECTION'
                      ? ['Received', 'Preparing', 'Ready', 'Collected']
                      : ['Received', 'Preparing', 'Driver', 'Delivered']
                    ).map((step, index) => {
                      const activeStep = order.status === 'DELIVERED' ? 3
                        : order.status === 'OUT_FOR_DELIVERY' ? 3
                        : order.status === 'DISPATCHED' ? (order.fulfilment_method === 'COLLECTION' ? 2 : 2)
                        : order.status === 'PROCESSING' || order.status === 'CONFIRMED' ? 1 : 0;
                      const complete = index <= activeStep;
                      return <div key={step} className="space-y-1.5">
                        <div className={cn('h-1.5 rounded-full', complete ? 'bg-primary' : 'bg-border')} />
                        <p className={cn('text-[10px] leading-tight sm:text-xs', complete ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{step}</p>
                      </div>;
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <div className="text-sm">
                  <span className="text-muted-foreground">{t('mp.basket.total')}: </span>
                  <span className="font-display font-bold tabular-nums">
                    {formatMoney(order.total_amount, order.currency)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reordering === order.id}
                    onClick={() => reorder(order)}
                  >
                    {reordering === order.id ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    )}
                    {t('mp.orders.repeatOrder')}
                  </Button>
                  <Link href={`/app/marketplace/orders/${order.id}`}>
                    <Button size="sm">
                      {t('mp.orders.viewDetail')}
                      <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </Link>
                </div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
