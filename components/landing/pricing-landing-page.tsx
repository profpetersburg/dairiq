import type { Metadata } from 'next';
import type { Language } from '@/lib/i18n/dictionary';
import { Navbar } from '@/components/landing/navbar';
import { PromoBanner } from '@/components/landing/promo-banner';
import { Pricing } from '@/components/landing/pricing';
import { Footer } from '@/components/landing/footer';
import { DocumentLang } from '@/components/landing/document-lang';
import { LandingSupportChat } from '@/components/landing/support-chat';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { CookieBanner } from '@/components/landing/cookie-banner';

export const metadata: Metadata = {
  title: 'DairiQ Pricing — Plans for Every Dairy Farm',
  description: 'Explore DairiQ subscription plans for smallholder and commercial dairy farms. Flexible plans, transparent pricing and local payment options.',
  alternates: { canonical: '/pricing', languages: { en: '/pricing', sw: '/sw/pricing' } },
  openGraph: { type: 'website', locale: 'en_KE', siteName: 'DairiQ', title: 'DairiQ Pricing', description: 'Find the right dairy farm management plan for your operation.', url: 'https://dairiq.com/pricing' },
};

export async function PricingLandingPage({ lang }: { lang: Language }) {
  return (
    <CookieConsentProvider>
      <DocumentLang lang={lang} />
      <Navbar lang={lang} />
      <PromoBanner lang={lang} />
      <main className="pt-20"><Pricing lang={lang} /></main>
      <Footer lang={lang} />
      <LandingSupportChat lang={lang} />
      <CookieBanner />
    </CookieConsentProvider>
  );
}

export default function PricingPage() {
  return <PricingLandingPage lang="en" />;
}
