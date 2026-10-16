'use client';

import { useEffect, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { getProductByPriceId, type StripeProduct } from '@/stripe-config';

export type SubscriptionData = {
  isActive: boolean;
  status: string | null;
  priceId: string | null;
  product: StripeProduct | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
};

const DEFAULT: SubscriptionData = {
  isActive: false,
  status: null,
  priceId: null,
  product: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
};

export function useSubscription() {
  const [data, setData] = useState<SubscriptionData>(DEFAULT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetch() {
      try {
        const supabase = createBrowserClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
        );

        const { data: rows, error: err } = await supabase
          .from('stripe_user_subscriptions')
          .select('*')
          .limit(1)
          .maybeSingle();

        if (err) throw err;

        if (!rows) {
          setData(DEFAULT);
          return;
        }

        const activeStatuses = ['active', 'trialing'];
        const isActive = activeStatuses.includes(rows.subscription_status ?? '');
        const product = rows.price_id ? getProductByPriceId(rows.price_id) : null;

        setData({
          isActive,
          status: rows.subscription_status ?? null,
          priceId: rows.price_id ?? null,
          product: product ?? null,
          currentPeriodEnd: rows.current_period_end ?? null,
          cancelAtPeriodEnd: rows.cancel_at_period_end ?? false,
        });
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Failed to load subscription');
      } finally {
        setLoading(false);
      }
    }

    fetch();
  }, []);

  return { ...data, loading, error };
}