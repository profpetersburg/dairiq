'use client';

import Link from 'next/link';
import { ArrowRight, Sparkles, WifiOff, CreditCard, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';

const assurances = [
  { icon: WifiOff, label: 'Works offline' },
  { icon: CreditCard, label: 'No card needed' },
  { icon: Clock, label: 'Set up in minutes' },
];

export function CTA() {
  return (
    <section className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary via-primary to-primary/85 px-6 py-16 text-center shadow-float lg:px-16 lg:py-20">
          <div className="absolute inset-0 bg-dot opacity-10" />
          <div className="absolute -top-16 right-0 h-72 w-72 rounded-full bg-accent/25 blur-3xl animate-glow" />
          <div className="absolute -bottom-20 -left-10 h-72 w-72 rounded-full bg-accent/15 blur-3xl" />

          <div className="relative">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-primary-foreground/10 px-4 py-1.5 text-sm font-medium text-primary-foreground ring-1 ring-inset ring-primary-foreground/20">
              <Sparkles className="h-4 w-4" />
              Start your free farm today
            </div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-primary-foreground text-balance sm:text-4xl lg:text-5xl">
              Run your dairy with data, not guesswork
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-primary-foreground/80 text-pretty">
              Join hundreds of farms using DairiQ to track production, manage health, and make smarter
              decisions — powered by AI.
            </p>

            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button size="lg" variant="secondary" className="group h-12 w-full rounded-full px-8 text-base shadow-lg sm:w-auto" asChild>
                <Link href="/signup">
                  Start free
                  <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="h-12 w-full rounded-full border-primary-foreground/30 bg-transparent px-8 text-base text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground sm:w-auto"
                asChild
              >
                <Link href="#demo">Explore the demo</Link>
              </Button>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
              {assurances.map((item) => (
                <span key={item.label} className="flex items-center gap-1.5 text-sm text-primary-foreground/70">
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
