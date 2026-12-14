'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity, AlertCircle, ArrowLeft, Clock3, Filter, MapPin, RefreshCw, Search, Store, Truck, X, Gauge, Compass, Navigation,
} from 'lucide-react';
import { useFarm } from '@/lib/farm-context';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const KENYA_COUNTIES = [
  'Baringo', 'Bomet', 'Bungoma', 'Busia', 'Elgeyo-Marakwet', 'Embu', 'Garissa',
  'Homa Bay', 'Isiolo', 'Kajiado', 'Kakamega', 'Kericho', 'Kiambu', 'Kilifi',
  'Kirinyaga', 'Kisii', 'Kisumu', 'Kitui', 'Kwale', 'Laikipia', 'Lamu',
  'Machakos', 'Makueni', 'Mandera', 'Marsabit', 'Meru', 'Migori', 'Mombasa',
  "Murang'a", 'Nairobi', 'Nakuru', 'Nandi', 'Narok', 'Nyamira', 'Nyandarua',
  'Nyeri', 'Samburu', 'Siaya', 'Taita-Taveta', 'Tana River', 'Tharaka-Nithi',
  'Trans Nzoia', 'Turkana', 'Uasin Gishu', 'Vihiga', 'Wajir', 'West Pokot',
] as const;

type SupplierLocation = {
  id: string;
  name: string;
  county: string | null;
  town: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  location_available: boolean;
};

type DriverLocation = {
  id: string;
  name: string;
  vehicle_type: string;
  vehicle_registration: string | null;
  base_county: string | null;
  base_town: string | null;
  availability: 'AVAILABLE' | 'BUSY' | 'OFF_DUTY';
  assignment_status: string | null;
  journey_stage: string | null;
  order_number: string | null;
  latitude: number | null;
  longitude: number | null;
  location_updated_at: string | null;
  has_live_location: boolean;
  is_on_the_move: boolean;
  active_assignment_id?: string | null;
};

type RoutePoint = { latitude: number; longitude: number; accuracy_m: number | null; speed_kmh: number | null; heading_deg: number | null; recorded_at: string };
type DriverTelemetry = { driver_id: string; assignment_id: string | null; assignment_status?: string | null; journey_stage?: string | null; order_number?: string | null; estimated_arrival_at?: string | null; supplier_name?: string | null; pickup_latitude?: number | null; pickup_longitude?: number | null; destination_latitude?: number | null; destination_longitude?: number | null; destination_address?: string | null; latest: RoutePoint | null; route: RoutePoint[] };

type OperationsSnapshot = {
  generated_at: string;
  suppliers: SupplierLocation[];
  drivers: DriverLocation[];
};

type MapPoint = {
  id: string;
  label: string;
  detail: string;
  latitude: number;
  longitude: number;
  kind: 'supplier' | 'on_move' | 'active';
};

type LeafletLayer = { addTo(map: LeafletMap): LeafletLayer; bindPopup(content: HTMLElement): LeafletLayer; on(event: string, callback: () => void): LeafletLayer };
type LeafletMap = {
  setView(center: [number, number], zoom: number): void;
  fitBounds(bounds: [number, number][], options: { padding: [number, number]; maxZoom: number }): void;
  remove(): void;
  invalidateSize(): void;
};
type LeafletApi = {
  map(element: HTMLElement, options: { scrollWheelZoom: boolean }): LeafletMap;
  tileLayer(url: string, options: { maxZoom: number; attribution: string }): LeafletLayer;
  circleMarker(center: [number, number], options: Record<string, string | number>): LeafletLayer;
  polyline(points: [number, number][], options: Record<string, string | number>): LeafletLayer;
};

