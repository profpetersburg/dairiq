import type { Metadata } from 'next';

const SITE_URL = 'https://dairiq.com';

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'About', item: `${SITE_URL}/about` },
  ],
};

const webPageJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'AboutPage',
  name: 'About DairiQ — Our Mission to Digitise Dairy Farming',
  url: `${SITE_URL}/about`,
  description:
    'DairiQ is building the operating system for dairy farms — from smallholder farmers with 5 cows to commercial operations with 500.',
  isPartOf: { '@type': 'WebSite', name: 'DairiQ', url: SITE_URL },
  publisher: { '@type': 'Organization', name: 'DairiQ', url: SITE_URL },
};

export const metadata: Metadata = {
  title: 'About DairiQ — Our Mission to Digitise Dairy Farming',
  description:
    'DairiQ is building the operating system for dairy farms — from smallholder farmers with 5 cows to commercial operations with 500. Learn about our mission, story, and commitment to offline-first, farmer-first technology.',
  alternates: { canonical: '/about' },
  openGraph: {
    title: 'About DairiQ — Our Mission to Digitise Dairy Farming',
    description:
      'Building the operating system for dairy farms — from smallholder farmers with 5 cows to commercial operations with 500.',
    type: 'article',
  },
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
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
