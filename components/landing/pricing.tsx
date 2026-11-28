import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { pricingPlans as fallbackPlans } from '@/lib/demo-data';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import { PricingPlans, type PricingCardData } from './pricing-plans';

// Always fetch fresh plan data from the database so price changes are
// reflected immediately rather than served from the Next.js render cache.
export const revalidate = 0;

type Plan = {
  id: string;
  name: string;
  description: string;
  monthly_price: number;
  annual_price: number;
  currency: string;
  is_active: boolean;
  entitlements: Record<string, any>;
};

const FALLBACK_FEATURE_COUNTS: Record<string, number> = {
  free: 6,
  starter: 8,
  growth: 9,
  professional: 9,
};

export async function Pricing({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | number>, fallback?: string) =>
    landingT(lang, key, params, fallback);

  const { data } = await supabase
    .from('subscription_plans')
    .select('*')
    .eq('is_active', true)
    .order('monthly_price', { ascending: true });

  const plans: Plan[] = data && data.length > 0 ? data : [];

  // The `unit` value and entitlement keys are database values, so they are
  // resolved through a lookup with the raw value as fallback rather than
  // stored translated.
  const unitLabel = (raw: string) => t(`unit.${raw}`, undefined, raw);

  const getPlanFeatures = (plan: Plan): string[] => {
    const features: string[] = [];
    const ent = plan.entitlements || {};

    Object.entries(ent).forEach(([key, val]: [string, any]) => {
      if (val.enabled === false) return;

      const displayKey = key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      const limit = val.limit;
      const unit = val.unit ? unitLabel(val.unit) : '';

      if (limit === -1) {
        features.push(t('pricing.unlimited', { item: unit || displayKey }));
      } else if (limit > 0) {
        features.push(t('pricing.limited', { limit, item: unit || displayKey }));
      } else {
        features.push(displayKey);
      }
    });

    const matchingDemo = fallbackPlans.find(
      (p) =>
        p.name.toLowerCase() === plan.name.toLowerCase() ||
        (plan.monthly_price === 0 && p.price === '0')
    );

    if (matchingDemo && features.length < 3) {
      const slug = matchingDemo.name.toLowerCase();
      const count = FALLBACK_FEATURE_COUNTS[slug] ?? matchingDemo.features.length;
      return Array.from({ length: count }, (_, i) =>
        t(`plan.${slug}.f${i + 1}`, undefined, matchingDemo.features[i])
      ).filter(Boolean);
    }

    return features.length > 0 ? features : [plan.description || t('pricing.defaultFeature')];
  };

  const isHighlighted = (index: number) => {
    if (plans.length <= 1) return index === 0;
    return index === Math.floor(plans.length / 2);
  };

  let maxSavingsPercent = 0;

  const cards: PricingCardData[] = plans.map((plan, index) => {
    const isFree = plan.monthly_price === 0;
    const hasAnnual = plan.annual_price > 0;
    const annualPerMonth = hasAnnual ? Math.round(plan.annual_price / 12) : plan.monthly_price;
    const savingsPercent =
      !isFree && hasAnnual
        ? Math.round((1 - plan.annual_price / (plan.monthly_price * 12)) * 100)
        : 0;

    if (savingsPercent > maxSavingsPercent) maxSavingsPercent = savingsPercent;

    const currencyLabel = plan.currency === 'KES' ? 'KSh' : plan.currency;

    return {
      id: plan.id,
      name: plan.name,
      description: plan.description,
      currencyLabel,
      highlighted: isHighlighted(index),
      cta: t(isFree ? 'pricing.ctaFree' : 'pricing.ctaTrial'),
      features: getPlanFeatures(plan),
      monthlyPrice: plan.monthly_price,
      annualPrice: plan.annual_price,
      annualPerMonth,
      monthlyUnit: t(isFree ? 'pricing.forever' : 'pricing.month'),
      annualUnit: t('pricing.month'),
      annualNote:
        !isFree && hasAnnual
          ? t('pricing.billedYearly', {
              currency: currencyLabel,
              amount: plan.annual_price.toLocaleString(),
            })
          : null,
    };
  });

  return (
    <section id="pricing" className="border-y border-border bg-surface py-20 lg:py-28">
      <div className="mx-auto max-w-shell px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">{t('pricing.eyebrow')}</p>
          <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
            {t('pricing.title')}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('pricing.subtitle')}
          </p>
        </div>

        {cards.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            {t('pricing.empty')}
          </p>
        ) : (
          <PricingPlans plans={cards} maxSavingsPercent={maxSavingsPercent} lang={lang} />
        )}

        <p className="mt-8 text-center text-sm text-muted-foreground">
          {t('pricing.custom')}{' '}
          <Link href="/contact" className="font-medium text-brand-700 underline-offset-4 hover:underline">
            {t('pricing.customCta')}
          </Link>
        </p>
      </div>
    </section>
  );
}
