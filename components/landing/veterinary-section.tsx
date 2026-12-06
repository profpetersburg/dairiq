import Link from 'next/link';
import { ArrowRight, ClipboardList, HeartPulse, MessageCircle, Stethoscope, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

export function VeterinarySection({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  const farmerFeatures = [
    'veterinary.farmer.feature1',
    'veterinary.farmer.feature2',
    'veterinary.farmer.feature3',
  ];
  const vetFeatures = [
    'veterinary.vet.feature1',
    'veterinary.vet.feature2',
    'veterinary.vet.feature3',
  ];

  return (
    <section id="veterinary" className="relative overflow-hidden border-y border-border bg-muted/40 py-20 lg:py-28">
      <div className="pointer-events-none absolute -right-32 top-0 h-96 w-96 rounded-full bg-leaf-200/40 blur-3xl" aria-hidden="true" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background px-4 py-1.5 text-sm font-semibold text-primary">
            <Stethoscope className="h-4 w-4" aria-hidden="true" />
            {t('veterinary.eyebrow')}
          </span>
          <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-5xl">
            {t('veterinary.title')}
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('veterinary.subtitle')}
          </p>
        </div>

        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          <article className="group relative overflow-hidden rounded-2xl border border-border bg-card p-7 shadow-hairline transition-all duration-300 hover:-translate-y-1 hover:shadow-float sm:p-9">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <HeartPulse className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-primary">{t('veterinary.farmer.tag')}</p>
            <h3 className="mt-2 font-display text-2xl font-bold tracking-tight">{t('veterinary.farmer.title')}</h3>
            <p className="mt-3 leading-relaxed text-muted-foreground">{t('veterinary.farmer.body')}</p>
            <ul className="mt-6 space-y-3">
              {farmerFeatures.map((key) => (
                <li key={key} className="flex items-start gap-3 text-sm text-muted-foreground">
                  <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{t(key)}</span>
                </li>
              ))}
            </ul>
            <Button asChild className="mt-8 group/btn">
              <Link href="/join">
                {t('veterinary.farmer.cta')}
                <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover/btn:translate-x-1" aria-hidden="true" />
              </Link>
            </Button>
          </article>

          <article className="group relative overflow-hidden rounded-2xl border border-primary/20 bg-[#0F3D2E] p-7 text-white shadow-float transition-all duration-300 hover:-translate-y-1 sm:p-9">
            <div className="absolute -right-12 -top-12 h-48 w-48 rounded-full bg-white/10 blur-2xl" aria-hidden="true" />
            <div className="relative">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-white">
                <Stethoscope className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="mt-6 text-xs font-bold uppercase tracking-[0.16em] text-emerald-200">{t('veterinary.vet.tag')}</p>
              <h3 className="mt-2 font-display text-2xl font-bold tracking-tight">{t('veterinary.vet.title')}</h3>
              <p className="mt-3 leading-relaxed text-white/75">{t('veterinary.vet.body')}</p>
              <ul className="mt-6 space-y-3">
                {vetFeatures.map((key) => (
                  <li key={key} className="flex items-start gap-3 text-sm text-white/80">
                    <Users className="mt-0.5 h-4 w-4 shrink-0 text-emerald-200" aria-hidden="true" />
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ul>
              <Button asChild variant="secondary" className="mt-8 group/btn">
                <Link href="/signup?intent=veterinarian">
                  {t('veterinary.vet.cta')}
                  <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover/btn:translate-x-1" aria-hidden="true" />
                </Link>
              </Button>
              <p className="mt-3 flex items-center gap-2 text-xs text-white/60">
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                {t('veterinary.vet.note')}
              </p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
