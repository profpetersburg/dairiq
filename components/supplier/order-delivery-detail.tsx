'use client';

import { useCallback, useRef, useState } from 'react';
import { Phone, ExternalLink, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useSupplier } from '@/lib/use-supplier';
import { usePreferences } from '@/lib/preferences-context';
import { useOrderData, useSection } from './use-supplier-data';
import { PortalError, PortalLoading } from './portal-state';
import { detailPanel } from './order-detail-content';
import { DeliveryRouteMap } from '@/components/driver/delivery-route-map';
import {
  fetchAssignments, fetchDeliveryProof, fetchDeliveryLocations, fetchSupplierDrivers, fetchNearbySupplierDrivers,
  assignOrderToDriver, deliveryProofUrl, vehicleLabelKey, assignmentStatusTone,
  formatDate, formatMoney, type MarketplaceOrder, type DeliveryAssignment, type SupplierDriver,
} from '@/lib/marketplace';
import { toast } from 'sonner';

function ProofAndTracking({ order, assignment }: { order: MarketplaceOrder; assignment: DeliveryAssignment }) {
  const { t } = usePreferences();
  const { reportError } = useSupplier();
  const proofs = useSection(useCallback(() => fetchDeliveryProof([assignment.id]), [assignment.id, assignment.status]), reportError);
  const [showPoints, setShowPoints] = useState(false);
  const points = useSection(useCallback(() => showPoints ? fetchDeliveryLocations(assignment.id) : Promise.resolve([]), [assignment.id, showPoints]), reportError);
  const proof = proofs.data?.[0];
  const active = ['ACCEPTED', 'IN_TRANSIT', 'ARRIVED'].includes(assignment.status);
  return (
    <div className="space-y-3">
      {proofs.failed && <PortalError retry={proofs.reload} stale={proofs.data !== undefined} />}
      {proof && <div className="space-y-2 rounded-xl bg-muted/50 p-3">
        <p className="text-sm font-semibold">{t('mp.sord.deliveryProof')}</p>
        <p className="text-sm">{t(`mp.drv.proof.${proof.proof_type}`)}</p>
        {proof.recipient_name && <p className="text-sm text-muted-foreground">{proof.recipient_name}{proof.recipient_relationship && ` · ${proof.recipient_relationship}`}</p>}
        {proof.notes && <p className="text-sm text-muted-foreground">{proof.notes}</p>}
        {(proof.photo_path || proof.signature_path) && <Button variant="outline" className="min-h-11 rounded-full" onClick={async () => {
          try {
            const path = proof.photo_path ?? proof.signature_path;
            if (!path) return;
            const url = await deliveryProofUrl(path);
            if (url) window.open(url, '_blank', 'noopener,noreferrer');
            else toast.error(t('mp.loadFailed'));
          } catch (error) { reportError(error); toast.error(t('mp.loadFailed')); }
        }}><ExternalLink className="mr-2 h-4 w-4" aria-hidden />{t('mp.sord.viewProof')}</Button>}
      </div>}
      {active && <DeliveryRouteMap assignmentId={assignment.id} destinationLat={order.delivery_lat} destinationLng={order.delivery_lng} destinationAddress={order.delivery_address} />}
      {active && <Button variant="outline" className="min-h-11 rounded-full" onClick={() => { if (showPoints) void points.reload(); else setShowPoints(true); }}>{t('mp.trk.trackDelivery')}</Button>}
      {showPoints && <>
        {points.failed && <PortalError retry={points.reload} stale={points.data !== undefined} />}
        {points.data?.length === 0 && !points.failed && <p className="text-sm text-muted-foreground">{t('mp.sord.noTrackingPoints')}</p>}
        {points.data?.slice(-5).reverse().map((point, index) => <p key={index} className="text-xs text-muted-foreground tabular-nums">{Number(point.latitude).toFixed(5)}, {Number(point.longitude).toFixed(5)} · {formatDate(point.recorded_at)}</p>)}
      </>}
    </div>
  );
}

