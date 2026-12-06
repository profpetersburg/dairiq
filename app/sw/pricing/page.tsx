import type { Metadata } from 'next';
import { PricingLandingPage } from '@/components/landing/pricing-landing-page';

export const metadata: Metadata = {
  title: 'Bei za DairiQ — Mipango kwa Kila Shamba la Maziwa',
  description: 'Angalia mipango ya usajili ya DairiQ kwa mashamba madogo na makubwa ya maziwa.',
  alternates: { canonical: '/sw/pricing', languages: { en: '/pricing', sw: '/sw/pricing' } },
};

export default function SwahiliPricingPage() {
  return <PricingLandingPage lang="sw" />;
}
