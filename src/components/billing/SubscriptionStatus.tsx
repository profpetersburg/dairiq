'use client';

import { Zap, Crown } from 'lucide-react';
import { useSubscription } from '@/hooks/useSubscription';

export default function SubscriptionStatus() {
  const { isActive, product, status, loading } = useSubscription();

  if (loading) {
    return (
      <div className="h-6 w-28 animate-pulse rounded-full bg-gray-200" />
    );
  }

  if (!isActive || !product) {
    return (
      <a
        href="/billing"
        className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700 ring-1 ring-amber-200 hover:bg-amber-100 transition-colors"
      >
        <Zap className="h-3 w-3" />
        Upgrade Plan
      </a>
    );
  }

  const isEnterprise = product.tier === 'enterprise';

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ${
        isEnterprise
          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
          : 'bg-blue-50 text-blue-700 ring-blue-200'
      }`}
      title={`Status: ${status}`}
    >
      {isEnterprise ? (
        <Crown className="h-3 w-3" />
      ) : (
        <Zap className="h-3 w-3" />
      )}
      {product.name}
    </div>
  );
}