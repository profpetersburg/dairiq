import Link from 'next/link';
import { ArrowRight, Sparkles, WifiOff, CreditCard, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

export function CTA({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  const assurances = [
    { icon: WifiOff, label: t('cta.worksOffline') },
    { icon: CreditCard, label: t('cta.noCard') },
    { icon: Clock, label: t('cta.setUpFast') },
  ];

  return (
    <section className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-800 via-brand-700 to-brand-600 px-6 py-16 text-center shadow-float lg:px-16 lg:py-20">
          <div className="absolute inset-0 bg-dot opacity-10" aria-hidden="true" />
          <div
            className="absolute -top-16 right-0 h-72 w-72 rounded-full bg-accent/25 blur-3xl animate-glow"
            aria-hidden="true"
          />
          <div
            className="absolute -bottom-20 -left-10 h-72 w-72 rounded-full bg-leaf-400/20 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-primary-foreground/10 px-4 py-1.5 text-sm font-medium text-primary-foreground ring-1 ring-inset ring-primary-foreground/25">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {t('cta.badge')}
            </div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-primary-foreground text-balance sm:text-4xl lg:text-5xl">
              {t('cta.title')}
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-primary-foreground/85 text-pretty">
              {t('cta.body')}
            </p>

            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button size="lg" variant="secondary" className="group w-full sm:w-auto" asChild>
                <Link href="/signup">
                  {t('cta.startFree')}
                  <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="w-full border-primary-foreground/35 bg-transparent text-primary-foreground hover:border-primary-foreground/60 hover:bg-primary-foreground/10 hover:text-primary-foreground sm:w-auto"
                asChild
              >
                <Link href="#demo">{t('cta.exploreDemo')}</Link>
              </Button>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
              {assurances.map((item) => (
                <span key={item.label} className="flex items-center gap-1.5 text-sm text-primary-foreground/80">
                  <item.icon className="h-4 w-4" aria-hidden="true" />
                  {item.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
