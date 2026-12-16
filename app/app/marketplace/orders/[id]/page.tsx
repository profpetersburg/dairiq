'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, Loader2, AlertTriangle, PackageOpen, Truck, MapPin,
  CheckCircle2, XCircle, Store, CreditCard, Star,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useAuth } from '@/lib/auth-context';
import {
  fetchOrderItems, fetchOrderPayments, fetchOrderRating, submitOrderRating,
  formatMoney, formatQuantity, formatDate,
  orderStatusTone, BUYER_CANCELLABLE, BUYER_DISPUTABLE,
  type MarketplaceOrder, type OrderItem, type PaymentRecord, type OrderRating,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { OrderChat } from '@/components/order/order-chat';
import { RefundRequestPanel } from '@/components/marketplace/refund-request-panel';
import { BuyerDeliveryTracking } from '@/components/marketplace/buyer-delivery-tracking';

const TIMELINE: MarketplaceOrder['status'][] = [
  'PENDING_PAYMENT', 'PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED',
  'OUT_FOR_DELIVERY', 'DELIVERED',
];

/** Reasons a buyer can pick when reporting a problem, so the reviewer has a category. */
const DISPUTE_CATEGORIES = [
  'NOT_DELIVERED',
  'WRONG_ITEMS',
  'DAMAGED',
  'QUALITY',
  'QUANTITY',
  'EXPIRED',
  'OTHER',
] as const;

/** Read-only star display. */
function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('flex items-center gap-0.5', className)} aria-label={String(value)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn(
            'h-3.5 w-3.5',
            n <= Math.round(value) ? 'fill-gold-400 text-gold-400' : 'text-muted-foreground/40'
          )}
        />
      ))}
    </span>
  );
}

