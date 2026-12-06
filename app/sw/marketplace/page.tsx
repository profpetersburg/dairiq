import type { Metadata } from 'next';
import { MarketplaceLandingPage } from '@/components/landing/marketplace-landing-page';

export const metadata: Metadata = {
  title: 'Soko la DairiQ — Bidhaa na Huduma za Shamba la Maziwa',
  description: 'Unganisha wafugaji wa ng’ombe wa maziwa, wasambazaji wanaoaminika na washirika wa usafirishaji kupitia DairiQ.',
  alternates: { canonical: '/sw/marketplace', languages: { en: '/marketplace', sw: '/sw/marketplace' } },
};

export default function SwahiliMarketplacePage() {
  return <MarketplaceLandingPage lang="sw" />;
}
