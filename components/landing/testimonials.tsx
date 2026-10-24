import { Star, Quote } from 'lucide-react';
import { testimonials } from '@/lib/demo-data';
import { landingT } from '@/lib/i18n/landing/dictionary';
import type { Language } from '@/lib/i18n/dictionary';

const testimonialIds: Record<string, string> = {
  'John Mwangi': 'john',
  'Sarah Wanjiru': 'sarah',
  'David Kiprop': 'david',
  'Grace Achieng': 'grace',
};

export function Testimonials({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | number>) => landingT(lang, key, params);
  return (
    <section className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <div className="mb-4 flex items-center justify-center gap-1">
            {[...Array(5)].map((_, i) => (
              <Star key={i} className="h-5 w-5 fill-accent text-accent" />
            ))}
            <span className="ml-2 text-sm font-medium text-muted-foreground">{t('testimonials.rating')}</span>
          </div>
          <h2 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            {t('testimonials.title')}
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            {t('testimonials.subtitle')}
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {testimonials.map((item, i) => (
            <figure
              key={item.name}
              className="animate-fade-up group relative flex flex-col rounded-2xl border border-border bg-card p-6 transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-elevate"
              style={{ animationDelay: `${i * 0.1}s` }}
            >
              <Quote className="mb-4 h-7 w-7 text-primary/20 transition-colors group-hover:text-primary/40" />
              <blockquote className="flex-1 text-sm leading-relaxed text-foreground">
                {t(`testimonials.item.${testimonialIds[item.name]}.quote`)}
              </blockquote>
              <figcaption className="mt-6 flex items-center gap-3 border-t border-border pt-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {item.avatar}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{item.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{t(`testimonials.item.${testimonialIds[item.name]}.role`)}</p>
                  <p className="truncate text-xs text-muted-foreground">{item.location}</p>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
