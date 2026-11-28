import type { Metadata } from 'next';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { CookieBanner } from '@/components/landing/cookie-banner';

const SITE_URL = 'https://dairiq.com';

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Cookie Policy', item: `${SITE_URL}/cookies` },
  ],
};

export const metadata: Metadata = {
  title: 'Cookie Policy — DairiQ',
  description:
    'Learn how DairiQ uses cookies, what each cookie category does, how long cookies are retained, and how to manage or withdraw your consent at any time.',
  alternates: { canonical: '/cookies' },
  openGraph: {
    title: 'Cookie Policy — DairiQ',
    description:
      'How DairiQ uses cookies, cookie categories, retention periods, and how to manage or withdraw consent.',
    type: 'article',
  },
};

export default function CookiesLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <CookieConsentProvider>
        {children}
        <CookieBanner />
      </CookieConsentProvider>
    </>
  );
}
