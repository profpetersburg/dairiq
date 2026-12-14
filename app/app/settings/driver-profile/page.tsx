'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AlertTriangle, BadgeCheck, Bike, CalendarClock, Loader2, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchMyDriverProfile,
  driverVerificationTone,
  vehicleLabelKey,
  formatDate,
  type DeliveryDriver,
} from '@/lib/marketplace';
import { cn } from '@/lib/utils';

export default function DriverVerificationPage() {
  const { t } = usePreferences();
  const [driver, setDriver] = useState<DeliveryDriver | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchMyDriverProfile()
      .then((profile) => {
        if (!cancelled) setDriver(profile);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  if (failed || !driver) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardContent className="flex items-start gap-3 p-5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden />
          <div className="space-y-3">
            <p className="text-sm">{failed ? 'We could not load your driver verification details.' : 'No driver application was found for this account.'}</p>
            <Link href="/app/driver"><Button variant="outline">Open driver registration</Button></Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const verified = driver.verification_status === 'VERIFIED' && driver.is_active;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/app/settings#driver-profile" className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to settings
        </Link>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
          <ShieldCheck className="h-6 w-6 text-primary" aria-hidden />
          Driver verification
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review your driver details, verification progress, administrator feedback and renewal dates.
        </p>
      </div>

      <Card className={verified ? 'border-success/30 bg-success/5' : 'border-warning/30 bg-warning/5'}>
        <CardContent className="flex items-start gap-3 p-5">
          {verified
            ? <BadgeCheck className="mt-0.5 h-6 w-6 shrink-0 text-success" aria-hidden />
            : <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-warning" aria-hidden />}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">
                {verified ? 'Your driver profile is verified' : 'Your driver profile is not yet cleared for deliveries'}
              </h2>
              <Badge variant="outline" className={cn('text-xs', driverVerificationTone(driver.verification_status))}>
                {t(`mp.drv.verification.${driver.verification_status}`)}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {verified
                ? 'You can access delivery jobs, earnings and delivery history from the Driver Portal.'
                : driver.verification_status === 'PENDING_VERIFICATION'
                  ? 'Your application has been submitted and is awaiting review by DairiQ. Your delivery workspace will become available once it is approved.'
                  : driver.verification_status === 'REJECTED'
                    ? 'Your application was not approved. Review the administrator notes below and contact DairiQ support if you need to correct or resubmit information.'
                    : driver.verification_status === 'SUSPENDED'
                      ? 'Your driver access is suspended. Contact DairiQ support for clarification before accepting deliveries.'
                      : driver.verification_status === 'EXPIRED'
                        ? 'Your verification has expired. Contact DairiQ support to arrange renewal before accepting deliveries.'
                        : 'Your driver profile is inactive. Contact DairiQ support to reactivate it before accepting deliveries.'}
            </p>
            {driver.verification_notes && (
              <div className="rounded-lg border border-border bg-background/80 p-3">
                <p className="text-xs font-semibold text-muted-foreground">Administrator notes</p>
                <p className="mt-1 whitespace-pre-wrap text-sm">{driver.verification_notes}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Bike className="h-4 w-4" aria-hidden />
            Application details
          </CardTitle>
          <CardDescription>These details are used during driver identity and vehicle checks.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div><p className="text-xs text-muted-foreground">Driver name</p><p className="font-medium">{driver.full_name}</p></div>
          <div><p className="text-xs text-muted-foreground">Phone</p><p className="font-medium">{driver.phone}</p></div>
          <div><p className="text-xs text-muted-foreground">Vehicle type</p><p className="font-medium">{t(vehicleLabelKey(driver.vehicle_type))}</p></div>
          <div><p className="text-xs text-muted-foreground">Vehicle registration</p><p className="font-medium">{driver.vehicle_registration || 'Not applicable / not supplied'}</p></div>
          <div><p className="text-xs text-muted-foreground">Base location</p><p className="font-medium">{[driver.base_town, driver.base_county].filter(Boolean).join(', ') || 'Not supplied'}</p></div>
          <div><p className="text-xs text-muted-foreground">Application submitted</p><p className="font-medium">{formatDate(driver.created_at)}</p></div>
          {driver.verified_at && <div><p className="text-xs text-muted-foreground">Verified on</p><p className="font-medium">{formatDate(driver.verified_at)}</p></div>}
          {driver.verification_expires_at && (
            <div className="flex items-start gap-2">
              <CalendarClock className="mt-0.5 h-4 w-4 text-muted-foreground" aria-hidden />
              <div><p className="text-xs text-muted-foreground">Verification expiry</p><p className="font-medium">{formatDate(driver.verification_expires_at)}</p></div>
            </div>
          )}
        </CardContent>
      </Card>

      {verified && (
        <div className="flex justify-end">
          <Link href="/app/driver"><Button>Open Driver Portal</Button></Link>
        </div>
      )}
    </div>
  );
}
