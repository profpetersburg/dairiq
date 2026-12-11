'use client';

import { useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, CloudSun,
  Droplets, HeartPulse, Leaf, Milk, Radio, Sparkles, Thermometer,
  TrendingUp, Wifi, Zap,
} from 'lucide-react';
import type { Language } from '@/lib/i18n/dictionary';

type MetricKey = 'milk' | 'herd' | 'feed' | 'revenue';

const metricData: Record<MetricKey, { label: string; value: string; change: string; points: string; note: string }> = {
  milk: { label: 'Milk collected today', value: '2,842 L', change: '+8.4%', points: '0,65 18,55 36,59 54,35 72,42 90,27 108,38 126,16 144,29 162,12 180,21 198,6', note: 'Compared with your previous 7-day average' },
  herd: { label: 'Herd health score', value: '98.7%', change: '+2.1%', points: '0,42 18,47 36,38 54,40 72,27 90,31 108,18 126,23 144,13 162,18 180,8 198,5', note: 'Based on recorded health checks and treatments' },
  feed: { label: 'Feed efficiency', value: '1.32 kg', change: '+5.6%', points: '0,58 18,52 36,49 54,42 72,47 90,31 108,34 126,24 144,28 162,17 180,12 198,7', note: 'Dry matter intake per litre of milk' },
  revenue: { label: 'Milk revenue', value: 'KES 84,600', change: '+6.8%', points: '0,60 18,54 36,58 54,39 72,43 90,34 108,27 126,32 144,17 162,22 180,10 198,5', note: 'Illustrative daily milk sales value' },
};

const labels = {
  en: {
    eyebrow: 'YOUR FARM, IN FOCUS',
    title: 'Run your farm with data.',
    subtitle: 'Every litre, every animal, every decision — connected in one intelligent view. DairiQ turns daily records into a clearer picture of what is happening on your farm.',
    demo: 'INTERACTIVE FARM DEMO',
    live: 'Telemetry preview',
    sample: 'Illustrative sample data',
    cows: 'Herd size', healthy: 'Healthy', watch: 'Needs attention',
    alerts: 'Farm alerts', alert1: 'Milk yield is below the 7-day trend', alert2: 'Cow #2187 is due for a health check',
    cow: 'ANIMAL SPOTLIGHT', cowName: 'Cow #2187', breed: 'Holstein Friesian', status: 'In milk',
    health: 'Health score', temp: 'Temperature', quality: 'MILK QUALITY', fat: 'Butterfat', protein: 'Protein', lactose: 'Lactose',
    weather: 'FARM CONDITIONS', humidity: 'Humidity', wind: 'Wind', feed: 'FEED EFFICIENCY',
    choose: 'Explore a farm signal', milk: 'Milk', herd: 'Herd health', feedTab: 'Feed', revenue: 'Revenue',
    insight: 'DAIRIQ INSIGHT', insightText: 'Your morning milk collection is trending above the weekly average. Keep an eye on the two animals flagged for routine checks.',
    footer: 'A clearer view of your farm. Better decisions every day.',
  },
  sw: {
    eyebrow: 'SHAMBA LAKO, KWA UFAHAMU',
    title: 'Endesha shamba lako kwa data.',
    subtitle: 'Kila lita, kila mnyama, kila uamuzi — pamoja katika mwonekano mmoja. DairiQ hubadilisha rekodi za kila siku kuwa taarifa zinazokusaidia kuendesha shamba.',
    demo: 'MFANO WA SHAMBA UNAOWEZA KUJARIBU',
    live: 'Muonekano wa takwimu', sample: 'Takwimu za mfano',
    cows: 'Idadi ya mifugo', healthy: 'Wenye afya', watch: 'Wanahitaji uangalizi',
    alerts: 'Tahadhari za shamba', alert1: 'Maziwa yako chini ya wastani wa siku 7', alert2: 'Ng’ombe #2187 anahitaji ukaguzi wa afya',
    cow: 'MNYAMA MAALUM', cowName: 'Ng’ombe #2187', breed: 'Holstein Friesian', status: 'Anakamuliwa',
    health: 'Alama ya afya', temp: 'Joto', quality: 'UBORA WA MAZIWA', fat: 'Mafuta', protein: 'Protini', lactose: 'Laktosi',
    weather: 'HALI YA SHAMBA', humidity: 'Unyevu', wind: 'Upepo', feed: 'UFANISI WA CHAKULA',
    choose: 'Chunguza takwimu za shamba', milk: 'Maziwa', herd: 'Afya ya mifugo', feedTab: 'Chakula', revenue: 'Mapato',
    insight: 'USHAURI WA DAIRIQ', insightText: 'Mkusanyiko wa maziwa wa asubuhi unaongezeka kuliko wastani wa wiki. Fuatilia wanyama wawili waliohitaji ukaguzi wa kawaida.',
    footer: 'Uelewa bora wa shamba lako. Maamuzi bora kila siku.',
  },
};

