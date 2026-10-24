import { Sparkles, TrendingDown, AlertCircle, DollarSign, Send, Bot, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { landingT } from '@/lib/i18n/landing/dictionary';
import type { Language } from '@/lib/i18n/dictionary';

const insights = [
  {
    icon: TrendingDown,
    tone: 'warning' as const,
    titleKey: 'aiSpotlight.insight.anomaly.title',
    detailKey: 'aiSpotlight.insight.anomaly.detail',
  },
  {
    icon: AlertCircle,
    tone: 'destructive' as const,
    titleKey: 'aiSpotlight.insight.withdrawal.title',
    detailKey: 'aiSpotlight.insight.withdrawal.detail',
  },
  {
    icon: DollarSign,
    tone: 'accent' as const,
    titleKey: 'aiSpotlight.insight.cost.title',
    detailKey: 'aiSpotlight.insight.cost.detail',
  },
];

const toneStyles = {
  warning: 'bg-warning/10 text-warning',
  destructive: 'bg-destructive/10 text-destructive',
  accent: 'bg-accent/15 text-accent-foreground',
};

export function AISpotlight({ lang }: { lang: Language }) {
  const t = (key: string, params?: Record<string, string | string[] | number>) => landingT(lang, key, params as any);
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
              {t('aiSpotlight.title')}
            </h2>
            <p className="mt-4 text-lg text-muted-foreground text-pretty">
              {t('aiSpotlight.subtitle')}
            </p>

            <div className="mt-8 space-y-4">
              {insights.map((insight) => (
                <div key={insight.titleKey} className="flex items-start gap-3.5">
                  <div
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                      toneStyles[insight.tone]
                    )}
                  >
                    <insight.icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{t(insight.titleKey)}</p>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t(insight.detailKey)}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-6 text-sm text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-primary" />
                {t('aiSpotlight.citeData')}
              </span>
              <span className="flex items-center gap-1.5">
                <Bot className="h-4 w-4 text-primary" />
                {t('aiSpotlight.noChanges')}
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
                  <p className="text-xs text-muted-foreground">{t('aiSpotlight.assistantTitle')}</p>
                </div>
                <span className="flex items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success">
                  <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
                  {t('aiSpotlight.live')}
                </span>
              </div>

              <div className="space-y-3.5 p-5">
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm">
                    {t('aiSpotlight.chat.q1')}
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[88%] rounded-2xl rounded-bl-md bg-muted px-4 py-2.5 text-sm leading-relaxed">
                    {t('aiSpotlight.chat.a1.lead')}<strong>{t('aiSpotlight.chat.a1.strong1')}</strong>{t('aiSpotlight.chat.a1.mid')}{' '}
                    <strong className="text-success">{t('aiSpotlight.chat.a1.strong2')}</strong>{t('aiSpotlight.chat.a1.tail')}
                  </div>
                </div>
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-sm">
                    {t('aiSpotlight.chat.q2')}
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[88%] rounded-2xl rounded-bl-md bg-muted px-4 py-2.5 text-sm leading-relaxed">
                    {t('aiSpotlight.chat.a2')}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-border px-5 py-4">
                <div className="flex-1 rounded-full bg-muted px-4 py-2.5 text-sm text-muted-foreground">
                  {t('aiSpotlight.askPlaceholder')}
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
