'use client';

import { useCallback, useEffect, useState } from 'react';
import { MapPin, Loader2, Navigation, Route as RouteIcon } from 'lucide-react';
import { usePreferences } from '@/lib/preferences-context';
import { fetchDeliveryRoutePoints, type RoutePoint } from '@/lib/marketplace';

type Props = {
  assignmentId: string;
  destinationLat?: number | null;
  destinationLng?: number | null;
};

export function DeliveryRouteMap({ assignmentId, destinationLat, destinationLng }: Props) {
  const { t } = usePreferences();
  const [points, setPoints] = useState<RoutePoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setPoints(await fetchDeliveryRoutePoints(assignmentId));
    } catch {
      setError(true);
    }
    setLoading(false);
  }, [assignmentId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-background py-8 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="text-sm">{t('mp.drv.routeLoading')}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-muted-foreground">
        <MapPin className="h-4 w-4 shrink-0" />
        {t('mp.drv.routeError')}
      </div>
    );
  }

  if (points.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-muted-foreground">
        <RouteIcon className="h-4 w-4 shrink-0" />
        {t('mp.drv.routeEmpty')}
      </div>
    );
  }

  const dest = destinationLat != null && destinationLng != null
    ? { lat: Number(destinationLat), lng: Number(destinationLng) }
    : null;

  // All route points + optional destination
  const allLats = points.map((p) => p.latitude).concat(dest ? [dest.lat] : []);
  const allLngs = points.map((p) => p.longitude).concat(dest ? [dest.lng] : []);

  const minLat = Math.min(...allLats);
  const maxLat = Math.max(...allLats);
  const minLng = Math.min(...allLngs);
  const maxLng = Math.max(...allLngs);

  const pad = 0.005;
  const bbox = [
    minLng - pad, minLat - pad,
    maxLng + pad, maxLat + pad,
  ].join('%2C');

  const latest = points[points.length - 1];
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik${dest ? `&marker=${dest.lat}%2C${dest.lng}` : ''}`;

  const directionsUrl = dest
    ? `https://www.google.com/maps/dir/${latest.latitude},${latest.longitude}/${dest.lat},${dest.lng}`
    : `https://www.google.com/maps/dir/${points[0].latitude},${points[0].longitude}/${latest.latitude},${latest.longitude}`;

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg border border-border bg-background">
        <iframe
          title="Delivery route map"
          src={src}
          className="h-56 w-full"
          loading="lazy"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <RouteIcon className="h-3.5 w-3.5" />
          {t('mp.drv.routePoints', { count: points.length })}
        </span>
        <div className="flex gap-3">
          <button
            type="button"
            className="flex items-center gap-1 font-medium text-primary hover:underline"
            onClick={load}
          >
            <Navigation className="h-3 w-3" />
            {t('mp.drv.routeRefresh')}
          </button>
          <a
            className="flex items-center gap-1 font-medium text-primary hover:underline"
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Navigation className="h-3 w-3" />
            {t('mp.drv.routeDirections')}
          </a>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
          <p className="text-muted-foreground">{t('mp.drv.routeStart')}</p>
          <p className="mt-0.5 font-mono">
            {points[0].latitude.toFixed(4)}, {points[0].longitude.toFixed(4)}
          </p>
          <p className="text-muted-foreground">{formatTime(points[0].recorded_at)}</p>
        </div>
        <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
          <p className="text-muted-foreground">{t('mp.drv.routeLatest')}</p>
          <p className="mt-0.5 font-mono">
            {latest.latitude.toFixed(4)}, {latest.longitude.toFixed(4)}
          </p>
          <p className="text-muted-foreground">{formatTime(latest.recorded_at)}</p>
        </div>
      </div>
    </div>
  );
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
