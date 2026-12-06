import type { Language } from '@/lib/i18n/dictionary';
import { Navbar } from './navbar';
import { PromoBanner } from './promo-banner';
import { Hero } from './hero';
import { Features } from './features';
import { Demo } from './demo-lazy';
import { HowItWorks } from './how-it-works';
import { AISpotlight } from './ai-spotlight';
import { VeterinaryPromo } from './veterinary-promo';
import { CTA } from './cta';
import { Footer } from './footer';
import { DocumentLang } from './document-lang';
import { LandingSupportChat } from './support-chat';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { CookieBanner } from './cookie-banner';

export function LandingSections({ lang }: { lang: Language }) {
  return (
    <CookieConsentProvider>
      <DocumentLang lang={lang} />
      <Navbar lang={lang} />
      <PromoBanner lang={lang} />
      <main>
        <Hero lang={lang} />
        <Features lang={lang} />
        <Demo lang={lang} />
        <HowItWorks lang={lang} />
        <AISpotlight lang={lang} />
        <VeterinaryPromo lang={lang} />
        <CTA lang={lang} />
      </main>
      <Footer lang={lang} />
      <LandingSupportChat lang={lang} />
      <CookieBanner />
    </CookieConsentProvider>
  );
}
