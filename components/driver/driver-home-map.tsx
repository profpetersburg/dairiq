'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Bike, LocateFixed, MapPin, Navigation, RefreshCw, Route } from 'lucide-react';

type DriverHomeMapProps = {
  latitude: number | null;
  longitude: number | null;
  destination: string | null;
  destinationLabel: string | null;
  destinationLatitude?: number | null;
  destinationLongitude?: number | null;
  journeyLabel: string;
  lastUpdatedAt: string | null;
  locationStatus: 'active' | 'requesting' | 'stale' | 'error' | 'ineligible' | 'idle';
  locationMessage?: string | null;
  awaitingDelivery?: boolean;
  onRetry?: () => void;
};

function calculateDirectDistanceKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const latitudeDelta = radians(toLat - fromLat);
  const longitudeDelta = radians(toLng - fromLng);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(fromLat)) *
      Math.cos(radians(toLat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function DriverHomeMap({
  latitude,
  longitude,
  destination,
  destinationLabel,
  destinationLatitude = null,
  destinationLongitude = null,
  journeyLabel,
  lastUpdatedAt,
  locationStatus,
  locationMessage,
  awaitingDelivery = false,
  onRetry,
}: DriverHomeMapProps) {
  const hasLocation = latitude != null && longitude != null;
  const latestLocation = useRef<{ latitude: number; longitude: number } | null>(null);
  const [mapLocation, setMapLocation] = useState<{ latitude: number; longitude: number } | null>(
    hasLocation ? { latitude: latitude!, longitude: longitude! } : null
  );

  latestLocation.current = hasLocation ? { latitude: latitude!, longitude: longitude! } : null;

  useEffect(() => {
    const refresh = () => {
      if (latestLocation.current) setMapLocation(latestLocation.current);
    };
    refresh();
    const interval = window.setInterval(refresh, 20000);
    return () => window.clearInterval(interval);
  }, []);

  const mapOrigin = mapLocation ? `${mapLocation.latitude},${mapLocation.longitude}` : null;
  const mapUrl = mapOrigin
    ? destination && !awaitingDelivery
      ? `https://www.google.com/maps?output=embed&saddr=${encodeURIComponent(mapOrigin)}&daddr=${encodeURIComponent(destination)}`
      : `https://www.google.com/maps?output=embed&q=${encodeURIComponent(mapOrigin)}`
    : null;
  const directionsUrl = mapOrigin && destination
    ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(mapOrigin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`
    : null;
  const isBeaconMode = awaitingDelivery;
  const directDistanceKm = useMemo(() => {
    if (
      !hasLocation ||
      destinationLatitude == null ||
      destinationLongitude == null ||
      awaitingDelivery
    ) return null;
    return calculateDirectDistanceKm(
      latitude,
      longitude,
      destinationLatitude,
      destinationLongitude
    );
  }, [hasLocation, latitude, longitude, destinationLatitude, destinationLongitude, awaitingDelivery]);

  return (
    <section aria-label="Driver map and live journey" className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Route className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Live driver map</h2>
            <p className="truncate text-xs text-muted-foreground">{journeyLabel}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${locationStatus === 'active' ? 'bg-emerald-500' : locationStatus === 'error' ? 'bg-destructive' : locationStatus === 'stale' ? 'bg-amber-600' : 'bg-amber-500'}`} />
          <span className="text-xs text-muted-foreground">
            {locationStatus === 'active' ? 'GPS live' : locationStatus === 'requesting' ? 'Finding GPS' : locationStatus === 'stale' ? 'GPS update delayed' : locationStatus === 'error' ? 'GPS unavailable' : 'GPS not sharing'}
          </span>
          {(locationStatus === 'error' || locationStatus === 'stale') && onRetry && (
            <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
              <RefreshCw className="h-3 w-3" /> Retry
            </button>
          )}
        </div>
      </div>

      <div className="relative min-h-[300px] bg-muted/40">
        {mapUrl ? (
          <>
            <iframe
              title={destinationLabel && !isBeaconMode ? `Map from your location to ${destinationLabel}` : 'Map showing your live driver beacon'}
              src={mapUrl}
              className="h-[360px] w-full border-0 sm:h-[430px]"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
            {isBeaconMode && (
              <>
                <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" aria-label="Your live driver beacon">
                  <span className="absolute inset-0 -m-5 animate-ping rounded-full bg-emerald-500/25" />
                  <span className="absolute inset-0 -m-3 animate-pulse rounded-full border-2 border-emerald-500/70 bg-emerald-400/20" />
                  <span className="relative flex h-12 w-12 items-center justify-center rounded-full border-[3px] border-white bg-[#0f3d2e] text-white shadow-[0_5px_20px_rgba(15,61,46,0.45)]">
                    <Bike className="h-6 w-6" aria-hidden />
                  </span>
                </div>
                <div className="pointer-events-none absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-emerald-500/25 bg-background/95 px-3 py-2 text-xs font-semibold text-emerald-800 shadow-lg backdrop-blur">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
                  </span>
                  {locationStatus === 'active' ? 'DRIVER BEACON · SHARING LOCATION' : 'DRIVER BEACON · GPS UPDATE NEEDED'}
                </div>
              </>
            )}
          </>
        ) : (
          <div className="flex min-h-[300px] flex-col items-center justify-center px-6 py-10 text-center">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-background text-primary shadow-sm">
              <LocateFixed className="h-6 w-6" aria-hidden />
            </span>
            <p className="text-sm font-semibold">{awaitingDelivery ? 'Switch on location to activate your driver beacon' : 'Your map will appear when GPS is available'}</p>
            <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
              Allow location access and keep location sharing enabled while you are available. Your live position is used to show your beacon and match nearby delivery requests.
            </p>
            {onRetry && (
              <button type="button" onClick={onRetry} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                <RefreshCw className="h-4 w-4" /> Retry location
              </button>
            )}
          </div>
        )}
        {destinationLabel && !isBeaconMode && (
          <div className="absolute bottom-3 left-3 right-3 flex items-start gap-2 rounded-xl border border-border/60 bg-background/95 p-3 shadow-lg backdrop-blur sm:bottom-4 sm:left-4 sm:right-auto sm:max-w-sm">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Next stop</p>
              <p className="truncate text-sm font-semibold">{destinationLabel}</p>
            </div>
            {directionsUrl && (
              <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90">
                <Navigation className="h-3.5 w-3.5" /> Navigate
              </a>
            )}
          </div>
        )}
      </div>

      {!isBeaconMode && destinationLabel && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-primary/[0.035] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><MapPin className="h-4 w-4" /></span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Current journey leg</p>
              <p className="truncate text-sm font-semibold">{destinationLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {directDistanceKm != null && (
              <div className="text-right">
                <p className="text-lg font-bold tabular-nums">{directDistanceKm < 1 ? `${Math.round(directDistanceKm * 1000)} m` : `${directDistanceKm.toFixed(1)} km`}</p>
                <p className="text-[10px] text-muted-foreground">Direct distance</p>
              </div>
            )}
            {directionsUrl && (
              <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-primary/20 bg-background px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/5">
                <Navigation className="h-3.5 w-3.5" /> Open route
              </a>
            )}
          </div>
        </div>
      )}

      <div className="space-y-1.5 px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{hasLocation ? (isBeaconMode ? 'Your beacon is centred on your latest GPS position' : 'Showing your latest device location') : 'Waiting for a location fix'}</span>
          <span>{lastUpdatedAt ? `Updated ${lastUpdatedAt}` : 'Location timestamp unavailable'}</span>
        </div>
        {directDistanceKm != null && <p>Distance is a straight-line estimate, not road distance or navigation ETA.</p>}
        {locationMessage && <p className="leading-relaxed">{locationMessage}</p>}
      </div>
    </section>
  );
}
