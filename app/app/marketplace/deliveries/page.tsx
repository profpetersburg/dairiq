'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Truck, Loader2, AlertTriangle, MapPin, PackageSearch, Navigation, RefreshCw,
  Clock, CheckCircle2, XCircle, Package, User,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import {
  fetchBuyerActiveDeliveries, fetchBuyerOrderTracking,
  assignmentStatusTone, formatMoney, formatDate,
  type BuyerDeliveryRow, type BuyerTracking,
} from '@/lib/marketplace';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';
import { BuyerLiveTrackingMap } from '@/components/marketplace/buyer-live-tracking-map';

/** Poll interval for the tracking map while a delivery is underway. */
const TRACKING_POLL_MS = 10000;

type TrackState = {
  tracking: BuyerTracking | null;
  loading: boolean;
  error: string;
};

export default function DeliveriesPage() {
  const { t } = usePreferences();

  const [deliveries, setDeliveries] = useState<BuyerDeliveryRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [track, setTrack] = useState<TrackState>({ tracking: null, loading: false, error: '' });
  const notifiedAssignments = useRef<Set<string>>(new Set());
  const notifiedConfirmedAssignments = useRef<Set<string>>(new Set());
  const [orderId, setOrderId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setDeliveries(await fetchBuyerActiveDeliveries());
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadTracking = useCallback(async (id: string) => {
    setTrack((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const tracking = await fetchBuyerOrderTracking(id);
      setTrack({ tracking, loading: false, error: '' });
    } catch {
      setTrack({ tracking: null, loading: false, error: t('mp.trk.loadFailed') });
    }
  }, [t]);

  // Keep polling live assignments even when GPS is temporarily stale, so tracking recovers.
  useEffect(() => {
    if (!orderId || !track.tracking?.assignment_status ||
        !['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(track.tracking.assignment_status)) return;
    const interval = setInterval(() => loadTracking(orderId), TRACKING_POLL_MS);
    return () => clearInterval(interval);
  }, [orderId, track.tracking?.assignment_status, loadTracking]);

  const openTracking = (id: string) => {
    setOrderId(id);
    loadTracking(id);
  };
  // Refresh buyer status badges and journey stage when the order or assignment changes.
  useEffect(() => {
    const refresh = () => {
      void load();
      if (orderId) void loadTracking(orderId);
    };
    const channel = supabase
      .channel(`buyer-live-delivery-status:${orderId ?? 'list'}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'marketplace_orders',
      }, refresh)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'delivery_assignments',
      }, (payload) => {
        const assignment = payload.new as { id?: string; status?: string };
        if (assignment.id && assignment.status === 'ACCEPTED' && !notifiedConfirmedAssignments.current.has(assignment.id)) {
          notifiedConfirmedAssignments.current.add(assignment.id);
          toast.success('Your driver is confirmed', {
            description: 'Your driver has accepted the delivery. Open tracking to see their details and journey.',
          });
        }
        refresh();
      })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'delivery_assignments',
      }, (payload) => {
        const assignment = payload.new as { id?: string };
        if (assignment.id && !notifiedAssignments.current.has(assignment.id)) {
          notifiedAssignments.current.add(assignment.id);
          toast('DairiQ is finding your driver', {
            description: 'A nearby suitable driver has been sent the delivery request.',
          });
        }
        refresh();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load, loadTracking, orderId]);


  const closeTracking = () => {
    setOrderId(null);
    setTrack({ tracking: null, loading: false, error: '' });
  };

  const active = useMemo(
    () => deliveries?.filter((d) => d.assignment_status && !['COMPLETED', 'DECLINED', 'FAILED', 'CANCELLED'].includes(d.assignment_status)) ?? [],
    [deliveries]
  );

  if (failed) {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <PageHeading t={t} />
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
        <HistoryLink />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeading t={t} />

      {deliveries === null ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : deliveries.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <PackageSearch className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">{t('mp.trk.empty')}</p>
            <p className="max-w-md text-sm text-muted-foreground">{t('mp.trk.emptyHint')}</p>
            <Button asChild className="mt-1">
              <Link href="/app/marketplace/orders">{t('mp.trk.viewOrders')}</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {deliveries.map((d) => (
            <DeliveryCard
              key={d.order_id}
              row={d}
              expanded={orderId === d.order_id}
              onToggle={() => (orderId === d.order_id ? closeTracking() : openTracking(d.order_id))}
              track={orderId === d.order_id ? track : null}
            />
          ))}
        </div>
      )}

      <HistoryLink />
    </div>
  );
}

function PageHeading({ t }: { t: (key: string, vars?: Record<string, string | number>) => string }) {
  return (
    <div>
      <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
        <Truck className="h-6 w-6 text-primary" />
        {t('mp.trk.title')}
      </h1>
      <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.trk.subtitle')}</p>
    </div>
  );
}

function HistoryLink() {
  const { t } = usePreferences();
  return (
    <p className="text-center text-sm">
      <Link href="/app/marketplace/orders" className="text-primary hover:underline">
        {t('mp.trk.historyLink')}
      </Link>
    </p>
  );
}

function DeliveryCard({
  row, expanded, onToggle, track,
}: {
  row: BuyerDeliveryRow;
  expanded: boolean;
  onToggle: () => void;
  track: TrackState | null;
}) {
  const { t } = usePreferences();

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-sm font-semibold">{row.order_number}</p>
            <p className="text-xs text-muted-foreground">
              {row.supplier_name ?? '—'} · {t('mp.orders.placedOn', { date: formatDate(row.updated_at) })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {row.journey_stage === 'TO_SUPPLIER' && (
              <Badge variant="outline" className="text-xs border-brand-200 bg-brand-50 text-brand-700">
                {row.assignment_status === 'IN_TRANSIT' ? 'Driver heading to collection point' : 'Driver accepted — preparing to head to collection point'}
              </Badge>
            )}
            {row.journey_stage === 'AT_SUPPLIER' && (
              <Badge variant="outline" className="text-xs border-brand-200 bg-brand-50 text-brand-700">
                Driver at collection point
              </Badge>
            )}
            {row.journey_stage === 'TO_BUYER' && (
              <Badge variant="outline" className="text-xs border-brand-200 bg-brand-50 text-brand-700">
                Dispatched — heading to farm
              </Badge>
            )}
            {row.assignment_status && (
              <Badge variant="outline" className={cn('text-xs', assignmentStatusTone(row.assignment_status))}>
                {t(`mp.drv.status.${row.assignment_status}`)}
              </Badge>
            )}
            <Badge variant="outline" className="text-xs">
              {row.order_status === 'DISPATCHED' ? 'Ready for driver collection'
                : row.order_status === 'OUT_FOR_DELIVERY' ? 'Dispatched'
                : t(`mp.status.${row.order_status}`)}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
          <span className="flex min-w-0 items-start gap-1.5">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0">{row.delivery_address ?? '—'}</span>
          </span>
          <span className="tabular-nums">{formatMoney(row.total_amount, row.currency)}</span>
          {row.driver_name && (
            <span className="flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 shrink-0" />
              {row.driver_name}
            </span>
          )}
        </div>

        <div className="flex justify-end border-t border-border pt-3">
          {row.assignment_status && !['COMPLETED', 'DECLINED', 'FAILED', 'CANCELLED'].includes(row.assignment_status) ? (
            <Button size="sm" variant={expanded ? 'outline' : 'default'} onClick={onToggle}>
              {expanded ? t('mp.trk.hideTracking') : t('mp.trk.trackDelivery')}
            </Button>
          ) : (
            <Button asChild size="sm" variant="outline">
              <Link href="/app/marketplace/orders">
                {t('mp.trk.viewOrders')}
              </Link>
            </Button>
          )}
        </div>

        {expanded && <TrackingPanel track={track} row={row} />}
      </CardContent>
    </Card>
  );
}

function TrackingPanel({ track, row }: { track: TrackState | null; row: BuyerDeliveryRow }) {
  const { t } = usePreferences();

  if (!track || track.loading) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-border bg-muted/30 py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (track.error || !track.tracking) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        {track.error || t('mp.trk.loadFailed')}
      </div>
    );
  }

  const tr = track.tracking;
  const stale = tr.last_ping_at != null && !tr.tracking_active;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Navigation className="h-4 w-4 text-primary" />
          {t('mp.trk.panelTitle')}
        </p>
        {tr.tracking_active ? (
          <Badge variant="outline" className="border-leaf-200 bg-leaf-50 text-leaf-700">
            <span className="relative mr-1 flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-leaf-500 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-leaf-500" />
            </span>
            {t('mp.trk.liveBadge')}
          </Badge>
        ) : (
          <Badge variant="outline" className="text-muted-foreground">
            {t('mp.trk.statusBadge')}
          </Badge>
        )}
      </div>

      {tr.journey_stage === 'TO_SUPPLIER' && (
        <Badge variant="outline" className="w-fit border-brand-200 bg-brand-50 text-brand-700">
          {tr.assignment_status === 'IN_TRANSIT' ? 'Driver heading to collection point' : 'Driver accepted — preparing to head to collection point'}
        </Badge>
      )}
      {tr.journey_stage === 'AT_SUPPLIER' && (
        <Badge variant="outline" className="w-fit border-brand-200 bg-brand-50 text-brand-700">
          Driver at collection point
        </Badge>
      )}
      {tr.journey_stage === 'TO_BUYER' && (
        <Badge variant="outline" className="w-fit border-brand-200 bg-brand-50 text-brand-700">
          Dispatched — driver heading to your farm
        </Badge>
      )}
      <MapPanel tracking={tr} />

      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <p className="flex items-start gap-1.5 text-muted-foreground">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0">{tr.delivery_address ?? row.delivery_address ?? '—'}</span>
        </p>
        {tr.driver_name && (
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <User className="h-3.5 w-3.5 shrink-0" />
            {tr.driver_name}
            {tr.driver_phone && (
              <a className="ml-1 font-medium text-primary hover:underline" href={`tel:${tr.driver_phone}`}>
                {tr.driver_phone}
              </a>
            )}
          </p>
        )}
        {tr.estimated_arrival_at && (
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {t('mp.drv.eta')}: {formatDate(tr.estimated_arrival_at)}
          </p>
        )}
        <p className="flex items-center gap-1.5 text-muted-foreground">
          {tr.last_ping_at ? (
            <>
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              {t('mp.trk.lastUpdate')}: {formatDate(tr.last_ping_at)}
            </>
          ) : (
            <>
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {t('mp.trk.noGps')}
            </>
          )}
        </p>
      </div>

      {stale && (
        <p className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning">
          {t('mp.trk.staleWarning')}
        </p>
      )}

      {tr.assignment_status === 'FAILED' && tr.failure_reason && (
        <p className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {tr.failure_reason}
        </p>
      )}
      {tr.assignment_status === 'COMPLETED' && (
        <p className="flex items-center gap-2 rounded-lg border border-leaf-200 bg-leaf-50 px-3 py-2 text-sm text-leaf-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {t('mp.trk.completedNote')}
        </p>
      )}
    </div>
  );
}

/**
 * Buyer-facing live map with separate driver and farm markers.
 * Driver coordinates are refreshed by the existing order-scoped tracking poll.
 */
function MapPanel({ tracking }: { tracking: BuyerTracking }) {
  const { t } = usePreferences();
  const [focusDriverSignal, setFocusDriverSignal] = useState(0);
  const supplierStop = ['OFFERED', 'TO_SUPPLIER', 'AT_SUPPLIER'].includes(tracking.journey_stage ?? '');
  const destinationLabel = supplierStop ? 'Supplier collection point' : 'Farm destination';
  const destinationAddress = supplierStop
    ? (tracking.supplier_address || tracking.supplier_name)
    : tracking.delivery_address;
  const destinationLat = supplierStop ? tracking.supplier_lat : tracking.delivery_lat;
  const destinationLng = supplierStop ? tracking.supplier_lng : tracking.delivery_lng;
  const dest = destinationLat != null && destinationLng != null
    ? { lat: Number(destinationLat), lng: Number(destinationLng) } : null;
  const driver = tracking.last_lat != null && tracking.last_lng != null
    ? { lat: Number(tracking.last_lat), lng: Number(tracking.last_lng) } : null;

  if (!dest && !destinationAddress) {
    return <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-muted-foreground"><MapPin className="h-4 w-4 shrink-0" />{t('mp.trk.noDestination')}</div>;
  }

  const destination = dest ? `${dest.lat},${dest.lng}` : destinationAddress ?? '';
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;

  return (
    <div className="space-y-2">
      {dest ? (
        <BuyerLiveTrackingMap driver={driver} destination={dest} focusDriverSignal={focusDriverSignal} destinationLabel={destinationLabel} />
      ) : (
        <div className="rounded-lg border border-border bg-background p-3 text-sm text-muted-foreground">{destinationAddress}</div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-border bg-background p-2.5 text-xs">
          <p className="font-semibold text-foreground">Driver location</p>
          {driver ? (
            <button type="button" onClick={() => setFocusDriverSignal((value) => value + 1)}
              className="mt-1 inline-flex items-center gap-1.5 text-left font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              aria-label="Centre map on driver's latest location">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              {driver.lat.toFixed(5)}, {driver.lng.toFixed(5)}
              <span className="text-muted-foreground">· View on map</span>
            </button>
          ) : <p className="mt-1 text-muted-foreground">{t('mp.trk.noDriverLocation')}</p>}
          {tracking.last_ping_at && <p className="mt-1 text-muted-foreground">Updated {new Date(tracking.last_ping_at).toLocaleTimeString()}</p>}
        </div>
        <div className="rounded-md border border-border bg-background p-2.5 text-xs">
          <p className="font-semibold text-foreground">Current navigation stop · {destinationLabel}</p>
          <p className="mt-1 text-muted-foreground">{destinationAddress || destination}</p>
        </div>
      </div>
      <div className="flex justify-end"><a className="text-xs font-semibold text-primary hover:underline" href={directionsUrl} target="_blank" rel="noopener noreferrer">Open route in Google Maps</a></div>
    </div>
  );
}