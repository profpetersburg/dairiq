'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Check, Sparkles, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { pricingPlans as fallbackPlans } from '@/lib/demo-data';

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

export function Pricing() {
  const [annual, setAnnual] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase
      .from('subscription_plans')
      .select('*')
      .eq('is_active', true)
      .order('monthly_price', { ascending: true })
      .then(({ data }) => {
        if (data && data.length > 0) {
          setPlans(data);
        }
        setLoading(false);
      });
  }, []);

  const formatPrice = (amount: number) => {
    return amount.toLocaleString();
  };

  const getPlanFeatures = (plan: Plan): string[] => {
    const features: string[] = [];
    const ent = plan.entitlements || {};

    Object.entries(ent).forEach(([key, val]: [string, any]) => {
      if (val.enabled === false) return;

      const displayKey = key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      const limit = val.limit;
      const unit = val.unit || '';

      if (limit === -1) {
        features.push(unit ? `Unlimited ${unit}` : `Unlimited ${displayKey}`);
      } else if (limit > 0) {
        features.push(unit ? `${limit} ${unit}` : `${displayKey} (${limit})`);
      } else {
        features.push(displayKey);
      }
    });

    // Fallback to demo-data features if entitlements are sparse
    const matchingDemo = fallbackPlans.find((p) =>
      p.name.toLowerCase() === plan.name.toLowerCase() ||
      (plan.monthly_price === 0 && p.price === '0')
    );
    if (matchingDemo && features.length < 3) {
      return matchingDemo.features;
    }

    return features.length > 0 ? features : [plan.description || 'DairiQ subscription plan'];
  };

  const getPlanCta = (plan: Plan): string => {
    if (plan.monthly_price === 0) return 'Start Free';
    return 'Start 14-day Trial';
  };

  const isHighlighted = (plan: Plan, index: number): boolean => {
    // Highlight the middle plan (Professional or the second-to-last)
    if (plans.length <= 1) return index === 0;
    return index === Math.floor(plans.length / 2);
  };

  const displayPlans = loading ? [] : plans;

  return (
    <section id="pricing" className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">Pricing</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Simple pricing that scales with your herd
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            Start free with 10 animals. Upgrade when you grow. Cancel anytime.
          </p>

          <div className="mt-8 inline-flex items-center gap-1 rounded-full border border-border bg-card p-1 shadow-sm">
            <button
              onClick={() => setAnnual(false)}
              className={cn(
                'rounded-full px-4 py-1.5 text-sm font-medium transition-all',
                !annual ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Monthly
            </button>
            <button
              onClick={() => setAnnual(true)}
              className={cn(
                'flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition-all',
                annual ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Annual
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                  annual ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-success/10 text-success'
                )}
              >
                Save ~17%
              </span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:pt-4">
            {displayPlans.map((plan, index) => {
              const price = annual
                ? Math.round(plan.annual_price / 12)
                : plan.monthly_price;
              const highlighted = isHighlighted(plan, index);
              const features = getPlanFeatures(plan);
              const cta = getPlanCta(plan);
              const currencyLabel = plan.currency === 'KES' ? 'KSh' : plan.currency;

              return (
                <Card
                  key={plan.id}
                  className={cn(
                    'relative flex flex-col rounded-2xl p-6 transition-all duration-300 hover:-translate-y-1',
                    highlighted
                      ? 'border-primary/40 shadow-float ring-1 ring-primary/20 lg:scale-[1.04]'
                      : 'hover:shadow-elevate'
                  )}
                >
                  {highlighted && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                      <div className="flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow-md">
                        <Sparkles className="h-3 w-3" />
                        Most popular
                      </div>
                    </div>
                  )}

                  <div className="mb-4">
                    <h3 className="font-display text-lg font-semibold">{plan.name}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{plan.description}</p>
                  </div>

                  <div className="mb-6">
                    <div className="flex items-baseline gap-1">
                      {price > 0 && <span className="text-sm font-medium text-muted-foreground">{currencyLabel}</span>}
                      <span className="font-display text-4xl font-bold">{formatPrice(price)}</span>
                      <span className="text-sm text-muted-foreground">
                        /{price === 0 ? 'forever' : annual ? 'mo billed annually' : 'month'}
                      </span>
                    </div>
                  </div>

                  <Button
                    className={cn('w-full rounded-full', highlighted && 'shadow-md')}
                    variant={highlighted ? 'default' : 'outline'}
                    asChild
                  >
                    <Link href="/signup">{cta}</Link>
                  </Button>

                  <div className="mt-6 space-y-3 flex-1">
                    {features.map((feature) => (
                      <div key={feature} className="flex items-start gap-2.5 text-sm">
                        <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success/10 mt-0.5">
                          <Check className="h-3 w-3 text-success" />
                        </div>
                        <span className="text-muted-foreground">{feature}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <p className="mt-8 text-center text-sm text-muted-foreground">
          Need a custom plan?{' '}
          <Link href="/contact" className="font-medium text-primary hover:underline">
            Contact us for Enterprise pricing
          </Link>
        </p>
      </div>
    </section>
  );
}
