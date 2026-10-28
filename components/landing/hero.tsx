import Link from 'next/link';
import {
  ArrowRight, Play, WifiOff, TrendingUp, CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const HERO_IMAGE_URL =
  'https://images.pexels.com/photos/15835799/pexels-photo-15835799.jpeg?auto=compress&cs=tinysrgb&w=1600';

export function Hero({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | number>) => landingT(lang, key, params);

  return (
    <section className="relative overflow-hidden pt-36 pb-16 lg:pt-44 lg:pb-24">
      <div className="absolute inset-0 bg-aurora" aria-hidden="true" />
      <div className="absolute inset-0 bg-dot-fade opacity-60" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -top-24 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full bg-brand-200/40 blur-3xl animate-glow"
        aria-hidden="true"
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div className="text-center lg:text-left">
            <div className="animate-fade-up inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/70 px-4 py-1.5 text-sm font-medium shadow-hairline backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-leaf-500 animate-pulse" aria-hidden="true" />
              <span>{t('hero.badge')}</span>
            </div>

            <h1
              className="animate-fade-up mt-6 font-display text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-[3.5rem]"
              style={{ animationDelay: '0.08s' }}
            >
              {t('hero.titleLead')}{' '}
              <span className="text-gradient-primary">{t('hero.titleHighlight')}</span>
              {t('hero.titleTail')}
            </h1>

            <p
              className="animate-fade-up mx-auto mt-6 max-w-xl text-lg text-muted-foreground text-pretty lg:mx-0 sm:text-xl"
              style={{ animationDelay: '0.16s' }}
            >
              {t('hero.subtitle')}
            </p>

            <div
              className="animate-fade-up mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start"
              style={{ animationDelay: '0.24s' }}
            >
              <Button size="lg" className="group w-full sm:w-auto" asChild>
                <Link href="/signup">
                  {t('hero.ctaPrimary')}
                  <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="group w-full border-border bg-background/70 backdrop-blur hover:border-primary/40 sm:w-auto"
                asChild
              >
                <Link href="#demo">
                  <Play className="mr-2 h-4 w-4 fill-current" aria-hidden="true" />
                  {t('hero.ctaSecondary')}
                </Link>
              </Button>
            </div>

            <div
              className="animate-fade-up mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground lg:justify-start"
              style={{ animationDelay: '0.32s' }}
            >
              <span className="flex items-center gap-1.5">
                <WifiOff className="h-4 w-4 text-primary" aria-hidden="true" />
                {t('hero.worksOffline')}
              </span>
              <span className="flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
                {t('hero.freeFor10')}
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
                {t('hero.setUpFast')}
              </span>
            </div>
          </div>

          <div
            className="animate-fade-up relative hidden lg:block"
            style={{ animationDelay: '0.4s' }}
          >
            <div
              className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-brand-300/30 via-transparent to-leaf-300/20 blur-2xl"
              aria-hidden="true"
            />
            <div className="relative overflow-hidden rounded-panel border border-border bg-card shadow-float">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={HERO_IMAGE_URL}
                alt={t('hero.image.alt')}
                className="h-[28rem] w-full object-cover"
                loading="eager"
                width={800}
                height={448}
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-card via-card/80 to-transparent p-6 pt-16">
                <p className="font-display text-lg font-semibold text-foreground text-balance">
                  {t('hero.subtitle').split('—')[0].trim()}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
