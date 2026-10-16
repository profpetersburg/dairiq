import { Wallet } from 'lucide-react';
import PricingSection from '@/components/billing/PricingSection';

export const metadata = {
  title: 'Billing & Plans – DairiQ',
};

export default function BillingPage() {
  return (
    <div className="min-h-screen bg-gray-50 px-4 py-12">
      <div className="mx-auto max-w-4xl">
        {/* Header */}
        <div className="mb-12 text-center">
          <div className="mb-4 inline-flex items-center justify-center rounded-2xl bg-emerald-100 p-3">
            <Wallet className="h-7 w-7 text-emerald-600" />
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-gray-900">
            Choose your plan
          </h1>
          <p className="mt-3 text-base text-gray-500 max-w-md mx-auto">
            Scale DairiQ to fit your farm. Switch or cancel at any time with no
            lock-in.
          </p>
        </div>

        <PricingSection />
      </div>
    </div>
  );
}