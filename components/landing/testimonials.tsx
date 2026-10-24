import { Star, Quote, ShieldCheck } from 'lucide-react';
import { landingT } from '@/lib/i18n/landing/dictionary';
import type { Language } from '@/lib/i18n/dictionary';

const roles = [
  { id: 'owner', tone: 'bg-leaf-50 text-leaf-700' },
  { id: 'manager', tone: 'bg-brand-50 text-brand-700' },
  { id: 'vet', tone: 'bg-info-50 text-info-700' },
  { id: 'coop', tone: 'bg-gold-50 text-gold-700' },
];

export function Testimonials({ lang }: { lang: Language }) {
  const t = (key: string) => landingT(lang, key);

  return (
    <section className="bg-surface py-20 lg:py-28">
      <div className="mx-auto max-w-shell px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-brand-600">
            {t('testimonials.eyebrow')}
          </p>
          <h2 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
            {t('testimonials.title')}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('testimonials.subtitle')}
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {roles.map((role, i) => (
            <figure
              key={role.id}
              className="animate-fade-up group relative flex flex-col rounded-tile border border-border bg-card p-6 transition-[box-shadow,border-color,transform] duration-300 ease-smooth hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-elevate"
              style={{ animationDelay: `${i * 0.08}s` }}
            >
              <span
                className={`mb-4 flex h-10 w-10 items-center justify-center rounded-lg ${role.tone}`}
              >
                <Star className="h-5 w-5" aria-hidden="true" />
              </span>
              <blockquote className="flex-1 text-sm leading-relaxed text-foreground">
                {t(`testimonials.item.${role.id}.quote`)}
              </blockquote>
              <figcaption className="mt-6 flex items-center gap-2.5 border-t border-border pt-4">
                <Quote className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm font-semibold">{t(`testimonials.item.${role.id}.role`)}</p>
              </figcaption>
            </figure>
          ))}
        </div>

        <p className="mx-auto mt-10 flex max-w-2xl items-start justify-center gap-2 text-center text-sm leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-leaf-600" aria-hidden="true" />
          {t('testimonials.privacyNote')}
        </p>
      </div>
    </section>
  );
}