/** Star input. Keyboard reachable, with a title per star for screen readers. */
function StarPicker({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  label: (n: number) => string;
}) {
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          title={label(n)}
          aria-label={label(n)}
          aria-pressed={value === n}
          onClick={() => onChange(n)}
          className="rounded p-0.5 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Star
            className={cn(
              'h-6 w-6 transition-colors',
              n <= value ? 'fill-gold-400 text-gold-400' : 'text-muted-foreground/40'
            )}
          />
        </button>
      ))}
    </div>
  );
}

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id;
  const { t } = usePreferences();
  const { user } = useAuth();

  const [order, setOrder] = useState<MarketplaceOrder | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [supplierName, setSupplierName] = useState('');
  const [supplierPickupAddress, setSupplierPickupAddress] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [acting, setActing] = useState(false);
  const actingRef = useRef(false);
  const [showCancel, setShowCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [showDispute, setShowDispute] = useState(false);
  const [disputeCategory, setDisputeCategory] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeError, setDisputeError] = useState('');
  const [refundCase, setRefundCase] = useState<{ id: string; status: string; requested_amount: number; currency: string; resolution_method: string | null } | null>(null);
  const [walletCreditBusy, setWalletCreditBusy] = useState(false);

  const [existingRating, setExistingRating] = useState<OrderRating | null>(null);
  const [showReview, setShowReview] = useState(false);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewDeliveryRating, setReviewDeliveryRating] = useState(0);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [ratingError, setRatingError] = useState('');
  const [ratingSaving, setRatingSaving] = useState(false);

  const load = useCallback(async () => {
    if (!orderId || !user) return;
    setLoading(true);
    setFailed(false);
    try {
      const { data, error } = await supabase
        .from('marketplace_orders')
        .select('*')
        .eq('id', orderId)
        .eq('buyer_user_id', user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        setOrder(null);
        setLoading(false);
        return;
      }
      const record = data as MarketplaceOrder;
      setOrder(record);
      const { data: refundData } = await supabase.from('marketplace_refund_cases')
        .select('id,status,requested_amount,currency,resolution_method')
        .eq('order_id', record.id).maybeSingle();
      setRefundCase(refundData as typeof refundCase);

      const [lines, pays, sup, pickup] = await Promise.all([
        fetchOrderItems([record.id]),
        fetchOrderPayments([record.id]),
        supabase.rpc('marketplace_public_supplier', { p_supplier_id: record.supplier_id }),
        supabase.rpc('marketplace_public_supplier_pickup', { p_supplier_id: record.supplier_id }),
      ]);
      setItems(lines);
      setPayments(pays);
      const supplierRow = (sup.data as { trading_name: string | null; legal_name: string }[] | null)?.[0];
      setSupplierName(supplierRow?.trading_name || supplierRow?.legal_name || '');
      const pickupRow = (pickup.data as { physical_address: string | null; county: string | null; town: string | null }[] | null)?.[0];
      setSupplierPickupAddress([pickupRow?.physical_address, pickupRow?.town, pickupRow?.county].filter(Boolean).join(', '));

      // Reviews only exist once the order has arrived, so there is nothing to fetch before then.
      if (record.status === 'DELIVERED') {
        const mine = await fetchOrderRating(record.id);
        setExistingRating(mine);
      } else {
        setExistingRating(null);
      }
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [orderId, user]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!orderId) return;
    const channel = supabase
      .channel(`buyer-order-detail:${orderId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'marketplace_orders',
        filter: `id=eq.${orderId}`,
      }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [orderId, load]);

  const transition = async (status: MarketplaceOrder['status'], reason?: string) => {
    if (!order) return;
    if (actingRef.current) return;
    actingRef.current = true;
    setActing(true);
    const { error } = await supabase.rpc('transition_order_status', {
      p_order_id: order.id,
      p_new_status: status,
      p_reason: reason ?? null,
    });
    if (error) {
      toast.error(
        status === 'CANCELLED' ? t('mp.orders.cancelFailed')
          : status === 'DISPUTED' ? t('mp.orders.disputeFailed')
            : t('mp.orders.actionFailed')
      );
    } else {
      toast.success(
        status === 'CANCELLED' ? t('mp.orders.cancelled')
          : status === 'DISPUTED' ? t('mp.orders.disputeRaised')
            : t('mp.orders.confirmed')
      );
      setShowCancel(false);
      setCancelReason('');
      setShowDispute(false);
      setDisputeReason('');
      setDisputeCategory('');
      await load();
    }
    actingRef.current = false;
    setActing(false);
  };

  const submitDispute = async () => {
    if (!order) return;
    const detail = disputeReason.trim();
    if (!disputeCategory) {
      setDisputeError(t('mp.dispute.errorCategory'));
      return;
    }
    if (detail.length < 10) {
      setDisputeError(t('mp.dispute.errorDetail'));
      return;
    }
    const label = t(`mp.dispute.category.${disputeCategory}`);
    await transition('DISPUTED', `${label}: ${detail}`);
  };

  const openReview = () => {
    setReviewRating(existingRating?.rating ?? 0);
    setReviewDeliveryRating(existingRating?.delivery_rating ?? 0);
    setReviewTitle(existingRating?.title ?? '');
    setReviewComment(existingRating?.comment ?? '');
    setRatingError('');
    setShowReview(true);
  };

  const saveReview = async () => {
    if (!order) return;
    if (actingRef.current) return;
    if (reviewRating < 1) {
      setRatingError(t('mp.review.errorRating'));
      return;
    }
    actingRef.current = true;
    setRatingSaving(true);
    try {
      await submitOrderRating({
        orderId: order.id,
        rating: reviewRating,
        title: reviewTitle,
        comment: reviewComment,
        deliveryRating: reviewDeliveryRating > 0 ? reviewDeliveryRating : null,
      });
      toast.success(t('mp.review.saved'));
      setShowReview(false);
      await load();
    } catch {
      setRatingError(t('mp.review.errorSave'));
    }
    actingRef.current = false;
    setRatingSaving(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed || !order) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Link href="/app/marketplace/orders">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1.5">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('mp.orders.title')}
          </Button>
        </Link>
        <EmptyState
          icon={PackageOpen}
          title={t('mp.productNotFound')}
          description={t('mp.productNotFoundHint')}
          bordered={false}
          className="py-14"
        />
      </div>
    );
  }

  const settledPayment = payments.find((p) => p.status === 'SUCCEEDED') ?? payments[0] ?? null;
  const timelineIndex = TIMELINE.indexOf(order.status);
  const canCancel = BUYER_CANCELLABLE.includes(order.status);
  const canDispute = BUYER_DISPUTABLE.includes(order.status);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/app/marketplace/orders">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t('mp.orders.title')}
        </Button>
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">{t('mp.orders.detailTitle')}</h1>
          <p className="mt-0.5 font-mono text-sm text-muted-foreground" data-numeric>{order.order_number}</p>
          <p className="text-xs text-muted-foreground">
            {t('mp.orders.placedOn', { date: formatDate(order.created_at) })}
          </p>
        </div>
        <Badge variant="outline" className={cn('text-sm', orderStatusTone(order.status))}>
          {order.fulfilment_method === 'COLLECTION' && order.status === 'DISPATCHED' ? 'Ready for collection'
            : order.fulfilment_method === 'COLLECTION' && order.status === 'DELIVERED' ? 'Collected'
            : order.fulfilment_method === 'DELIVERY' && order.status === 'DISPATCHED' ? 'Awaiting driver collection'
            : order.fulfilment_method === 'DELIVERY' && order.status === 'OUT_FOR_DELIVERY' ? 'Dispatched'
            : t(`mp.status.${order.status}`)}
        </Badge>
      </div>

      {order.status === 'PENDING_PAYMENT' && (
        <Card className="border-gold-500/30 bg-gold-50" role="alert">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-gold-700" aria-hidden />
            <p className="flex-1 text-sm text-gold-900">{t('mp.orders.awaitingPayment')}</p>
            <Link href={`/app/marketplace/checkout?order=${order.id}`}>
              <Button size="sm">{t('mp.checkout.payNow')}</Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {order.status === 'DISPUTED' && (
        <Card className="border-danger-500/25 bg-danger-50" role="alert">
          <CardContent className="flex flex-wrap items-start gap-3 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger-600" aria-hidden />
            <div className="flex-1 space-y-1">
              <p className="text-sm font-medium text-danger-900">{t('mp.dispute.bannerTitle')}</p>
              <p className="text-sm text-danger-700">{t('mp.dispute.bannerBody')}</p>
              {order.dispute_reason && (
                <p className="text-xs text-danger-700">
                  <span className="font-medium">{t('mp.dispute.yourReport')}: </span>
                  {order.dispute_reason}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {order.status === 'REFUND_PENDING' && (
        <Card className="border-gold-500/30 bg-gold-50" role="alert">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-gold-700" aria-hidden />
            <p className="flex-1 text-sm text-gold-900">{t('mp.dispute.refundPending')}</p>
          </CardContent>
        </Card>
      )}

      {order.status === 'CANCELLED' && refundCase && (
        <Card className="border-brand-200 bg-brand-50/60">
          <CardContent className="space-y-3 p-4">
            <div>
              <p className="font-semibold text-sm">Refund for cancelled order</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Eligible amount: {formatMoney(Number(refundCase.requested_amount), refundCase.currency)}.
                {refundCase.status === 'WALLET_CREDITED'
                  ? ' This amount is now available in your DairiQ marketplace wallet.'
                  : refundCase.resolution_method === 'ORIGINAL_PAYMENT'
                    ? ' Your original-payment refund is with the DairiQ team for processing.'
                    : ' You can use this amount in your DairiQ wallet for another order, or leave it in the admin refund queue for review of the original payment.'}
              </p>
            </div>
            {['REQUESTED','UNDER_REVIEW','SUPPLIER_RESPONSE_REQUIRED','FAILED'].includes(refundCase.status) && !refundCase.resolution_method && (
              <Button disabled={walletCreditBusy} onClick={async () => {
                setWalletCreditBusy(true);
                const { error: creditError } = await supabase.rpc('credit_marketplace_refund_to_wallet', { p_case_id: refundCase.id });
                if (creditError) toast.error(creditError.message || 'Could not credit your wallet.');
                else { toast.success('Refund credited to your DairiQ wallet.'); await load(); }
                setWalletCreditBusy(false);
              }}>
                {walletCreditBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Add {formatMoney(Number(refundCase.requested_amount), refundCase.currency)} to my wallet
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <RefundRequestPanel orderId={order.id} orderStatus={order.status} totalAmount={Number(order.total_amount)} currency={order.currency} mode="buyer" />

      {timelineIndex >= 0 && order.status !== 'CANCELLED' && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="h-4 w-4 text-primary" aria-hidden />
              {t('mp.orders.timeline')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-center gap-1.5">
              {TIMELINE.map((step, index) => (
                <div key={step} className="flex items-center gap-1.5">
                  <div
                    className={cn(
                      'flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs',
                      index <= timelineIndex
                        ? 'border-brand-200 bg-brand-50 text-brand-700'
                        : 'border-border bg-muted/40 text-muted-foreground'
                    )}
                  >
                    {index < timelineIndex ? (
                      <CheckCircle2 className="h-3 w-3" aria-hidden />
                    ) : index === timelineIndex ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                    ) : null}
                    {order.fulfilment_method === 'COLLECTION' && step === 'DISPATCHED' ? 'Ready for collection'
                      : order.fulfilment_method === 'COLLECTION' && step === 'DELIVERED' ? 'Collected'
                      : order.fulfilment_method === 'DELIVERY' && step === 'DISPATCHED' ? 'Ready for driver collection'
                      : order.fulfilment_method === 'DELIVERY' && step === 'OUT_FOR_DELIVERY' ? 'Dispatched'
                      : t(`mp.status.${step}`)}
                  </div>
                  {index < TIMELINE.length - 1 && (
                    <span className="text-muted-foreground/40">—</span>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <BuyerDeliveryTracking orderId={order.id} fulfilmentMethod={order.fulfilment_method} orderStatus={order.status} />

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.orders.items')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.map((line) => (
                <div key={line.id} className="flex items-start justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{line.product_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatQuantity(line.quantity)} × {formatMoney(line.unit_price, order.currency)}
                      {line.unit ? ` ${t('mp.perUnit', { unit: line.unit })}` : ''}
                    </p>
                    {line.promotion_name && (
                      <Badge variant="secondary" className="mt-1 text-xs">
                        {line.promotion_name}
                      </Badge>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-medium tabular-nums">{formatMoney(line.line_total, order.currency)}</p>
                    {Number(line.discount_amount) > 0 && (
                      <p className="text-xs text-leaf-700" data-numeric>
                        −{formatMoney(line.discount_amount, order.currency)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <MapPin className="h-4 w-4 text-primary" aria-hidden />
                {t('mp.orders.deliveryTo')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {order.fulfilment_method === 'COLLECTION' ? (
                <div className="rounded-tile border border-brand-200 bg-brand-50 px-3 py-3 text-sm text-brand-800">
                  <p className="font-semibold">Self-collection selected</p>
                  <p className="mt-1">No delivery fee was charged. The supplier will confirm when your order is ready for collection.</p>
                  {supplierPickupAddress && <p className="mt-2 font-medium">Collection point: {supplierPickupAddress}</p>}
                </div>
              ) : <p>{order.delivery_address || '—'}</p>}
              {order.fulfilment_method === 'DELIVERY' && order.delivery_distance_km != null && <p className="text-xs text-muted-foreground">Road distance: {Number(order.delivery_distance_km).toFixed(2)} km</p>}
              {order.fulfilment_method === 'DELIVERY' && order.selected_vehicle_type && <p className="text-xs text-muted-foreground">Selected vehicle: {order.selected_vehicle_type.replaceAll('_', ' ')}{order.delivery_weight_kg != null ? ` · Load: ${Number(order.delivery_weight_kg).toFixed(1)} kg` : ''}{order.delivery_volume_litres != null ? ` · Volume: ${Number(order.delivery_volume_litres).toFixed(1)} litres` : ''}</p>}
              {order.fulfilment_method === 'DELIVERY' && order.delivery_instructions && (
                <p className="text-xs text-muted-foreground">{order.delivery_instructions}</p>
              )}
              {order.fulfilment_method === 'DELIVERY' && order.delivery_lat != null && order.delivery_lng != null && (
                <p className="font-mono text-xs text-muted-foreground">
                  {Number(order.delivery_lat).toFixed(5)}, {Number(order.delivery_lng).toFixed(5)}
                </p>
              )}
              {order.fulfilment_method === 'DELIVERY' && ['DISPATCHED', 'OUT_FOR_DELIVERY'].includes(order.status) && (
                <Button asChild size="sm" className="mt-1 w-full sm:w-auto">
                  <Link href="/app/marketplace/deliveries">
                    <Truck className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    {t('mp.trk.trackDelivery')}
                  </Link>
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard className="h-4 w-4 text-primary" aria-hidden />
                {t('mp.orders.paymentTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {settledPayment ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('mp.orders.paymentMethod')}</span>
                    <span>{settledPayment.method}</span>
                  </div>
                  {settledPayment.provider_ref && (
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">{t('mp.orders.paymentRef')}</span>
                      <span className="font-mono text-xs">{settledPayment.provider_ref}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{t('mp.orders.paymentTitle')}</span>
                    <Badge variant="outline" className="text-xs">{settledPayment.status}</Badge>
                  </div>
                  {settledPayment.verified_at && (
                    <p className="text-xs text-muted-foreground">
                      {t('mp.orders.paidOn', { date: formatDate(settledPayment.verified_at) })}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground">{t('mp.orders.notPaid')}</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="lg:sticky lg:top-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.checkout.summaryTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.basket.subtotal')}</span>
                  <span className="tabular-nums">{formatMoney(order.subtotal, order.currency)}</span>
                </div>
                {Number(order.discount_total) > 0 && (
                  <div className="flex items-center justify-between text-leaf-700">
                    <span>{t('mp.basket.discount')}</span>
                    <span className="tabular-nums" data-numeric>−{formatMoney(order.discount_total, order.currency)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{order.fulfilment_method === 'COLLECTION' ? 'Collection' : t('mp.basket.delivery')}</span>
                  <span className="tabular-nums">{order.fulfilment_method === 'COLLECTION' ? 'No charge' : formatMoney(order.delivery_fee, order.currency)}</span>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <span className="font-semibold">{t('mp.basket.total')}</span>
                  <span className="font-display text-lg font-bold tabular-nums" data-numeric>
                    {formatMoney(order.total_amount, order.currency)}
                  </span>
                </div>
                                {Number((order as MarketplaceOrder & { wallet_applied_amount?: number }).wallet_applied_amount ?? 0) > 0 && (
                  <div className="flex items-center justify-between text-leaf-700">
                    <span>DairiQ wallet applied</span>
                    <span className="tabular-nums">−{formatMoney(Number((order as MarketplaceOrder & { wallet_applied_amount?: number }).wallet_applied_amount), order.currency)}</span>
                  </div>
                )}
              </div>

              {supplierName && (
                <div className="flex items-center gap-2 rounded-tile border border-border px-3 py-2 text-sm">
                  <Store className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  <Link
                    href={`/app/marketplace/supplier/${order.supplier_id}`}
                    className="truncate font-medium hover:underline"
                  >
                    {supplierName}
                  </Link>
                </div>
              )}

              <div className="space-y-2 pt-1">
                {canCancel && (
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={acting}
                    onClick={() => setShowCancel(true)}
                  >
                    <XCircle className="mr-1.5 h-4 w-4" aria-hidden />
                    {t('mp.orders.cancel')}
                  </Button>
                )}
                {canDispute && (
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={acting}
                    onClick={() => {
                      setDisputeCategory('');
                      setDisputeReason('');
                      setDisputeError('');
                      setShowDispute(true);
                    }}
                  >
                    <AlertTriangle className="mr-1.5 h-4 w-4" aria-hidden />
                    {t('mp.dispute.reportProblem')}
                  </Button>
                )}
                {order.status === 'DELIVERED' && (
                  <Button
                    variant={existingRating ? 'outline' : 'default'}
                    className="w-full"
                    disabled={acting}
                    onClick={openReview}
                  >
                    <Star className="mr-1.5 h-4 w-4" aria-hidden />
                    {existingRating ? t('mp.review.editReview') : t('mp.review.leaveReview')}
                  </Button>
                )}
              </div>

              {existingRating && (
                <div className="space-y-1.5 rounded-tile border border-border px-3 py-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">{t('mp.review.yourRating')}</span>
                    <Stars value={existingRating.rating} />
                  </div>
                  {existingRating.comment && (
                    <p className="text-xs text-muted-foreground">{existingRating.comment}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <OrderChat orderId={order.id} />

      {showReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowReview(false)} />
          <Card className="relative w-full max-w-md">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.review.title')}</CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.review.subtitle')}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label>{t('mp.review.productRating')}</Label>
                <StarPicker
                  value={reviewRating}
                  onChange={setReviewRating}
                  label={(n) => t(`mp.review.star.${n}`)}
                />
              </div>

              <div className="space-y-1.5">
                <Label>{t('mp.review.deliveryRating')}</Label>
                <StarPicker
                  value={reviewDeliveryRating}
                  onChange={setReviewDeliveryRating}
                  label={(n) => t(`mp.review.star.${n}`)}
                />
                <p className="text-xs text-muted-foreground">{t('mp.review.deliveryHint')}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rev-title">{t('mp.review.reviewTitle')}</Label>
                <Input
                  id="rev-title"
                  value={reviewTitle}
                  maxLength={120}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  placeholder={t('mp.review.titlePlaceholder')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rev-comment">{t('mp.review.comment')}</Label>
                <Textarea
                  id="rev-comment"
                  rows={4}
                  value={reviewComment}
                  maxLength={2000}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder={t('mp.review.commentPlaceholder')}
                />
              </div>

              {ratingError && (
                <div className="flex items-start gap-2 rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2" role="alert">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-600" aria-hidden />
                  <p className="text-xs text-danger-700">{ratingError}</p>
                </div>
              )}
            </CardContent>
            <div className="flex justify-end gap-2 border-t border-border p-4">
              <Button variant="ghost" onClick={() => setShowReview(false)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={saveReview} disabled={ratingSaving}>
                {ratingSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('mp.review.submit')}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {showCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowCancel(false)} />
          <Card className="relative w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="font-semibold">{t('mp.orders.cancel')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('mp.orders.cancelPrompt')}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cancelReason">{t('mp.orders.cancelReason')}</Label>
                <Textarea
                  id="cancelReason"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  rows={2}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setShowCancel(false)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  disabled={acting}
                  onClick={() => transition('CANCELLED', cancelReason || undefined)}
                >
                  {acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t('mp.orders.cancel')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {showDispute && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setShowDispute(false)} />
          <Card className="relative w-full max-w-md">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-danger-600" aria-hidden />
                {t('mp.dispute.title')}
              </CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.dispute.subtitle')}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="dispute-category">{t('mp.dispute.categoryLabel')}</Label>
                <Select value={disputeCategory} onValueChange={setDisputeCategory}>
                  <SelectTrigger id="dispute-category">
                    <SelectValue placeholder={t('mp.dispute.categoryPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {DISPUTE_CATEGORIES.map((key) => (
                      <SelectItem key={key} value={key}>
                        {t(`mp.dispute.category.${key}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dispute-detail">{t('mp.dispute.detailLabel')}</Label>
                <Textarea
                  id="dispute-detail"
                  rows={4}
                  value={disputeReason}
                  maxLength={1000}
                  onChange={(e) => {
                    setDisputeReason(e.target.value);
                    if (disputeError) setDisputeError('');
                  }}
                  placeholder={t('mp.dispute.detailPlaceholder')}
                />
                <p className="text-xs text-muted-foreground">{t('mp.dispute.detailHint')}</p>
              </div>

              <div className="rounded-tile border border-gold-500/30 bg-gold-50 px-3 py-2">
                <p className="text-xs text-gold-900">{t('mp.dispute.settlementNote')}</p>
              </div>

              {disputeError && (
                <div className="flex items-start gap-2 rounded-tile border border-danger-500/25 bg-danger-50 px-3 py-2" role="alert">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger-600" aria-hidden />
                  <p className="text-xs text-danger-700">{disputeError}</p>
                </div>
              )}
            </CardContent>
            <div className="flex justify-end gap-2 border-t border-border p-4">
              <Button variant="ghost" onClick={() => setShowDispute(false)}>
                {t('common.cancel')}
              </Button>
              <Button variant="destructive" disabled={acting} onClick={submitDispute}>
                {acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('mp.dispute.submit')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
