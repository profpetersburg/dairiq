'use client';

import { useState } from 'react';
import { Check, Loader as Loader2, Star } from 'lucide-react';
import { type StripeProduct, formatPrice } from '@/stripe-config';
import { createCheckoutSession } from '@/lib/stripe-checkout';

type Props = {
  product: StripeProduct;
  isCurrentPlan: boolean;
};

const PROFESSIONAL_FEATURES = [
  'Unlimited milk records',
  'Health event tracking',
  'Breeding management',
  'Feed inventory',
  'Financial reports',
  'Mobile app access',
];

const ENTERPRISE_FEATURES = [
  'Everything in Professional',
  'Multi-farm management',
  'Advanced analytics',
  'Team access controls',
  'Custom reporting',
  'Priority support',
  'API access',
];

export default function PricingCard({ product, isCurrentPlan }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const features = product.tier === 'enterprise' ? ENTERPRISE_FEATURES : PROFESSIONAL_FEATURES;
  const isEnterprise = product.tier === 'enterprise';

  async function handleCheckout() {
    setLoading(true);
    setError(null);
    try {
      const origin = window.location.origin;
      const { url } = await createCheckoutSession({
        priceId: product.priceId,
        mode: product.mode,
        successUrl: `${origin}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${origin}/billing`,
      });
      window.location.href = url;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
      setLoading(false);
    }
  }

  return (
    <div
      className={`relative flex flex-col rounded-2xl border bg-white p-8 shadow-sm transition-shadow hover:shadow-md ${
        isEnterprise
          ? 'border-emerald-200 ring-2 ring-emerald-500 ring-offset-2'
          : 'border-gray-200'
      }`}
    >
      {product.badge && (
        <div className="absolute -top-3.5 left-1/2 -translate-x-1/2">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-white shadow-sm">
            <Star className="h-3 w-3 fill-white" />
            {product.badge}
          </span>
        </div>
      )}

      <div className="mb-6">
        <div className="mb-2 flex items-center gap-2">
          <span
            className={`rounded-md px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${
              isEnterprise
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-blue-100 text-blue-700'
            }`}
          >
            {product.tier}
          </span>
          {product.interval && (
            <span className="text-xs text-gray-500 capitalize">{product.interval}ly</span>
          )}
        </div>
        <h3 className="text-lg font-semibold text-gray-900">{product.name}</h3>
        <p className="mt-1 text-sm text-gray-500 leading-relaxed">{product.description}</p>
      </div>

      <div className="mb-6">
        <div className="flex items-baseline gap-1">
          <span className="text-3xl font-bold text-gray-900">
            {formatPrice(product.price, product.currencySymbol)}
          </span>
          {product.interval && (
            <span className="text-sm text-gray-500">/{product.interval}</span>
          )}
        </div>
      </div>

      <ul className="mb-8 flex-1 space-y-2.5">
        {features.map((f) => (
          <li key={f} className="flex items-start gap-2.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
            <span className="text-sm text-gray-600">{f}</span>
          </li>
        ))}
      </ul>

      {error && (
        <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>
      )}

      <button
        onClick={handleCheckout}
        disabled={loading || isCurrentPlan}
        className={`flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
          isCurrentPlan
            ? 'bg-gray-100 text-gray-500'
            : isEnterprise
            ? 'bg-emerald-600 text-white hover:bg-emerald-700 active:scale-[0.98] shadow-sm'
            : 'bg-gray-900 text-white hover:bg-gray-800 active:scale-[0.98] shadow-sm'
        }`}
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin" />}
        {isCurrentPlan ? 'Current Plan' : loading ? 'Redirecting…' : 'Get Started'}
      </button>
    </div>
  );
}