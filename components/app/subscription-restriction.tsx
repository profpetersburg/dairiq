'use client';

import Link from 'next/link';
import { Lock, CreditCard, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { LogoMark } from '@/components/brand/logo';
import { usePreferences } from '@/lib/preferences-context';
import type { SubscriptionStatus } from '@/lib/farm-context';

export function SubscriptionRestrictionScreen({
  subscription, partnerLinks,
}: {
  subscription: SubscriptionStatus;
  partnerLinks?: {supplier:boolean;driver:boolean;vet:boolean};
}) {
  const { t } = usePreferences();

  const planName = subscription?.plan_name ?? '—';
  const isTrial = subscription?.status === 'TRIAL' ||
    (subscription?.status === 'EXPIRED' && subscription.trial_ends_at != null && !subscription.paid_through_at);
  const starterNeedsEligiblePlan = subscription?.starter_eligibility_required === true;

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <div className="w-full max-w-lg space-y-6">
        <div className="flex items-center justify-center">
          <LogoMark className="h-12 w-12 rounded-xl text-xl" />
        </div>

        <Card>
          <CardContent className="space-y-5 py-8 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
              <Lock className="h-8 w-8 text-destructive" aria-hidden />
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-xl font-bold">
                {t(starterNeedsEligiblePlan ? 'sub.restriction.starterTitle' : 'sub.restriction.title')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {starterNeedsEligiblePlan ? t('sub.restriction.starterBody') : isTrial
                  ? t('sub.restriction.trialBody')
                  : t('sub.restriction.body')}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-muted/50 px-4 py-3 text-left">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{t('sub.restriction.plan')}</span>
                <span className="font-medium">{planName}</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{t('sub.restriction.status')}</span>
                <span className="font-medium text-destructive">
                  {t(starterNeedsEligiblePlan ? 'settings.sub.starterNeedsPlan' : 'sub.restriction.expired')}
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-primary/5 border border-primary/20 p-4 text-left">
              <p className="text-xs text-muted-foreground">
                {t('sub.restriction.dataSafe')}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Link href="/app/settings#subscription">
                <Button className="w-full" size="lg">
                  <CreditCard className="mr-2 h-4 w-4" aria-hidden />
                  {t(starterNeedsEligiblePlan || isTrial ? 'settings.sub.choosePlan' : 'settings.eligibility.chooseEligible')}
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
                </Button>
              </Link>
              {partnerLinks?.supplier && <Link href="/app/supplier"><Button variant="outline" className="w-full">{t('settings.eligibility.supplierWorkspace')}</Button></Link>}
              {partnerLinks?.driver && <Link href="/app/driver"><Button variant="outline" className="w-full">{t('settings.eligibility.driverWorkspace')}</Button></Link>}
              {partnerLinks?.vet && <Link href="/app/vet"><Button variant="outline" className="w-full">{t('settings.eligibility.vetWorkspace')}</Button></Link>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
