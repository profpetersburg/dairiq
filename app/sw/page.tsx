import type { Metadata } from 'next';
import { LandingSections } from '@/components/landing/landing-sections';
import { buildLandingJsonLd, landingSeo } from '@/lib/i18n/landing/seo';

export const revalidate = 3600;

const seo = landingSeo('sw');

export const metadata: Metadata = {
  title: seo.title,
  description: seo.description,
  alternates: {
    canonical: '/sw',
    languages: {
      'en': '/',
      'sw': '/sw',
      'x-default': '/',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'sw_KE',
    alternateLocale: ['en_KE'],
    siteName: 'DairiQ',
    title: seo.title,
    description: seo.description,
    url: 'https://dairiq.com/sw',
  },
};

export default function SwahiliHome() {
  const jsonLd = buildLandingJsonLd('sw');

  return (
    <>
      {jsonLd.map((block, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(block) }}
        />
      ))}
      <LandingSections lang="sw" />
    </>
  );
}
