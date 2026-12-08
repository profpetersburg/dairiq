'use client';

import { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    L?: {
      map: (element: HTMLElement, options?: Record<string, unknown>) => LeafletMap;
      tileLayer: (url: string, options: Record<string, unknown>) => { addTo: (map: LeafletMap) => void };
      marker: (point: [number, number], options?: Record<string, unknown>) => LeafletMarker;
      divIcon: (options: Record<string, unknown>) => unknown;
      polyline: (points: [number, number][], options?: Record<string, unknown>) => LeafletLayer;
      latLngBounds: (points: [number, number][]) => unknown;
    };
  }
}

type LeafletLayer = { addTo: (map: LeafletMap) => LeafletLayer; setLatLngs?: (points: [number, number][]) => void; remove: () => void };
type LeafletMarker = { addTo: (map: LeafletMap) => LeafletMarker; setLatLng: (point: [number, number]) => void; bindPopup: (content: string) => LeafletMarker; openPopup: () => LeafletMarker };
type LeafletMap = {
  setView: (point: [number, number], zoom: number, options?: Record<string, unknown>) => LeafletMap;
  getZoom: () => number;
  fitBounds: (bounds: unknown, options?: Record<string, unknown>) => void;
  remove: () => void;
  invalidateSize: () => void;
};

let leafletPromise: Promise<void> | null = null;

function loadLeaflet(): Promise<void> {
  if (typeof window !== 'undefined' && window.L) return Promise.resolve();
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise<void>((resolve, reject) => {
    const cssId = 'dairiq-leaflet-css';
    if (!document.getElementById(cssId)) {
      const link = document.createElement('link');
      link.id = cssId;
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-dairiq-leaflet]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Map library failed to load')), { once: true });
      if (window.L) resolve();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.async = true;
    script.dataset.dairiqLeaflet = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Map library failed to load'));
    document.body.appendChild(script);
  }).catch((error) => {
    leafletPromise = null;
    throw error;
  });

  return leafletPromise;
}

type Point = { lat: number; lng: number };

