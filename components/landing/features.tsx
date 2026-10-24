'use client';

import {
  Beef, Milk, Heart, Stethoscope, Wheat, Calculator, Bot, WifiOff, ArrowRight,
  CloudOff, RefreshCw, CheckCircle2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { features } from '@/lib/demo-data';

const iconMap: Record<string, React.ElementType> = {
  Beef, Milk, Heart, Stethoscope, Wheat, Calculator, Bot, WifiOff,
};

export function Features() {
  return (
    <section id="features" className="relative py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">Everything in one place</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Your farm&apos;s operating system
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            From herd management to AI-powered insights — DairiQ connects every part of your dairy operation.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature, i) => {
            const Icon = iconMap[feature.icon];
            const wide = i === 0 || i === features.length - 1;
            return (
              <div
                key={feature.title}
                className={cn(
                  'group animate-fade-up relative overflow-hidden rounded-2xl border border-border bg-card p-6 transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-elevate',
                  wide && 'lg:col-span-2'
                )}
                style={{ animationDelay: `${i * 0.05}s` }}
              >
                <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-primary/5 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100" />
                <div className="relative flex items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-semibold leading-tight">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{feature.description}</p>
                  </div>
                </div>

                {i === 0 && (
                  <div className="relative mt-6 grid grid-cols-3 gap-2 border-t border-border pt-5">
                    {[
                      { label: 'Tag', value: 'A104' },
                      { label: 'Breed', value: 'Holstein' },
                      { label: 'Lactation', value: '3rd' },
                      { label: 'Days in milk', value: '142' },
                      { label: 'Today', value: '24.2 L' },
                      { label: 'Avg', value: '22.8 L' },
                    ].map((f) => (
                      <div key={f.label} className="rounded-lg bg-muted/60 px-3 py-2">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          {f.label}
                        </p>
                        <p className="text-sm font-semibold tabular-nums">{f.value}</p>
                      </div>
                    ))}
                  </div>
                )}

                {i === features.length - 1 && (
                  <div className="relative mt-6 flex items-center gap-3 border-t border-border pt-5">
                    <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs font-medium">
                      <CloudOff className="h-4 w-4 text-muted-foreground" />
                      Offline
                    </div>
                    <div className="flex-1 border-t border-dashed border-border" />
                    <div className="flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-xs font-medium text-success">
                      <RefreshCw className="h-4 w-4" />
                      Synced
                      <CheckCircle2 className="h-3.5 w-3.5" />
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
            className="group inline-flex items-center gap-2 rounded-full border border-border bg-card px-5 py-2.5 text-sm font-medium transition-colors hover:border-primary/30 hover:text-primary"
          >
            Explore every module in the live demo
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </a>
        </div>
      </div>
    </section>
  );
}
