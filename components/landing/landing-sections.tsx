import type { Language } from '@/lib/i18n/dictionary';
import { Navbar } from './navbar';
import { PromoBanner } from './promo-banner';
import { Hero } from './hero';
import { Features } from './features';
import { Demo } from './demo-lazy';
import { HowItWorks } from './how-it-works';
import { AISpotlight } from './ai-spotlight';
import { CTA } from './cta';
import { Footer } from './footer';
import { DocumentLang } from './document-lang';
import { LandingSupportChat } from './support-chat';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { CookieBanner } from './cookie-banner';
import { ChristmasSeasonalAccent } from '@/components/seasonal/christmas-seasonal-accent';

export function LandingSections({ lang }: { lang: Language }) {
  return (
    <CookieConsentProvider>
      <DocumentLang lang={lang} />
      <Navbar lang={lang} />
      <ChristmasSeasonalAccent variant="landing" />
      <PromoBanner lang={lang} />
      <main>
        <Hero lang={lang} />
        <Features lang={lang} />
        <Demo lang={lang} />
        <HowItWorks lang={lang} />
        <AISpotlight lang={lang} />
        <CTA lang={lang} />
      </main>
      <Footer lang={lang} />
      <LandingSupportChat lang={lang} />
      <CookieBanner />
    </CookieConsentProvider>
  );
}
