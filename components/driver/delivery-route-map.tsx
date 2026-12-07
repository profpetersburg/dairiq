'use client';

import { useCallback, useEffect, useState } from 'react';
import { MapPin, Loader2, Navigation, Route as RouteIcon, RefreshCw } from 'lucide-react';
import { usePreferences } from '@/lib/preferences-context';
import { fetchDeliveryRoutePoints, type RoutePoint } from '@/lib/marketplace';

type Props = {
  assignmentId: string;
  destinationLat?: number | null;
  destinationLng?: number | null;
  destinationAddress?: string | null;
  useDeviceLocation?: boolean;
};

export function DeliveryRouteMap({ assignmentId, destinationLat, destinationLng, destinationAddress, useDeviceLocation = false }: Props) {
  const { t } = usePreferences();
  const [points, setPoints] = useState<RoutePoint[]>([]);
  const [current, setCurrent] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      setPoints(await fetchDeliveryRoutePoints(assignmentId));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [assignmentId]);

  useEffect(() => {
    load();
    const interval = window.setInterval(load, 20000);
    return () => window.clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!useDeviceLocation || !('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (position) => setCurrent({ lat: position.coords.latitude, lng: position.coords.longitude }),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 10000 }
    );
  }, [useDeviceLocation]);

  const dest = destinationLat != null && destinationLng != null
    ? { lat: Number(destinationLat), lng: Number(destinationLng) }
    : null;
  const latest = points.length ? points[points.length - 1] : null;
  const origin = latest ? { lat: latest.latitude, lng: latest.longitude } : current;
  const destination = dest ? `${dest.lat},${dest.lng}` : destinationAddress?.trim() ?? '';
  const directionsUrl = destination
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`
    : null;
  const mapUrl = dest
    ? origin
      ? `https://www.google.com/maps?output=embed&saddr=${origin.lat},${origin.lng}&daddr=${dest.lat},${dest.lng}`
      : `https://www.google.com/maps?output=embed&q=${dest.lat},${dest.lng}`
    : null;

  if (loading && points.length === 0) {
    return <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-background py-8 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /><span className="text-sm">{t('mp.drv.routeLoading')}</span></div>;
  }

  return (
    <div className="space-y-2">
      {mapUrl ? (
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <iframe title="Navigation to delivery destination" src={mapUrl} className="h-64 w-full" loading="lazy" />
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-3 text-sm text-muted-foreground">
          <MapPin className="h-4 w-4 shrink-0" />{destinationAddress || t('mp.trk.noDestination')}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><RouteIcon className="h-3.5 w-3.5" />{latest ? `GPS updated ${formatTime(latest.recorded_at)}` : 'Waiting for a GPS position'}{error ? ' · Location history temporarily unavailable' : ''}</span>
        <div className="flex gap-3">
          <button type="button" className="flex items-center gap-1 font-medium text-primary hover:underline" onClick={load}><RefreshCw className="h-3 w-3" />Refresh</button>
          {directionsUrl && <a className="flex items-center gap-1 font-semibold text-primary hover:underline" href={directionsUrl} target="_blank" rel="noopener noreferrer"><Navigation className="h-3 w-3" />Start navigation</a>}
        </div>
      </div>
      {destinationAddress && <p className="rounded-md border border-border bg-muted/30 p-2.5 text-xs"><span className="font-medium">Delivery destination</span><span className="block text-muted-foreground">{destinationAddress}</span></p>}
      {points.length > 0 && <p className="text-xs text-muted-foreground">{points.length} recorded GPS updates · refreshed automatically every 20 seconds</p>}
    </div>
  );
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
