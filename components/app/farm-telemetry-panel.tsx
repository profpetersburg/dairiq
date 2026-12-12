'use client';

import { Activity, Beef, Droplets, HeartPulse, Wallet, Baby, Receipt } from 'lucide-react';
import type { DashboardData } from '@/lib/use-dashboard-data';

type FarmTelemetryPanelProps = {
  data: DashboardData;
  currency: string;
  canAccessFinance: boolean;
  language: string;
};

const copy = {
  en: {
    range: 'Last 7 days',
    daily: 'Daily milk production',
    monthMilk: 'Milk this month',
    monthToDate: 'Month to date',
    herd: 'Lactating herd',
    health: 'Health watch',
    income: 'Income this month',
    pregnant: 'Pregnant animals',
    expenses: 'Expenses this month',
    ofHerd: 'of total herd',
    animals: 'animals',
    attention: 'need attention',
    allClear: 'No active health flags',
    noMilk: 'No milk recorded in this period',
    perDay: 'Litres per day',
  },
  sw: {
    range: 'Siku 7 zilizopita',
    daily: 'Uzalishaji wa maziwa kwa siku',
    monthMilk: 'Maziwa mwezi huu',
    monthToDate: 'Tangu mwanzo wa mwezi',
    herd: 'Mifugo inayokamuliwa',
    health: 'Ufuatiliaji wa afya',
    income: 'Mapato mwezi huu',
    pregnant: 'Wanyama wajawazito',
    expenses: 'Matumizi mwezi huu',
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
    {
      label: words.pregnant,
      value: String(data.pregnantCount),
      note: words.animals,
      icon: Baby,
      tone: 'text-amber-700 bg-amber-50',
    },
    {
      label: words.monthMilk,
      value: `${data.monthMilkTotal.toFixed(1)}L`,
      note: words.monthToDate,
      icon: Droplets,
      tone: 'text-sky-700 bg-sky-50',
    },
    ...(canAccessFinance ? [
      {
        label: words.income,
        value: `${currency} ${data.mtdIncome.toLocaleString()}`,
        note: words.monthToDate,
        icon: Wallet,
        tone: 'text-violet-700 bg-violet-50',
      },
      {
        label: words.expenses,
        value: `${currency} ${data.mtdExpenses.toLocaleString()}`,
        note: words.monthToDate,
        icon: Receipt,
        tone: 'text-rose-700 bg-rose-50',
      },
    ] : []),
  ];

  return (
    <section aria-label={words.daily} className="space-y-3">
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card p-4 shadow-[0_2px_12px_rgba(15,61,46,0.035)] sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">{words.daily}</p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/8 text-primary">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>

          {data.recentMilk.some((day) => day.litres > 0) ? (
            <div className="mt-5">
              <div
                role="img"
                aria-label={`${words.perDay}: ${data.recentMilk.map((day) => `${day.date}: ${day.litres} litres`).join(', ')}`}
              >
                <svg viewBox="0 0 300 116" className="h-32 w-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
                  {[20, 48, 76, 104].map((y) => (
                    <line key={y} x1="8" y1={y} x2="292" y2={y} stroke="currentColor" strokeOpacity="0.10" strokeDasharray="3 4" />
                  ))}
                  <path
                    d={(() => {
                      const points = data.recentMilk.map((day, index) => ({
                        x: data.recentMilk.length === 1 ? 150 : 10 + (index / (data.recentMilk.length - 1)) * 280,
                        y: 96 - (day.litres / maxMilk) * 72,
                      }));
                      if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
                      return points.reduce((path, point, index) => {
                        if (index === 0) return `M ${point.x} ${point.y}`;
                        const previous = points[index - 1];
                        const before = points[Math.max(0, index - 2)];
                        const after = points[Math.min(points.length - 1, index + 1)];
                        const c1x = previous.x + (point.x - before.x) / 6;
                        const c1y = previous.y + (point.y - before.y) / 6;
                        const c2x = point.x - (after.x - previous.x) / 6;
                        const c2y = point.y - (after.y - previous.y) / 6;
                        return `${path} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${point.x} ${point.y}`;
                      }, '');
                    })()}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-primary"
                    vectorEffect="non-scaling-stroke"
                  />
                  {data.recentMilk.map((day, index) => {
                    const x = data.recentMilk.length === 1 ? 150 : 10 + (index / (data.recentMilk.length - 1)) * 280;
                    const y = 96 - (day.litres / maxMilk) * 72;
                    const isToday = day.date === new Date().toLocaleDateString('en-CA');
                    return (
                      <circle
                        key={day.date}
                        cx={x}
                        cy={y}
                        r={isToday ? 5 : 4}
                        fill="currentColor"
                        stroke="white"
                        strokeWidth="2"
                        className="text-primary"
                      >
                        <title>{`${day.litres.toFixed(1)}L`}</title>
                      </circle>
                    );
                  })}
                </svg>
                <div className="mt-1 flex justify-between gap-1">
                  {data.recentMilk.map((day) => {
                    const isToday = day.date === new Date().toLocaleDateString('en-CA');
                    return (
                      <span key={day.date} className={`text-[10px] font-medium ${isToday ? 'text-primary' : 'text-muted-foreground'}`}>
                        {dayFormatter.format(new Date(`${day.date}T12:00:00`))}
                      </span>
                    );
                  })}
                </div>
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

    </section>
  );
}
