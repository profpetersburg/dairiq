'use client';

import { useState } from 'react';
import {
  LayoutDashboard, Beef, Milk, Heart, Stethoscope, Calculator, Bot,
  TrendingUp, TrendingDown, AlertCircle, Clock, Calendar, Package, CheckCircle,
  ArrowRight, WifiOff, Send, Sparkles, Activity, Droplets, DollarSign, Users
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { landingT } from '@/lib/i18n/landing/dictionary';
import type { Language } from '@/lib/i18n/dictionary';
import {
  animals, milkProductionData, monthlyProductionData, lactationCurve,
  breedingEvents, healthEvents, financialData, expenseBreakdown, revenueData,
  alerts, aiInsights, dailyBriefing, topProducers, herdComposition,
  inventoryItems, aiConversations, pricingPlans,
} from '@/lib/demo-data';

type TFn = (key: string, params?: Record<string, string | string[] | number>) => string;

const tabs = [
  { id: 'dashboard', labelKey: 'demo.tab.dashboard', icon: LayoutDashboard },
  { id: 'herd', labelKey: 'demo.tab.herd', icon: Beef },
  { id: 'milk', labelKey: 'demo.tab.milk', icon: Droplets },
  { id: 'breeding', labelKey: 'demo.tab.breeding', icon: Heart },
  { id: 'health', labelKey: 'demo.tab.health', icon: Stethoscope },
  { id: 'finance', labelKey: 'demo.tab.finance', icon: Calculator },
  { id: 'ai', labelKey: 'demo.tab.ai', icon: Bot },
] as const;

type TabId = (typeof tabs)[number]['id'];

const alertKeys = [
  { title: 'demo.alert.treatment.title', detail: 'demo.alert.treatment.detail' },
  { title: 'demo.alert.pregnancy.title', detail: 'demo.alert.pregnancy.detail' },
  { title: 'demo.alert.calving.title', detail: 'demo.alert.calving.detail' },
  { title: 'demo.alert.feed.title', detail: 'demo.alert.feed.detail' },
  { title: 'demo.alert.breeding.title', detail: 'demo.alert.breeding.detail' },
];

const compositionKeyMap: Record<string, string> = {
  Lactating: 'demo.composition.lactating',
  Dry: 'demo.composition.dry',
  Heifers: 'demo.composition.heifers',
  Calves: 'demo.composition.calves',
};

const statusKeyMap: Record<string, string> = {
  Lactating: 'demo.status.lactating',
  Dry: 'demo.status.dry',
  Heifer: 'demo.status.heifer',
  Calf: 'demo.status.calf',
  Pregnant: 'demo.status.pregnant',
  Sick: 'demo.status.sick',
  Sold: 'demo.status.sold',
};

const groupKeyMap: Record<string, string> = {
  'Milking Herd': 'demo.group.milking',
  'Dry Cows': 'demo.group.dry',
  Heifers: 'demo.group.heifers',
  Calves: 'demo.group.calves',
};

const lastHealthEventKeyMap: Record<string, string> = {
  'Vaccination — 12 Aug': 'demo.lastHealthEvent.vaccinationAug12',
  'Pregnancy check — 5 Sep': 'demo.lastHealthEvent.pregnancyCheckSep5',
  'Deworming — 1 Sep': 'demo.lastHealthEvent.dewormingSep1',
  'Mastitis treatment — 20 Sep': 'demo.lastHealthEvent.mastitisSep20',
  'Dry-off — 18 Sep': 'demo.lastHealthEvent.dryOffSep18',
  'Mastitis treatment — 26 Sep': 'demo.lastHealthEvent.mastitisSep26',
  'Routine check — 10 Sep': 'demo.lastHealthEvent.routineCheckSep10',
  'Pregnancy check — 15 Sep': 'demo.lastHealthEvent.pregnancyCheckSep15',
  'Vaccination — 8 Sep': 'demo.lastHealthEvent.vaccinationSep8',
  'Growth check — 22 Sep': 'demo.lastHealthEvent.growthCheckSep22',
  'Colostrum — 20 Jun': 'demo.lastHealthEvent.colostrumJun20',
  'Routine check — 18 Sep': 'demo.lastHealthEvent.routineCheckSep18',
};

const eventTypeKeyMap: Record<string, string> = {
  Heat: 'demo.event.heat',
  AI: 'demo.event.ai',
  'Pregnancy Check': 'demo.event.pregnancyCheck',
  'Dry-off': 'demo.event.dryOff',
  Calving: 'demo.event.calving',
};

const healthEventKeyMap: Record<string, string> = {
  'Mastitis Treatment': 'demo.healthEvent.mastitis',
  'Vaccination — FMD': 'demo.healthEvent.vaccinationFmd',
  'Routine Health Check': 'demo.healthEvent.routineCheck',
  Deworming: 'demo.healthEvent.deworming',
  'Vaccination — Brucellosis': 'demo.healthEvent.vaccinationBrucellosis',
};

const healthStatusKeyMap: Record<string, string> = {
  Active: 'demo.health.statusActive',
  Cleared: 'demo.health.statusCleared',
  Complete: 'demo.health.statusComplete',
};

const expenseKeyMap: Record<string, string> = {
  Feed: 'demo.expense.feed',
  Labour: 'demo.expense.labour',
  Veterinary: 'demo.expense.veterinary',
  Utilities: 'demo.expense.utilities',
  Transport: 'demo.expense.transport',
  Other: 'demo.expense.other',
};

const chatKeys = [
  'demo.chat.q1',
  'demo.chat.a1',
  'demo.chat.q2',
  'demo.chat.a2',
  'demo.chat.q3',
  'demo.chat.a3',
];

export function Demo({ lang }: { lang: Language }) {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const t: TFn = (key, params) => landingT(lang, key, params as any);

  return (
    <section id="demo" className="relative border-y border-border py-20 lg:py-28">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background via-muted/20 to-background" aria-hidden="true" />
      <div className="relative mx-auto max-w-shell px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-12 max-w-2xl text-center">
          <Badge variant="secondary" className="mb-4 gap-2">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {t('demo.badge')}
          </Badge>
          <h2 className="font-display text-3xl font-bold leading-tight tracking-tight text-balance sm:text-4xl">
            {t('demo.title')}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-muted-foreground text-pretty">
            {t('demo.subtitle')}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-panel border border-border bg-card shadow-float">
          <div className="flex items-center justify-between border-b border-border bg-muted/50 px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="flex gap-1.5" aria-hidden="true">
                <div className="h-3 w-3 rounded-full bg-danger-400/60" />
                <div className="h-3 w-3 rounded-full bg-gold-400/70" />
                <div className="h-3 w-3 rounded-full bg-leaf-400/60" />
              </div>
              <span className="ml-3 hidden font-mono text-xs text-muted-foreground sm:inline">
                {t('demo.windowTitle')}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <WifiOff className="h-3.5 w-3.5 text-leaf-600" aria-hidden="true" />
              <span className="hidden sm:inline">{t('demo.offlineReady')}</span>
            </div>
          </div>

          <div className="flex min-h-[600px] flex-col lg:flex-row">
            <nav className="flex gap-1 overflow-x-auto border-b border-border p-2 lg:w-56 lg:shrink-0 lg:flex-col lg:overflow-x-visible lg:border-b-0 lg:border-r">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={activeTab === tab.id}
                  className={cn(
                    'flex min-h-touch items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-[background-color,color,box-shadow] duration-200 ease-smooth lg:whitespace-normal',
                    activeTab === tab.id
                      ? 'bg-primary text-primary-foreground shadow-hairline'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <tab.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t(tab.labelKey)}</span>
                </button>
              ))}
            </nav>

            <div className="flex-1 p-4 sm:p-6 bg-background overflow-auto max-h-[700px]">
              {activeTab === 'dashboard' && <DashboardView t={t} />}
              {activeTab === 'herd' && <HerdView t={t} />}
              {activeTab === 'milk' && <MilkView t={t} />}
              {activeTab === 'breeding' && <BreedingView t={t} />}
              {activeTab === 'health' && <HealthView t={t} />}
              {activeTab === 'finance' && <FinanceView t={t} />}
              {activeTab === 'ai' && <AIView t={t} />}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function StatCard({ label, value, sub, trend, icon: Icon, accent }: { label: string; value: string; sub?: string; trend?: string; icon: React.ElementType; accent?: 'primary' | 'accent' | 'warning' | 'destructive' | 'success' }) {
  const accentClasses = {
    primary: 'bg-brand-50 text-brand-700',
    accent: 'bg-gold-50 text-gold-700',
    warning: 'bg-gold-50 text-gold-700',
    destructive: 'bg-danger-50 text-danger-700',
    success: 'bg-leaf-50 text-leaf-700',
  };
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 font-display text-2xl font-bold" data-numeric>{value}</p>
          {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
        <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', accentClasses[accent || 'primary'])}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>
      {trend && (
        <div className="mt-2 flex items-center gap-1 text-xs">
          <TrendingUp className="h-3 w-3 text-leaf-700" aria-hidden="true" />
          <span className="font-medium text-leaf-700" data-numeric>{trend}</span>
        </div>
      )}
    </Card>
  );
}

function DashboardView({ t }: { t: TFn }) {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="rounded-tile bg-gradient-to-r from-brand-700 to-brand-600 p-5 text-primary-foreground">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-primary-foreground/80">{t('demo.greeting')}, {dailyBriefing.farmName}</p>
            <p className="mt-1 font-display text-2xl font-bold" data-numeric>{t('demo.yesterdayMilk', { litres: dailyBriefing.yesterdayMilk.toLocaleString() })}</p>
            <p className="mt-1 text-sm text-primary-foreground/80">{t('demo.forecast', { litres: dailyBriefing.forecast })}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-primary-foreground/80">{t('demo.revenue')}</p>
            <p className="font-display text-xl font-bold" data-numeric>{dailyBriefing.revenue}</p>
            <p className="mt-1 text-xs text-primary-foreground/80">{t('demo.marginPerLitre', { value: dailyBriefing.marginPerLitre })}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t('demo.kpi.totalHerd')} value="126" sub={t('demo.kpi.lactatingSub', { count: 78 })} icon={Beef} accent="primary" trend={t('demo.kpi.trendThisMonth')} />
        <StatCard label={t('demo.kpi.todaysMilk')} value="2,012L" sub={t('demo.kpi.vsAvg', { value: '1,890' })} icon={Droplets} accent="accent" trend="+6.4%" />
        <StatCard label={t('demo.kpi.milkIncome')} value="KSh 100k" sub={t('demo.sub.today')} icon={DollarSign} accent="success" trend="+12%" />
        <StatCard label={t('demo.kpi.estProfit')} value="KSh 1.13M" sub={t('demo.sub.mtd')} icon={TrendingUp} accent="primary" trend="+8%" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.chart.productionTrend')}</p>
          <div className="flex items-end gap-2 h-32">
            {milkProductionData.map((d) => {
              const max = Math.max(...milkProductionData.map((x) => x.litres));
              const h = (d.litres / max) * 100;
              return (
                <div key={d.day} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full rounded-t-md bg-gradient-to-t from-primary to-primary/50 transition-all hover:from-primary hover:to-primary/70" style={{ height: `${h}%` }} />
                  <span className="text-[10px] text-muted-foreground">{d.day}</span>
                </div>
              );
            })}
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.chart.herdComposition')}</p>
          <div className="space-y-2.5">
            {herdComposition.map((item) => (
              <div key={item.label}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium">{t(compositionKeyMap[item.label] ?? item.label)}</span>
                  <span className="text-muted-foreground">{item.value}</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${(item.value / 126) * 100}%`, backgroundColor: item.color }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.chart.alerts')}</p>
        <div className="space-y-2">
          {alerts.map((alert, i) => {
            const Icon = alert.icon === 'AlertCircle' ? AlertCircle : alert.icon === 'Clock' ? Clock : alert.icon === 'Calendar' ? Calendar : alert.icon === 'Package' ? Package : CheckCircle;
            const colorClass = alert.color === 'destructive' ? 'text-destructive bg-destructive/5' : alert.color === 'warning' ? 'text-warning bg-warning/5' : alert.color === 'accent' ? 'text-accent-foreground bg-accent/5' : 'text-success bg-success/5';
            return (
              <div key={i} className={cn('flex items-start gap-3 rounded-lg p-3', colorClass)}>
                <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{t(alertKeys[i].title)}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{t(alertKeys[i].detail)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="p-4 border-accent/30 bg-accent/5">
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/20">
            <Sparkles className="h-4 w-4 text-accent-foreground" />
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold">{t('demo.aiInsight')}</p>
            <p className="text-sm text-muted-foreground mt-1">{t('demo.insight')}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function HerdView({ t }: { t: TFn }) {
  const [selected, setSelected] = useState<string | null>(null);
  const animal = animals.find((a) => a.id === selected);

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label={t('demo.kpi.totalAnimals')} value="126" icon={Beef} accent="primary" />
        <StatCard label={t('demo.kpi.lactating')} value="78" icon={Droplets} accent="success" />
        <StatCard label={t('demo.kpi.pregnant')} value="18" icon={Heart} accent="accent" />
        <StatCard label={t('demo.kpi.sick')} value="3" icon={AlertCircle} accent="destructive" />
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('demo.table.tag')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('demo.table.name')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">{t('demo.table.breed')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('demo.table.status')}</th>
                <th className="text-right px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">{t('demo.table.milkPerLitre')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">{t('demo.table.group')}</th>
              </tr>
            </thead>
            <tbody>
              {animals.map((a) => (
                <tr
                  key={a.id}
                  onClick={() => setSelected(a.id)}
                  className="border-b border-border/50 cursor-pointer hover:bg-muted/50 transition-colors"
                >
                  <td className="px-4 py-2.5 font-mono font-medium">{a.tag}</td>
                  <td className="px-4 py-2.5">{a.name}</td>
                  <td className="px-4 py-2.5 text-muted-foreground hidden sm:table-cell">{a.breed}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={a.status} t={t} />
                  </td>
                  <td className="px-4 py-2.5 text-right hidden sm:table-cell">{a.todayMilk > 0 ? `${a.todayMilk}L` : '—'}</td>
                  <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{t(groupKeyMap[a.group] ?? a.group)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {animal && (
        <Card className="p-5 animate-slide-in-right border-primary/20">
          <div className="flex items-start justify-between mb-4">
            <div>
              <div className="flex items-center gap-3">
                <h3 className="font-display text-xl font-bold">{animal.name}</h3>
                <span className="font-mono text-sm text-muted-foreground">#{animal.tag}</span>
              </div>
              <p className="text-sm text-muted-foreground mt-0.5">{animal.breed} · {animal.age} · {animal.weight}kg</p>
            </div>
            <StatusBadge status={animal.status} t={t} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">{t('demo.detail.lactation')}</p>
              <p className="font-semibold mt-0.5">#{animal.lactation}</p>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">{t('demo.detail.daysInMilk')}</p>
              <p className="font-semibold mt-0.5">{animal.daysInMilk || '—'}</p>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">{t('demo.detail.todaysMilk')}</p>
              <p className="font-semibold mt-0.5">{animal.todayMilk > 0 ? `${animal.todayMilk}L` : '—'}</p>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">{t('demo.detail.avgMilk')}</p>
              <p className="font-semibold mt-0.5">{animal.avgMilk > 0 ? `${animal.avgMilk}L` : '—'}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground mb-1">{t('demo.detail.dam')}</p>
              <p className="font-mono font-medium">{animal.dam}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">{t('demo.detail.sire')}</p>
              <p className="font-mono font-medium">{animal.sire}</p>
            </div>
          </div>
          {animal.expectedCalving && (
            <div className="mt-3 rounded-lg bg-accent/10 p-3">
              <p className="text-xs text-muted-foreground">{t('demo.detail.expectedCalving')}</p>
              <p className="font-semibold mt-0.5">{animal.expectedCalving}</p>
            </div>
          )}
          <div className="mt-3 rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground mb-1">{t('demo.detail.lastHealthEvent')}</p>
            <p className="text-sm font-medium">{t(lastHealthEventKeyMap[animal.lastHealthEvent] ?? animal.lastHealthEvent)}</p>
          </div>
        </Card>
      )}
    </div>
  );
}

function StatusBadge({ status, t }: { status: string; t: TFn }) {
  const styles: Record<string, string> = {
    Lactating: 'bg-success/10 text-success border-success/20',
    Dry: 'bg-muted text-muted-foreground border-border',
    Heifer: 'bg-chart-3/10 text-chart-3 border-chart-3/20',
    Calf: 'bg-chart-4/10 text-chart-4 border-chart-4/20',
    Pregnant: 'bg-accent/10 text-accent-foreground border-accent/20',
    Sick: 'bg-destructive/10 text-destructive border-destructive/20',
    Sold: 'bg-muted text-muted-foreground border-border',
  };
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium', styles[status] || styles.Dry)}>
      {t(statusKeyMap[status] ?? status)}
    </span>
  );
}

function MilkView({ t }: { t: TFn }) {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t('demo.milk.today')} value="2,012L" sub={t('demo.milk.sessions')} icon={Droplets} accent="primary" trend="+6.4%" />
        <StatCard label={t('demo.milk.sevenDayAvg')} value="1,890L" sub={t('demo.milk.perDay')} icon={Activity} accent="accent" />
        <StatCard label={t('demo.milk.litresPerCow')} value="25.8L" sub={t('demo.milk.lactatingHerd')} icon={Beef} accent="success" />
        <StatCard label={t('demo.milk.thirtyDayTotal')} value="59,600L" sub={t('demo.milk.thisMonth')} icon={TrendingUp} accent="primary" trend="+2.4%" />
      </div>

      <Card className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-4">{t('demo.milk.chartTitle')}</p>
        <div className="flex items-end gap-3 h-40">
          {milkProductionData.map((d) => {
            const max = Math.max(...milkProductionData.map((x) => Math.max(x.litres, x.avg)));
            return (
              <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5">
                <div className="w-full flex flex-col justify-end h-full gap-0.5">
                  <div className="w-full rounded-t-md bg-primary transition-all" style={{ height: `${(d.litres / max) * 100}%` }} title={`${d.litres}L`} />
                  <div className="w-full rounded-t-sm bg-muted-foreground/30" style={{ height: `${(d.avg / max) * 100}%` }} title={t('demo.milk.avgTooltip', { value: d.avg })} />
                </div>
                <span className="text-[10px] text-muted-foreground">{d.day}</span>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-primary" /> {t('demo.milk.dailyProduction')}</span>
          <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-muted-foreground/30" /> {t('demo.milk.sevenDayAverage')}</span>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.milk.topBottom')}</p>
          <div className="space-y-2">
            {topProducers.map((cow) => (
              <div key={cow.tag} className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-medium">{cow.tag}</span>
                  <span className="text-muted-foreground">{cow.name}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold">{cow.litres}L</span>
                  <span className={cn('flex items-center gap-0.5 text-xs font-medium', cow.trend > 0 ? 'text-success' : 'text-destructive')}>
                    {cow.trend > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                    {Math.abs(cow.trend)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.milk.lactationCurve')}</p>
          <svg viewBox="0 0 300 120" className="w-full h-32">
            <polyline
              points={lactationCurve.map((d, i) => `${(i / (lactationCurve.length - 1)) * 300},${120 - (d.litres / 36) * 110}`).join(' ')}
              fill="none"
              stroke="hsl(152 56% 30%)"
              strokeWidth="2"
            />
            <polyline
              points={lactationCurve.map((d, i) => `${(i / (lactationCurve.length - 1)) * 300},${120 - (d.litres / 36) * 110}`).join(' ')}
              fill="url(#lactGrad)"
              strokeWidth="0"
            />
            <defs>
              <linearGradient id="lactGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(152 56% 30%)" stopOpacity="0.2" />
                <stop offset="100%" stopColor="hsl(152 56% 30%)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {lactationCurve.map((d, i) => (
              <circle key={i} cx={(i / (lactationCurve.length - 1)) * 300} cy={120 - (d.litres / 36) * 110} r="2" fill="hsl(152 56% 30%)" />
            ))}
          </svg>
          <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
            <span>{t('demo.milk.week1')}</span>
            <span>{t('demo.milk.peakW4')}</span>
            <span>{t('demo.milk.week42')}</span>
          </div>
        </Card>
      </div>

      <Card className="p-4 border-warning/20 bg-warning/5">
        <div className="flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">{t('demo.milk.dropDetected')}</p>
            <p className="text-sm text-muted-foreground mt-1">{t('demo.milk.dropDetail')}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function BreedingView({ t }: { t: TFn }) {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t('demo.breeding.conceptionRate')} value="68%" icon={Heart} accent="success" trend="+4%" />
        <StatCard label={t('demo.kpi.pregnant')} value="18" sub={t('demo.breeding.cows')} icon={Activity} accent="primary" />
        <StatCard label={t('demo.breeding.daysOpen')} value="118" sub={t('demo.breeding.average')} icon={Clock} accent="accent" />
        <StatCard label={t('demo.breeding.servicesPerConception')} value="1.7" icon={TrendingUp} accent="warning" />
      </div>

      <Card className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.breeding.calendar')}</p>
        <div className="space-y-2">
          {breedingEvents.map((event, i) => {
            const colorMap: Record<string, string> = {
              success: 'bg-success/10 text-success border-success/20',
              primary: 'bg-primary/10 text-primary border-primary/20',
              accent: 'bg-accent/10 text-accent-foreground border-accent/20',
              warning: 'bg-warning/10 text-warning border-warning/20',
              destructive: 'bg-destructive/10 text-destructive border-destructive/20',
            };
            return (
              <div key={i} className="flex items-center gap-3 rounded-lg border border-border p-3 hover:bg-muted/30 transition-colors">
                <div className="text-center w-12 shrink-0">
                  <p className="text-xs text-muted-foreground">{event.date.split('-')[1] === '09' ? 'Sep' : 'Oct'}</p>
                  <p className="font-display text-lg font-bold">{event.date.split('-')[2]}</p>
                </div>
                <div className={cn('flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium', colorMap[event.color])}>
                  {t(eventTypeKeyMap[event.type] ?? event.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{event.name}</p>
                  <p className="text-xs text-muted-foreground font-mono">{event.tag}</p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="p-4 border-accent/20 bg-accent/5">
        <div className="flex items-start gap-3">
          <Sparkles className="h-5 w-5 text-accent-foreground shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">{t('demo.breeding.heatPrediction')}</p>
            <p className="text-sm text-muted-foreground mt-1">{t('demo.breeding.heatPredictionDetail')}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function HealthView({ t }: { t: TFn }) {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t('demo.health.activeTreatments')} value="2" icon={Stethoscope} accent="destructive" />
        <StatCard label={t('demo.health.vaccinationsDue')} value="8" sub={t('demo.health.calves')} icon={AlertCircle} accent="warning" />
        <StatCard label={t('demo.health.milkWithdrawals')} value="1" sub={t('demo.health.active')} icon={Droplets} accent="destructive" />
        <StatCard label={t('demo.health.healthCostMtd')} value="KSh 185k" icon={DollarSign} accent="primary" />
      </div>

      <Card className="p-4 border-destructive/30 bg-destructive/5">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-destructive/10">
            <Droplets className="h-5 w-5 text-destructive" />
          </div>
          <div>
            <p className="font-semibold text-destructive">{t('demo.health.doNotSell')}</p>
            <p className="text-sm text-muted-foreground">{t('demo.health.doNotSellDetail')}</p>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-muted/50">
          <p className="text-xs font-medium text-muted-foreground">{t('demo.health.eventsLog')}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('demo.health.col.date')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('demo.health.col.cow')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">{t('demo.health.col.event')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">{t('demo.health.col.vet')}</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">{t('demo.health.col.status')}</th>
              </tr>
            </thead>
            <tbody>
              {healthEvents.map((e, i) => (
                <tr key={i} className="border-b border-border/50 hover:bg-muted/30">
                  <td className="px-4 py-2.5 text-muted-foreground">{e.date}</td>
                  <td className="px-4 py-2.5">
                    <span className="font-mono font-medium">{e.tag}</span>
                    <span className="text-muted-foreground ml-1.5">{e.name}</span>
                  </td>
                  <td className="px-4 py-2.5 hidden sm:table-cell">{t(healthEventKeyMap[e.event] ?? e.event)}</td>
                  <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{e.vet}</td>
                  <td className="px-4 py-2.5">
                    {e.status === 'Active' ? (
                      <Badge variant="destructive" className="text-xs">{t('demo.health.statusActive')}</Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">{t(healthStatusKeyMap[e.status] ?? e.status)}</Badge>
                    )}
                    {e.withdrawal && e.status === 'Active' && (
                      <span className="block text-xs text-destructive mt-0.5">{t('demo.health.withdrawalLabel', { date: e.withdrawal })}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function FinanceView({ t }: { t: TFn }) {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t('demo.finance.milkIncomeMtd')} value="KSh 2.98M" icon={DollarSign} accent="success" trend="+2.4%" />
        <StatCard label={t('demo.finance.expensesMtd')} value="KSh 1.85M" icon={Calculator} accent="destructive" trend="+3.1%" />
        <StatCard label={t('demo.kpi.estProfit')} value="KSh 1.13M" icon={TrendingUp} accent="primary" trend="+8%" />
        <StatCard label={t('demo.finance.costPerLitre')} value="KSh 31.40" sub={t('demo.finance.marginSub', { value: '18.60' })} icon={Droplets} accent="warning" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.finance.revenueVsExpenses')}</p>
          <div className="flex items-end gap-2 h-40">
            {revenueData.map((d) => {
              const max = Math.max(...revenueData.map((x) => Math.max(x.revenue, x.expenses)));
              return (
                <div key={d.month} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full flex flex-col justify-end h-full gap-0.5">
                    <div className="w-full rounded-t-sm bg-success/70" style={{ height: `${(d.revenue / max) * 100}%` }} />
                    <div className="w-full rounded-b-sm bg-destructive/60" style={{ height: `${(d.expenses / max) * 100}%` }} />
                  </div>
                  <span className="text-[10px] text-muted-foreground">{d.month}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-success/70" /> {t('demo.revenue')}</span>
            <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-destructive/60" /> {t('demo.finance.expenses')}</span>
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.finance.expenseBreakdown')}</p>
          <div className="space-y-2.5">
            {expenseBreakdown.map((e) => {
              const total = expenseBreakdown.reduce((s, x) => s + x.amount, 0);
              const pct = (e.amount / total) * 100;
              return (
                <div key={e.category}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium">{t(expenseKeyMap[e.category] ?? e.category)}</span>
                    <span className="text-muted-foreground">KSh {e.amount.toLocaleString()}</span>
                  </div>
                  <div className="h-2 rounded-full bg-muted overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: e.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-3">{t('demo.finance.keyMetrics')}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">{t('demo.finance.revenuePerCow')}</p>
            <p className="font-display text-lg font-bold mt-0.5">KSh 23.6k</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">{t('demo.finance.profitPerCow')}</p>
            <p className="font-display text-lg font-bold mt-0.5 text-success">KSh 9.0k</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">{t('demo.finance.feedCostPerLitre')}</p>
            <p className="font-display text-lg font-bold mt-0.5">KSh 15.40</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">{t('demo.finance.marginPerLitre')}</p>
            <p className="font-display text-lg font-bold mt-0.5 text-success">KSh 18.60</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function AIView({ t }: { t: TFn }) {
  const [messages, setMessages] = useState<{ role: string; text: string }[]>(() =>
    aiConversations.map((msg, i) => ({ role: msg.role, text: t(chatKeys[i]) }))
  );
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);

  const quickQuestions = [
    t('demo.ai.q1'),
    t('demo.ai.q2'),
    t('demo.ai.q3'),
  ];

  const handleSend = (text?: string) => {
    const q = text || input;
    if (!q.trim()) return;
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setInput('');
    setThinking(true);
    setTimeout(() => {
      setThinking(false);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: getAIResponse(q, t),
        },
      ]);
    }, 1200);
  };

  return (
    <div className="space-y-4 animate-fade-in h-full flex flex-col">
      <Card className="p-4 border-accent/20 bg-accent/5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gold-50">
            <Bot className="h-5 w-5 text-accent-foreground" />
          </div>
          <div>
            <p className="font-semibold">{t('demo.ai.copilotTitle')}</p>
            <p className="text-sm text-muted-foreground mt-0.5">{t('demo.ai.copilotSubtitle')}</p>
          </div>
        </div>
      </Card>

      <div className="flex-1 space-y-3 overflow-y-auto max-h-[400px]">
        {messages.map((msg, i) => (
          <div key={i} className={cn('flex', msg.role === 'user' ? 'justify-end' : 'justify-start')}>
            {msg.role === 'assistant' && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/20 mr-2 mt-0.5">
                <Bot className="h-4 w-4 text-accent-foreground" />
              </div>
            )}
            <div
              className={cn(
                'max-w-[80%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line',
                msg.role === 'user'
                  ? 'bg-primary text-primary-foreground rounded-br-md'
                  : 'bg-muted rounded-bl-md'
              )}
            >
              {msg.text}
            </div>
          </div>
        ))}
        {thinking && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/20">
              <Bot className="h-4 w-4 text-accent-foreground" />
            </div>
            <div className="flex gap-1">
              <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" />
              <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: '0.2s' }} />
              <span className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse" style={{ animationDelay: '0.4s' }} />
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {quickQuestions.map((q) => (
          <button
            key={q}
            onClick={() => handleSend(q)}
            className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          placeholder={t('demo.ai.placeholder')}
          className="flex-1 rounded-lg border border-input bg-card px-4 py-2.5 text-sm outline-none transition-[border-color,box-shadow] duration-200 ease-smooth focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/30"
        />
        <Button size="icon" onClick={() => handleSend()} className="shrink-0">
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function getAIResponse(q: string, t: TFn): string {
  const lower = q.toLowerCase();
  if (lower.includes('pregnancy') || lower.includes('pregnant') || lower.includes('ujauzito')) {
    return t('demo.aiResponse.pregnancy');
  }
  if (lower.includes('profit') || lower.includes('profitable') || lower.includes('last month') || lower.includes('faida')) {
    return t('demo.aiResponse.profit');
  }
  if (lower.includes('not been bred') || lower.includes('open') || lower.includes('bred') || lower.includes('pandishwa')) {
    return t('demo.aiResponse.breeding');
  }
  return t('demo.aiResponse.fallback');
}
