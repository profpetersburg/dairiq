import { Beef, Milk, CircleDollarSign, Check } from 'lucide-react';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const benefits = [
  {
    icon: Beef,
    titleKey: 'benefits.1.title',
    bodyKey: 'benefits.1.body',
    points: ['benefits.1.point.1', 'benefits.1.point.2', 'benefits.1.point.3'],
    accent: 'text-brand-700 bg-brand-50 border-brand-200',
  },
  {
    icon: Milk,
    titleKey: 'benefits.2.title',
    bodyKey: 'benefits.2.body',
    points: ['benefits.2.point.1', 'benefits.2.point.2', 'benefits.2.point.3'],
    accent: 'text-leaf-700 bg-leaf-50 border-leaf-200',
  },
  {
    icon: CircleDollarSign,
    titleKey: 'benefits.3.title',
    bodyKey: 'benefits.3.body',
    points: ['benefits.3.point.1', 'benefits.3.point.2', 'benefits.3.point.3'],
    accent: 'text-gold-700 bg-gold-50 border-gold-200',
  },
];

export function Benefits({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  return (
    <section id="benefits" className="relative py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/70 px-4 py-1.5 text-sm font-medium text-primary shadow-hairline">
            {t('benefits.badge')}
          </span>
          <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {t('benefits.title')}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('benefits.subtitle')}
          </p>
        </div>

        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {benefits.map((benefit, idx) => (
            <div
              key={benefit.titleKey}
              className="animate-fade-up rounded-panel border border-border bg-card p-7 shadow-hairline transition-shadow hover:shadow-float"
              style={{ animationDelay: `${0.1 * idx + 0.1}s` }}
            >
              <div className={`flex h-12 w-12 items-center justify-center rounded-xl border ${benefit.accent}`}>
                <benefit.icon className="h-6 w-6" aria-hidden="true" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold tracking-tight">
                {t(benefit.titleKey)}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground text-pretty">
                {t(benefit.bodyKey)}
              </p>
              <ul className="mt-5 space-y-2.5">
                {benefit.points.map((pointKey) => (
                  <li key={pointKey} className="flex items-start gap-2.5 text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="text-muted-foreground">{t(pointKey)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
