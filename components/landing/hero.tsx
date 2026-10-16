'use client';

import Link from 'next/link';
import { ArrowRight, Play, WifiOff, Sparkles, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function Hero() {
  return (
    <section className="relative overflow-hidden pt-32 pb-20 lg:pt-40 lg:pb-28">
      <div className="absolute inset-0 bg-gradient-to-b from-primary/5 via-background to-background" />
      <div className="absolute inset-0 bg-dot opacity-40" />
      <div className="absolute top-20 right-0 h-72 w-72 rounded-full bg-primary/10 blur-3xl animate-float" />
      <div className="absolute bottom-0 left-0 h-64 w-64 rounded-full bg-accent/10 blur-3xl animate-float" style={{ animationDelay: '2s' }} />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <Badge variant="secondary" className="mb-6 gap-2 px-4 py-1.5 text-sm animate-fade-up">
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            <span>Now with AI-powered farm intelligence</span>
          </Badge>

          <h1 className="font-display text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl animate-fade-up" style={{ animationDelay: '0.1s' }}>
            Run Your Dairy{' '}
            <span className="bg-gradient-to-r from-primary to-primary/70 bg-clip-text text-transparent">
              With Data
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground text-pretty sm:text-xl animate-fade-up" style={{ animationDelay: '0.2s' }}>
            Track every cow, every litre and every shilling — even when you're offline. The complete dairy farm management platform with AI-powered insights.
          </p>

          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row animate-fade-up" style={{ animationDelay: '0.3s' }}>
            <Button size="lg" className="group h-12 px-8 text-base shadow-lg" asChild>
              <Link href="/signup">
                Start Free
                <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-8 text-base group" asChild>
              <Link href="#demo">
                <Play className="mr-2 h-4 w-4 fill-current" />
                Watch Demo
              </Link>
            </Button>
            <Button size="lg" variant="outline" className="h-12 px-8 text-base group" asChild>
              <Link href="/signin">
                Sign In
                <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground animate-fade-up" style={{ animationDelay: '0.4s' }}>
            <span className="flex items-center gap-1.5">
              <WifiOff className="h-4 w-4 text-primary" />
              Works offline
            </span>
            <span className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-primary" />
              Free for 10 animals
            </span>
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-primary" />
              No credit card needed
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
