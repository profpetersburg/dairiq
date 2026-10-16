import type { Metadata } from 'next';

const SITE_URL = 'https://dairiq.com';

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Terms of Service', item: `${SITE_URL}/terms` },
  ],
};

const webPageJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  name: 'Terms of Service — DairiQ',
  url: `${SITE_URL}/terms`,
  description:
    'Read the DairiQ Terms of Service. Learn about your account, acceptable use, subscriptions and billing, offline functionality, intellectual property, data ownership, and more.',
  isPartOf: { '@type': 'WebSite', name: 'DairiQ', url: SITE_URL },
  publisher: { '@type': 'Organization', name: 'DairiQ', url: SITE_URL },
};

export const metadata: Metadata = {
  title: 'Terms of Service — DairiQ',
  description:
    'Read the DairiQ Terms of Service. Learn about your account, acceptable use, subscriptions and billing, offline functionality, intellectual property, data ownership, and more.',
  alternates: { canonical: '/terms' },
  openGraph: {
    title: 'Terms of Service — DairiQ',
    description:
      'DairiQ Terms of Service — account, acceptable use, subscriptions and billing, offline functionality, data ownership, and more.',
    type: 'article',
  },
};

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(webPageJsonLd) }}
      />
      {children}
    </>
  );
}
