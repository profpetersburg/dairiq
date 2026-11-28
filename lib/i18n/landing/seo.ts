import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const SITE_URL = 'https://dairiq.com';
const FAQ_IDS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'];

const SEO_COPY = {
  en: {
    title: 'DairiQ — Run Your Dairy With Data',
    description:
      "Track every cow, every litre and every shilling — even when you're offline. The complete dairy farm management platform with connected veterinary care, AI-powered insights, herd management, milk production tracking, breeding, health, and farm profitability analytics.",
    orgDescription:
      'Dairy farm management platform with connected veterinary care, AI-powered insights, herd management, milk production tracking, breeding, health, and farm profitability analytics.',
    siteDescription:
      'Complete dairy farm management platform with AI-powered insights, offline-first design, and herd management tools.',
    appDescription:
      'Complete dairy farm management platform with connected veterinary care, AI-powered insights, herd management, milk production tracking, breeding, health, and farm profitability analytics. Works offline and syncs when online.',
    offerFree: 'Free for up to 10 animals',
    offerPro: 'For growing herds',
    offerEnterprise: 'For large operations',
    breadcrumbHome: 'Home',
    featureList: [
      'Herd Management',
      'Milk Production Tracking',
      'Breeding & Pregnancy Management',
      'Connected Veterinary Care & Digital Animal Health Records',
      'Animal Health & Treatment Records',
      'Feed & Inventory Management',
      'Farm Profitability Analytics',
      'AI Farm Assistant',
      'Offline-First with Auto-Sync',
      'Multi-Farm Management',
      'M-Pesa & Card Payments',
    ],
  },
  sw: {
    title: 'DairiQ — Endesha Shamba Lako la Maziwa kwa Data',
    description:
      'Fuatilia kila ng\u2019ombe, kila lita na kila shilingi — hata ukiwa bila mtandao. Jukwaa kamili la usimamizi wa shamba la maziwa lenye huduma ya mifugo unaounganishwa, maarifa ya AI, usimamizi wa mifugo, ufuatiliaji wa maziwa, uzazi, afya na uchanganuzi wa faida.',
    orgDescription:
      'Jukwaa la usimamizi wa shamba la maziwa lenye huduma ya mifugo unaounganishwa, maarifa ya AI, usimamizi wa mifugo, ufuatiliaji wa maziwa, uzazi, afya na uchanganuzi wa faida ya shamba.',
    siteDescription:
      'Jukwaa kamili la usimamizi wa shamba la maziwa lenye maarifa ya AI, muundo wa kufanya kazi bila mtandao na zana za usimamizi wa mifugo.',
    appDescription:
      'Jukwaa kamili la usimamizi wa shamba la maziwa lenye huduma ya mifugo unaounganishwa, maarifa ya AI, usimamizi wa mifugo, ufuatiliaji wa maziwa, uzazi, afya na uchanganuzi wa faida ya shamba. Inafanya kazi bila mtandao na inasawazisha unapoingia mtandaoni.',
    offerFree: 'Bure kwa hadi wanyama 10',
    offerPro: 'Kwa mifugo inayokua',
    offerEnterprise: 'Kwa shamba kubwa',
    breadcrumbHome: 'Nyumbani',
    featureList: [
      'Usimamizi wa Mifugo',
      'Ufuatiliaji wa Uzalishaji wa Maziwa',
      'Usimamizi wa Uzazi na Ujauzito',
      'Huduma ya Mifugo Unaounganishwa na Rekodi za Afya za Kidijitali',
      'Rekodi za Afya na Matibabu ya Wanyama',
      'Usimamizi wa Chakula na Akiba',
      'Uchanganuzi wa Faida ya Shamba',
      'Msaidizi wa Shamba wa AI',
      'Kufanya Kazi bila Mtandao na Kusawazisha',
      'Usimamizi wa Shamba Nyingi',
      'Malipo ya M-Pesa na Kadi',
    ],
  },
} as const;

export function landingSeo(lang: Language) {
  return SEO_COPY[lang];
}

export function buildLandingJsonLd(lang: Language) {
  const seo = SEO_COPY[lang];
  const canonical = lang === 'sw' ? `${SITE_URL}/sw` : SITE_URL;

  const organizationJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'DairiQ',
    url: SITE_URL,
    logo: `${SITE_URL}/icon.svg`,
    description: seo.orgDescription,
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
    inLanguage: lang === 'sw' ? 'sw' : 'en',
    description: seo.siteDescription,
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
    url: canonical,
    inLanguage: lang === 'sw' ? 'sw' : 'en',
    description: seo.appDescription,
    offers: [
      { '@type': 'Offer', name: 'Starter', price: '0', priceCurrency: 'KES', description: seo.offerFree },
      { '@type': 'Offer', name: 'Professional', price: '0', priceCurrency: 'KES', description: seo.offerPro },
      { '@type': 'Offer', name: 'Enterprise', price: '0', priceCurrency: 'KES', description: seo.offerEnterprise },
    ],
    featureList: seo.featureList,
    // aggregateRating intentionally omitted: we do not have verified review data.
    // Adding fabricated ratings would violate structured data guidelines.
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ_IDS.map((id) => ({
      '@type': 'Question',
      name: landingT(lang, `faq.q${id}`),
      acceptedAnswer: { '@type': 'Answer', text: landingT(lang, `faq.a${id}`) },
    })),
  };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: seo.breadcrumbHome, item: canonical },
    ],
  };

  return [organizationJsonLd, websiteJsonLd, softwareJsonLd, faqJsonLd, breadcrumbJsonLd];
}
