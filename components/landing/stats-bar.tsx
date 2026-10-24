import { Milk, Beef, HeartPulse, Wallet, Wheat, BarChart3, WifiOff, Sparkles } from 'lucide-react';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const capabilities = [
  { icon: Milk, key: 'milk', tone: 'bg-info-50 text-info-700' },
  { icon: Beef, key: 'herd', tone: 'bg-brand-50 text-brand-700' },
  { icon: HeartPulse, key: 'health', tone: 'bg-danger-50 text-danger-700' },
  { icon: Wallet, key: 'finance', tone: 'bg-leaf-50 text-leaf-700' },
  { icon: Wheat, key: 'feed', tone: 'bg-gold-50 text-gold-700' },
  { icon: BarChart3, key: 'reports', tone: 'bg-brand-50 text-brand-700' },
  { icon: WifiOff, key: 'offline', tone: 'bg-leaf-50 text-leaf-700' },
  { icon: Sparkles, key: 'ai', tone: 'bg-gold-50 text-gold-700' },
];

export function StatsBar({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  return (
    <section id="stats-bar" className="border-y border-border bg-surface py-16 lg:py-20">
      <div className="mx-auto max-w-shell px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">
            {t('stats.eyebrow')}
          </p>
          <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
            {t('stats.title')}
          </h2>
        </div>

        <ul
          aria-label={t('stats.capabilities')}
          className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {capabilities.map(({ icon: Icon, key, tone }, i) => (
            <li
              key={key}
              className="animate-fade-up rounded-tile border border-border bg-card p-5 transition-[box-shadow,border-color,transform] duration-300 ease-smooth hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-elevate"
              style={{ animationDelay: `${i * 0.06}s` }}
            >
              <span
                className={`mb-3 flex h-10 w-10 items-center justify-center rounded-lg ${tone}`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="font-display text-base font-semibold leading-tight tracking-tight">
                {t(`stats.${key}`)}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {t(`stats.${key}Hint`)}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
