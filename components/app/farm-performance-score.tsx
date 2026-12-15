'use client';

import Link from 'next/link';
import { Activity, HeartPulse, Droplets, Wheat, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DashboardData } from '@/lib/use-dashboard-data';

type FarmPerformanceScoreProps = {
  data: DashboardData;
  language: string;
};

type Indicator = {
  label: string;
  detail: string;
  score: number;
  weight: number;
  href: string;
  icon: typeof Activity;
};

export function FarmPerformanceScore({ data, language }: FarmPerformanceScoreProps) {
  const sw = language === 'sw';
  const recordedDays = data.recentMilk.filter((day) => day.litres > 0).length;
  const indicators: Indicator[] = [];

  if (data.activeAnimalCount > 0) {
    const healthyShare = Math.max(0, 1 - data.sickCount / data.activeAnimalCount);
    indicators.push({
      label: sw ? 'Afya ya mifugo' : 'Herd health',
      detail: sw
        ? `${data.sickCount} kati ya ${data.activeAnimalCount} wanahitaji uangalizi`
        : `${data.sickCount} of ${data.activeAnimalCount} active animals flagged as sick`,
      score: Math.round(healthyShare * 100),
      weight: 40,
      href: '/app/health',
      icon: HeartPulse,
    });
  }

  // Sick animals remain eligible for milk recording, so include them in applicability.
  if (data.milkRecordingAnimalCount > 0) {
    indicators.push({
      label: sw ? 'Rekodi za maziwa' : 'Milk recording',
      detail: sw ? `${recordedDays} kati ya siku 7 zimeandikwa` : `${recordedDays} of 7 days recorded`,
      score: Math.round((recordedDays / 7) * 100),
      weight: 35,
      href: '/app/milk',
      icon: Droplets,
    });
  }

  if (data.feedInventoryCount > 0) {
    const readyShare = Math.max(0, 1 - data.lowStockFeedCount / data.feedInventoryCount);
    indicators.push({
      label: sw ? 'Hifadhi ya chakula' : 'Feed readiness',
      detail: sw
        ? `${data.lowStockFeedCount} kati ya ${data.feedInventoryCount} bidhaa zina kiwango kidogo`
        : `${data.lowStockFeedCount} of ${data.feedInventoryCount} feed items at or below reorder level`,
      score: Math.round(readyShare * 100),
      weight: 25,
      href: '/app/food',
      icon: Wheat,
    });
  }

  const availableWeight = indicators.reduce((sum, item) => sum + item.weight, 0);
  const score = availableWeight > 0
    ? Math.round(indicators.reduce((sum, item) => sum + item.score * item.weight, 0) / availableWeight)
    : null;
  const ringCircumference = 2 * Math.PI * 48;
  const ringOffset = score === null ? ringCircumference : ringCircumference * (1 - score / 100);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
          {sw ? 'Alama ya utendaji wa shamba' : 'Farm performance score'}
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          {sw
            ? 'Muhtasari wa viashiria vinavyotokana na rekodi zilizopo.'
            : 'A transparent snapshot calculated from your recorded farm data.'}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-5 sm:grid-cols-[minmax(150px,0.7fr)_minmax(0,1.3fr)] sm:items-center">
          <div className="flex flex-col items-center justify-center gap-2">
            <div
              className="relative h-36 w-36"
              role={score === null ? undefined : 'progressbar'}
              aria-label={sw ? 'Alama ya utendaji wa shamba' : 'Farm performance score'}
              aria-valuemin={score === null ? undefined : 0}
              aria-valuemax={score === null ? undefined : 100}
              aria-valuenow={score ?? undefined}
              aria-valuetext={score === null ? undefined : `${score} out of 100`}
            >
              <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90" aria-hidden="true">
                <circle
                  cx="56"
                  cy="56"
                  r="48"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="8"
                  className="text-muted"
                />
                {score !== null && (
                  <circle
                    cx="56"
                    cy="56"
                    r="48"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="text-primary transition-[stroke-dashoffset] duration-700 ease-out"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                {score === null ? (
                  <span className="text-center text-sm font-semibold text-muted-foreground">
                    {sw ? 'Inakusanya data' : 'Building score'}
                  </span>
                ) : (
                  <>
                    <span className="font-display text-4xl font-bold leading-none tabular-nums">
                      {score}
                    </span>
                    <span className="mt-1 text-xs font-semibold text-muted-foreground">/100</span>
                  </>
                )}
              </div>
            </div>
            <div className="text-center">
              <p className="text-xs font-semibold">{sw ? 'Lengo: 100%' : 'Tracking towards 100%'}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {sw ? 'Siku 7 zilizopita' : 'Rolling 7-day view'}
              </p>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {sw
                ? `Viashiria ${indicators.length} kati ya 3 vinapatikana`
                : `${indicators.length} of 3 indicators available`}
            </p>
          </div>

          {indicators.length > 0 ? (
            <div className="space-y-3">
              {indicators.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="group block rounded-xl border border-border/70 p-3 transition-colors hover:border-primary/30 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                        <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums">{item.score}%</span>
                    </div>
                    <div
                      className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-label={item.label}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={item.score}
                    >
                      <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${item.score}%` }} />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <p className="text-[11px] text-muted-foreground">{item.detail}</p>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl bg-muted/40 p-4 text-sm text-muted-foreground">
              {sw ? 'Ongeza rekodi za mifugo, maziwa au chakula ili kuanza.' : 'Add herd, milk or feed records to start building your score.'}
            </p>
          )}
        </div>

        <p className="border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
          {sw
            ? 'Uzito: afya 40%, rekodi za maziwa 35%, chakula 25%. Viashiria visivyo na data vinaondolewa kwenye hesabu; alama si tathmini ya kitaalamu ya mifugo.'
            : 'Weights: herd health 40%, milk recording 35%, feed readiness 25%. Indicators without data are excluded and the remaining weights are normalised. This is an operational guide, not a veterinary assessment.'}
        </p>
      </CardContent>
    </Card>
  );
}
