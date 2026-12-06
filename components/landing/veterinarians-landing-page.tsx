import type { Language } from '@/lib/i18n/dictionary';
import { Navbar } from './navbar';
import { PromoBanner } from './promo-banner';
import { VeterinarySection } from './veterinary-section';
import { Footer } from './footer';
import { DocumentLang } from './document-lang';
import { LandingSupportChat } from './support-chat';
import { CookieConsentProvider } from '@/lib/cookie-consent';
import { CookieBanner } from './cookie-banner';

export function VeterinariansLandingPage({ lang }: { lang: Language }) {
  return (
    <CookieConsentProvider>
      <DocumentLang lang={lang} />
      <Navbar lang={lang} />
      <PromoBanner lang={lang} />
      <main className="pt-20">
        <section className="relative overflow-hidden bg-gradient-to-b from-[#EAF2EC] to-background py-16 sm:py-20 lg:py-24">
          <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-emerald-200/50 blur-3xl" aria-hidden="true" />
          <div className="relative mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-primary">
              {lang === 'sw' ? 'DairiQ kwa wataalamu wa mifugo' : 'DairiQ for veterinary professionals'}
            </p>
            <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-balance text-[#0F2A20] sm:text-5xl lg:text-6xl">
              {lang === 'sw' ? 'Simamia huduma zako za mifugo kwa urahisi' : 'A smarter workspace for your veterinary practice'}
            </h1>
            <p className="mx-auto mt-6 max-w-3xl text-lg leading-relaxed text-muted-foreground text-pretty">
              {lang === 'sw'
                ? 'Unganisha mashamba, miadi, mashauriano, rekodi za afya na mapato yako katika sehemu moja iliyoundwa kwa wataalamu wa mifugo.'
                : 'Connect your farm clients, appointments, consultations, clinical records and practice earnings in one professional workspace built for veterinary teams.'}
            </p>
          </div>
        </section>
        <VeterinarySection lang={lang} />
      </main>
      <Footer lang={lang} />
      <LandingSupportChat lang={lang} />
      <CookieBanner />
    </CookieConsentProvider>
  );
}
