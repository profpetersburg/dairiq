import type { Language } from '@/lib/i18n/dictionary';
import { Navbar } from './navbar';
import { PromoBanner } from './promo-banner';
import { Hero } from './hero';
import { StatsBar } from './stats-bar';
import { CowSlideshow } from './cow-slideshow';
import { Demo } from './demo-lazy';
import { Features } from './features';
import { HowItWorks } from './how-it-works';
import { AISpotlight } from './ai-spotlight';
import { OfflineSection } from './offline';
import { Pricing } from './pricing';
import { Testimonials } from './testimonials';
import { FAQ } from './faq';
import { CTA } from './cta';
import { Footer } from './footer';
import { DocumentLang } from './document-lang';

export function LandingSections({ lang }: { lang: Language }) {
  return (
    <>
      <DocumentLang lang={lang} />
      <Navbar lang={lang} />
      <PromoBanner lang={lang} />
      <main>
        <Hero lang={lang} />
        <StatsBar lang={lang} />
        <CowSlideshow lang={lang} />
        <Features lang={lang} />
        <HowItWorks lang={lang} />
        <Testimonials lang={lang} />
        <Demo lang={lang} />
        <AISpotlight lang={lang} />
        <OfflineSection lang={lang} />
        <Pricing lang={lang} />
        <FAQ lang={lang} />
        <CTA lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  );
}
