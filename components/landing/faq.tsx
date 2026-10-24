import Link from 'next/link';
import { FAQAccordion } from './faq-accordion';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

export function FAQ({ lang }: { lang: Language }) {
  return (
    <section id="faq" className="py-20 lg:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">{landingT(lang, 'faq.eyebrow')}</p>
          <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
            {landingT(lang, 'faq.title')}
          </h2>
        </div>

        <FAQAccordion lang={lang} />

        <p className="mt-8 text-center text-sm text-muted-foreground">
          {landingT(lang, 'faq.stillQuestions')}{' '}
          <Link href="/contact" className="font-medium text-brand-700 underline-offset-4 hover:underline">
            {landingT(lang, 'faq.talkToTeam')}
          </Link>
        </p>
      </div>
    </section>
  );
}
