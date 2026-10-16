'use client';

import { useEffect, useState } from 'react';
import { CircleCheck as CheckCircle2, ArrowRight, LayoutDashboard } from 'lucide-react';
import Link from 'next/link';
import { useSubscription } from '@/hooks/useSubscription';

export default function BillingSuccessPage() {
  const [mounted, setMounted] = useState(false);
  const { product, isActive } = useSubscription();

  useEffect(() => {
    // Small delay for the entrance animation
    const t = setTimeout(() => setMounted(true), 50);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-teal-50 px-4">
      <div
        className={`w-full max-w-md text-center transition-all duration-500 ${
          mounted ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
        }`}
      >
        {/* Icon */}
        <div className="mb-6 flex justify-center">
          <div className="relative">
            <div className="absolute inset-0 animate-ping rounded-full bg-emerald-300 opacity-30" />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 shadow-lg shadow-emerald-200">
              <CheckCircle2 className="h-10 w-10 text-white" />
            </div>
          </div>
        </div>

        {/* Content */}
        <h1 className="text-2xl font-bold text-gray-900">Payment successful!</h1>

        {isActive && product ? (
          <p className="mt-2 text-gray-500">
            You&apos;re now on the{' '}
            <span className="font-semibold text-emerald-600">{product.name}</span>{' '}
            plan. All features are unlocked and ready to use.
          </p>
        ) : (
          <p className="mt-2 text-gray-500">
            Your payment was processed successfully. Your plan is now active.
          </p>
        )}

        {/* Details Card */}
        <div className="mt-8 rounded-2xl border border-emerald-100 bg-white p-6 shadow-sm text-left space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">Status</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Active
            </span>
          </div>
          {product && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-gray-500">Plan</span>
              <span className="font-medium text-gray-900">{product.name}</span>
            </div>
          )}
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">Receipt</span>
            <span className="text-gray-500 text-xs">Sent to your email</span>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-6 flex flex-col gap-3">
          <Link
            href="/dashboard"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.98] transition-all"
          >
            <LayoutDashboard className="h-4 w-4" />
            Go to Dashboard
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/billing"
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-3 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors"
          >
            View Billing
          </Link>
        </div>
      </div>
    </div>
  );
}