function LiveOperationsMap({ points, route = [], selectedDriverId, onSelectDriver }: { points: MapPoint[]; route?: RoutePoint[]; selectedDriverId?: string | null; onSelectDriver?: (id: string) => void }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let map: LeafletMap | null = null;
    let cancelled = false;

    const initialise = () => {
      const L = (window as unknown as { L?: LeafletApi }).L;
      if (cancelled || !containerRef.current || !L) return;
      const mapInstance = L.map(containerRef.current, { scrollWheelZoom: false });
      map = mapInstance;
      mapInstance.setView([0.2, 37.9], 6);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
      }).addTo(mapInstance);

      const bounds: [number, number][] = [];
      points.forEach((point) => {
        const color = point.kind === 'supplier' ? '#16834a' : point.kind === 'on_move' ? '#e87922' : '#2876c7';
        const marker = L.circleMarker([point.latitude, point.longitude], {
          radius: point.kind === 'supplier' ? 8 : 7,
          color: '#ffffff',
          weight: 2,
          fillColor: color,
          fillOpacity: 1,
        }).addTo(mapInstance);
        const popup = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = point.label;
        popup.appendChild(title);
        const detail = document.createElement('div');
        detail.textContent = point.detail;
        popup.appendChild(detail);
        marker.bindPopup(popup);
        if (point.kind !== 'supplier' && onSelectDriver) marker.on('click', () => onSelectDriver(point.id));
        if (point.id === selectedDriverId) mapInstance.setView([point.latitude, point.longitude], 14);
        bounds.push([point.latitude, point.longitude]);
      });

      if (route.length > 1) {
        const routeCoords = route.map((point) => [point.latitude, point.longitude] as [number, number]);
        L.polyline(routeCoords, { color: '#7c3aed', weight: 5, opacity: 0.85 }).addTo(mapInstance);
        routeCoords.forEach((point) => bounds.push(point));
      }
      if (!selectedDriverId) {
        if (bounds.length === 1) mapInstance.setView(bounds[0], 13);
        else if (bounds.length > 1) mapInstance.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 });
      }
    };

    const cssId = 'dairiq-leaflet-css';
    if (!document.getElementById(cssId)) {
      const link = document.createElement('link');
      link.id = cssId;
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    if ((window as unknown as { L?: LeafletApi }).L) initialise();
    else {
      const existingScript = document.querySelector<HTMLScriptElement>('script[data-dairiq-leaflet]');
      if (existingScript) existingScript.addEventListener('load', initialise, { once: true });
      else {
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.async = true;
        script.dataset.dairiqLeaflet = 'true';
        script.onload = initialise;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [points, route, selectedDriverId, onSelectDriver]);

  return (
    <div className="relative">
      <div ref={containerRef} className="h-[520px] w-full rounded-xl bg-[#eef3ef]" role="application" aria-label="Live map of approved suppliers and active drivers" />
      <div className="absolute bottom-6 left-3 z-[500] rounded-lg bg-white px-3 py-2 text-xs leading-6 text-[#18352a] shadow-md">
        <div><span className="mr-2 inline-block h-2 w-2 rounded-full bg-[#16834a]" />Approved supplier</div>
        <div><span className="mr-2 inline-block h-2 w-2 rounded-full bg-[#e87922]" />Driver on the move</div>
        <div><span className="mr-2 inline-block h-2 w-2 rounded-full bg-[#2876c7]" />Active driver</div>
      </div>
    </div>
  );
}

function formatAge(value: string | null): string {
  if (!value) return 'No recent GPS';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.floor(seconds / 60)}m ago`;
}

function vehicleLabel(value: string): string {
  return value.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function SuperAdminCommandCentrePage() {
  const { isSuperAdmin } = useFarm();
  const [snapshot, setSnapshot] = useState<OperationsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [entityType, setEntityType] = useState<'all' | 'suppliers' | 'drivers'>('all');
  const [selectedCounty, setSelectedCounty] = useState('');
  const [selectedTown, setSelectedTown] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<DriverTelemetry | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(false);
  const [telemetryError, setTelemetryError] = useState('');

  const loadTelemetry = useCallback(async (driverId: string, quiet = false) => {
    if (!quiet) setTelemetryLoading(true);
    const { data, error: telemetryQueryError } = await supabase.rpc('get_super_admin_driver_telemetry', { p_driver_id: driverId });
    if (telemetryQueryError) {
      setTelemetryError(telemetryQueryError.message || 'Could not load driver telemetry.');
      if (!quiet) setTelemetryLoading(false);
      return;
    }
    setTelemetry(data as DriverTelemetry);
    setTelemetryError('');
    setTelemetryLoading(false);
  }, []);

  const selectDriver = useCallback((driverId: string) => {
    setSelectedDriverId(driverId);
    setTelemetry(null);
    setTelemetryError('');
    void loadTelemetry(driverId);
  }, [loadTelemetry]);

  useEffect(() => {
    if (!selectedDriverId) return;
    const timer = window.setInterval(() => void loadTelemetry(selectedDriverId, true), 10000);
    return () => window.clearInterval(timer);
  }, [selectedDriverId, loadTelemetry]);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase.rpc('get_super_admin_live_operations');
    if (queryError) {
      setError(queryError.message || 'Could not load live operations.');
      if (!quiet) setLoading(false);
      setRefreshing(false);
      return;
    }
    setSnapshot(data as OperationsSnapshot);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void load();
    const timer = window.setInterval(() => void load(true), 30000);
    return () => window.clearInterval(timer);
  }, [isSuperAdmin, load]);

  const drivers = snapshot?.drivers ?? [];
  const suppliers = snapshot?.suppliers ?? [];
  const normaliseLocation = (value: string | null | undefined) => (value ?? '').trim().toLocaleLowerCase();
  const countyOptions = KENYA_COUNTIES;
  const townOptions = Array.from(new Set([
    ...(entityType !== 'drivers' ? suppliers.filter((supplier) => !selectedCounty || normaliseLocation(supplier.county) === normaliseLocation(selectedCounty)).map((supplier) => supplier.town) : []),
    ...(entityType !== 'suppliers' ? drivers.filter((driver) => !selectedCounty || normaliseLocation(driver.base_county) === normaliseLocation(selectedCounty)).map((driver) => driver.base_town) : []),
  ].filter((value): value is string => Boolean(value?.trim())))).sort((a, b) => a.localeCompare(b));
  const query = searchQuery.trim().toLocaleLowerCase();
  const filteredSuppliers = suppliers.filter((supplier) => (
    entityType !== 'drivers'
    && (!selectedCounty || normaliseLocation(supplier.county) === normaliseLocation(selectedCounty))
    && (!selectedTown || normaliseLocation(supplier.town) === normaliseLocation(selectedTown))
    && (!query || [supplier.name, supplier.county, supplier.town, supplier.address].some((value) => normaliseLocation(value).includes(query)))
  ));
  const filteredDrivers = drivers.filter((driver) => (
    entityType !== 'suppliers'
    && (!selectedCounty || normaliseLocation(driver.base_county) === normaliseLocation(selectedCounty))
    && (!selectedTown || normaliseLocation(driver.base_town) === normaliseLocation(selectedTown))
    && (!query || [driver.name, driver.base_county, driver.base_town, driver.vehicle_type, driver.vehicle_registration].some((value) => normaliseLocation(value).includes(query)))
  ));
  const movingDrivers = filteredDrivers.filter((driver) => driver.is_on_the_move);
  const activeDrivers = filteredDrivers.filter((driver) => !driver.is_on_the_move);
  const suppliersWithLocation = filteredSuppliers.filter((supplier) => supplier.location_available && supplier.latitude != null && supplier.longitude != null);
  const mapPoints = useMemo<MapPoint[]>(() => [
    ...suppliersWithLocation.map((supplier) => ({
      id: supplier.id,
      label: supplier.name,
      detail: [supplier.town, supplier.county, 'Approved supplier'].filter(Boolean).join(' · '),
      latitude: Number(supplier.latitude),
      longitude: Number(supplier.longitude),
      kind: 'supplier' as const,
    })),
    ...filteredDrivers.filter((driver) => driver.has_live_location && driver.latitude != null && driver.longitude != null).map((driver) => ({
      id: driver.id,
      label: driver.name,
      detail: [driver.is_on_the_move ? 'On the move' : 'Active driver', vehicleLabel(driver.vehicle_type), driver.base_town, driver.base_county, formatAge(driver.location_updated_at)].filter(Boolean).join(' · '),
      latitude: Number(driver.latitude),
      longitude: Number(driver.longitude),
      kind: driver.is_on_the_move ? 'on_move' as const : 'active' as const,
    })),
  ], [suppliersWithLocation, filteredDrivers]);

  if (!isSuperAdmin) {
    return (
      <div className="mx-auto max-w-3xl py-16 text-center">
        <AlertCircle className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <h1 className="font-display text-xl font-semibold">Super Admin access required</h1>
        <p className="mt-2 text-sm text-muted-foreground">The live operations command centre is restricted to Super Admins.</p>
        <Button asChild className="mt-5"><Link href="/app/platform">Return to platform administration</Link></Button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2">
            <Link href="/app/platform"><ArrowLeft className="mr-2 h-4 w-4" />Platform administration</Link>
          </Button>
          <div className="flex items-center gap-2">
            <Activity className="h-6 w-6 text-primary" />
            <h1 className="font-display text-2xl font-bold">Super Admin Command Centre</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Live marketplace footprint across approved suppliers and verified drivers on duty.</p>
        </div>
        <Button variant="outline" onClick={() => void load(true)} disabled={loading || refreshing}>
          <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />Refresh live data
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardContent className="flex items-center gap-3 p-4">
          <span className="rounded-xl bg-emerald-500/10 p-2.5 text-emerald-700"><Store className="h-5 w-5" /></span>
          <div><p className="text-xs text-muted-foreground">Approved suppliers</p><p className="font-display text-2xl font-bold">{loading ? '—' : filteredSuppliers.length}</p><p className="text-xs text-muted-foreground">{suppliersWithLocation.length} with map location</p></div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4">
          <span className="rounded-xl bg-orange-500/10 p-2.5 text-orange-700"><Truck className="h-5 w-5" /></span>
          <div><p className="text-xs text-muted-foreground">Drivers on the move</p><p className="font-display text-2xl font-bold">{loading ? '—' : movingDrivers.length}</p><p className="text-xs text-muted-foreground">Fresh, consented delivery GPS</p></div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4">
          <span className="rounded-xl bg-blue-500/10 p-2.5 text-blue-700"><Activity className="h-5 w-5" /></span>
          <div><p className="text-xs text-muted-foreground">Active drivers</p><p className="font-display text-2xl font-bold">{loading ? '—' : activeDrivers.length}</p><p className="text-xs text-muted-foreground">Verified and on duty</p></div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-3 p-4">
          <span className="rounded-xl bg-muted p-2.5 text-muted-foreground"><MapPin className="h-5 w-5" /></span>
          <div><p className="text-xs text-muted-foreground">Live map points</p><p className="font-display text-2xl font-bold">{loading ? '—' : mapPoints.length}</p><p className="text-xs text-muted-foreground">Locations updated in the last 5 minutes</p></div>
        </CardContent></Card>
      </div>

      {error && <Card className="border-destructive/40"><CardContent className="flex items-center gap-3 p-4 text-sm text-destructive"><AlertCircle className="h-4 w-4 shrink-0" /><span>{error}</span><Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()}>Retry</Button></CardContent></Card>}

      <Card className="border-primary/15">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2"><Filter className="h-4 w-4 text-primary" /><CardTitle className="text-base">Geographic filters</CardTitle></div>
          <p className="text-sm text-muted-foreground">Drill down from all operators to a county, town or individual supplier/driver. The map and rosters update together.</p>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1.5 text-sm font-medium">
            <span>Operator type</span>
            <select value={entityType} onChange={(event) => { setEntityType(event.target.value as 'all' | 'suppliers' | 'drivers'); setSelectedTown(''); }} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="all">Suppliers and drivers</option><option value="suppliers">Suppliers only</option><option value="drivers">Drivers only</option>
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>County</span>
            <select value={selectedCounty} onChange={(event) => { setSelectedCounty(event.target.value); setSelectedTown(''); }} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="">All counties</option>{countyOptions.map((county) => <option key={county} value={county}>{county}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Town</span>
            <select value={selectedTown} onChange={(event) => setSelectedTown(event.target.value)} disabled={townOptions.length === 0} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50">
              <option value="">All towns</option>{townOptions.map((town) => <option key={town} value={town}>{town}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Find an operator</span>
            <span className="relative block"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Name, vehicle, town…" className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm font-normal" /></span>
          </label>
          <div className="flex flex-wrap items-center gap-2 md:col-span-2 xl:col-span-4">
            <Badge variant="secondary">{filteredSuppliers.length} suppliers</Badge>
            <Badge variant="secondary">{filteredDrivers.length} drivers</Badge>
            <Badge variant="outline">{mapPoints.length} plotted locations</Badge>
            <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => { setEntityType('all'); setSelectedCounty(''); setSelectedTown(''); setSearchQuery(''); }}><X className="mr-1 h-3.5 w-3.5" />Clear filters</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><CardTitle className="text-base">Live supplier and driver map</CardTitle><p className="mt-1 text-sm text-muted-foreground">Approved suppliers are green, drivers on the move are orange, and active drivers are blue.</p></div>
            <Badge variant="outline"><Clock3 className="mr-1 h-3 w-3" />Auto-refresh · 30 seconds</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {loading && !snapshot ? <div className="flex h-80 items-center justify-center text-sm text-muted-foreground">Loading live map…</div> : (
            <LiveOperationsMap points={mapPoints} route={telemetry?.route ?? []} selectedDriverId={selectedDriverId} onSelectDriver={selectDriver} />
          )}
          <p className="mt-2 text-xs text-muted-foreground">Driver markers require location-sharing consent and a GPS update within five minutes. Drivers without a fresh location remain visible in the roster below, but are not plotted.</p>
        </CardContent>
      </Card>


      {selectedDriverId && (
        <Card className="border-primary/20">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><CardTitle className="flex items-center gap-2 text-base"><Activity className="h-4 w-4 text-primary" />Driver Live Intelligence</CardTitle><p className="mt-1 text-sm text-muted-foreground">Consent-based telemetry for the selected verified driver. Refreshes every 10 seconds while selected.</p></div>
              <Button variant="ghost" size="sm" onClick={() => { setSelectedDriverId(null); setTelemetry(null); }}><X className="mr-1 h-4 w-4" />Close</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {telemetryLoading && !telemetry ? <p className="py-5 text-sm text-muted-foreground">Loading driver telemetry…</p> : telemetryError ? <div className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{telemetryError}</div> : !telemetry?.assignment_id ? <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">This driver has no active delivery assignment. Live journey speed and route are available during an active, consented delivery.</p> : (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Current GPS speed</p><p className="mt-1 flex items-center gap-2 text-2xl font-semibold"><Gauge className="h-5 w-5 text-primary" />{telemetry.latest?.speed_kmh == null ? '—' : `${Number(telemetry.latest.speed_kmh).toFixed(1)} km/h`}</p></div>
                  <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Heading</p><p className="mt-1 flex items-center gap-2 text-2xl font-semibold"><Compass className="h-5 w-5 text-primary" />{telemetry.latest?.heading_deg == null ? '—' : `${Math.round(Number(telemetry.latest.heading_deg))}°`}</p></div>
                  <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">GPS accuracy</p><p className="mt-1 text-2xl font-semibold">{telemetry.latest?.accuracy_m == null ? '—' : `±${Math.round(Number(telemetry.latest.accuracy_m))} m`}</p></div>
                  <div className="rounded-lg bg-muted/60 p-3"><p className="text-xs text-muted-foreground">Last GPS update</p><p className="mt-1 text-lg font-semibold">{telemetry.latest?.recorded_at ? formatAge(telemetry.latest.recorded_at) : 'No fresh GPS'}</p></div>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Delivery</p><p className="mt-1 text-sm font-semibold">{telemetry.order_number ? `Order ${telemetry.order_number}` : 'Active assignment'}</p><p className="text-xs text-muted-foreground">{telemetry.assignment_status?.replace(/_/g, ' ') || 'Status unavailable'}{telemetry.journey_stage ? ` · ${telemetry.journey_stage.replace(/_/g, ' ')}` : ''}</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Pickup</p><p className="mt-1 text-sm font-semibold">{telemetry.supplier_name || 'Supplier'}</p><p className="text-xs text-muted-foreground">{telemetry.pickup_latitude != null ? `${Number(telemetry.pickup_latitude).toFixed(5)}, ${Number(telemetry.pickup_longitude).toFixed(5)}` : 'Pickup coordinates unavailable'}</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Destination</p><p className="mt-1 text-sm font-semibold">{telemetry.destination_address || 'Buyer destination'}</p><p className="text-xs text-muted-foreground">{telemetry.destination_latitude != null ? `${Number(telemetry.destination_latitude).toFixed(5)}, ${Number(telemetry.destination_longitude).toFixed(5)}` : 'Destination coordinates unavailable'}</p></div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Navigation className="h-3.5 w-3.5" />Purple line shows the recorded GPS route, not a predicted road route. {telemetry.route.length} consented location points retained for this journey.</div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Store className="h-4 w-4 text-emerald-700" />Suppliers <Badge variant="secondary">{filteredSuppliers.length}</Badge></CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {loading && !snapshot ? <p className="py-6 text-sm text-muted-foreground">Loading suppliers…</p> : filteredSuppliers.length === 0 ? <p className="py-6 text-sm text-muted-foreground">No suppliers match the selected filters.</p> : filteredSuppliers.map((supplier) => (
              <div key={supplier.id} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
                <div className="min-w-0"><p className="truncate text-sm font-medium">{supplier.name}</p><p className="mt-0.5 text-xs text-muted-foreground">{[supplier.town, supplier.county].filter(Boolean).join(', ') || supplier.address || 'Location not provided'}</p></div>
                <Badge variant="outline" className="shrink-0 border-emerald-600/30 text-emerald-700">{supplier.location_available ? 'Mapped' : 'No GPS'}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Truck className="h-4 w-4" />Drivers <Badge variant="secondary">{filteredDrivers.length}</Badge></CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {loading && !snapshot ? <p className="py-6 text-sm text-muted-foreground">Loading drivers…</p> : filteredDrivers.length === 0 ? <p className="py-6 text-sm text-muted-foreground">No drivers match the selected filters.</p> : filteredDrivers.map((driver) => (
              <button type="button" key={driver.id} onClick={() => selectDriver(driver.id)} className={`flex w-full items-start justify-between gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/60 ${selectedDriverId === driver.id ? 'border-primary bg-primary/5' : 'border-border'}`}>
                <div className="min-w-0"><p className="truncate text-sm font-medium">{driver.name}</p><p className="mt-0.5 text-xs text-muted-foreground">{vehicleLabel(driver.vehicle_type)}{driver.vehicle_registration ? ` · ${driver.vehicle_registration}` : ''}{driver.base_town || driver.base_county ? ` · ${[driver.base_town, driver.base_county].filter(Boolean).join(', ')}` : ' · Base location not provided'}{driver.order_number ? ` · Order ${driver.order_number}` : ''}</p><p className="mt-1 text-xs text-muted-foreground">{driver.has_live_location ? `GPS ${formatAge(driver.location_updated_at)}` : 'No fresh GPS location'}</p></div>
                <div className="flex shrink-0 flex-col items-end gap-1"><Badge variant="outline" className={driver.is_on_the_move ? 'border-orange-500/40 text-orange-700' : 'border-blue-500/40 text-blue-700'}>{driver.is_on_the_move ? 'On the move' : 'Active'}</Badge><span className="text-[11px] text-muted-foreground">{driver.availability.replace(/_/g, ' ')}</span></div>
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" />Driver route history is visible only to Super Admins for consented active assignments and is limited to the existing location-retention policy.</p>
    </div>
  );
}
