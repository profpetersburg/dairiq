'use client';

import { useState } from 'react';
import { STRIPE_PRODUCTS } from '@/stripe-config';
import PricingCard from './PricingCard';
import { useSubscription } from '@/hooks/useSubscription';

type BillingCycle = 'monthly' | 'annual';

export default function PricingSection() {
  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const { priceId, isActive, loading } = useSubscription();

  const displayed = STRIPE_PRODUCTS.filter((p) =>
    cycle === 'monthly'
      ? p.interval === 'month'
      : p.interval === 'year'
  );

  return (
    <div className="w-full">
      {/* Cycle Toggle */}
      <div className="mb-10 flex justify-center">
        <div className="inline-flex items-center rounded-xl border border-gray-200 bg-gray-50 p-1 shadow-sm">
          {(['monthly', 'annual'] as BillingCycle[]).map((c) => (
            <button
              key={c}
              onClick={() => setCycle(c)}
              className={`relative rounded-lg px-5 py-2 text-sm font-medium transition-all ${
                cycle === c
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {c === 'annual' && (
                <span className="absolute -top-2 -right-2 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
                  Save
                </span>
              )}
              {c.charAt(0).toUpperCase() + c.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-200 border-t-emerald-500" />
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 max-w-3xl mx-auto">
          {displayed.map((product) => (
            <PricingCard
              key={product.priceId}
              product={product}
              isCurrentPlan={isActive && priceId === product.priceId}
            />
          ))}
        </div>
      )}

      <p className="mt-8 text-center text-xs text-gray-400">
        Prices in Kenyan Shillings (KES). VAT may apply. Cancel anytime.
      </p>
    </div>
  );
}