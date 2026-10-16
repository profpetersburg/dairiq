import type { Metadata } from 'next';

const SITE_URL = 'https://dairiq.com';

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Privacy Policy', item: `${SITE_URL}/privacy` },
  ],
};

const webPageJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  name: 'Privacy Policy — DairiQ',
  url: `${SITE_URL}/privacy`,
  description:
    'Read the DairiQ Privacy Policy. Learn how we collect, use, store, and protect your personal data and farm data. Your data is encrypted, never sold, and you own it.',
  isPartOf: { '@type': 'WebSite', name: 'DairiQ', url: SITE_URL },
  publisher: { '@type': 'Organization', name: 'DairiQ', url: SITE_URL },
};

export const metadata: Metadata = {
  title: 'Privacy Policy — DairiQ',
  description:
    'Read the DairiQ Privacy Policy. Learn how we collect, use, store, and protect your personal data and farm data. Your data is encrypted, never sold, and you own it.',
  alternates: { canonical: '/privacy' },
  openGraph: {
    title: 'Privacy Policy — DairiQ',
    description:
      'How DairiQ collects, uses, stores, and protects your personal data and farm data. Encrypted, never sold, you own your data.',
    type: 'article',
  },
};

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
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
