'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import { cn } from '@/lib/utils';

export type PricingCardData = {
  id: string;
  name: string;
  description: string;
  currencyLabel: string;
  highlighted: boolean;
  cta: string;
  features: string[];
  monthlyPrice: number;
  annualPrice: number;
  annualPerMonth: number;
  monthlyUnit: string;
  annualUnit: string;
  annualNote: string | null;
};

export function PricingPlans({
  plans,
  maxSavingsPercent,
  lang,
}: {
  plans: PricingCardData[];
  maxSavingsPercent: number;
  lang: Language;
}) {
  const t = (key: string, params?: Record<string, string | number>) => landingT(lang, key, params);
  const [cycle, setCycle] = useState<'monthly' | 'annual'>('monthly');
  const annual = cycle === 'annual';
  const showToggle = maxSavingsPercent > 0;

  return (
    <>
      {showToggle && (
        <div className="mb-8 flex flex-col items-center gap-3">
          <div
            role="radiogroup"
            aria-label={t('pricing.billingCycle')}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-hairline"
          >
            <button
              role="radio"
              aria-checked={!annual}
              onClick={() => setCycle('monthly')}
              className={cn(
                'min-h-touch rounded-full px-5 text-sm font-medium transition-[background-color,color] duration-200 ease-smooth',
                !annual
                  ? 'bg-primary text-primary-foreground shadow-hairline'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('pricing.monthly')}
            </button>
            <button
              role="radio"
              aria-checked={annual}
              onClick={() => setCycle('annual')}
              className={cn(
                'flex min-h-touch items-center gap-2 rounded-full px-5 text-sm font-medium transition-[background-color,color] duration-200 ease-smooth',
                annual
                  ? 'bg-primary text-primary-foreground shadow-hairline'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t('pricing.annual')}
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                  annual ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-leaf-50 text-leaf-700'
                )}
              >
                {t('pricing.saveUpTo', { percent: maxSavingsPercent })}
              </span>
            </button>
          </div>
          <p className="text-sm text-muted-foreground">
            {annual ? t('pricing.billedYearlyShort') : t('pricing.billedMonthly')}
          </p>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:pt-4">
        {plans.map((plan) => {
          const isFree = plan.monthlyPrice === 0;
          const price = annual && !isFree ? plan.annualPerMonth : plan.monthlyPrice;
          const unit = annual && !isFree ? plan.annualUnit : plan.monthlyUnit;
          const note = annual && !isFree ? plan.annualNote : null;

          return (
            <Card
              key={plan.id}
              variant="interactive"
              className={cn(
                'relative flex flex-col p-6',
                plan.highlighted
                  ? 'border-primary/40 shadow-elevate ring-1 ring-primary/20 lg:scale-[1.04]'
                  : ''
              )}
            >
              {plan.highlighted && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <div className="flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow-elevate">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    {t('pricing.mostPopular')}
                  </div>
                </div>
              )}

              <div className="mb-4">
                <h3 className="font-display text-lg font-semibold leading-tight tracking-tight">{plan.name}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{plan.description}</p>
              </div>

              <div className="mb-6 min-h-[4.5rem]">
                <div className="flex items-baseline gap-1" data-numeric>
                  {price > 0 && (
                    <span className="text-sm font-medium text-muted-foreground">{plan.currencyLabel}</span>
                  )}
                  <span className="font-display text-4xl font-bold">{price.toLocaleString()}</span>
                  <span className="text-sm text-muted-foreground">/{unit}</span>
                </div>
                {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
                {note && annual && (
                  <p className="mt-1 text-xs font-medium text-leaf-700">
                    {t('pricing.saveAmountYearly', {
                      currency: plan.currencyLabel,
                      amount: (plan.monthlyPrice * 12 - plan.annualPrice).toLocaleString(),
                    })}
                  </p>
                )}
              </div>

              <Button
                className="w-full"
                variant={plan.highlighted ? 'default' : 'outline'}
                asChild
              >
                <Link href={`/signup?plan=${encodeURIComponent(plan.id)}&cycle=${cycle}`}>{plan.cta}</Link>
              </Button>

              <div className="mt-6 flex-1 space-y-3">
                {plan.features.map((feature) => (
                  <div key={feature} className="flex items-start gap-2.5 text-sm">
                    <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-leaf-50">
                      <Check className="h-3 w-3 text-leaf-700" aria-hidden="true" />
                    </div>
                    <span className="leading-relaxed text-muted-foreground">{feature}</span>
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
