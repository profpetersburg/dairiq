'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock3, MapPin, Navigation, Phone, RefreshCw, Truck, Wifi, WifiOff } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type TrackingSnapshot = {
  order_id: string;
  order_number: string;
  order_status: string;
  delivery_address: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  assignment_id: string | null;
  assignment_status: string | null;
  driver_name: string | null;
  driver_phone: string | null;
  estimated_arrival_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  failed_at: string | null;
  failure_reason: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_ping_at: string | null;
  last_ping_age_seconds: number | null;
  tracking_active: boolean;
  journey_stage: string | null;
  supplier_name: string | null;
  supplier_address: string | null;
  supplier_lat: number | null;
  supplier_lng: number | null;
};

type Props = { orderId: string; fulfilmentMethod: 'DELIVERY' | 'COLLECTION'; orderStatus: string };

const stageCopy: Record<string, string> = {
  OFFERED: 'Finding a driver',
  TO_SUPPLIER: 'Driver heading to supplier',
  AT_SUPPLIER: 'Driver at collection point',
  TO_BUYER: 'On the way to your farm',
  AT_BUYER: 'Driver has arrived',
  COMPLETED: 'Delivery completed',
  FAILED: 'Delivery needs attention',
  DECLINED: 'Finding another driver',
};

function formatEta(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function BuyerDeliveryTracking({ orderId, fulfilmentMethod, orderStatus }: Props) {
  const [snapshot, setSnapshot] = useState<TrackingSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    const { data, error: rpcError } = await supabase.rpc('buyer_order_tracking', { p_order_id: orderId });
    if (rpcError) {
      setError(rpcError.message || 'Live delivery information is temporarily unavailable.');
    } else {
      const row = (Array.isArray(data) ? data[0] : data) as TrackingSnapshot | null;
      setSnapshot(row ?? null);
      setError('');
    }
    setLoading(false);
    setRefreshing(false);
  }, [orderId]);

  useEffect(() => {
    void load();
    const interval = window.setInterval(() => { void load(true); }, 15000);
    return () => window.clearInterval(interval);
  }, [load]);

  const mapUrl = useMemo(() => {
    if (!snapshot?.tracking_active || snapshot.last_lat == null || snapshot.last_lng == null ||
        snapshot.delivery_lat == null || snapshot.delivery_lng == null) return null;
    const origin = `${snapshot.last_lat},${snapshot.last_lng}`;
    const destination = `${snapshot.delivery_lat},${snapshot.delivery_lng}`;
    return `https://www.google.com/maps?output=embed&saddr=${origin}&daddr=${destination}`;
  }, [snapshot]);

  if (fulfilmentMethod !== 'DELIVERY' || ['CANCELLED', 'DELIVERED'].includes(orderStatus)) return null;

  const stage = snapshot?.journey_stage ?? (snapshot?.assignment_status === 'ASSIGNED' ? 'OFFERED' : null);
  const eta = formatEta(snapshot?.estimated_arrival_at ?? null);
  const isStale = snapshot?.last_ping_age_seconds != null && snapshot.last_ping_age_seconds > 120;

  return (
    <Card className="overflow-hidden border-primary/20 shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 bg-gradient-to-r from-primary/[0.08] to-transparent pb-3">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Truck className="h-4 w-4 text-primary" aria-hidden />
            Live delivery
          </CardTitle>
          <p className="text-xs text-muted-foreground">Your delivery status updates automatically.</p>
        </div>
        <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => void load(true)} disabled={refreshing || loading} aria-label="Refresh delivery status">
          <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        {loading ? (
          <div className="py-5 text-center text-sm text-muted-foreground">Loading your delivery…</div>
        ) : error ? (
          <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm text-muted-foreground">{error}</div>
        ) : snapshot?.assignment_id ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{stageCopy[stage ?? ''] ?? 'Delivery being coordinated'}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {snapshot.driver_name ? `Driver: ${snapshot.driver_name}` : 'A driver will appear here once assigned.'}
                </p>
              </div>
              <Badge variant={snapshot.tracking_active ? 'success' : 'secondary'} className="shrink-0">
                {snapshot.tracking_active ? <><Wifi className="mr-1 h-3 w-3" />Live GPS</> : <><WifiOff className="mr-1 h-3 w-3" />{isStale ? 'GPS delayed' : 'Awaiting GPS'}</>}
              </Badge>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-xl bg-muted/40 p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" />Estimated arrival</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{eta ?? 'Being calculated'}</p>
              </div>
              <div className="rounded-xl bg-muted/40 p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" />Delivery destination</p>
                <p className="mt-1 line-clamp-2 text-sm font-medium">{snapshot.delivery_address || 'Your saved delivery location'}</p>
              </div>
            </div>
            {mapUrl ? (
              <div className="overflow-hidden rounded-xl border border-border">
                <iframe title="Live driver route to your delivery destination" src={mapUrl} className="h-56 w-full" loading="lazy" />
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
                <Navigation className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                {isStale ? 'The last GPS update is older than two minutes. The map is hidden until a fresh location is available.' : 'The live route will appear when the driver is underway and shares a fresh GPS location.'}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <p className="text-xs text-muted-foreground">
                {snapshot.last_ping_at ? `Last GPS update ${new Date(snapshot.last_ping_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'GPS updates appear when the driver is underway.'}
              </p>
              {snapshot.driver_phone && (
                <Button asChild size="sm" className="rounded-full">
                  <a href={`tel:${snapshot.driver_phone}`}><Phone className="mr-1.5 h-3.5 w-3.5" />Call driver</a>
                </Button>
              )}
            </div>
            {snapshot.failure_reason && <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{snapshot.failure_reason}</p>}
          </>
        ) : (
          <div className="rounded-xl bg-muted/30 p-4 text-sm text-muted-foreground">
            {orderStatus === 'PAID' ? 'Your order is paid. We’ll show the driver and route here once dispatch begins.' : 'Your supplier is preparing the order. Driver details will appear here when a delivery is assigned.'}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
