'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, Loader2, AlertTriangle, PackageOpen, Truck, MapPin,
  CheckCircle2, XCircle, CreditCard, User, Navigation,
  ExternalLink, Bike,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchOrderItems, fetchOrderPayments, fetchAssignments, fetchDeliveryProof,
  fetchDeliveryLocations, fetchSupplierDrivers, fetchNearbySupplierDrivers, assignOrderToDriver,
  deliveryProofUrl,
  vehicleLabelKey,
  formatMoney, formatQuantity, formatDate,
  orderStatusTone, assignmentStatusTone,
  SUPPLIER_NEXT_STATUS,
  type MarketplaceOrder, type OrderItem, type PaymentRecord,
  type DeliveryAssignment, type DeliveryProof, type DriverLocationPoint,
  type SupplierDriver,
} from '@/lib/marketplace';
import { OrderChat } from '@/components/order/order-chat';
import { RefundRequestPanel } from '@/components/marketplace/refund-request-panel';
import { DeliveryRouteMap } from '@/components/driver/delivery-route-map';
import { cn } from '@/lib/utils';

const TIMELINE: MarketplaceOrder['status'][] = [
  'PENDING_PAYMENT', 'PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED',
  'OUT_FOR_DELIVERY', 'DELIVERED',
];

const SUPPLIER_ADVANCE_KEY: Record<string, string> = {
  ACCEPTED: 'accept',
  PREPARING: 'prepare',
  DISPATCHED: 'dispatch',
  OUT_FOR_DELIVERY: 'outForDelivery',
  DELIVERED: 'deliver',
};

