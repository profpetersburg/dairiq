'use client';

import { CheckCircle2, ChevronDown, Loader2, Truck, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { usePreferences } from '@/lib/preferences-context';
import { formatMoney, type DriverQueueItem } from '@/lib/marketplace';

// Offers are valid for 90 seconds (see the offer-expiry handling in the driver portal).
const OFFER_SECONDS = 90;
const RING_RADIUS = 34;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type DriverOfferDialogProps = {
  offer: DriverQueueItem | null;
  /** Current time in ms, ticking once a second from the portal. */
  now: number;
  vehicleFallback?: string | null;
  busy: boolean;
  online: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

export function DriverOfferDialog({
  offer, now, vehicleFallback, busy, online, onAccept, onDecline,
}: DriverOfferDialogProps) {
  const { t } = usePreferences();

  const secondsLeft = offer?.response_expires_at
    ? Math.max(0, Math.ceil((new Date(offer.response_expires_at).getTime() - now) / 1000))
    : null;
  const fraction = secondsLeft === null ? 1 : Math.min(1, secondsLeft / OFFER_SECONDS);
  const vehicle = offer?.vehicle_type?.replaceAll('_', ' ') || vehicleFallback?.replaceAll('_', ' ') || null;

  return (
    <Dialog
      open={Boolean(offer)}
      onOpenChange={() => { /* The driver must explicitly accept or decline this offer. */ }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] max-w-md overflow-y-auto border-2 border-primary shadow-2xl"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        {offer && (
          <>
            <DialogHeader>
              <div className="relative mx-auto mb-1 h-20 w-20">
                <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90" aria-hidden="true">
                  <circle cx="40" cy="40" r={RING_RADIUS} fill="none" strokeWidth="7" className="stroke-muted" />
                  <circle
                    cx="40" cy="40" r={RING_RADIUS} fill="none" strokeWidth="7" strokeLinecap="round"
                    className="stroke-primary motion-safe:transition-[stroke-dashoffset] motion-safe:duration-1000 motion-safe:ease-linear"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={RING_CIRCUMFERENCE * (1 - fraction)}
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center">
                  {secondsLeft === null ? (
                    <Truck className="h-7 w-7 text-primary" aria-hidden="true" />
                  ) : (
                    <span className="font-display text-xl font-bold tabular-nums" role="timer" aria-label={`${secondsLeft} seconds left`}>
                      {secondsLeft}
                    </span>
                  )}
                </span>
              </div>
              <DialogTitle className="text-center text-2xl">
                {t('mp.drv.offer.title', undefined, 'New delivery request')}
              </DialogTitle>
              <DialogDescription className="text-center">
                {t('mp.drv.offer.subtitle', undefined, 'Accept this delivery before the countdown expires.')}
              </DialogDescription>
            </DialogHeader>

            <div className="rounded-xl bg-primary/5 p-4 text-center">
              <p className="text-xs font-medium text-muted-foreground">
                {t('mp.drv.offer.expected', undefined, 'Expected earnings')}
              </p>
              <p className="mt-1 font-display text-3xl font-bold tabular-nums">
                {offer.fee_to_driver != null
                  ? formatMoney(offer.fee_to_driver, offer.currency)
                  : 'To be confirmed'}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {offer.billable_distance_km != null
                  ? `${Number(offer.billable_distance_km).toFixed(1)} km delivery distance`
                  : 'Delivery distance shown in the route details'}
              </p>
            </div>

            <ol className="space-y-0 text-sm">
              <li className="flex gap-3">
                <span className="flex flex-col items-center pt-1.5" aria-hidden="true">
                  <span className="h-3 w-3 rounded-full bg-primary" />
                  <span className="my-1 w-0.5 flex-1 bg-border" />
                </span>
                <div className="pb-4">
                  <p className="text-xs text-muted-foreground">{t('mp.drv.offer.collectFrom', undefined, 'Collect from')}</p>
                  <p className="font-semibold">{offer.supplier_name}</p>
                  {offer.supplier_address && <p className="text-muted-foreground">{offer.supplier_address}</p>}
                </div>
              </li>
              <li className="flex gap-3">
                <span className="flex flex-col items-center pt-1.5" aria-hidden="true">
                  <span className="h-3 w-3 rounded-full bg-accent" />
                </span>
                <div>
                  <p className="text-xs text-muted-foreground">{t('mp.drv.offer.deliverTo', undefined, 'Deliver to')}</p>
                  <p className="font-semibold">
                    {offer.delivery_address || 'Buyer location provided in route details'}
                  </p>
                </div>
              </li>
            </ol>

            <div className="space-y-2 border-t border-border pt-3 text-sm">
              <details className="group">
                <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
                  {t('mp.drv.offer.breakdown', undefined, 'How this fee is calculated')}
                  <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 pb-2 text-muted-foreground">
                  {offer.base_fee != null && (<><dt>Base fee</dt><dd className="tabular-nums">{formatMoney(offer.base_fee, offer.currency)}</dd></>)}
                  {offer.distance_fee != null && (<><dt>Distance</dt><dd className="tabular-nums">{formatMoney(offer.distance_fee, offer.currency)}</dd></>)}
                  {Number(offer.traffic_delay_fee ?? 0) > 0 && (<><dt>Traffic allowance</dt><dd className="tabular-nums">{formatMoney(offer.traffic_delay_fee ?? 0, offer.currency)}</dd></>)}
                  {Number(offer.waiting_fee ?? 0) > 0 && (<><dt>Waiting allowance</dt><dd className="tabular-nums">{formatMoney(offer.waiting_fee ?? 0, offer.currency)}</dd></>)}
                  {Number(offer.rural_return_km ?? 0) > 0 && (<><dt>Rural return</dt><dd className="tabular-nums">{Number(offer.rural_return_km).toFixed(1)} km</dd></>)}
                </dl>
              </details>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Vehicle</span>
                <span className="font-medium">{vehicle || 'Your registered vehicle'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Order</span>
                <span className="font-mono font-medium">{offer.order_number}</span>
              </div>
            </div>

            {!online && (
              <p role="status" className="flex items-center justify-center gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-center text-sm">
                <WifiOff className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                {t('mp.drv.offer.reconnect', undefined, 'Reconnect to accept this request.')}
              </p>
            )}

            <DialogFooter className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
              <Button
                type="button"
                variant="outline"
                className="h-14 w-full border-destructive text-base text-destructive hover:bg-destructive/10"
                disabled={busy || !online}
                onClick={onDecline}
              >
                {t('mp.drv.offer.decline', undefined, 'Decline')}
              </Button>
              <Button type="button" className="h-14 w-full text-base" disabled={busy || !online} onClick={onAccept}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />}
                {t('mp.drv.offer.accept', undefined, 'Accept delivery')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
