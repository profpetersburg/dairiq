'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bike, Loader2, AlertTriangle, Truck, UserPlus, Package, MapPin,
  ShieldCheck, CheckCircle2, Navigation, Clock, ExternalLink,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { usePreferences } from '@/lib/preferences-context';
import { useSupplier } from '@/lib/use-supplier';
import {
  fetchSupplierDrivers, fetchSupplierOrders, fetchAssignments, fetchDeliveryProof,
  fetchDeliveryLocations, fetchDeliverySettings, inviteDriver,
  setDriverRelationshipStatus, assignOrderToDriver, deliveryProofUrl,
  assignmentStatusTone, driverVerificationTone, relationshipStatusTone,
  vehicleLabelKey, formatMoney, formatDate,
  fetchApprovedDriversInTown,
  type SupplierDriver, type MarketplaceOrder, type DeliveryAssignment,
  type DeliveryProof, type DriverLocationPoint, type DeliverySettings,
  type ApprovedDriverInTown,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';
import { Star } from 'lucide-react';
import { DeliveryRouteMap } from '@/components/driver/delivery-route-map';

export default function SupplierDeliveriesPage() {
  const { t } = usePreferences();
  const { supplier, loading: supplierLoading } = useSupplier();

  const [drivers, setDrivers] = useState<SupplierDriver[]>([]);
  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [assignments, setAssignments] = useState<DeliveryAssignment[]>([]);
  const [proofs, setProofs] = useState<Map<string, DeliveryProof>>(new Map());
  const [settings, setSettings] = useState<DeliverySettings | null>(null);
  const [track, setTrack] = useState<{ id: string; points: DriverLocationPoint[] } | null>(null);

  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', fullName: '', phone: '', notes: '' });
  const [inviteError, setInviteError] = useState('');

  const [approvedDrivers, setApprovedDrivers] = useState<ApprovedDriverInTown[]>([]);
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);

  const [assigning, setAssigning] = useState<MarketplaceOrder | null>(null);
  const [assignForm, setAssignForm] = useState({
    driverId: '',
    notes: '',
    estimatedArrivalAt: '',
    distanceKm: '',
  });
  const [assignError, setAssignError] = useState('');
  const [quotePreview, setQuotePreview] = useState<{ fee_to_driver: number; billable_distance_km: number; rural_return_km: number; is_rural: boolean; currency: string } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  const load = useCallback(async () => {
    if (!supplier) return;
    setLoading(true);
    setFailed(false);
    try {
      const [driverRows, orderRows, config] = await Promise.all([
        fetchSupplierDrivers(),
        fetchSupplierOrders(supplier.id),
        fetchDeliverySettings(),
      ]);
      setDrivers(driverRows);
      setOrders(orderRows);
      setSettings(config);

      // Fetch approved drivers in the supplier's county/town
      if (supplier.county) {
        try {
          const approved = await fetchApprovedDriversInTown(supplier.county, supplier.town ?? null);
          setApprovedDrivers(approved);
        } catch {
          setApprovedDrivers([]);
        }
      } else {
        setApprovedDrivers([]);
      }

      const assignmentRows = await fetchAssignments(orderRows.map((o) => o.id));
      setAssignments(assignmentRows);
      const proofRows = await fetchDeliveryProof(assignmentRows.map((a) => a.id));
      setProofs(new Map(proofRows.map((p) => [p.assignment_id, p])));
    } catch {
      setFailed(true);
      setDrivers([]);
      setOrders([]);
      setAssignments([]);
    }
    setLoading(false);
  }, [supplier]);

  useEffect(() => {
    if (supplier) load();
    else setLoading(false);
  }, [supplier, load]);

  // Keep the selected supplier tracking panel fresh while it is open.
  useEffect(() => {
    if (!track) return;
    const timer = window.setInterval(async () => {
      try {
        const points = await fetchDeliveryLocations(track.id);
        setTrack((current) => current?.id === track.id ? { id: track.id, points } : current);
      } catch { /* retain last known point during temporary network loss */ }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [track?.id]);

  const liveAssignmentByOrder = useMemo(() => {
    const map = new Map<string, DeliveryAssignment>();
    for (const a of assignments) {
      if (['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED'].includes(a.status)) {
        if (!map.has(a.order_id)) map.set(a.order_id, a);
      }
    }
    return map;
  }, [assignments]);

  const driverName = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of drivers) map.set(d.driver_id, d.full_name);
    return map;
  }, [drivers]);

  const eligibleDrivers = useMemo(
    () =>
      drivers.filter(
        (d) =>
          d.relationship_status === 'ACTIVE' &&
          d.verification_status === 'VERIFIED' &&
          d.availability === 'AVAILABLE' &&
          d.live_assignments === 0
      ),
    [drivers]
  );

  const assignableOrders = useMemo(
    () =>
      orders.filter(
        (o) => ['ACCEPTED', 'PREPARING', 'DISPATCHED', 'OUT_FOR_DELIVERY'].includes(o.status)
      ),
    [orders]
  );

  const sendInvite = async () => {
    setInviteError('');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(inviteForm.email.trim())) {
      setInviteError(t('mp.sd.inviteEmail'));
      return;
    }
    setBusy('invite');
    try {
      await inviteDriver({
        email: inviteForm.email.trim(),
        fullName: inviteForm.fullName.trim() || undefined,
        phone: inviteForm.phone.trim() || undefined,
        notes: inviteForm.notes.trim() || undefined,
      });
      toast.success(t('mp.sd.inviteSent'));
      setInviteOpen(false);
      setInviteForm({ email: '', fullName: '', phone: '', notes: '' });
      await load();
    } catch {
      setInviteError(t('mp.sd.inviteFailed'));
    }
    setBusy(null);
  };

  const inviteApprovedDriver = async (driver: ApprovedDriverInTown) => {
    setInviteBusyId(driver.driver_id);
    try {
      await inviteDriver({
        email: driver.email ?? driver.phone,
        fullName: driver.full_name,
        phone: driver.phone,
      });
      toast.success(t('mp.sd.inviteSent'));
      await load();
    } catch {
      toast.error(t('mp.sd.inviteFailed'));
    }
    setInviteBusyId(null);
  };

  const changeRelationship = async (
    driver: SupplierDriver,
    status: 'ACTIVE' | 'SUSPENDED' | 'ENDED'
  ) => {
    const relationshipId = driver.relationship_id;
    if (!relationshipId) return;
    setBusy(relationshipId);
    try {
      await setDriverRelationshipStatus(relationshipId, status);
      toast.success(t('mp.sd.relationshipUpdated'));
      await load();
    } catch {
      toast.error(t('mp.sd.relationshipFailed'));
    }
    setBusy(null);
  };

  useEffect(() => {
    if (!assigning || !assignForm.driverId || !assignForm.distanceKm || Number(assignForm.distanceKm) <= 0) {
      setQuotePreview(null);
      setQuoteLoading(false);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    supabase.rpc('preview_driver_delivery_quote', {
      p_order_id: assigning.id,
      p_driver_id: assignForm.driverId,
      p_distance_km: Number(assignForm.distanceKm),
    }).then(({ data, error }) => {
      if (cancelled) return;
      setQuotePreview(error ? null : data as { fee_to_driver: number; billable_distance_km: number; rural_return_km: number; is_rural: boolean; currency: string });
      setQuoteLoading(false);
    });
    return () => { cancelled = true; };
  }, [assigning?.id, assignForm.driverId, assignForm.distanceKm]);

  const assign = async () => {
    if (!assigning) return;
    setAssignError('');
    if (!assignForm.driverId) {
      setAssignError(t('mp.sd.selectDriverPlaceholder'));
      return;
    }
    if (!Number.isFinite(Number(assignForm.distanceKm)) || Number(assignForm.distanceKm) <= 0 || Number(assignForm.distanceKm) > 1000) {
      setAssignError('Enter the road distance in kilometres (between 0 and 1,000 km).');
      return;
    }
    setBusy('assign');
    try {
      await assignOrderToDriver({
        orderId: assigning.id,
        driverId: assignForm.driverId,
        notes: assignForm.notes.trim() || undefined,
        estimatedArrivalAt: assignForm.estimatedArrivalAt
          ? new Date(assignForm.estimatedArrivalAt).toISOString()
          : null,
        distanceKm: Number(assignForm.distanceKm),
      });
      toast.success(t('mp.sd.assigned'));
      setAssigning(null);
      setAssignForm({ driverId: '', notes: '', estimatedArrivalAt: '', distanceKm: '' });
      await load();
    } catch {
      setAssignError(t('mp.sd.assignFailed'));
    }
    setBusy(null);
  };

  const openTrack = async (assignment: DeliveryAssignment) => {
    setBusy(`track-${assignment.id}`);
    try {
      const points = await fetchDeliveryLocations(assignment.id);
      setTrack({ id: assignment.id, points });
    } catch {
      toast.error(t('mp.loadFailed'));
    }
    setBusy(null);
  };

  const viewProof = async (proof: DeliveryProof) => {
    const path = proof.photo_path ?? proof.signature_path;
    if (!path) return;
    const url = await deliveryProofUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  if (supplierLoading || loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!supplier) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardContent className="py-12 text-center text-sm text-muted-foreground">
          {t('mp.sup.getStartedBody')}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
            <Truck className="h-6 w-6 text-primary" />
            {t('mp.sd.title')}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.sd.subtitle')}</p>
        </div>
        <Button onClick={() => { setInviteOpen(true); setInviteError(''); }}>
          <UserPlus className="mr-1.5 h-4 w-4" />
          {t('mp.sd.inviteDriver')}
        </Button>
      </div>

      {failed && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
            <p className="flex-1 text-sm text-destructive">{t('mp.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={load}>{t('mp.retry')}</Button>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="jobs">
        <TabsList>
          <TabsTrigger value="jobs">{t('mp.sd.tabJobs')}</TabsTrigger>
          <TabsTrigger value="drivers">{t('mp.sd.tabDrivers')}</TabsTrigger>
        </TabsList>

        <TabsContent value="jobs" className="mt-4 space-y-3">
          {assignableOrders.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                <Package className="h-10 w-10 text-muted-foreground" />
                <p className="font-medium">{t('mp.sd.jobsEmpty')}</p>
                <p className="max-w-md text-sm text-muted-foreground">{t('mp.sd.jobsEmptyHint')}</p>
              </CardContent>
            </Card>
          ) : (
            assignableOrders.map((order) => {
              const assignment = liveAssignmentByOrder.get(order.id);
              const proof = assignment ? proofs.get(assignment.id) : undefined;
              const tracking = track && track.id === assignment?.id ? track.points : null;

              return (
                <Card key={order.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-sm font-semibold">{order.order_number}</p>
                        <p className="text-xs text-muted-foreground">
                          {t('mp.orders.placedOn', { date: formatDate(order.created_at) })}
                        </p>
                      </div>
                      {assignment ? (
                        <Badge
                          variant="outline"
                          className={cn('text-xs', assignmentStatusTone(assignment.status))}
                        >
                          {t(`mp.drv.status.${assignment.status}`)}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-xs text-muted-foreground">
                          {t('mp.sd.unassigned')}
                        </Badge>
                      )}
                    </div>

                    {order.delivery_address && (
                      <p className="rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                        <MapPin className="mr-1 inline h-3 w-3" />
                        {order.delivery_address}
                      </p>
                    )}

                    {assignment ? (
                      <div className="space-y-2 text-sm">
                        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
                          <span>
                            <span className="text-muted-foreground">{t('mp.sd.driver')}: </span>
                            <span className="font-medium">
                              {driverName.get(assignment.driver_id) ?? t('mp.sd.driver')}
                            </span>
                          </span>
                          {assignment.fee_to_driver != null && (
                            <span>
                              <span className="text-muted-foreground">{t('mp.sd.driverFee')}: </span>
                              <span className="tabular-nums">
                                {formatMoney(assignment.fee_to_driver, order.currency)}
                              </span>
                            </span>
                          )}
                        </p>

                        {assignment.decline_reason && (
                          <p className="rounded-md border border-warning/20 bg-warning/5 px-2.5 py-1.5 text-xs">
                            {t('mp.sd.declineReason')}: {assignment.decline_reason}
                          </p>
                        )}
                        {assignment.failure_reason && (
                          <p className="rounded-md border border-destructive/20 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive">
                            {t('mp.sd.failureReason')}: {assignment.failure_reason}
                          </p>
                        )}

                        {proof ? (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-success/20 bg-success/5 px-2.5 py-1.5 text-xs">
                            <span className="flex items-center gap-1.5 font-medium text-success">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {t('mp.sd.proofOnFile')}
                            </span>
                            {proof.recipient_name && (
                              <span className="text-muted-foreground">
                                {t('mp.sd.proofRecipient')}: {proof.recipient_name}
                              </span>
                            )}
                            <span className="text-muted-foreground">
                              {t('mp.sd.proofCaptured', { date: formatDate(proof.captured_at) })}
                            </span>
                            {(proof.photo_path || proof.signature_path) && (
                              <button
                                type="button"
                                className="font-medium text-primary hover:underline"
                                onClick={() => viewProof(proof)}
                              >
                                {t('mp.sd.viewProof')}
                              </button>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">{t('mp.sd.noProof')}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy === `track-${assignment.id}`}
                            onClick={() => openTrack(assignment)}
                          >
                            {busy === `track-${assignment.id}` ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Navigation className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            {t('mp.sd.trackTitle')}
                          </Button>
                          {['DECLINED', 'FAILED', 'CANCELLED'].includes(assignment.status) && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setAssigning(order);
                                setAssignForm({
                                  driverId: '',
                                  notes: '',
                                  estimatedArrivalAt: '',
                                  distanceKm: '',
                                });
                                setAssignError('');
                              }}
                            >
                              {t('mp.sd.reassign')}
                            </Button>
                          )}
                        </div>

                        {tracking && (
                          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
                            <p className="font-medium">{t('mp.sd.trackTitle')}</p>
                            {tracking.length === 0 ? (
                              <p className="mt-1 text-muted-foreground">{t('mp.sd.trackEmpty')}</p>
                            ) : (
                              <>
                                <p className="mt-1 text-muted-foreground">
                                  {t('mp.sd.trackPoints', {
                                    count: tracking.length,
                                    days: settings?.location_retention_days ?? 30,
                                  })}
                                </p>
                                <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                                  <Clock className="h-3 w-3" />
                                  {t('mp.sd.latestPoint', {
                                    time: new Date(tracking[0].recorded_at).toLocaleString(),
                                  })}
                                </p>
                                <a
                                  className="mt-1.5 inline-flex items-center gap-1 font-medium text-primary hover:underline"
                                  href={`https://www.google.com/maps/search/?api=1&query=${tracking[0].latitude},${tracking[0].longitude}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  {t('mp.drv.openMaps')}
                                </a>
                              </>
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
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                        <span className="text-sm text-muted-foreground">{t('mp.sd.unassigned')}</span>
                        <Button
                          size="sm"
                          disabled={eligibleDrivers.length === 0}
                          onClick={() => {
                            setAssigning(order);
                            setAssignForm({
                              driverId: '',
                              notes: '',
                              estimatedArrivalAt: '',
                              distanceKm: '',
                            });
                            setAssignError('');
                          }}
                        >
                          <Truck className="mr-1.5 h-3.5 w-3.5" />
                          {t('mp.sd.assign')}
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="drivers" className="mt-4 space-y-3">
          <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {t('mp.sd.driverQueueNote')}
          </p>

          {drivers.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                <Bike className="h-10 w-10 text-muted-foreground" />
                <p className="font-medium">{t('mp.sd.driversEmpty')}</p>
                <p className="max-w-md text-sm text-muted-foreground">{t('mp.sd.driversEmptyHint')}</p>
                <Button className="mt-1" onClick={() => { setInviteOpen(true); setInviteError(''); }}>
                  <UserPlus className="mr-1.5 h-4 w-4" />
                  {t('mp.sd.inviteDriver')}
                </Button>
              </CardContent>
            </Card>
          ) : (
            drivers.map((driver) => (
              <Card key={driver.relationship_id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{driver.full_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {t(vehicleLabelKey(driver.vehicle_type))}
                        {driver.vehicle_registration ? ` · ${driver.vehicle_registration}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={cn('text-xs', driverVerificationTone(driver.verification_status))}
                      >
                        {t(`mp.drv.verification.${driver.verification_status}`)}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={cn('text-xs', relationshipStatusTone(driver.relationship_status))}
                      >
                        {t(`mp.drv.relStatus.${driver.relationship_status}`)}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                    <span>{driver.phone}</span>
                    {driver.email && <span>{driver.email}</span>}
                    <span>
                      {t('mp.sd.completedJobs')}: {driver.completed_deliveries}
                    </span>
                    <span>
                      {t('mp.sd.liveJobs')}: {driver.live_assignments}
                    </span>
                    {driver.accepts_location_tracking && (
                      <span className="flex items-center gap-1">
                        <ShieldCheck className="h-3 w-3" />
                        {t('mp.drv.trackingOn')}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    {driver.relationship_status !== 'ACTIVE' && driver.relationship_status !== 'INVITED' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === driver.relationship_id}
                        onClick={() => changeRelationship(driver, 'ACTIVE')}
                      >
                        {t('mp.sd.activate')}
                      </Button>
                    )}
                    {driver.relationship_status === 'ACTIVE' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy === driver.relationship_id}
                        onClick={() => changeRelationship(driver, 'SUSPENDED')}
                      >
                        {t('mp.sd.suspend')}
                      </Button>
                    )}
                    {driver.relationship_status !== 'ENDED' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-muted-foreground hover:text-destructive"
                        disabled={busy === driver.relationship_id}
                        onClick={() => {
                          if (window.confirm(t('mp.sd.end'))) changeRelationship(driver, 'ENDED');
                        }}
                      >
                        {t('mp.sd.end')}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))
          )}

          {/* Approved drivers in the supplier's area */}
          {approvedDrivers.length > 0 && (
            <div className="mt-6 space-y-3">
              <div>
                <h2 className="font-display text-lg font-semibold">{t('mp.sd.approvedDriversTitle')}</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">{t('mp.sd.approvedDriversHint')}</p>
              </div>
              {approvedDrivers.map((drv) => {
                const alreadyLinked = drivers.some(
                  (d) => d.driver_id === drv.driver_id &&
                    ['INVITED', 'ACTIVE', 'SUSPENDED'].includes(d.relationship_status)
                );
                return (
                  <Card key={drv.driver_id}>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{drv.full_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {t(vehicleLabelKey(drv.vehicle_type))}
                            {drv.vehicle_registration ? ` · ${drv.vehicle_registration}` : ''}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-xs',
                            drv.availability === 'AVAILABLE'
                              ? 'border-success/30 text-success'
                              : 'text-muted-foreground'
                          )}
                        >
                          {drv.availability === 'AVAILABLE'
                            ? t('mp.sd.approvedDriverAvailable')
                            : t('mp.sd.approvedDriverOffDuty')}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                        <span>{drv.phone}</span>
                        {drv.email && <span>{drv.email}</span>}
                        <span>
                          {t('mp.sd.approvedDriverDeliveries', { count: drv.completed_deliveries })}
                        </span>
                        {drv.base_town && <span>{drv.base_town}, {drv.base_county}</span>}
                        {drv.rating_count > 0 ? (
                          <span className="flex items-center gap-1">
                            <Star className="h-3 w-3 text-gold-500" />
                            {t('mp.sd.approvedDriverRating', {
                              rating: drv.rating_avg?.toFixed(1) ?? '0',
                              count: drv.rating_count,
                            })}
                          </span>
                        ) : (
                          <span>{t('mp.sd.approvedDriverNoRating')}</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                        {alreadyLinked ? (
                          <Badge variant="success" className="text-xs">
                            {t('mp.sd.approvedDriverAlreadyLinked')}
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={inviteBusyId === drv.driver_id}
                            onClick={() => inviteApprovedDriver(drv)}
                          >
                            {inviteBusyId === drv.driver_id && (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            )}
                            <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                            {t('mp.sd.approvedDriverInvite')}
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setInviteOpen(false)}
          />
          <Card className="relative w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="font-semibold">{t('mp.sd.inviteTitle')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('mp.sd.inviteBody')}</p>
              </div>

              {inviteError && (
                <p className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-sm text-destructive">
                  {inviteError}
                </p>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="invite-email">{t('mp.sd.inviteEmail')}</Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="invite-name">{t('mp.sd.inviteName')}</Label>
                  <Input
                    id="invite-name"
                    value={inviteForm.fullName}
                    onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="invite-phone">{t('mp.sd.invitePhone')}</Label>
                  <Input
                    id="invite-phone"
                    inputMode="tel"
                    value={inviteForm.phone}
                    onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-notes">{t('mp.sd.inviteNotes')}</Label>
                <Textarea
                  id="invite-notes"
                  rows={2}
                  value={inviteForm.notes}
                  onChange={(e) => setInviteForm({ ...inviteForm, notes: e.target.value })}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setInviteOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button disabled={busy === 'invite'} onClick={sendInvite}>
                  {busy === 'invite' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {t('mp.sd.sendInvite')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {assigning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setAssigning(null)}
          />
          <Card className="relative w-full max-w-md">
            <CardContent className="space-y-4 p-5">
              <div>
                <p className="font-semibold">{t('mp.sd.assignTitle')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('mp.sd.assignBody')}</p>
              </div>

              {assignError && (
                <p className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-sm text-destructive">
                  {assignError}
                </p>
              )}

              {eligibleDrivers.length === 0 ? (
                <p className="rounded-md border border-warning/30 bg-warning/5 px-2.5 py-2 text-sm">
                  {t('mp.sd.noEligibleDrivers')}
                </p>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="assign-driver">{t('mp.sd.selectDriver')}</Label>
                    <select
                      id="assign-driver"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={assignForm.driverId}
                      onChange={(e) => setAssignForm({ ...assignForm, driverId: e.target.value })}
                    >
                      <option value="">{t('mp.sd.selectDriverPlaceholder')}</option>
                      {eligibleDrivers.map((d) => (
                        <option key={d.driver_id} value={d.driver_id}>
                          {d.full_name} · {t(vehicleLabelKey(d.vehicle_type))}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="assign-distance">Road distance (km)</Label>
                      <Input
                        id="assign-distance"
                        type="number"
                        inputMode="decimal"
                        min="0.1"
                        max="1000"
                        step="0.1"
                        placeholder="e.g. 12.5"
                        value={assignForm.distanceKm}
                        onChange={(e) => setAssignForm({ ...assignForm, distanceKm: e.target.value })}
                      />
                      <p className="text-xs text-muted-foreground">Enter the road-route distance from supplier to farmer. Driver earnings are calculated automatically.</p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="assign-eta">{t('mp.sd.assignEta')}</Label>
                      <Input
                        id="assign-eta"
                        type="datetime-local"
                        value={assignForm.estimatedArrivalAt}
                        onChange={(e) =>
                          setAssignForm({ ...assignForm, estimatedArrivalAt: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                    {quoteLoading ? <span className="text-muted-foreground">Calculating driver earnings…</span> : quotePreview ? (
                      <div className="space-y-1">
                        <p className="font-semibold">Estimated driver earnings: {formatMoney(quotePreview.fee_to_driver, quotePreview.currency || 'KES')}</p>
                        <p className="text-xs text-muted-foreground">{Number(assignForm.distanceKm).toFixed(1)} km outbound · {quotePreview.billable_distance_km} km billable{quotePreview.is_rural ? ` · includes ${quotePreview.rural_return_km} km rural return allowance` : ''}</p>
                      </div>
                    ) : <span className="text-xs text-muted-foreground">Select a driver and enter the road distance to calculate the driver's guaranteed fee.</span>}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="assign-notes">{t('mp.sd.assignNotes')}</Label>
                    <Textarea
                      id="assign-notes"
                      rows={2}
                      value={assignForm.notes}
                      onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })}
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setAssigning(null)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  disabled={busy === 'assign' || eligibleDrivers.length === 0}
                  onClick={assign}
                >
                  {busy === 'assign' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {t('mp.sd.assignConfirm')}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
