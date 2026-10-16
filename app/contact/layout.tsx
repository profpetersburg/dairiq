import type { Metadata } from 'next';

const SITE_URL = 'https://dairiq.com';

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Contact', item: `${SITE_URL}/contact` },
  ],
};

const contactPageJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'ContactPage',
  name: 'Contact DairiQ — Get in Touch',
  url: `${SITE_URL}/contact`,
  description:
    'Questions about DairiQ? Need help getting started? Want to partner with us? Contact our team by email, phone, or send us a message directly.',
  isPartOf: { '@type': 'WebSite', name: 'DairiQ', url: SITE_URL },
  publisher: { '@type': 'Organization', name: 'DairiQ', url: SITE_URL },
  mainEntity: {
    '@type': 'Organization',
    name: 'DairiQ',
    url: SITE_URL,
    email: 'hello@dairiq.com',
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
  },
};

export const metadata: Metadata = {
  title: 'Contact DairiQ — Get in Touch',
  description:
    'Questions about DairiQ? Need help getting started? Want to partner with us? Contact our team by email, phone, or send us a message directly. We respond within 24 hours.',
  alternates: { canonical: '/contact' },
  openGraph: {
    title: 'Contact DairiQ — Get in Touch',
    description:
      'Questions about DairiQ? Need help getting started? Want to partner with us? We would love to hear from you.',
    type: 'website',
  },
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(contactPageJsonLd) }}
      />
      {children}
    </>
  );
}
