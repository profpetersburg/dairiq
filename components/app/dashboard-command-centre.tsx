'use client';

import Link from 'next/link';
import {
  Activity, AlertTriangle, ArrowUpRight, Beef, CheckCircle2,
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
    { label: t('dashboard.totalHerd'), value: number(data.animalCount), detail: t('dashboard.lactatingCount', { count: data.lactatingCount }), icon: Beef, tone: 'text-emerald-200' },
    { label: t('dashboard.todaysMilk'), value: number(data.todayMilkTotal, 1) + ' L', detail: t('dashboard.fromTodayRecords'), icon: Droplets, tone: 'text-cyan-200' },
    { label: t('dashboard.sick'), value: number(data.sickCount), detail: t('dashboard.needAttention'), icon: HeartPulse, tone: data.sickCount > 0 ? 'text-amber-200' : 'text-emerald-200' },
    ...(canAccessFinance ? [{ label: t('dashboard.estProfitMtd'), value: currency + ' ' + number(data.estimatedProfit), detail: t('dashboard.monthToDate'), icon: Wallet, tone: 'text-amber-200' }] : []),
  ];

  return (
    <section aria-label="Farm command centre" className="relative isolate overflow-hidden rounded-[1.75rem] border border-emerald-900/15 bg-[#09271f] text-white shadow-[0_24px_70px_rgba(7,31,25,.16)]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -right-24 -top-32 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="absolute -bottom-36 left-1/3 h-80 w-80 rounded-full bg-cyan-400/[0.08] blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.025)_1px,transparent_1px)] bg-[size:34px_34px]" />
      </div>

      <div className="relative p-4 sm:p-6 lg:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/[0.08] px-3 py-1 text-[10px] font-bold uppercase tracking-[.16em] text-emerald-100/80">
              <Activity className="h-3.5 w-3.5" /> {language === 'sw' ? 'Kituo cha uendeshaji wa shamba' : 'Farm command centre'}
            </div>
            <h2 className="mt-3 font-display text-xl font-bold tracking-tight sm:text-2xl">{farmName}</h2>
            <p className="mt-1 text-xs font-semibold text-emerald-200/75">{language === 'sw' ? 'Muonekano wa shamba lako' : 'Your farm, at a glance'}</p>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-emerald-50/55 sm:text-sm">
              {language === 'sw' ? 'Takwimu zako halisi za uzalishaji, mifugo na biashara.' : 'Your recorded production, herd and business activity in one live view.'}
            </p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <WeatherWidget location={farmLocation} country={farmCountry} language={language} />
            <div className="flex w-fit items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-xs text-emerald-50/70">
            <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-50 motion-reduce:animate-none" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-300" /></span>
            {language === 'sw' ? 'Takwimu zilizorekodiwa' : 'Recorded farm data'}
            </div>
          </div>
        </div>

        <div className={cn('mt-6 grid grid-cols-2 gap-2.5', canAccessFinance ? 'xl:grid-cols-4' : 'sm:grid-cols-3')}>
          {metrics.map((metric) => (
            <div key={metric.label} className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.055] p-3 backdrop-blur-sm sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] font-bold uppercase tracking-[.12em] text-emerald-50/55 sm:text-[10px]">{metric.label}</span>
                <metric.icon className={cn('h-4 w-4 shrink-0', metric.tone)} />
              </div>
              <p data-numeric className="mt-3 truncate font-display text-xl font-bold tabular-nums sm:text-2xl">{metric.value}</p>
              <p className="mt-1 truncate text-[10px] text-emerald-50/45 sm:text-xs">{metric.detail}</p>
            </div>
          ))}
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[1.55fr_1fr]">
          <div className="min-w-0 rounded-2xl border border-white/10 bg-[#0d342a]/75 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.14em] text-emerald-100/55">{t('dashboard.milkProduction')}</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums sm:text-3xl">{number(data.weekMilkTotal, 1)} <span className="text-sm font-semibold text-emerald-100/55">L</span></p>
                <p className="mt-1 text-[11px] text-emerald-50/45">{t('dashboard.last7Days')}</p>
              </div>
              <Link href="/app/milk" className="inline-flex min-h-9 items-center gap-1 rounded-full border border-emerald-200/20 px-3 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-200/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-200">
                {language === 'sw' ? 'Rekodi maziwa' : 'Milk records'} <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="mt-4 h-40 w-full sm:h-48">
              {maxMilk > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                    <defs><linearGradient id="farmMilkFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6ee7b7" stopOpacity={0.32} /><stop offset="100%" stopColor="#6ee7b7" stopOpacity={0.015} /></linearGradient></defs>
                    <CartesianGrid stroke="rgba(255,255,255,.09)" strokeDasharray="3 5" vertical={false} />
                    <XAxis dataKey="day" tick={{ fill: 'rgba(236,253,245,.48)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: 'rgba(236,253,245,.42)', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ background: '#09271f', border: '1px solid rgba(167,243,208,.2)', borderRadius: 12, color: '#ecfdf5', fontSize: 12 }} formatter={(value: number) => [number(value, 1) + ' L', language === 'sw' ? 'Maziwa' : 'Milk']} />
                    <Area type="monotone" dataKey="litres" stroke="#6ee7b7" strokeWidth={2.5} fill="url(#farmMilkFill)" activeDot={{ r: 5, fill: '#a7f3d0', stroke: '#09271f', strokeWidth: 2 }} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-white/10 text-center">
                  <Milk className="h-6 w-6 text-emerald-200/50" />
                  <p className="mt-2 text-xs text-emerald-50/55">{t('dashboard.noMilkRecords')}</p>
                  <Link href="/app/milk" className="mt-2 text-xs font-semibold text-emerald-200 underline underline-offset-4">{t('dashboard.recordMilkCta')}</Link>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase tracking-[.13em] text-emerald-100/55">{language === 'sw' ? 'Hali ya mifugo' : 'Herd status'}</p>
                {data.sickCount === 0 ? <CheckCircle2 className="h-4 w-4 text-emerald-200" /> : <AlertTriangle className="h-4 w-4 text-amber-200" />}
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <div><p className="font-display text-3xl font-bold tabular-nums">{number(healthShare, 1)}%</p><p className="mt-1 text-[11px] text-emerald-50/45">{language === 'sw' ? 'Bila hali ya ugonjwa iliyoripotiwa' : 'Without a recorded sick status'}</p></div>
                <div className="h-14 w-14 rounded-full p-[5px]" style={{ background: `conic-gradient(#6ee7b7 ${healthShare}%, rgba(255,255,255,.1) 0)` }}><div className="flex h-full w-full items-center justify-center rounded-full bg-[#0d342a] text-xs font-bold tabular-nums">{number(healthShare, 0)}%</div></div>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-300" style={{ width: `${healthShare}%` }} /></div>
              <p className="mt-2 text-[10px] text-emerald-50/45">{number(data.sickCount)} {language === 'sw' ? 'wanahitaji uangalizi' : 'reported sick'}</p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
              <div className="flex items-center justify-between gap-2"><p className="text-[10px] font-bold uppercase tracking-[.13em] text-emerald-100/55">{language === 'sw' ? 'Wazalishaji wakuu leo' : 'Top producers today'}</p><TrendingUp className="h-4 w-4 text-cyan-200" /></div>
              {data.topProducers.length ? (
                <div className="mt-3 space-y-2.5">
                  {data.topProducers.slice(0, 3).map((cow, index) => (
                    <div key={cow.tag + cow.name} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[10px] font-bold text-emerald-100">{index + 1}</span><span className="truncate text-emerald-50/75">{cow.tag || cow.name}</span></div>
                      <span className="shrink-0 font-semibold tabular-nums text-white">{number(cow.today_milk, 1)} L</span>
                    </div>
                  ))}
                </div>
              ) : <p className="mt-3 text-xs text-emerald-50/50">{language === 'sw' ? 'Hakuna rekodi za uzalishaji kwa mnyama bado.' : 'No individual milk records yet.'}</p>}
              <Link href="/app/herd" className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-200 hover:text-emerald-100">{language === 'sw' ? 'Fungua mifugo' : 'Open herd'} <ArrowUpRight className="h-3 w-3" /></Link>
            </div>
          </div>
        </div>

        {data.alerts.length > 0 && (
          <div className="mt-3 rounded-2xl border border-amber-200/15 bg-amber-300/[0.07] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.12em] text-amber-100"><AlertTriangle className="h-4 w-4" /> {t('dashboard.alertsAttention')}</p>
              <Link href="/app/alerts" className="text-[11px] font-semibold text-amber-100/80 hover:text-amber-50">{language === 'sw' ? 'Angalia zote' : 'View all alerts'} →</Link>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {data.alerts.slice(0, 4).map((alert, index) => (
                <div key={index} className="flex min-w-0 items-start gap-2.5 rounded-xl border border-white/[0.07] bg-black/10 p-3">
                  <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full', alert.severity === 'critical' ? 'bg-rose-300' : alert.severity === 'warning' ? 'bg-amber-300' : 'bg-cyan-300')} />
                  <div className="min-w-0"><p className="text-xs font-semibold text-white/90">{alert.title}</p><p className="mt-0.5 text-[11px] leading-relaxed text-emerald-50/55">{alert.detail}</p></div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
