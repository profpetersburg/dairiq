import Link from 'next/link';
import { ArrowRight, Stethoscope } from 'lucide-react';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

export function VeterinaryPromo({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);
  const href = lang === 'sw' ? '/sw/veterinarians' : '/veterinarians';

  return (
    <section className="border-y border-border bg-[#0F3D2E] py-12 text-white sm:py-14">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:px-6 md:flex-row md:items-center lg:px-8">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-100">
            <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
            {t('veterinary.eyebrow')}
          </span>
          <h2 className="mt-4 font-display text-2xl font-bold tracking-tight sm:text-3xl">
            {t('veterinary.title')}
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/75 sm:text-base">
            {t('veterinary.subtitle')}
          </p>
        </div>
        <Link
          href={href}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-[#0F3D2E] transition-colors hover:bg-emerald-50"
        >
          {lang === 'sw' ? 'Gundua huduma za mifugo' : 'Discover veterinary services'}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
