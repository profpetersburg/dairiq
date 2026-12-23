'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, Beef, Droplets, HeartPulse, Wallet, Receipt } from 'lucide-react';
import type { DashboardData } from '@/lib/use-dashboard-data';
type FarmTelemetryPanelProps = {
  data: DashboardData;
  currency: string;
  canAccessFinance: boolean;
  language: string;
};

// A young bovine: broad ears, rounded forehead and muzzle, without adult horns.
function CalfIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      {...props}>
      <path d="M7 7C5 4 2 4 2 6c0 3 2 5 5 4m10-3c2-3 5-3 5-1 0 3-2 5-5 4" />
      <path d="M7 7c1-2 2.8-3 5-3s4 1 5 3l1 7c0 2.8-2.7 6-6 6s-6-3.2-6-6l1-7Z" />
      <path d="M8 13c0-1 1.8-2 4-2s4 1 4 2v2c0 1.3-1.8 2-4 2s-4-.7-4-2v-2Z" />
      <path d="M9 8.5h.01m5.99 0h.01M10 14h.01m3.99 0h.01" strokeWidth={2.2} />
    </svg>
  );
}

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
    litres: 'litres',
    interactionHint: 'Select or hover over a point to inspect its daily total.',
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
    litres: 'lita',
    interactionHint: 'Chagua au elekeza kishale kwenye nukta kuona jumla ya maziwa ya siku hiyo.',
  },
};

export function FarmTelemetryPanel({ data, currency, canAccessFinance, language }: FarmTelemetryPanelProps) {
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  useEffect(() => { setActiveDay(null); setSelectedDay(null); }, [data.today]);
  const chart = useMemo(() => {
    const max = Math.max(...data.recentMilk.map((day) => day.litres), 1);
    const ceiling = Math.ceil(max / 5) * 5 || 5;
    const points = data.recentMilk.map((day, index) => ({
      ...day,
      x: 48 + (index / Math.max(data.recentMilk.length - 1, 1)) * 604,
      y: 184 - (day.litres / ceiling) * 142,
    }));
    const path = points.reduce((result, point, index) => {
      if (index === 0) return `M ${point.x} ${point.y}`;
      const prev = points[index - 1];
      const mid = (prev.x + point.x) / 2;
      return `${result} C ${mid} ${prev.y}, ${mid} ${point.y}, ${point.x} ${point.y}`;
    }, '');
    return { points, path, ceiling };
  }, [data.recentMilk]);
  const selectedPoint = selectedDay !== null ? chart.points[selectedDay] : activeDay === null ? null : chart.points[activeDay];
  const words = language === 'sw' ? copy.sw : copy.en;
  const lactatingShare = data.animalCount > 0 ? Math.round((data.lactatingCount / data.animalCount) * 100) : 0;
  const dayFormatter = new Intl.DateTimeFormat(language === 'sw' ? 'sw-KE' : 'en-GB', { weekday: 'short', timeZone: 'UTC' });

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
      icon: CalfIcon,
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">{words.daily}</p>
              <p className="mt-1 text-xs text-muted-foreground">{words.perDay}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-primary/15 bg-primary/5 px-3 py-1.5 text-[11px] font-semibold text-primary">
                {words.range}
              </span>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/8 text-primary">
                <Activity className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>
          </div>

          {data.recentMilk.some((day) => day.litres > 0) ? (
            <div className="mt-4">
              <div className="relative">
                {selectedPoint && (
                  <div className="pointer-events-none absolute right-2 top-1 z-10 rounded-lg border border-border bg-card/95 px-3 py-2 text-right shadow-md">
                    <p className="text-[10px] font-medium text-muted-foreground">
                      {dayFormatter.format(new Date(`${selectedPoint.date}T12:00:00Z`))} · {selectedPoint.date}
                    </p>
                    <p className="text-sm font-bold tabular-nums text-foreground">{selectedPoint.litres.toFixed(1)} L</p>
                  </div>
                )}
                <div className="overflow-x-auto overscroll-x-contain">
                <svg
                  viewBox="0 0 700 250"
                  className="h-auto w-full min-w-[480px] overflow-visible"
                  role="group"
                  aria-label={`${words.perDay}, ${data.recentMilk.map((day) => `${day.date}: ${day.litres.toFixed(1)} ${words.litres}`).join('; ')}`}
                >
                  {[0, 1, 2, 3].map((tick) => {
                    const y = 184 - tick * (142 / 3);
                    const value = (chart.ceiling * tick) / 3;
                    return (
                      <g key={tick}>
                        <line x1="42" y1={y} x2="660" y2={y} stroke="currentColor" strokeOpacity="0.12" strokeDasharray="4 6" />
                        <text x="34" y={y + 4} textAnchor="end" fontSize="11" fill="currentColor" opacity="0.55">{value.toFixed(0)}</text>
                      </g>
                    );
                  })}
                  <path d={chart.path} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="text-primary" vectorEffect="non-scaling-stroke" />
                  {chart.points.map((point, index) => {
                    const isToday = point.date === data.today;
                    const selected = selectedDay === index || activeDay === index;
                    return (
                      <g key={point.date}>
                        <text x={point.x} y={Math.max(15, point.y - 17)} textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor" className="text-foreground">
                          {point.litres.toFixed(1)}
                        </text>
                        <circle cx={point.x} cy={point.y} r={selected ? 10 : isToday ? 7 : 6} fill="currentColor" stroke="hsl(var(--card))" strokeWidth="3" className="text-primary" />
                        <circle
                          cx={point.x} cy={point.y} r="28"
                          fill="transparent"
                          tabIndex={0}
                          role="button"
                          aria-label={`${point.date}: ${point.litres.toFixed(1)} ${words.litres}`}
                          onMouseEnter={() => setActiveDay(index)}
                          onMouseLeave={() => setActiveDay(null)}
                          onFocus={() => setActiveDay(index)}
                          onBlur={() => setActiveDay(null)}
                          onClick={() => setSelectedDay(selectedDay === index ? null : index)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setSelectedDay(selectedDay === index ? null : index);
                            }
                          }}
                          className="cursor-pointer outline-none focus-visible:stroke-primary focus-visible:stroke-2"
                        />
                        <text x={point.x} y="220" textAnchor="middle" fontSize="15" fontWeight={isToday ? "700" : "500"} fill="currentColor" opacity={isToday ? 1 : 0.6}>
                          {dayFormatter.format(new Date(`${point.date}T12:00:00Z`))}
                        </text>
                      </g>
                    );
                  })}
                </svg>
                </div>
              </div>
              <p className="mt-1 text-center text-[10px] text-muted-foreground">{words.interactionHint}</p>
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
