import type { Metadata } from 'next';
import type { Language } from '@/lib/i18n/dictionary';
import { Navbar } from '@/components/landing/navbar';
import { PromoBanner } from '@/components/landing/promo-banner';
import { MarketplaceSection } from '@/components/landing/marketplace-section';
import { Footer } from '@/components/landing/footer';
import { DocumentLang } from '@/components/landing/document-lang';
import { LandingSupportChat } from '@/components/landing/support-chat';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { CookieBanner } from '@/components/landing/cookie-banner';

export const metadata: Metadata = {
  title: 'DairiQ Marketplace — Dairy Farm Supplies and Services',
  description: 'Connect dairy farmers, trusted suppliers and delivery partners through the DairiQ marketplace.',
  alternates: { canonical: '/marketplace', languages: { en: '/marketplace', sw: '/sw/marketplace' } },
  openGraph: { type: 'website', locale: 'en_KE', siteName: 'DairiQ', title: 'DairiQ Marketplace', description: 'A connected marketplace for dairy farmers, suppliers and delivery partners.', url: 'https://dairiq.com/marketplace' },
};

export function MarketplaceLandingPage({ lang }: { lang: Language }) {
  return (
    <CookieConsentProvider>
      <DocumentLang lang={lang} />
      <Navbar lang={lang} />
      <PromoBanner lang={lang} />
      <main className="pt-20"><MarketplaceSection lang={lang} /></main>
      <Footer lang={lang} />
      <LandingSupportChat lang={lang} />
      <CookieBanner />
    </CookieConsentProvider>
  );
}

export default function MarketplacePage() {
  return <MarketplaceLandingPage lang="en" />;
}
