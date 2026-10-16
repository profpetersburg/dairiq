'use client';

import Link from 'next/link';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function CTA() {
  return (
    <section className="py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-primary/80 px-6 py-16 lg:px-16 lg:py-20 text-center">
          <div className="absolute inset-0 bg-dot opacity-10" />
          <div className="absolute top-0 right-0 h-64 w-64 rounded-full bg-accent/20 blur-3xl" />
          <div className="absolute bottom-0 left-0 h-64 w-64 rounded-full bg-accent/10 blur-3xl" />

          <div className="relative">
            <div className="inline-flex items-center gap-2 rounded-full bg-primary-foreground/10 px-4 py-1.5 text-sm font-medium text-primary-foreground mb-6">
              <Sparkles className="h-4 w-4" />
              Start your free farm today
            </div>
            <h2 className="font-display text-3xl font-bold tracking-tight text-primary-foreground sm:text-4xl lg:text-5xl text-balance">
              Run your dairy with data, not guesswork
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-primary-foreground/80 text-pretty">
              Join hundreds of farms using DairiQ to track production, manage health, and make smarter decisions — powered by AI.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Button size="lg" variant="secondary" className="group h-12 px-8 text-base shadow-lg" asChild>
                <Link href="/signup">
                  Start Free
                  <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </Button>
              <Button size="lg" variant="outline" className="h-12 px-8 text-base border-primary-foreground/30 text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" asChild>
                <Link href="#demo">Explore the Demo</Link>
              </Button>
            </div>
            <p className="mt-6 text-sm text-primary-foreground/60">
              Free for up to 10 animals · No credit card needed · Works offline
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
