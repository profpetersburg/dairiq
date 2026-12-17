'use client';

import { LocateFixed, MapPin, Navigation, RefreshCw, Route } from 'lucide-react';

type DriverHomeMapProps = {
  latitude: number | null;
  longitude: number | null;
  destination: string | null;
  destinationLabel: string | null;
  journeyLabel: string;
  lastUpdatedAt: string | null;
  locationStatus: 'active' | 'requesting' | 'stale' | 'error' | 'ineligible' | 'idle';
  locationMessage?: string | null;
  onRetry?: () => void;
};

export function DriverHomeMap({
  latitude,
  longitude,
  destination,
  destinationLabel,
  journeyLabel,
  lastUpdatedAt,
  locationStatus,
  locationMessage,
  onRetry,
}: DriverHomeMapProps) {
  const hasLocation = latitude != null && longitude != null;
  const origin = hasLocation ? `${latitude},${longitude}` : null;
  const mapUrl = origin
    ? destination
      ? `https://www.google.com/maps?output=embed&saddr=${encodeURIComponent(origin)}&daddr=${encodeURIComponent(destination)}`
      : `https://www.google.com/maps?output=embed&q=${encodeURIComponent(origin)}`
    : null;
  const directionsUrl = origin && destination
    ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`
    : null;

  return (
    <section aria-label="Driver map and live journey" className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Route className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">Your delivery map</h2>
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

      <div className="relative min-h-[250px] bg-muted/40">
        {mapUrl ? (
          <iframe
            title={destinationLabel ? `Map from your location to ${destinationLabel}` : 'Map showing your current location'}
            src={mapUrl}
            className="h-[280px] w-full border-0 sm:h-[340px]"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : (
          <div className="flex min-h-[250px] flex-col items-center justify-center px-6 py-10 text-center">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-background text-primary shadow-sm">
              <LocateFixed className="h-6 w-6" aria-hidden />
            </span>
            <p className="text-sm font-semibold">Your map will appear when GPS is available</p>
            <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
              Allow location access and keep location sharing enabled while you are available. Your position is used to show your own map and match nearby delivery requests.
            </p>
          </div>
        )}
        {destinationLabel && (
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
      <div className="space-y-1.5 px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{hasLocation ? 'Showing your latest device location' : 'Waiting for a location fix'}</span>
          <span>{lastUpdatedAt ? `Updated ${lastUpdatedAt}` : 'Location timestamp unavailable'}</span>
        </div>
        {locationMessage && <p className="leading-relaxed">{locationMessage}</p>}
      </div>
    </section>
  );
}