export function BuyerLiveTrackingMap({
  driver,
  destination,
  focusDriverSignal,
  destinationLabel = 'Farm destination',
}: {
  driver: Point | null;
  destination: Point | null;
  focusDriverSignal: number;
  destinationLabel?: string;
}) {
  const elementRef = useRef<HTMLDivElement>(null);
  const [mapError, setMapError] = useState(false);
  const [routeError, setRouteError] = useState(false);
  const mapRef = useRef<LeafletMap | null>(null);
  const driverMarkerRef = useRef<LeafletMarker | null>(null);
  const destinationMarkerRef = useRef<LeafletMarker | null>(null);
  const lineRef = useRef<LeafletLayer | null>(null);
  const latestRef = useRef({ driver, destination });
  const routeRequestRef = useRef(0);

  useEffect(() => {
    latestRef.current = { driver, destination };
  }, [driver, destination]);

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then(() => {
      if (cancelled || !elementRef.current || !window.L || mapRef.current) return;
      const L = window.L;
      const map = L.map(elementRef.current, { scrollWheelZoom: false, zoomControl: true });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      mapRef.current = map;
      const initialDriver = latestRef.current.driver;
      map.setView(initialDriver ? [initialDriver.lat, initialDriver.lng] : [0, 0], initialDriver ? 13 : 2);
      window.setTimeout(() => map.invalidateSize(), 100);
      updateMap();
    }).catch(() => {
      setMapError(true);
    });

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      driverMarkerRef.current = null;
      destinationMarkerRef.current = null;
      lineRef.current = null;
    };
    // Map instance is created once; updates are handled by the second effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateMap() {
    const L = window.L;
    const map = mapRef.current;
    if (!L || !map) return;
    const { driver: currentDriver, destination: currentDestination } = latestRef.current;
    const points: [number, number][] = [];

    if (currentDriver) {
      const point: [number, number] = [currentDriver.lat, currentDriver.lng];
      points.push(point);
      if (!driverMarkerRef.current) {
        driverMarkerRef.current = L.marker(point, {
          icon: L.divIcon({ className: '', html: '<div style="width:34px;height:34px;border-radius:50%;background:#2563eb;border:3px solid white;box-shadow:0 1px 8px #0005;display:flex;align-items:center;justify-content:center;color:white;font-size:17px">🚚</div>', iconSize: [34, 34], iconAnchor: [17, 17] }),
        }).addTo(map).bindPopup('Driver — latest reported location');
      } else driverMarkerRef.current.setLatLng(point);
    }

    if (currentDestination) {
      const point: [number, number] = [currentDestination.lat, currentDestination.lng];
      points.push(point);
      if (!destinationMarkerRef.current) {
        destinationMarkerRef.current = L.marker(point, {
          icon: L.divIcon({ className: '', html: '<div style="width:30px;height:30px;border-radius:50%;background:#16a34a;border:3px solid white;box-shadow:0 1px 8px #0005;display:flex;align-items:center;justify-content:center;color:white;font-size:16px">⌂</div>', iconSize: [30, 30], iconAnchor: [15, 15] }),
        }).addTo(map).bindPopup(destinationLabel);
      } else destinationMarkerRef.current.setLatLng(point);
    }

    if (lineRef.current) lineRef.current.remove();
    lineRef.current = points.length === 2
      ? L.polyline(points, { color: '#2563eb', weight: 5, opacity: 0.85 }).addTo(map)
      : null;

    if (currentDriver) {
      map.setView([currentDriver.lat, currentDriver.lng], Math.max(map.getZoom(), 13), { animate: true });
    } else if (currentDestination && map.getZoom() < 10) {
      map.setView([currentDestination.lat, currentDestination.lng], 13);
    }

    // Request a road-following route; retain the direct line if routing is unavailable.
    if (currentDriver && currentDestination) {
      const requestId = ++routeRequestRef.current;
      const url = 'https://router.project-osrm.org/route/v1/driving/' +
        currentDriver.lng + ',' + currentDriver.lat + ';' +
        currentDestination.lng + ',' + currentDestination.lat +
        '?overview=full&geometries=geojson';
      fetch(url)
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('Route request failed')))
        .then((data: { routes?: Array<{ geometry?: { coordinates?: [number, number][] } }> }) => {
          if (requestId !== routeRequestRef.current || !data.routes?.[0]?.geometry?.coordinates?.length || !window.L || !mapRef.current) return;
          const roadPoints = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]);
          if (lineRef.current) lineRef.current.remove();
          lineRef.current = window.L.polyline(roadPoints, { color: '#2563eb', weight: 5, opacity: 0.9 }).addTo(mapRef.current);
          setRouteError(false);
        })
        .catch(() => {
          if (requestId === routeRequestRef.current) setRouteError(true);
        });
    }
  }

  useEffect(() => {
    updateMap();
  }, [driver?.lat, driver?.lng, destination?.lat, destination?.lng]);

  useEffect(() => {
    if (!driver || !mapRef.current || !driverMarkerRef.current) return;
    mapRef.current.setView([driver.lat, driver.lng], 16, { animate: true });
    driverMarkerRef.current.openPopup();
  }, [focusDriverSignal]);

  return (
    <div className="relative">
      <div ref={elementRef} className="h-72 w-full overflow-hidden rounded-lg bg-muted" role="img" aria-label="Live delivery map showing the driver's latest location and the farm destination" />
      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-blue-600" /> Driver — live GPS</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-green-600" /> {destinationLabel}</span>
        <span className="text-muted-foreground">{routeError ? "Road route unavailable; showing a direct-line preview." : "Blue line shows the driving route when available."}</span>
      </div>
      {mapError && <p className="mt-1 text-xs text-destructive">The live map could not load. You can still open the delivery destination in Google Maps below.</p>}
    </div>
  );
}
