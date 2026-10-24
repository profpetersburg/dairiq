import Link from 'next/link';
import {
  ArrowRight, Play, WifiOff, Sparkles, TrendingUp, TrendingDown, Milk, Beef,
  CircleDollarSign, ShieldAlert, CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import { cn } from '@/lib/utils';

const bars = [62, 71, 58, 80, 74, 88, 96];
const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const cows = [
  { tag: 'A104', name: 'Bella', litres: '24.2 L' },
  { tag: 'A115', name: 'Buttercup', litres: '20.1 L' },
  { tag: 'A139', name: 'Maple', litres: '19.4 L' },
];

export function Hero({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | number>) => landingT(lang, key, params);

  const briefingBody = t('hero.aiBriefingBody');
  const briefingStrong = t('hero.aiBriefingStrong');
  const strongIndex = briefingBody.indexOf(briefingStrong);
  const briefingBefore = strongIndex >= 0 ? briefingBody.slice(0, strongIndex) : briefingBody;
  const briefingAfter = strongIndex >= 0 ? briefingBody.slice(strongIndex + briefingStrong.length) : '';

  const kpis = [
    { icon: Milk, label: t('hero.kpi.today'), value: '2,012 L', delta: '+4.2%', up: true },
    { icon: Beef, label: t('hero.kpi.milking'), value: t('hero.kpi.milkingValue', { cows: 78 }), delta: 'of 126', up: true },
    { icon: CircleDollarSign, label: t('hero.kpi.margin'), value: 'KSh 18.60', delta: '+2.1%', up: true },
  ];

  return (
    <section className="relative overflow-hidden pt-36 pb-16 lg:pt-44 lg:pb-24">
      <div className="absolute inset-0 bg-aurora" aria-hidden="true" />
      <div className="absolute inset-0 bg-dot-fade opacity-60" aria-hidden="true" />
      <div
        className="pointer-events-none absolute -top-24 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full bg-brand-200/40 blur-3xl animate-glow"
        aria-hidden="true"
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <div className="animate-fade-up inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/70 px-4 py-1.5 text-sm font-medium shadow-hairline backdrop-blur">
            <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>{t('hero.badge')}</span>
          </div>

          <h1
            className="animate-fade-up mt-6 font-display text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-[3.75rem]"
            style={{ animationDelay: '0.08s' }}
          >
            {t('hero.titleLead')}{' '}
            <span className="text-gradient-primary">{t('hero.titleHighlight')}</span>
            {t('hero.titleTail')}
          </h1>

          <p
            className="animate-fade-up mx-auto mt-6 max-w-2xl text-lg text-muted-foreground text-pretty sm:text-xl"
            style={{ animationDelay: '0.16s' }}
          >
            {t('hero.subtitle')}
          </p>

          <div
            className="animate-fade-up mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row"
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
            className="animate-fade-up mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground"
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

        <div className="animate-fade-up relative mt-16 lg:mt-20" style={{ animationDelay: '0.4s' }}>
          <div
            className="pointer-events-none absolute -inset-x-8 -top-8 bottom-0 rounded-[2rem] bg-gradient-to-b from-brand-200/50 to-transparent blur-2xl"
            aria-hidden="true"
          />
          <div className="relative mx-auto max-w-5xl overflow-hidden rounded-panel border border-border bg-card shadow-float">
            <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-3">
              <span className="h-2.5 w-2.5 rounded-full bg-danger-400/60" aria-hidden="true" />
              <span className="h-2.5 w-2.5 rounded-full bg-gold-400/70" aria-hidden="true" />
              <span className="h-2.5 w-2.5 rounded-full bg-leaf-400/60" aria-hidden="true" />
              <div className="ml-3 hidden flex-1 rounded-md bg-background/80 px-3 py-1 text-xs text-muted-foreground sm:block">
                dairiq.app/dashboard
              </div>
            </div>

            <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[1.6fr_1fr]">
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  {kpis.map((kpi) => (
                    <div key={kpi.label} className="rounded-tile border border-border bg-surface/70 p-3">
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <kpi.icon className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="text-[11px] font-medium uppercase tracking-wide">{kpi.label}</span>
                      </div>
                      <p data-numeric className="mt-1.5 font-display text-lg font-bold tabular-nums sm:text-xl">{kpi.value}</p>
                      <p
                        className={cn(
                          'mt-0.5 flex items-center gap-1 text-[11px] font-medium',
                          kpi.up ? 'text-leaf-600' : 'text-danger-600'
                        )}
                      >
                        {kpi.up ? (
                          <TrendingUp className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <TrendingDown className="h-3 w-3" aria-hidden="true" />
                        )}
                        {kpi.delta}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="rounded-tile border border-border bg-surface/70 p-4">
                  <div className="flex items-baseline justify-between">
                    <p className="text-sm font-semibold">{t('hero.milkProduction')}</p>
                    <p className="text-xs text-muted-foreground">{t('hero.last7Days')}</p>
                  </div>
                  <div className="mt-4 flex h-32 items-end gap-2">
                    {bars.map((h, i) => (
                      <div key={i} className="flex flex-1 flex-col items-center gap-2">
                        <div
                          className={cn(
                            'w-full rounded-md bg-gradient-to-t transition-all duration-500',
                            i === bars.length - 1 ? 'from-primary to-brand-400' : 'from-primary/40 to-brand-200'
                          )}
                          style={{ height: `${h}%` }}
                        />
                        <span className="text-[10px] text-muted-foreground">{days[i]}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="rounded-tile border border-gold-200 bg-gold-50 p-3.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-gold-600" aria-hidden="true" />
                    <p className="text-xs font-semibold text-gold-800">{t('hero.aiBriefing')}</p>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-gold-900/80">
                    {briefingBefore}
                    {strongIndex >= 0 && <strong className="font-semibold">{briefingStrong}</strong>}
                    {briefingAfter}
                  </p>
                </div>

                <div className="rounded-tile border border-danger-500/25 bg-danger-50 p-3.5">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-danger-600" aria-hidden="true" />
                    <p className="text-xs font-semibold text-danger-700">{t('hero.withdrawalActive')}</p>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-danger-700/80">
                    {t('hero.withdrawalBody')}
                  </p>
                </div>

                <div className="hidden rounded-tile border border-border bg-surface/70 p-3.5 lg:block">
                  <p className="text-xs font-semibold">{t('hero.topProducers')}</p>
                  <ul className="mt-2.5 space-y-2">
                    {cows.map((cow) => (
                      <li key={cow.tag} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-secondary text-[10px] font-semibold text-secondary-foreground">
                            {cow.tag}
                          </span>
                          <span className="text-muted-foreground">{cow.name}</span>
                        </span>
                        <span data-numeric className="font-medium tabular-nums">{cow.litres}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
