'use client';

import Link from 'next/link';
import { UserPlus, ClipboardList, Sparkles, ArrowRight, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

const steps = [
  {
    icon: UserPlus,
    step: '01',
    title: 'Create your farm',
    detail:
      'Sign up in under a minute and add your animals — or import an existing herd from a spreadsheet.',
    meta: 'Takes about 5 minutes',
  },
  {
    icon: ClipboardList,
    step: '02',
    title: 'Record the daily work',
    detail:
      'Milk sessions, health treatments, breeding events, feed and expenses. Works with no signal at all.',
    meta: 'Syncs automatically',
  },
  {
    icon: Sparkles,
    step: '03',
    title: 'Decide with confidence',
    detail:
      'Each morning you get a briefing on what needs attention, backed by your own records — never guesses.',
    meta: 'Every morning at 6am',
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="relative overflow-hidden bg-muted/30 py-20 lg:py-28">
      <div className="absolute inset-0 bg-dot-fade opacity-40" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-14 max-w-2xl text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">How it works</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            From first record to better decisions
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            No training, no consultants, no paperwork. Three steps and your farm is running on data.
          </p>
        </div>

        <div className="relative grid gap-5 lg:grid-cols-3">
          <div className="pointer-events-none absolute left-0 right-0 top-14 hidden border-t border-dashed border-border lg:block" />

          {steps.map((item, i) => (
            <div
              key={item.step}
              className="group animate-fade-up relative rounded-2xl border border-border bg-card p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-elevate"
              style={{ animationDelay: `${i * 0.1}s` }}
            >
              <div className="flex items-center justify-between">
                <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md transition-transform duration-300 group-hover:scale-105">
                  <item.icon className="h-5 w-5" />
                </div>
                <span className="font-display text-3xl font-bold text-muted-foreground/25">{item.step}</span>
              </div>

              <h3 className="mt-5 font-display text-lg font-semibold">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.detail}</p>

              <p className="mt-5 flex items-center gap-1.5 border-t border-border pt-4 text-xs font-medium text-muted-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" />
                {item.meta}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button size="lg" className="group h-12 w-full rounded-full px-8 shadow-lg sm:w-auto" asChild>
            <Link href="/signup">
              Start free today
              <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </Button>
          <p className="text-sm text-muted-foreground">Free for up to 10 animals · No credit card</p>
        </div>
      </div>
    </section>
  );
}
