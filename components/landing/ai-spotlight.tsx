'use client';

import { Sparkles, TrendingDown, AlertCircle, DollarSign, Send, Bot, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

const insights = [
  {
    icon: TrendingDown,
    tone: 'warning' as const,
    title: 'Production anomaly detected',
    detail:
      'Milk production is 6.8% below the 30-day average. 72% of the decline comes from 9 cows. Six have recent health or feeding events.',
  },
  {
    icon: AlertCircle,
    tone: 'destructive' as const,
    title: 'Withdrawal alert',
    detail:
      'Cow A125 (Willow) — milk must not enter the tank until 3 Oct. Estimated lost revenue: KSh 4,200.',
  },
  {
    icon: DollarSign,
    tone: 'accent' as const,
    title: 'Cost insight',
    detail:
      'Feed cost per litre increased 11% this month. Dairy meal prices rose from KSh 3,200 to KSh 3,650 per 50kg bag.',
  },
];

const toneStyles = {
  warning: 'bg-warning/10 text-warning',
  destructive: 'bg-destructive/10 text-destructive',
  accent: 'bg-accent/15 text-accent-foreground',
};

export function AISpotlight() {
  return (
    <section id="ai" className="relative overflow-hidden py-20 lg:py-28">
      <div className="absolute inset-0 bg-aurora" />
      <div className="pointer-events-none absolute left-1/2 top-1/3 h-96 w-96 -translate-x-1/2 rounded-full bg-accent/10 blur-3xl animate-glow" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-3.5 py-1.5 text-sm font-medium">
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              DairiQ AI
            </span>
            <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
              Your farm&apos;s AI copilot
            </h2>
            <p className="mt-4 text-lg text-muted-foreground text-pretty">
              Ask questions in plain language and get answers from your actual records — never invented.
              Every morning, DairiQ delivers a briefing on exactly what needs your attention.
            </p>

            <div className="mt-8 space-y-4">
              {insights.map((insight) => (
                <div key={insight.title} className="flex items-start gap-3.5">
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                      toneStyles[insight.tone]
                    )}
                  >
                    <insight.icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{insight.title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{insight.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-6 text-sm text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Answers cite your data
              </span>
              <span className="flex items-center gap-1.5">
                <Bot className="h-4 w-4 text-primary" />
                Never changes records without asking
              </span>
            </div>
          </div>

          <div className="relative">
            <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-accent/20 via-transparent to-primary/10 blur-2xl" />
            <div className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-float">
              <div className="flex items-center gap-3 border-b border-border px-5 py-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15">
                  <Sparkles className="h-5 w-5 text-accent-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">DairiQ AI</p>
                  <p className="text-xs text-muted-foreground">Farm Intelligence Assistant</p>
                </div>
                <span className="flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
                  Live
                </span>
              </div>

              <div className="space-y-3.5 p-5">
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm">
                    How much milk did we produce this week?
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[88%] rounded-2xl rounded-bl-md bg-muted px-4 py-2.5 text-sm leading-relaxed">
                    This week your farm produced <strong>13,379 litres</strong> across 7 days. That&apos;s a{' '}
                    <strong className="text-success">+4.2% increase</strong> vs the previous week (12,841
                    litres). Sunday was your best day at 2,012 litres. Your top producer was Cow A104 (Bella)
                    averaging 24.2L/day.
                  </div>
                </div>
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm">
                    Which cows have dropped production?
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[88%] rounded-2xl rounded-bl-md bg-muted px-4 py-2.5 text-sm leading-relaxed">
                    6 cows have dropped production over the last 7 days. 72% of the total decline comes from 2
                    cows — both with active health events. Would you like the full list?
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-border px-5 py-4">
                <div className="flex-1 rounded-full bg-muted px-4 py-2.5 text-sm text-muted-foreground">
                  Ask about your farm...
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Send className="h-4 w-4" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
