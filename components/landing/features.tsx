import {
  Beef, Milk, Heart, Stethoscope, Wheat, Calculator, Bot, WifiOff, ArrowRight,
  CloudOff, RefreshCw, CheckCircle2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { features } from '@/lib/demo-data';
import { landingT } from '@/lib/i18n/landing/dictionary';
import type { Language } from '@/lib/i18n/dictionary';

const iconMap: Record<string, React.ElementType> = {
  Beef, Milk, Heart, Stethoscope, Wheat, Calculator, Bot, WifiOff,
};

const featureIds = ['herd', 'milk', 'breeding', 'health', 'feed', 'finance', 'ai', 'offline'];
const dairyFeatures = features.filter((_, index) => index !== 4);

export function Features({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | number>) => landingT(lang, key, params);
  return (
    <section id="features" className="relative py-16 sm:py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-10 max-w-2xl text-center sm:mb-14">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">{t('features.eyebrow')}</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-[2.75rem]">
            {t('features.title')}
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground text-pretty sm:text-lg">
            {t('features.subtitle')}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {dairyFeatures.map((feature, i) => {
            const Icon = iconMap[feature.icon];
            const id = featureIds[i];
            const wide = i === 0 || i === dairyFeatures.length - 1;
            return (
              <div
                key={feature.title}
                className={cn(
                  'group animate-fade-up relative overflow-hidden rounded-2xl border border-border/80 bg-card p-6 shadow-[0_1px_3px_rgba(15,61,46,0.035)] transition-[transform,box-shadow,border-color] duration-200 ease-smooth hover:-translate-y-1 hover:border-primary/25 hover:shadow-elevate sm:p-7',
                  wide && 'lg:col-span-2'
                )}
                style={{ animationDelay: `${i * 0.05}s` }}
              >
                <div
                  className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-brand-100/60 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100"
                  aria-hidden="true"
                />
                <div className="relative flex items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-800 transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-semibold leading-tight">{t(`features.item.${id}`)}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(`features.item.${id}Desc`)}</p>
                  </div>
                </div>

                {i === 0 && (
                  <div className="relative mt-6 grid grid-cols-3 gap-2 border-t border-border pt-5">
                    {[
                      { labelKey: 'features.stat.tag', value: 'A104' },
                      { labelKey: 'features.stat.breed', value: 'Holstein' },
                      { labelKey: 'features.stat.lactation', value: '3rd' },
                      { labelKey: 'features.stat.daysInMilk', value: '142' },
                      { labelKey: 'features.stat.today', value: '24.2 L' },
                      { labelKey: 'features.stat.avg', value: '22.8 L' },
                    ].map((f) => (
                      <div key={f.labelKey} className="rounded-xl border border-border/60 bg-muted/40 px-3 py-2">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          {t(f.labelKey)}
                        </p>
                        <p data-numeric className="text-sm font-semibold tabular-nums">{f.value}</p>
                      </div>
                    ))}
                  </div>
                )}

                {i === dairyFeatures.length - 1 && (
                  <div className="relative mt-6 flex items-center gap-3 border-t border-border pt-5">
                    <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs font-medium">
                      <CloudOff className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      {t('features.offline')}
                    </div>
                    <div className="flex-1 border-t border-dashed border-border" aria-hidden="true" />
                    <div className="flex items-center gap-2 rounded-lg border border-leaf-200 bg-leaf-50 px-3 py-2 text-xs font-medium text-leaf-700">
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      {t('features.synced')}
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-10 flex justify-center">
          <a
            href="#demo"
            className="group inline-flex min-h-touch items-center gap-2 rounded-full border border-border bg-card px-5 py-2.5 text-sm font-medium transition-colors hover:border-primary/30 hover:text-primary"
          >
            {t('features.explore')}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
