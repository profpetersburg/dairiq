import type { Metadata } from 'next';
import { Navbar } from '@/components/landing/navbar';
import { Hero } from '@/components/landing/hero';
import { StatsBar } from '@/components/landing/stats-bar';
import { CowSlideshow } from '@/components/landing/cow-slideshow';
import { Demo } from '@/components/landing/demo-lazy';
import { Features } from '@/components/landing/features';
import { HowItWorks } from '@/components/landing/how-it-works';
import { AISpotlight } from '@/components/landing/ai-spotlight';
import { OfflineSection } from '@/components/landing/offline';
import { Pricing } from '@/components/landing/pricing';
import { Testimonials } from '@/components/landing/testimonials';
import { FAQ } from '@/components/landing/faq';
import { CTA } from '@/components/landing/cta';
import { Footer } from '@/components/landing/footer';
import { PromoBanner } from '@/components/landing/promo-banner';
import { faqs } from '@/lib/demo-data';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'DairiQ — Run Your Dairy With Data',
  description:
    "Track every cow, every litre and every shilling — even when you're offline. The complete dairy farm management platform with AI-powered insights, herd management, milk production tracking, breeding, health, and farm profitability analytics.",
  alternates: {
    canonical: '/',
  },
};

const SITE_URL = 'https://dairiq.com';

const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: 'DairiQ',
  url: SITE_URL,
  logo: `${SITE_URL}/icon.svg`,
  description:
    'Dairy farm management platform with AI-powered insights, herd management, milk production tracking, breeding, health, and farm profitability analytics.',
  foundingDate: '2024',
  areaServed: ['Kenya', 'Uganda', 'Tanzania', 'Rwanda', 'Nigeria', 'Ghana', 'Ethiopia', 'Africa'],
  contactPoint: {
    '@type': 'ContactPoint',
    email: 'hello@dairiq.com',
    contactType: 'customer support',
    availableLanguage: ['English', 'Swahili'],
  },
  address: {
    '@type': 'PostalAddress',
    addressLocality: 'Nairobi',
    addressCountry: 'Kenya',
  },
  sameAs: [
    'https://twitter.com/dairiq',
    'https://facebook.com/dairiq',
    'https://linkedin.com/company/dairiq',
  ],
};

const websiteJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'DairiQ',
  url: SITE_URL,
  description:
    'Complete dairy farm management platform with AI-powered insights, offline-first design, and herd management tools.',
  publisher: { '@type': 'Organization', name: 'DairiQ', url: SITE_URL },
  potentialAction: {
    '@type': 'SearchAction',
    target: `${SITE_URL}/help?q={search_term_string}`,
    'query-input': 'required name=search_term_string',
  },
};

const softwareJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'DairiQ',
  applicationCategory: 'AgricultureApplication',
  operatingSystem: 'Web, Android, iOS',
  url: SITE_URL,
  description:
    'Complete dairy farm management platform with AI-powered insights, herd management, milk production tracking, breeding, health, and farm profitability analytics. Works offline and syncs when online.',
  offers: [
    { '@type': 'Offer', name: 'Starter', price: '0', priceCurrency: 'KES', description: 'Free for up to 10 animals' },
    { '@type': 'Offer', name: 'Professional', price: '1500', priceCurrency: 'KES', description: 'For growing herds' },
    { '@type': 'Offer', name: 'Enterprise', price: '5000', priceCurrency: 'KES', description: 'For large operations' },
  ],
  featureList: [
    'Herd Management',
    'Milk Production Tracking',
    'Breeding & Pregnancy Management',
    'Animal Health & Treatment Records',
    'Feed & Inventory Management',
    'Farm Profitability Analytics',
    'AI Farm Assistant',
    'Offline-First with Auto-Sync',
    'Multi-Farm Management',
    'M-Pesa & Card Payments',
  ],
  aggregateRating: {
    '@type': 'AggregateRating',
    ratingValue: '4.8',
    ratingCount: '8500',
  },
};

const faqJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faqs.map((faq) => ({
    '@type': 'Question',
    name: faq.q,
    acceptedAnswer: { '@type': 'Answer', text: faq.a },
  })),
};

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
  ],
};

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <Navbar />
      <PromoBanner />
      <main>
        <Hero />
        <StatsBar />
        <CowSlideshow />
        <Features />
        <HowItWorks />
        <Testimonials />
        <Demo />
        <AISpotlight />
        <OfflineSection />
        <Pricing />
        <FAQ />
        <CTA />
      </main>
      <Footer />
    </>
  );
}
