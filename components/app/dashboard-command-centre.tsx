'use client';

import Link from 'next/link';
import {
  AlertTriangle, ArrowUpRight, Beef, CheckCircle2,
  Droplets, HeartPulse, Milk, TrendingUp, Wallet,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { usePreferences } from '@/lib/preferences-context';
import type { DashboardData } from '@/lib/use-dashboard-data';
import { cn } from '@/lib/utils';
import { WeatherWidget } from '@/components/app/weather-widget';

type Props = {
  data: DashboardData;
  currency: string;
  canAccessFinance: boolean;
  farmName: string;
  farmLocation: string;
  farmCountry: string;
};

export function DashboardCommandCentre({ data, currency, canAccessFinance, farmName, farmLocation, farmCountry }: Props) {
  const { language, t } = usePreferences();
  const locale = language === 'sw' ? 'sw-KE' : 'en-KE';
  const hour = new Date().getHours();
  const greeting = language === 'sw' ? (hour < 12 ? 'Habari za asubuhi' : hour < 17 ? 'Habari za mchana' : 'Habari za jioni') : (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');
  const number = (value: number, digits = 0) =>
    value.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });
  const chartData = data.recentMilk.map((item) => ({
    ...item,
    day: new Date(item.date + 'T00:00:00').toLocaleDateString(locale, { weekday: 'short' }),
  }));
  const maxMilk = Math.max(...data.recentMilk.map((item) => item.litres), 0);
  const healthCount = Math.max(data.animalCount - data.sickCount, 0);
  const healthShare = data.animalCount > 0 ? (healthCount / data.animalCount) * 100 : 0;
  const metrics = [
    { label: t('dashboard.totalHerd'), value: number(data.animalCount), detail: t('dashboard.lactatingCount', { count: data.lactatingCount }), icon: Beef, tone: 'text-primary' },
    { label: t('dashboard.todaysMilk'), value: number(data.todayMilkTotal, 1) + ' L', detail: t('dashboard.fromTodayRecords'), icon: Droplets, tone: 'text-emerald-700' },
    { label: t('dashboard.sick'), value: number(data.sickCount), detail: t('dashboard.needAttention'), icon: HeartPulse, tone: data.sickCount > 0 ? 'text-amber-600' : 'text-primary' },
    ...(canAccessFinance ? [{ label: t('dashboard.estProfitMtd'), value: currency + ' ' + number(data.estimatedProfit), detail: t('dashboard.monthToDate'), icon: Wallet, tone: 'text-amber-600' }] : []),
  ];

  return (
    <section aria-label="Farm overview" className="relative isolate overflow-hidden rounded-2xl border border-emerald-200/80 bg-card text-foreground shadow-[0_8px_30px_rgba(15,61,46,0.06)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -right-24 -top-32 h-80 w-80 rounded-full bg-emerald-500/[0.07] blur-3xl" />
        <div className="absolute -bottom-36 left-1/3 h-80 w-80 rounded-full bg-emerald-400/[0.06] blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(15,61,46,.025)_1px,transparent_1px),linear-gradient(90deg,rgba(15,61,46,.025)_1px,transparent_1px)] bg-[size:34px_34px]" />
      </div>

      <div className="relative p-4 sm:p-6 lg:p-7">
        <div className="flex flex-col items-stretch gap-3 min-[420px]:flex-row min-[420px]:items-start min-[420px]:justify-between sm:gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-muted-foreground">{greeting}</p>
            <h2 className="mt-1 break-words font-display text-xl font-bold tracking-tight text-foreground sm:text-3xl">{farmName}</h2>
          </div>
          <div className="ml-auto w-full min-w-0 max-w-full min-[420px]:w-auto min-[420px]:shrink-0">
            <WeatherWidget location={farmLocation} country={farmCountry} language={language} />
          </div>
        </div>

        <div className={cn('mt-6 grid grid-cols-2 gap-2.5', canAccessFinance ? 'xl:grid-cols-4' : 'sm:grid-cols-3')}>
          {metrics.map((metric) => (
            <div key={metric.label} className="min-w-0 rounded-xl border border-emerald-100 bg-emerald-50/55 p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] font-bold uppercase tracking-[.12em] text-muted-foreground sm:text-[10px]">{metric.label}</span>
                <metric.icon className={cn('h-4 w-4 shrink-0', metric.tone)} />
              </div>
              <p data-numeric className="mt-3 truncate font-display text-xl font-bold tabular-nums sm:text-2xl">{metric.value}</p>
              <p className="mt-1 truncate text-[10px] text-muted-foreground sm:text-xs">{metric.detail}</p>
            </div>
          ))}
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[1.55fr_1fr]">
          <div className="min-w-0 rounded-xl border border-emerald-100 bg-emerald-50/45 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground">{t('dashboard.milkProduction')}</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums sm:text-3xl">{number(data.weekMilkTotal, 1)} <span className="text-sm font-semibold text-muted-foreground">L</span></p>
                <p className="mt-1 text-[11px] text-muted-foreground">{t('dashboard.last7Days')}</p>
              </div>
              <Link href="/app/milk" className="inline-flex min-h-9 items-center gap-1 rounded-full border border-emerald-200/20 px-3 text-xs font-semibold text-primary transition-colors hover:bg-emerald-200/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-200">
                {language === 'sw' ? 'Rekodi maziwa' : 'Milk records'} <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="mt-4 h-40 w-full sm:h-48">
              {maxMilk > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                    <defs><linearGradient id="farmMilkFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2f7d57" stopOpacity={0.32} /><stop offset="100%" stopColor="#2f7d57" stopOpacity={0.015} /></linearGradient></defs>
                    <CartesianGrid stroke="rgba(15,61,46,.10)" strokeDasharray="3 5" vertical={false} />
                    <XAxis dataKey="day" tick={{ fill: 'rgba(71,85,80,.65)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'rgba(71,85,80,.60)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #dce6de', borderRadius: 12, color: '#0f2a20', fontSize: 12 }} formatter={(value: number) => [number(value, 1) + ' L', language === 'sw' ? 'Maziwa' : 'Milk']} />
                    <Area type="monotone" dataKey="litres" stroke="#2f7d57" strokeWidth={2.5} fill="url(#farmMilkFill)" activeDot={{ r: 5, fill: '#a7f3d0', stroke: '#09271f', strokeWidth: 2 }} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-border/70 text-center">
                  <Milk className="h-6 w-6 text-primary/50" />
                  <p className="mt-2 text-xs text-muted-foreground">{t('dashboard.noMilkRecords')}</p>
                  <Link href="/app/milk" className="mt-2 text-xs font-semibold text-primary underline underline-offset-4">{t('dashboard.recordMilkCta')}</Link>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/45 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground">{language === 'sw' ? 'Hali ya mifugo' : 'Herd status'}</p>
                {data.sickCount === 0 ? <CheckCircle2 className="h-4 w-4 text-primary" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div><p className="font-display text-3xl font-bold tabular-nums">{number(healthShare, 1)}%</p><p className="mt-1 text-[11px] text-muted-foreground">{language === 'sw' ? 'Bila hali ya ugonjwa iliyoripotiwa' : 'Without a recorded sick status'}</p></div>
                <div className="h-14 w-14 rounded-full p-[5px]" style={{ background: `conic-gradient(#2f7d57 ${healthShare}%, rgba(15,61,46,.10) 0)` }}><div className="flex h-full w-full items-center justify-center rounded-full bg-card text-xs font-bold tabular-nums">{number(healthShare, 0)}%</div></div>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${healthShare}%` }} /></div>
              <p className="mt-2 text-[10px] text-muted-foreground">{number(data.sickCount)} {language === 'sw' ? 'wanahitaji uangalizi' : 'reported sick'}</p>
            </div>

            <div className="rounded-xl border border-emerald-100 bg-emerald-50/45 p-4">
              <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground">{language === 'sw' ? 'Wazalishaji wakuu leo' : 'Top producers today'}</p><TrendingUp className="h-4 w-4 text-emerald-700" /></div>
              {data.topProducers.length ? (
                <div className="mt-3 space-y-2.5">
                  {data.topProducers.slice(0, 3).map((cow, index) => (
                    <div key={cow.tag + cow.name} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-muted text-[10px] font-bold text-primary">{index + 1}</span><span className="truncate text-foreground">{cow.tag || cow.name}</span></div>
                      <span className="shrink-0 font-semibold tabular-nums text-foreground">{number(cow.today_milk, 1)} L</span>
                    </div>
                  ))}
                </div>
              ) : <p className="mt-3 text-xs text-muted-foreground">{language === 'sw' ? 'Hakuna rekodi za uzalishaji kwa mnyama bado.' : 'No individual milk records yet.'}</p>}
              <Link href="/app/herd" className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:text-primary">{language === 'sw' ? 'Fungua mifugo' : 'Open herd'} <ArrowUpRight className="h-3 w-3" /></Link>
            </div>
          </div>
        </div>

        {data.alerts.length > 0 && (
          <div className="mt-3 rounded-xl border border-amber-200/60 bg-amber-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.12em] text-amber-800"><AlertTriangle className="h-4 w-4" /> {t('dashboard.alertsAttention')}</p>
              <Link href="/app/alerts" className="text-[11px] font-semibold text-amber-800/80 hover:text-amber-50">{language === 'sw' ? 'Angalia zote' : 'View all alerts'} →</Link>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {data.alerts.slice(0, 4).map((alert, index) => (
                <div key={index} className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-200/50 bg-white/80 p-3">
                  <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full', alert.severity === 'critical' ? 'bg-rose-300' : alert.severity === 'warning' ? 'bg-amber-300' : 'bg-cyan-300')} />
                  <div className="min-w-0"><p className="text-xs font-semibold text-foreground">{alert.title}</p><p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">{alert.detail}</p></div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
