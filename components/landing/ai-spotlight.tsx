'use client';

import { Sparkles, TrendingDown, AlertCircle, DollarSign, Send } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function AISpotlight() {
  return (
    <section id="ai" className="relative py-20 lg:py-28 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-background to-accent/5" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-96 w-96 rounded-full bg-accent/10 blur-3xl" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <Badge variant="secondary" className="mb-4 gap-2">
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              DairiQ AI
            </Badge>
            <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl text-balance">
              Your farm's AI copilot
            </h2>
            <p className="mt-4 text-lg text-muted-foreground text-pretty">
              Ask questions in plain language. Get answers from your actual data — never hallucinated.
              Every morning, DairiQ delivers a daily intelligence briefing with exactly what needs your attention.
            </p>

            <div className="mt-8 space-y-4">
              <AIInsight
                icon={TrendingDown}
                color="text-warning"
                title="Production anomaly detected"
                detail="Milk production is 6.8% below the 30-day average. 72% of the decline comes from 9 cows. Six have recent health or feeding events."
              />
              <AIInsight
                icon={AlertCircle}
                color="text-destructive"
                title="Withdrawal alert"
                detail="Cow A125 (Willow) — milk must not enter the tank until 3 Oct. Estimated lost revenue: KSh 4,200."
              />
              <AIInsight
                icon={DollarSign}
                color="text-accent-foreground"
                title="Cost insight"
                detail="Feed cost per litre increased 11% this month. Dairy meal prices rose from KSh 3,200 to KSh 3,650 per 50kg bag."
              />
            </div>
          </div>

          <div className="relative">
            <Card className="p-5 shadow-xl border-accent/20">
              <div className="flex items-center gap-3 mb-4 pb-4 border-b border-border">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/20">
                  <Sparkles className="h-5 w-5 text-accent-foreground" />
                </div>
                <div>
                  <p className="font-semibold">DairiQ AI</p>
                  <p className="text-xs text-muted-foreground">Farm Intelligence Assistant</p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">
                    How much milk did we produce this week?
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-muted px-4 py-2.5 text-sm">
                    This week your farm produced <strong>13,379 litres</strong> across 7 days. That's a <strong className="text-success">+4.2% increase</strong> vs the previous week (12,841 litres). Sunday was your best day at 2,012 litres. Your top producer was Cow A104 (Bella) averaging 24.2L/day.
                  </div>
                </div>
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">
                    Which cows have dropped production?
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-muted px-4 py-2.5 text-sm whitespace-pre-line">
                    6 cows have dropped production over the last 7 days. 72% of the total decline comes from 2 cows — both with active health events. Would you like the full list?
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-4 border-t border-border flex items-center gap-2">
                <div className="flex-1 rounded-lg bg-muted px-4 py-2 text-sm text-muted-foreground">
                  Ask about your farm...
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Send className="h-4 w-4" />
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </section>
  );
}

function AIInsight({ icon: Icon, color, title, detail }: { icon: React.ElementType; color: string; title: string; detail: string }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
        <Icon className={`h-4 w-4 ${color}`} />
      </div>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground mt-0.5">{detail}</p>
      </div>
    </div>
  );
}
