import type { Language, PageMessages } from '../dictionary';
import { sharedMessages } from './shared';
import { heroMessages } from './hero';
import { benefitsMessages } from './benefits';
import { productOverviewMessages } from './product-overview';
import { featuresMessages } from './features';
import { howItWorksMessages } from './how-it-works';
import { testimonialsMessages } from './testimonials';
import { demoMessages } from './demo';
import { aiSpotlightMessages } from './ai-spotlight';
import { offlineMessages } from './offline';
import { pricingMessages } from './pricing';
import { faqMessages } from './faq';
import { ctaMessages } from './cta';
import { joinMessages } from './join';
import { marketplaceMessages } from './marketplace';
import { supportMessages } from './support';
import { veterinaryMessages } from './veterinary';

export type LandingDictionary = Record<string, string>;
export type SectionMessages = PageMessages;

const sections: SectionMessages[] = [
  sharedMessages,
  heroMessages,
  benefitsMessages,
  productOverviewMessages,
  featuresMessages,
  howItWorksMessages,
  testimonialsMessages,
  demoMessages,
  aiSpotlightMessages,
  offlineMessages,
  pricingMessages,
  faqMessages,
  ctaMessages,
  joinMessages,
  marketplaceMessages,
  supportMessages,
  veterinaryMessages,
];

function build(language: Language): LandingDictionary {
  const merged: LandingDictionary = {};
  for (const section of sections) {
    Object.assign(merged, section[language]);
  }
  return merged;
}

export const landingDictionaries: Record<Language, LandingDictionary> = {
  en: build('en'),
  sw: build('sw'),
};

/**
 * Landing-page counterpart of `translate`, with `{name}` placeholder support.
 * `fallback` is returned when the key is absent from every dictionary — used for
 * values that originate in the database, so a raw enum still renders rather than
 * leaking the key name into the UI.
 */
export function landingT(
  language: Language,
  key: string,
  params?: Record<string, string | number>,
  fallback?: string
): string {
  const template =
    landingDictionaries[language]?.[key] ??
    landingDictionaries.en[key] ??
    fallback ??
    key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    name in params ? String(params[name]) : match
  );
}

export const LANDING_PATHS: Record<Language, string> = {
  en: '/',
  sw: '/sw',
};