export function OrderDeliveryDetail({ order }: { order: MarketplaceOrder }) {
  const { t } = usePreferences();
  const { reportError } = useSupplier();
  const { data, online, failed, refreshOrder } = useOrderData();
  const journey = data?.journeys.find(value => value.order_id === order.id);
  const assignments = useSection(useCallback(() => fetchAssignments([order.id]), [order.id, journey?.status, journey?.journey_stage]), reportError);
  const drivers = useSection(fetchSupplierDrivers, reportError);
  const nearby = useSection(fetchNearbySupplierDrivers, reportError);
  const assignment = assignments.data?.find(value => ['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED'].includes(value.status)) ?? assignments.data?.[0];
  const active = assignment && ['ASSIGNED', 'ACCEPTED', 'IN_TRANSIT', 'ARRIVED', 'COMPLETED'].includes(assignment.status);
  const driver = [...(drivers.data ?? []), ...(nearby.data ?? [])].find(value => value.driver_id === assignment?.driver_id);
  const eligible = nearby.data?.filter(value => ['ACTIVE', 'MARKETPLACE_POOL'].includes(value.relationship_status) && value.verification_status === 'VERIFIED' && value.availability === 'AVAILABLE' && value.live_assignments === 0 && (!order.selected_vehicle_type || value.vehicle_type === order.selected_vehicle_type)) ?? [];
  const canAssign = assignments.data !== undefined && !assignments.failed && !nearby.failed && !active && ['ACCEPTED', 'PREPARING', 'DISPATCHED'].includes(order.status);
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<SupplierDriver | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const submit = async () => {
    if (!selection || !canAssign || failed || !online || lock.current || order.delivery_distance_km == null) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await assignOrderToDriver({ orderId: order.id, driverId: selection.driver_id, notes: notes.trim() || undefined, estimatedArrivalAt: null, distanceKm: order.delivery_distance_km });
      toast.success(t('mp.sd.assigned'));
      setOpen(false);
      await Promise.all([assignments.reload(), nearby.reload(), refreshOrder(order.id)]);
    } catch (reason) {
      reportError(reason);
      setError(t('mp.sd.assignFailed'));
    } finally { setBusy(false); lock.current = false; }
  };
  if (order.fulfilment_method === 'COLLECTION') return null;
  return (
    <section className={detailPanel}>
      <h2 className="font-display text-lg font-bold">{t('mp.sord.deliveryAssignment')}</h2>
      {assignments.failed && <PortalError retry={assignments.reload} stale={assignments.data !== undefined} />}
      {drivers.failed && <PortalError retry={drivers.reload} stale={drivers.data !== undefined} />}
      {nearby.failed && <PortalError retry={nearby.reload} stale={nearby.data !== undefined} />}
      {assignments.data === undefined && !assignments.failed && <PortalLoading />}
      {assignment && <>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><p className="font-semibold">{driver?.full_name ?? '—'}</p>{driver && <p className="text-sm text-muted-foreground">{t(vehicleLabelKey(driver.vehicle_type))}</p>}<p className="text-sm text-muted-foreground">{t('mp.sord.feeToDriver')}: {assignment.fee_to_driver == null ? '—' : formatMoney(assignment.fee_to_driver, order.currency)}</p></div>
          <Badge variant="outline" className={assignmentStatusTone(assignment.status)}>{t(`mp.drv.status.${assignment.status}`)}</Badge>
        </div>
        {assignment.estimated_arrival_at && <p className="text-sm">{t('mp.sui.estimatedArrival')}: {new Date(assignment.estimated_arrival_at).toLocaleString()}</p>}
        {driver?.phone && active && assignment.status !== 'COMPLETED' && /^\+?[\d\s()-]{7,20}$/.test(driver.phone) && <Button asChild variant="outline" className="min-h-11 rounded-full"><a href={`tel:${driver.phone.replace(/[\s()-]/g, '')}`}><Phone className="mr-2 h-4 w-4" aria-hidden />{t('mp.sui.callDriver')}</a></Button>}
        <ProofAndTracking order={order} assignment={assignment} />
      </>}
      {canAssign && <>
        <Button className="min-h-14 w-full rounded-full" disabled={!online || failed || busy || eligible.length === 0 || order.delivery_distance_km == null} onClick={() => { setSelection(null); setNotes(''); setError(''); setOpen(true); }}>{t('mp.sord.assignDriver')}</Button>
        {nearby.data !== undefined && eligible.length === 0 && <p className="text-sm text-muted-foreground">{t('mp.sd.noEligibleDrivers')}</p>}
      </>}
      <Sheet open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
        <SheetContent side="bottom" className="mx-auto max-h-[95dvh] max-w-lg space-y-4 overflow-y-auto rounded-t-[20px] pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <SheetHeader><SheetTitle>{t('mp.sord.assignDriver')}</SheetTitle><SheetDescription>{t('mp.sord.assignDriverHint')}</SheetDescription></SheetHeader>
          <div className="space-y-2" role="group" aria-label={t('mp.sd.selectDriver')}>
            {eligible.map(value => <Button key={value.driver_id} variant={selection?.driver_id === value.driver_id ? 'default' : 'outline'} className="min-h-14 h-auto w-full justify-start whitespace-normal rounded-xl py-3 text-left" aria-pressed={selection?.driver_id === value.driver_id} onClick={() => setSelection(value)}><span>{value.full_name} · {t(vehicleLabelKey(value.vehicle_type))} · {value.completed_deliveries} {t('mp.sord.completedDeliveries')}</span></Button>)}
          </div>
          <p className="text-sm text-muted-foreground">{t('mp.sui.driverPriceHint')}</p>
          <Label htmlFor="driver-notes">{t('mp.sord.assignmentNotes')}</Label><Textarea id="driver-notes" value={notes} onChange={event => setNotes(event.target.value)} rows={2} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="min-h-14 w-full rounded-full" disabled={!selection || !canAssign || busy || !online || failed} onClick={() => void submit()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}{t('mp.sord.confirmAssignment')}</Button>
        </SheetContent>
      </Sheet>
    </section>
  );
}
