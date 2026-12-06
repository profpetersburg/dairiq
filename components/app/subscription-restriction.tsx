'use client';

import Link from 'next/link';
import { Lock, CreditCard, ArrowRight, LifeBuoy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { LogoMark } from '@/components/brand/logo';
import { usePreferences } from '@/lib/preferences-context';
import type { SubscriptionStatus } from '@/lib/farm-context';

export function SubscriptionRestrictionScreen({
  subscription,
}: {
  subscription: SubscriptionStatus;
}) {
  const { t } = usePreferences();

  const planName = subscription?.plan_name ?? '—';
  const isTrial = subscription?.status === 'TRIAL';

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
                {t('sub.restriction.title')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {isTrial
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
                  {t('sub.restriction.expired')}
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-primary/5 border border-primary/20 p-4 text-left">
              <p className="text-xs text-muted-foreground">
                {t('sub.restriction.dataSafe')}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Link href="/app/settings">
                <Button className="w-full" size="lg">
                  <CreditCard className="mr-2 h-4 w-4" aria-hidden />
                  {t('sub.restriction.renew')}
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
                </Button>
              </Link>
              <Link href="/app/contact">
                <Button variant="outline" className="w-full">
                  <LifeBuoy className="mr-2 h-4 w-4" aria-hidden />
                  {t('sub.restriction.support')}
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