export default function SupplierOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id;
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [order, setOrder] = useState<MarketplaceOrder | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [buyerEmail, setBuyerEmail] = useState('');
  const [assignment, setAssignment] = useState<DeliveryAssignment | null>(null);
  const [proof, setProof] = useState<DeliveryProof | null>(null);
  const [tracking, setTracking] = useState<DriverLocationPoint[] | null>(null);
  const [drivers, setDrivers] = useState<SupplierDriver[]>([]);
  const [nearbyDrivers, setNearbyDrivers] = useState<SupplierDriver[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [acting, setActing] = useState(false);
  const actingRef = useRef(false);
  const [showCancel, setShowCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignDriverId, setAssignDriverId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');
  const [assignError, setAssignError] = useState('');

  const load = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setFailed(false);
    try {
      let query = supabase
        .from('marketplace_orders')
        .select('*')
        .eq('id', orderId);
      if (supplier?.id) {
        query = query.eq('supplier_id', supplier.id);
      }
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      if (!data) {
        setOrder(null);
        setLoading(false);
        return;
      }
      const record = data as MarketplaceOrder;
      setOrder(record);

      const [lines, pays, driverRows, nearbyDriverRows, assignmentRows] = await Promise.all([
        fetchOrderItems([record.id]),
        fetchOrderPayments([record.id]),
        fetchSupplierDrivers(),
        fetchNearbySupplierDrivers(),
        fetchAssignments([record.id]),
      ]);
      setItems(lines);
      setPayments(pays);
      setDrivers(driverRows);
      setNearbyDrivers(nearbyDriverRows);
      const activeAssignment = assignmentRows.find((a) =>
        ['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED'].includes(a.status)
      ) ?? assignmentRows[0] ?? null;
      setAssignment(activeAssignment);

      if (activeAssignment) {
        const proofRows = await fetchDeliveryProof([activeAssignment.id]);
        setProof(proofRows[0] ?? null);
      } else {
        setProof(null);
      }

      if (record.buyer_user_id) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('email')
          .eq('id', record.buyer_user_id)
          .maybeSingle();
        setBuyerEmail(profile?.email ?? '');
      }
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [orderId, supplier]);

  useEffect(() => {
    load();
  }, [load]);

  const eligibleDrivers = useMemo(
    () => nearbyDrivers.filter(
      (d) => (d.relationship_status === 'ACTIVE' || d.relationship_status === 'MARKETPLACE_POOL') && d.verification_status === 'VERIFIED' && d.availability === 'AVAILABLE' && d.live_assignments === 0 && (!order?.selected_vehicle_type || d.vehicle_type === order.selected_vehicle_type)
    ),
    [nearbyDrivers, order?.selected_vehicle_type]
  );

  const advance = async (next: MarketplaceOrder['status'], reason?: string) => {
    if (!order) return;
    if (actingRef.current) return;
    actingRef.current = true;
    setActing(true);
    const { error } = await supabase.rpc('transition_order_status', {
      p_order_id: order.id,
      p_new_status: next,
      p_reason: reason ?? null,
    });
    if (error) {
      toast.error(
        next === 'CANCELLED' ? t('mp.orders.cancelFailed') : t('mp.sord.actionFailed')
      );
    } else {
      toast.success(
        next === 'CANCELLED' ? t('mp.orders.cancelled') : t('mp.sord.advanced')
      );
      setShowCancel(false);
      setCancelReason('');
      await load();
    }
    actingRef.current = false;
    setActing(false);
  };

  const assign = async () => {
    if (!order) return;
    if (actingRef.current) return;
    setAssignError('');
    if (!assignDriverId) {
      setAssignError(t('mp.sd.selectDriverPlaceholder'));
      return;
    }
    actingRef.current = true;
    setActing(true);
    try {
      await assignOrderToDriver({
        orderId: order.id,
        driverId: assignDriverId,
        notes: assignNotes.trim() || undefined,
        estimatedArrivalAt: null,
        distanceKm: order.fulfilment_method === 'DELIVERY' ? order.delivery_distance_km : null,
      });
      toast.success(t('mp.sd.assigned'));
      setAssignOpen(false);
      setAssignDriverId('');
      setAssignNotes('');
      await load();
    } catch {
      setAssignError(t('mp.sd.assignFailed'));
    }
    actingRef.current = false;
    setActing(false);
  };

  const loadTracking = async () => {
    if (!assignment) return;
    try {
      const points = await fetchDeliveryLocations(assignment.id);
      setTracking(points);
    } catch {
      toast.error(t('mp.loadFailed'));
    }
  };

  if (supplierLoading || loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (failed || !order) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Link href="/app/supplier/orders">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1.5">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('mp.sord.title')}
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

  if (supplier && order.supplier_id !== supplier.id) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Link href="/app/supplier/orders">
          <Button variant="ghost" size="sm" className="-ml-2 gap-1.5">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('mp.sord.title')}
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
  const next = SUPPLIER_NEXT_STATUS[order.status];
  const isAwaitingPayment = order.status === 'PENDING_PAYMENT';
  const canReject = ['PAID', 'ACCEPTED', 'PREPARING', 'DISPATCHED'].includes(order.status);
  const driverName = assignment
    ? drivers.find((d) => d.driver_id === assignment.driver_id)?.full_name ?? ''
    : '';

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/app/supplier/orders">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1.5">
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t('mp.sord.title')}
        </Button>
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {t('mp.sord.detailTitle')}
          </h1>
          <p className="mt-0.5 font-mono text-sm text-muted-foreground" data-numeric>
            {order.order_number}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('mp.orders.placedOn', { date: formatDate(order.created_at) })}
          </p>
        </div>
        <Badge variant="outline" className={cn('text-sm', orderStatusTone(order.status))}>
          {order.fulfilment_method === 'COLLECTION' && order.status === 'DISPATCHED' ? 'Ready for collection' : order.fulfilment_method === 'COLLECTION' && order.status === 'DELIVERED' ? 'Collected' : t(`mp.status.${order.status}`)}
        </Badge>
      </div>

      {isAwaitingPayment && (
        <Card className="border-gold-500/30 bg-gold-50" role="alert">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-gold-700" aria-hidden />
            <p className="flex-1 text-sm text-gold-900">{t('mp.sord.awaitingPayment')}</p>
          </CardContent>
        </Card>
      )}

      {order.status === 'CANCELLED' && order.cancellation_reason && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-start gap-3 p-4">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden />
            <div>
              <p className="text-sm font-medium text-destructive">{t('mp.orders.cancelled')}</p>
              <p className="text-sm text-muted-foreground">{order.cancellation_reason}</p>
            </div>
          </CardContent>
        </Card>
      )}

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
                    {order.fulfilment_method === 'COLLECTION' && step === 'DISPATCHED' ? 'Ready for collection' : order.fulfilment_method === 'COLLECTION' && step === 'DELIVERED' ? 'Collected' : t(`mp.status.${step}`)}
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

      <RefundRequestPanel orderId={order.id} orderStatus={order.status} totalAmount={Number(order.total_amount)} currency={order.currency} mode="supplier" />

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.orders.items')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.map((line) => (
                <div
                  key={line.id}
                  className="flex items-start justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
                >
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
                    <p className="text-sm font-medium tabular-nums">
                      {formatMoney(line.line_total, order.currency)}
                    </p>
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
                <User className="h-4 w-4 text-primary" aria-hidden />
                {t('mp.sord.buyer')}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {buyerEmail && (
                <p className="text-muted-foreground">{buyerEmail}</p>
              )}
              <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p>{order.fulfilment_method === 'COLLECTION' ? 'Buyer will collect from your supplier location.' : order.delivery_address || '—'}</p>
                  {order.fulfilment_method === 'COLLECTION' ? <p className="mt-1 text-xs text-muted-foreground">No driver assignment is required. Confirm when the order is ready, then mark it collected after handover.</p> : order.delivery_instructions && (
                    <p className="mt-1 text-xs text-muted-foreground">{order.delivery_instructions}</p>
                  )}
                  {order.fulfilment_method === 'DELIVERY' && order.delivery_distance_km != null && <p className="mt-1 text-xs text-muted-foreground">Road distance: {Number(order.delivery_distance_km).toFixed(2)} km</p>}
                  {order.fulfilment_method !== 'COLLECTION' && order.delivery_lat != null && order.delivery_lng != null && (
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      {Number(order.delivery_lat).toFixed(5)}, {Number(order.delivery_lng).toFixed(5)}
                    </p>
                  )}
                </div>
              </div>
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

          {assignment && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Bike className="h-4 w-4 text-primary" aria-hidden />
                  {t('mp.sord.deliveryAssignment')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{driverName}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('mp.sord.feeToDriver')}:{' '}
                      {assignment.fee_to_driver != null
                        ? formatMoney(assignment.fee_to_driver, order.currency)
                        : '—'}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn('text-xs', assignmentStatusTone(assignment.status))}
                  >
                    {t(`mp.drv.status.${assignment.status}`)}
                  </Badge>
                </div>

                {proof && (
                  <div className="rounded-md border border-border bg-muted/40 p-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {t('mp.sord.deliveryProof')}
                    </p>
                    <p className="mt-1 text-sm">
                      {t(`mp.drv.proof.${proof.proof_type}`)}
                    </p>
                    {proof.recipient_name && (
                      <p className="text-xs text-muted-foreground">
                        {proof.recipient_name}
                        {proof.recipient_relationship ? ` · ${proof.recipient_relationship}` : ''}
                      </p>
                    )}
                    {(proof.photo_path || proof.signature_path) && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-2"
                        onClick={async () => {
                          const path = proof.photo_path ?? proof.signature_path;
                          if (!path) return;
                          const url = await deliveryProofUrl(path);
                          if (url) window.open(url, '_blank', 'noopener,noreferrer');
                          else toast.error(t('mp.loadFailed'));
                        }}
                      >
                        <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                        {t('mp.sord.viewProof')}
                      </Button>
                    )}
                  </div>
                )}

                {['ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(assignment.status) && (
                  <DeliveryRouteMap
                    assignmentId={assignment.id}
                    destinationLat={order.delivery_lat}
                    destinationLng={order.delivery_lng}
                    destinationAddress={order.delivery_address}
                  />
                )}

                {['ACCEPTED', 'IN_TRANSIT'].includes(assignment.status) && (
                  <div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={loadTracking}
                      disabled={!!acting}
                    >
                      <Navigation className="mr-1.5 h-3.5 w-3.5" />
                      {t('mp.trk.trackDelivery')}
                    </Button>
                    {tracking && tracking.length > 0 && (
                      <div className="mt-3 space-y-1">
                        {tracking.slice(-5).reverse().map((pt, i) => (
                          <p key={i} className="font-mono text-xs text-muted-foreground">
                            {Number(pt.latitude).toFixed(5)}, {Number(pt.longitude).toFixed(5)}
                            {pt.recorded_at && ` · ${formatDate(pt.recorded_at)}`}
                          </p>
                        ))}
                      </div>
                    )}
                    {tracking && tracking.length === 0 && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        {t('mp.sord.noTrackingPoints')}
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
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
                    <span className="tabular-nums" data-numeric>
                      −{formatMoney(order.discount_total, order.currency)}
                    </span>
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
              </div>

              <div className="space-y-1.5 rounded-tile border border-border px-3 py-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('mp.sord.commission')}</span>
                  <span className="tabular-nums text-destructive">
                    −{formatMoney(order.commission_amount, order.currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-1.5">
                  <span className="font-semibold">{t('mp.sord.yourEarnings')}</span>
                  <span className="font-display text-base font-bold tabular-nums text-leaf-700" data-numeric>
                    {formatMoney(order.supplier_payable, order.currency)}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                {!isAwaitingPayment && next && (
                  <Button
                    className="w-full"
                    disabled={acting}
                    onClick={() => advance(next)}
                  >
                    {acting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="mr-1.5 h-4 w-4" />
                    )}
                    {order.fulfilment_method === 'COLLECTION' && next === 'DISPATCHED' ? 'Mark ready for collection' : order.fulfilment_method === 'COLLECTION' && next === 'DELIVERED' ? 'Mark collected' : t(`mp.sord.${SUPPLIER_ADVANCE_KEY[next]}`)}
                  </Button>
                )}

                {order.fulfilment_method !== 'COLLECTION' && !isAwaitingPayment && !assignment && eligibleDrivers.length > 0 &&
                  ['ACCEPTED', 'PREPARING', 'DISPATCHED'].includes(order.status) && (
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => { setAssignOpen(true); setAssignError(''); }}
                  >
                    <Bike className="mr-1.5 h-4 w-4" />
                    {t('mp.sord.assignDriver')}
                  </Button>
                )}

                {canReject && (
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={acting}
                    onClick={() => setShowCancel(true)}
                  >
                    <XCircle className="mr-1.5 h-4 w-4" />
                    {t('mp.orders.cancel')}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <OrderChat orderId={order.id} />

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
                <Label htmlFor="cancel-reason">{t('mp.orders.cancelReason')}</Label>
                <Textarea
                  id="cancel-reason"
                  rows={2}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setShowCancel(false)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="destructive"
                  disabled={acting}
                  onClick={() => advance('CANCELLED', cancelReason || undefined)}
                >
                  {acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t('mp.orders.cancel')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {assignOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setAssignOpen(false)} />
          <Card className="relative w-full max-w-md">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{t('mp.sord.assignDriver')}</CardTitle>
              <p className="text-sm text-muted-foreground">{t('mp.sord.assignDriverHint')}</p>
            </CardHeader>
            <CardContent className="space-y-4">
              {eligibleDrivers.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('mp.sd.noEligibleDrivers')}</p>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label>{t('mp.sd.selectDriver')}</Label>
                    <div className="space-y-2">
                      {eligibleDrivers.map((d) => (
                        <button
                          key={d.driver_id}
                          type="button"
                          onClick={() => setAssignDriverId(d.driver_id)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors',
                            assignDriverId === d.driver_id
                              ? 'border-primary bg-primary/5'
                              : 'border-border hover:bg-muted/50'
                          )}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{d.full_name}</p>
                            <p className="text-xs text-muted-foreground">
                              {t(vehicleLabelKey(d.vehicle_type))}
                              {d.completed_deliveries > 0 && ` · ${d.completed_deliveries} ${t('mp.sord.completedDeliveries')}`}
                            </p>
                          </div>
                          {assignDriverId === d.driver_id && (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                    <p className="font-medium">Automatic driver earnings</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {order.delivery_distance_km != null
                        ? `Calculated from the buyer's ${Number(order.delivery_distance_km).toFixed(2)} km road route and the selected driver's vehicle pricing.`
                        : 'A valid road distance is required before assigning a driver.'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="assign-notes">{t('mp.sord.assignmentNotes')}</Label>
                    <Textarea
                      id="assign-notes"
                      rows={2}
                      value={assignNotes}
                      onChange={(e) => setAssignNotes(e.target.value)}
                    />
                  </div>

                  {assignError && (
                    <p className="text-sm text-destructive">{assignError}</p>
                  )}
                </>
              )}
            </CardContent>
            <div className="flex justify-end gap-2 border-t border-border p-4">
              <Button variant="ghost" onClick={() => setAssignOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={assign} disabled={acting || eligibleDrivers.length === 0}>
                {acting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('mp.sord.confirmAssignment')}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
