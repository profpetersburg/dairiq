'use client';

import { Star, Quote } from 'lucide-react';
import { testimonials } from '@/lib/demo-data';

export function Testimonials() {
  return (
    <section className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <div className="mb-4 flex items-center justify-center gap-1">
            {[...Array(5)].map((_, i) => (
              <Star key={i} className="h-5 w-5 fill-accent text-accent" />
            ))}
            <span className="ml-2 text-sm font-medium text-muted-foreground">4.8 average from 8,500+ users</span>
          </div>
          <h2 className="font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Trusted by dairy farmers across Africa
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            From smallholder farms to commercial operations — DairiQ helps them make better decisions every day.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {testimonials.map((t, i) => (
            <figure
              key={t.name}
              className="animate-fade-up group relative flex flex-col rounded-2xl border border-border bg-card p-6 transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-elevate"
              style={{ animationDelay: `${i * 0.1}s` }}
            >
              <Quote className="mb-4 h-7 w-7 text-primary/20 transition-colors group-hover:text-primary/40" />
              <blockquote className="flex-1 text-sm leading-relaxed text-foreground">
                {t.quote}
              </blockquote>
              <figcaption className="mt-6 flex items-center gap-3 border-t border-border pt-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {t.avatar}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{t.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{t.role}</p>
                  <p className="truncate text-xs text-muted-foreground">{t.location}</p>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}
