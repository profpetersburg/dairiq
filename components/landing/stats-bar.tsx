import { Users, Building2, Globe, Beef } from 'lucide-react';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';
import { CountUp } from './count-up';

const stats = [
  { icon: Building2, labelKey: 'stats.farms', value: 2400, suffix: '+' },
  { icon: Users, labelKey: 'stats.users', value: 8500, suffix: '+' },
  { icon: Beef, labelKey: 'stats.animals', value: 120000, suffix: '+' },
  { icon: Globe, labelKey: 'stats.countries', value: 18, suffix: '' },
];

export function StatsBar({ lang }: { lang: Language }) {
  return (
    <section id="stats-bar" className="bg-gradient-to-b from-background to-muted/30 py-16 lg:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-10 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">{landingT(lang, 'stats.eyebrow')}</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {landingT(lang, 'stats.title')}
          </h2>
        </div>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
          {stats.map((stat, i) => {
            const Icon = stat.icon;
            const label = landingT(lang, stat.labelKey);
            return (
              <div
                key={stat.labelKey}
                className="animate-fade-up relative rounded-2xl border border-border bg-card p-6 text-center transition-all duration-500 hover:-translate-y-1 hover:shadow-elevate"
                style={{ animationDelay: `${i * 0.1}s` }}
              >
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-6 w-6" />
                </div>
                <p className="font-display text-3xl font-bold tabular-nums sm:text-4xl">
                  <CountUp end={stat.value} suffix={stat.suffix} />
                </p>
                <p className="mt-1 text-sm font-medium text-muted-foreground">{label}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