export function FarmTelemetry({ lang }: { lang: Language }) {
  const t = labels[lang === 'sw' ? 'sw' : 'en'];
  const [active, setActive] = useState<MetricKey>('milk');
  const current = metricData[active];

  const tabs: { key: MetricKey; label: string }[] = [
    { key: 'milk', label: t.milk },
    { key: 'herd', label: t.herd },
    { key: 'feed', label: t.feedTab },
    { key: 'revenue', label: t.revenue },
  ];

  return (
    <section className="relative overflow-hidden border-y border-brand-900/10 bg-[#071f1a] py-16 text-white sm:py-20 lg:py-24">
      <div className="pointer-events-none absolute inset-0 opacity-40" aria-hidden="true">
        <div className="absolute -left-32 top-0 h-96 w-96 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="absolute -right-24 bottom-0 h-96 w-96 rounded-full bg-cyan-500/15 blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.035)_1px,transparent_1px)] bg-[size:42px_42px]" />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-emerald-300/10 px-3.5 py-1.5 text-xs font-semibold tracking-[0.16em] text-emerald-200">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> {t.eyebrow}
          </span>
          <h2 className="mt-5 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-5xl">
            {t.title}
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-emerald-50/70 sm:text-lg">
            {t.subtitle}
          </p>
        </div>

        <div className="mt-10 overflow-hidden rounded-[1.75rem] border border-white/15 bg-[#0b2c26]/90 shadow-[0_28px_90px_rgba(0,0,0,.35)] backdrop-blur-xl">
          <div className="flex flex-col gap-3 border-b border-white/10 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-300/15 text-emerald-200"><Activity className="h-5 w-5" /></div>
              <div>
                <p className="text-sm font-semibold tracking-wide">{t.demo}</p>
                <p className="mt-0.5 text-xs text-emerald-100/50">{t.live}</p>
              </div>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-300/25 bg-amber-300/10 px-3 py-1.5 text-[11px] font-medium text-amber-100">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" /> {t.sample}
            </span>
          </div>

          <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[1.45fr_1fr]">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: t.cows, value: '256', icon: Activity },
                  { label: t.healthy, value: '253', icon: HeartPulse },
                  { label: t.watch, value: '03', icon: AlertTriangle },
                  { label: 'Milk today', value: '2,842 L', icon: Milk },
                ].map((item, i) => (
                  <div key={item.label} className="rounded-2xl border border-white/10 bg-white/[0.045] p-3 sm:p-4">
                    <div className="flex items-center justify-between gap-2 text-emerald-100/55"><span className="text-[10px] font-medium uppercase tracking-wide">{item.label}</span><item.icon className="h-4 w-4 shrink-0" /></div>
                    <p className={`mt-3 font-display text-2xl font-bold tabular-nums sm:text-3xl ${i === 2 ? 'text-amber-300' : 'text-white'}`}>{item.value}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-100/55">{t.choose}</p>
                    <p className="mt-2 text-sm text-emerald-50/60">{current.label}</p>
                    <div className="mt-1 flex flex-wrap items-end gap-3">
                      <span className="font-display text-3xl font-bold tabular-nums sm:text-4xl">{current.value}</span>
                      <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-emerald-300/10 px-2 py-1 text-xs font-semibold text-emerald-200"><ArrowUpRight className="h-3.5 w-3.5" />{current.change}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t.choose}>
                    {tabs.map(tab => (
                      <button key={tab.key} type="button" role="tab" aria-selected={active === tab.key} onClick={() => setActive(tab.key)} className={`rounded-full px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${active === tab.key ? 'bg-emerald-300 text-[#08251e]' : 'bg-white/[0.07] text-emerald-50/65 hover:bg-white/10'}`}>
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-5 h-36 w-full overflow-hidden sm:h-44">
                  <svg viewBox="0 0 200 76" preserveAspectRatio="none" className="h-full w-full" role="img" aria-label={`${current.label} trend chart`}>
                    <defs><linearGradient id="telemetry-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#6ee7b7" stopOpacity=".28" /><stop offset="100%" stopColor="#6ee7b7" stopOpacity="0" /></linearGradient></defs>
                    {[18, 38, 58].map(y => <line key={y} x1="0" x2="200" y1={y} y2={y} stroke="white" strokeOpacity=".09" strokeDasharray="3 4" />)}
                    <polygon points={`0,76 ${current.points} 198,76`} fill="url(#telemetry-fill)" />
                    <polyline points={current.points} fill="none" stroke="#6ee7b7" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  </svg>
                </div>
                <p className="mt-2 text-xs text-emerald-100/45">{current.note}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
                  <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-100/55">{t.feed}</p><Leaf className="h-4 w-4 text-emerald-200" /></div>
                  <p className="mt-3 text-2xl font-bold">1.32 <span className="text-sm font-medium text-emerald-100/60">kg DM/L</span></p>
                  <div className="mt-3 flex h-2 items-end gap-1">{[38,55,48,68,60,82,95].map((h,i)=><span key={i} className="flex-1 rounded-t-sm bg-emerald-300/80" style={{height:`${h}%`}} />)}</div>
                  <p className="mt-2 text-[11px] text-emerald-100/45">Feed-to-milk performance</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
                  <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-100/55">{t.quality}</p><Droplets className="h-4 w-4 text-cyan-200" /></div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {[['3.6%',t.fat],['3.2%',t.protein],['4.8%',t.lactose]].map(([v,l])=><div key={l}><p className="text-xl font-bold tabular-nums">{v}</p><p className="mt-1 text-[10px] text-emerald-100/45">{l}</p></div>)}
                  </div>
                  <p className="mt-3 text-[11px] text-emerald-100/45">Sample milk composition</p>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 sm:p-5">
                <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-100/55">{t.cow}</p><span className="rounded-full bg-emerald-300/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-200">{t.status}</span></div>
                <div className="mt-4 flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-2xl">🐄</div>
                  <div><p className="font-semibold">{t.cowName}</p><p className="text-xs text-emerald-100/50">{t.breed}</p></div>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-black/15 p-3"><p className="text-[10px] uppercase tracking-wide text-emerald-100/45">{t.health}</p><p className="mt-1 text-2xl font-bold text-emerald-200">98.7%</p><div className="mt-2 h-1.5 rounded-full bg-white/10"><div className="h-full w-[98.7%] rounded-full bg-emerald-300" /></div></div>
                  <div className="rounded-xl bg-black/15 p-3"><p className="text-[10px] uppercase tracking-wide text-emerald-100/45">{t.temp}</p><p className="mt-1 text-2xl font-bold">38.5°</p><Thermometer className="mt-1 h-4 w-4 text-emerald-200" /></div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 sm:p-5">
                <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-100/55">{t.alerts}</p><span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-300/10 text-amber-200"><AlertTriangle className="h-4 w-4" /></span></div>
                <div className="mt-4 space-y-3">
                  <div className="flex gap-3"><span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-amber-300" /><p className="text-sm leading-relaxed text-emerald-50/80">{t.alert1}</p></div>
                  <div className="flex gap-3"><span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-cyan-300" /><p className="text-sm leading-relaxed text-emerald-50/80">{t.alert2}</p></div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 sm:p-5">
                <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-100/55">{t.weather}</p><CloudSun className="h-5 w-5 text-amber-200" /></div>
                <div className="mt-3 flex items-end justify-between"><p className="font-display text-3xl font-bold">24°C</p><p className="text-xs text-emerald-100/55">{t.humidity} 45%</p></div>
                <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-xs text-emerald-100/55"><span className="flex items-center gap-1.5"><Wifi className="h-3.5 w-3.5" />{t.wind}</span><span>12 km/h</span></div>
              </div>

              <div className="rounded-2xl border border-emerald-300/20 bg-gradient-to-br from-emerald-300/15 to-cyan-300/5 p-4 sm:p-5">
                <div className="flex items-center gap-2 text-emerald-200"><Zap className="h-4 w-4" /><p className="text-xs font-bold uppercase tracking-[0.14em]">{t.insight}</p></div>
                <p className="mt-3 text-sm leading-relaxed text-emerald-50/80">{t.insightText}</p>
                <div className="mt-3 flex items-center gap-1 text-xs font-semibold text-emerald-200"><TrendingUp className="h-3.5 w-3.5" /> DairiQ AI</div>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-7 text-center text-sm text-emerald-50/55">{t.footer}</p>
      </div>
    </section>
  );
}
