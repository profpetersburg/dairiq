'use client';

import { Activity, AlertTriangle, Beef, Droplets, HeartPulse, TrendingUp, Wallet } from 'lucide-react';
import type { DashboardData } from '@/lib/use-dashboard-data';

type FarmTelemetryPanelProps = {
  data: DashboardData;
  currency: string;
  canAccessFinance: boolean;
  language: string;
};

const copy = {
  en: {
    eyebrow: 'FARM TELEMETRY',
    title: 'Your farm, at a glance',
    range: 'Last 7 days',
    today: 'Today’s milk',
    week: '7-day production',
    herd: 'Lactating herd',
    health: 'Health watch',
    income: 'Income this month',
    margin: 'Estimated margin',
    ofHerd: 'of total herd',
    animals: 'animals',
    attention: 'need attention',
    allClear: 'No active health flags',
    noMilk: 'No milk recorded in this period',
    perDay: 'Litres per day',
  },
  sw: {
    eyebrow: 'TAKWIMU ZA SHAMBA',
    title: 'Muhtasari wa shamba lako',
    range: 'Siku 7 zilizopita',
    today: 'Maziwa ya leo',
    week: 'Uzalishaji wa siku 7',
    herd: 'Mifugo inayokamuliwa',
    health: 'Ufuatiliaji wa afya',
    income: 'Mapato mwezi huu',
    margin: 'Faida inayokadiriwa',
    ofHerd: 'ya mifugo yote',
    animals: 'wanyama',
    attention: 'wanahitaji uangalizi',
    allClear: 'Hakuna tahadhari za afya',
    noMilk: 'Hakuna maziwa yaliyorekodiwa katika kipindi hiki',
    perDay: 'Lita kwa siku',
  },
};

export function FarmTelemetryPanel({ data, currency, canAccessFinance, language }: FarmTelemetryPanelProps) {
  const words = language === 'sw' ? copy.sw : copy.en;
  const maxMilk = Math.max(...data.recentMilk.map((day) => day.litres), 1);
  const lactatingShare = data.animalCount > 0 ? Math.round((data.lactatingCount / data.animalCount) * 100) : 0;
  const dayFormatter = new Intl.DateTimeFormat(language === 'sw' ? 'sw-KE' : 'en-GB', { weekday: 'short' });

  const metrics = [
    {
      label: words.today,
      value: `${data.todayMilkTotal.toFixed(1)}L`,
      note: words.perDay,
      icon: Droplets,
      tone: 'text-sky-700 bg-sky-50',
    },
    {
      label: words.week,
      value: `${data.weekMilkTotal.toFixed(1)}L`,
      note: words.range,
      icon: Activity,
      tone: 'text-emerald-700 bg-emerald-50',
    },
    {
      label: words.herd,
      value: `${data.lactatingCount}/${data.animalCount}`,
      note: `${lactatingShare}% ${words.ofHerd}`,
      icon: Beef,
      tone: 'text-amber-700 bg-amber-50',
    },
    {
      label: words.health,
      value: String(data.sickCount),
      note: data.sickCount > 0 ? words.attention : words.allClear,
      icon: HeartPulse,
      tone: data.sickCount > 0 ? 'text-rose-700 bg-rose-50' : 'text-emerald-700 bg-emerald-50',
    },
    ...(canAccessFinance ? [
      {
        label: words.income,
        value: `${currency} ${data.mtdIncome.toLocaleString()}`,
        note: words.range,
        icon: Wallet,
        tone: 'text-violet-700 bg-violet-50',
      },
      {
        label: words.margin,
        value: `${currency} ${data.estimatedProfit.toLocaleString()}`,
        note: words.range,
        icon: TrendingUp,
        tone: data.estimatedProfit >= 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-700 bg-rose-50',
      },
    ] : []),
  ];

  return (
    <section aria-labelledby="farm-telemetry-heading" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/70">{words.eyebrow}</p>
          <h2 id="farm-telemetry-heading" className="mt-1 font-display text-lg font-bold tracking-tight sm:text-xl">{words.title}</h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {words.range}
        </span>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-4 shadow-[0_2px_12px_rgba(15,61,46,0.035)] sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-muted-foreground">{words.week}</p>
              <p data-numeric className="mt-1 font-display text-3xl font-bold tracking-tight tabular-nums">{data.weekMilkTotal.toFixed(1)}<span className="ml-1 text-base font-semibold text-muted-foreground">L</span></p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>

          {data.recentMilk.some((day) => day.litres > 0) ? (
            <div className="mt-5" role="img" aria-label={`${words.perDay}: ${data.recentMilk.map((day) => `${day.date}: ${day.litres} litres`).join(', ')}`}>
              <div className="flex h-28 items-end gap-2 sm:h-32 sm:gap-3">
                {data.recentMilk.map((day) => {
                  const height = day.litres > 0 ? Math.max(8, (day.litres / maxMilk) * 100) : 3;
                  const isToday = day.date === new Date().toLocaleDateString('en-CA');
                  return (
                    <div key={day.date} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
                      <div className="relative flex h-full w-full items-end">
                        <div
                          className={`w-full rounded-t-lg transition-all duration-500 ${isToday ? 'bg-gradient-to-t from-primary to-emerald-400' : 'bg-primary/15 group-hover:bg-primary/30'}`}
                          style={{ height: `${height}%` }}
                          title={`${day.litres.toFixed(1)}L`}
                        />
                        <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold tabular-nums text-foreground opacity-0 transition-opacity group-hover:opacity-100">
                          {day.litres.toFixed(1)}L
                        </span>
                      </div>
                      <span className={`text-[10px] font-medium ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>
                        {dayFormatter.format(new Date(`${day.date}T12:00:00`))}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-5 flex h-28 items-center justify-center rounded-xl bg-muted/40 px-4 text-center text-xs text-muted-foreground">
              {words.noMilk}
            </div>
          )}
        </div>

        <div className={`grid grid-cols-2 gap-2.5 ${canAccessFinance ? 'sm:grid-cols-2' : 'sm:grid-cols-2'}`}>
          {metrics.map((metric) => {
            const Icon = metric.icon;
            return (
              <div key={metric.label} className="min-w-0 rounded-2xl border border-border/80 bg-card p-3.5 shadow-[0_2px_12px_rgba(15,61,46,0.025)] sm:p-4">
                <div className={`mb-3 flex h-8 w-8 items-center justify-center rounded-xl ${metric.tone}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <p className="truncate text-[10px] font-semibold text-muted-foreground sm:text-xs">{metric.label}</p>
                <p data-numeric className="mt-1 truncate font-display text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{metric.value}</p>
                <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{metric.note}</p>
              </div>
            );
          })}
        </div>
      </div>

      {data.alerts.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/60 bg-amber-50/70 px-3.5 py-3 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-xs font-semibold">{data.alerts.length} {language === 'sw' ? 'tahadhari za shamba zinahitaji ukaguzi' : 'farm alerts need review'}</p>
            <p className="mt-0.5 line-clamp-2 text-[11px] opacity-80">{data.alerts.slice(0, 2).map((alert) => alert.title).join(' · ')}</p>
          </div>
        </div>
      )}
    </section>
  );
}
