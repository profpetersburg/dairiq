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
import {
  animals, milkProductionData, monthlyProductionData, lactationCurve,
  breedingEvents, healthEvents, financialData, expenseBreakdown, revenueData,
  alerts, aiInsights, dailyBriefing, topProducers, herdComposition,
  inventoryItems, aiConversations, pricingPlans,
} from '@/lib/demo-data';

const tabs = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'herd', label: 'Herd', icon: Beef },
  { id: 'milk', label: 'Milk', icon: Droplets },
  { id: 'breeding', label: 'Breeding', icon: Heart },
  { id: 'health', label: 'Health', icon: Stethoscope },
  { id: 'finance', label: 'Finance', icon: Calculator },
  { id: 'ai', label: 'AI Assistant', icon: Bot },
] as const;

type TabId = (typeof tabs)[number]['id'];

export function Demo() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');

  return (
    <section id="demo" className="relative py-20 lg:py-28">
      <div className="absolute inset-0 bg-gradient-to-b from-background via-muted/20 to-background" />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center mb-12">
          <Badge variant="secondary" className="mb-4 gap-2">
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            Interactive Demo
          </Badge>
          <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl text-balance">
            Explore the full platform — no signup needed
          </h2>
          <p className="mt-4 text-lg text-muted-foreground text-pretty">
            Click through the dashboard, herd, milk, breeding, health, finance, and AI assistant.
            This is live demo data from a sample farm.
          </p>
        </div>

        <div className="relative rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3 bg-muted/50">
            <div className="flex items-center gap-2">
              <div className="flex gap-1.5">
                <div className="h-3 w-3 rounded-full bg-destructive/60" />
                <div className="h-3 w-3 rounded-full bg-warning/60" />
                <div className="h-3 w-3 rounded-full bg-success/60" />
              </div>
              <span className="ml-3 text-xs text-muted-foreground font-mono hidden sm:inline">
                Green Valley Dairy — Demo
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <WifiOff className="h-3.5 w-3.5 text-primary" />
              <span className="hidden sm:inline">Offline-ready</span>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row min-h-[600px]">
            <nav className="flex lg:flex-col gap-1 border-b lg:border-b-0 lg:border-r border-border p-2 lg:w-56 lg:shrink-0 overflow-x-auto lg:overflow-x-visible">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-all whitespace-nowrap lg:whitespace-normal',
                    activeTab === tab.id
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <tab.icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>

            <div className="flex-1 p-4 sm:p-6 bg-background overflow-auto max-h-[700px]">
              {activeTab === 'dashboard' && <DashboardView />}
              {activeTab === 'herd' && <HerdView />}
              {activeTab === 'milk' && <MilkView />}
              {activeTab === 'breeding' && <BreedingView />}
              {activeTab === 'health' && <HealthView />}
              {activeTab === 'finance' && <FinanceView />}
              {activeTab === 'ai' && <AIView />}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function StatCard({ label, value, sub, trend, icon: Icon, accent }: { label: string; value: string; sub?: string; trend?: string; icon: React.ElementType; accent?: 'primary' | 'accent' | 'warning' | 'destructive' | 'success' }) {
  const accentClasses = {
    primary: 'bg-primary/10 text-primary',
    accent: 'bg-accent/10 text-accent-foreground',
    warning: 'bg-warning/10 text-warning',
    destructive: 'bg-destructive/10 text-destructive',
    success: 'bg-success/10 text-success',
  };
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 font-display text-2xl font-bold">{value}</p>
          {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
        <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', accentClasses[accent || 'primary'])}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
      {trend && (
        <div className="mt-2 flex items-center gap-1 text-xs">
          <TrendingUp className="h-3 w-3 text-success" />
          <span className="font-medium text-success">{trend}</span>
        </div>
      )}
    </Card>
  );
}

function DashboardView() {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="rounded-xl bg-gradient-to-r from-primary to-primary/80 p-5 text-primary-foreground">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <p className="text-sm opacity-80">{dailyBriefing.greeting}, {dailyBriefing.farmName}</p>
            <p className="font-display text-2xl font-bold mt-1">Yesterday: {dailyBriefing.yesterdayMilk.toLocaleString()}L</p>
            <p className="text-sm opacity-80 mt-1">Today's forecast: {dailyBriefing.forecast}L</p>
          </div>
          <div className="text-right">
            <p className="text-sm opacity-80">Revenue</p>
            <p className="font-display text-xl font-bold">{dailyBriefing.revenue}</p>
            <p className="text-xs opacity-80 mt-1">Margin/L: {dailyBriefing.marginPerLitre}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Herd" value="126" sub="78 lactating" icon={Beef} accent="primary" trend="+4 this month" />
        <StatCard label="Today's Milk" value="2,012L" sub="vs 1,890 avg" icon={Droplets} accent="accent" trend="+6.4%" />
        <StatCard label="Milk Income" value="KSh 100k" sub="today" icon={DollarSign} accent="success" trend="+12%" />
        <StatCard label="Est. Profit" value="KSh 1.13M" sub="month-to-date" icon={TrendingUp} accent="primary" trend="+8%" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">7-DAY PRODUCTION TREND</p>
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
          <p className="text-xs font-medium text-muted-foreground mb-3">HERD COMPOSITION</p>
          <div className="space-y-2.5">
            {herdComposition.map((item) => (
              <div key={item.label}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium">{item.label}</span>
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
        <p className="text-xs font-medium text-muted-foreground mb-3">ALERTS & ATTENTION</p>
        <div className="space-y-2">
          {alerts.map((alert, i) => {
            const Icon = alert.icon === 'AlertCircle' ? AlertCircle : alert.icon === 'Clock' ? Clock : alert.icon === 'Calendar' ? Calendar : alert.icon === 'Package' ? Package : CheckCircle;
            const colorClass = alert.color === 'destructive' ? 'text-destructive bg-destructive/5' : alert.color === 'warning' ? 'text-warning bg-warning/5' : alert.color === 'accent' ? 'text-accent-foreground bg-accent/5' : 'text-success bg-success/5';
            return (
              <div key={i} className={cn('flex items-start gap-3 rounded-lg p-3', colorClass)}>
                <Icon className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{alert.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{alert.detail}</p>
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
            <p className="text-sm font-semibold">AI Insight</p>
            <p className="text-sm text-muted-foreground mt-1">{dailyBriefing.insight}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function HerdView() {
  const [selected, setSelected] = useState<string | null>(null);
  const animal = animals.find((a) => a.id === selected);

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Total Animals" value="126" icon={Beef} accent="primary" />
        <StatCard label="Lactating" value="78" icon={Droplets} accent="success" />
        <StatCard label="Pregnant" value="18" icon={Heart} accent="accent" />
        <StatCard label="Sick" value="3" icon={AlertCircle} accent="destructive" />
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Tag</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Name</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">Breed</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Status</th>
                <th className="text-right px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">Milk/L</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">Group</th>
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
                    <StatusBadge status={a.status} />
                  </td>
                  <td className="px-4 py-2.5 text-right hidden sm:table-cell">{a.todayMilk > 0 ? `${a.todayMilk}L` : '—'}</td>
                  <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{a.group}</td>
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
            <StatusBadge status={animal.status} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">Lactation</p>
              <p className="font-semibold mt-0.5">#{animal.lactation}</p>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">Days in Milk</p>
              <p className="font-semibold mt-0.5">{animal.daysInMilk || '—'}</p>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">Today's Milk</p>
              <p className="font-semibold mt-0.5">{animal.todayMilk > 0 ? `${animal.todayMilk}L` : '—'}</p>
            </div>
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="text-xs text-muted-foreground">Avg Milk</p>
              <p className="font-semibold mt-0.5">{animal.avgMilk > 0 ? `${animal.avgMilk}L` : '—'}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground mb-1">Dam</p>
              <p className="font-mono font-medium">{animal.dam}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Sire</p>
              <p className="font-mono font-medium">{animal.sire}</p>
            </div>
          </div>
          {animal.expectedCalving && (
            <div className="mt-3 rounded-lg bg-accent/10 p-3">
              <p className="text-xs text-muted-foreground">Expected Calving</p>
              <p className="font-semibold mt-0.5">{animal.expectedCalving}</p>
            </div>
          )}
          <div className="mt-3 rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground mb-1">Last Health Event</p>
            <p className="text-sm font-medium">{animal.lastHealthEvent}</p>
          </div>
        </Card>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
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
      {status}
    </span>
  );
}

function MilkView() {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Today" value="2,012L" sub="3 sessions" icon={Droplets} accent="primary" trend="+6.4%" />
        <StatCard label="7-Day Avg" value="1,890L" sub="per day" icon={Activity} accent="accent" />
        <StatCard label="Litres/Cow" value="25.8L" sub="lactating herd" icon={Beef} accent="success" />
        <StatCard label="30-Day Total" value="59,600L" sub="this month" icon={TrendingUp} accent="primary" trend="+2.4%" />
      </div>

      <Card className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-4">7-DAY PRODUCTION vs AVERAGE</p>
        <div className="flex items-end gap-3 h-40">
          {milkProductionData.map((d) => {
            const max = Math.max(...milkProductionData.map((x) => Math.max(x.litres, x.avg)));
            return (
              <div key={d.day} className="flex-1 flex flex-col items-center gap-1.5">
                <div className="w-full flex flex-col justify-end h-full gap-0.5">
                  <div className="w-full rounded-t-md bg-primary transition-all" style={{ height: `${(d.litres / max) * 100}%` }} title={`${d.litres}L`} />
                  <div className="w-full rounded-t-sm bg-muted-foreground/30" style={{ height: `${(d.avg / max) * 100}%` }} title={`Avg: ${d.avg}L`} />
                </div>
                <span className="text-[10px] text-muted-foreground">{d.day}</span>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex items-center gap-4 text-xs">
          <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-primary" /> Daily production</span>
          <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-muted-foreground/30" /> 7-day average</span>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">TOP & BOTTOM PRODUCERS</p>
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
          <p className="text-xs font-medium text-muted-foreground mb-3">LACTATION CURVE</p>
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
            <span>Week 1</span>
            <span>Peak ~W4</span>
            <span>Week 42</span>
          </div>
        </Card>
      </div>

      <Card className="p-4 border-warning/20 bg-warning/5">
        <div className="flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-warning shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">Milk Drop Detected</p>
            <p className="text-sm text-muted-foreground mt-1">Cow A115 (Buttercup) production has fallen 24% over 3 days — from 26.4L to 20.1L. Linked to mastitis treatment on 20 Sep.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function BreedingView() {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Conception Rate" value="68%" icon={Heart} accent="success" trend="+4%" />
        <StatCard label="Pregnant" value="18" sub="cows" icon={Activity} accent="primary" />
        <StatCard label="Days Open" value="118" sub="average" icon={Clock} accent="accent" />
        <StatCard label="Services/Conception" value="1.7" icon={TrendingUp} accent="warning" />
      </div>

      <Card className="p-4">
        <p className="text-xs font-medium text-muted-foreground mb-3">BREEDING CALENDAR — SEPTEMBER 2026</p>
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
                  {event.type}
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
            <p className="text-sm font-semibold">AI Heat Prediction</p>
            <p className="text-sm text-muted-foreground mt-1">Cow A130 (Pepper) — Estimated heat window: 28 Sep – 1 Oct. Confidence: 82%. Based on 21-day cycle history and days since calving.</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function HealthView() {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Active Treatments" value="2" icon={Stethoscope} accent="destructive" />
        <StatCard label="Vaccinations Due" value="8" sub="calves" icon={AlertCircle} accent="warning" />
        <StatCard label="Milk Withdrawals" value="1" sub="active" icon={Droplets} accent="destructive" />
        <StatCard label="Health Cost MTD" value="KSh 185k" icon={DollarSign} accent="primary" />
      </div>

      <Card className="p-4 border-destructive/30 bg-destructive/5">
        <div className="flex items-center gap-3 mb-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-destructive/10">
            <Droplets className="h-5 w-5 text-destructive" />
          </div>
          <div>
            <p className="font-semibold text-destructive">DO NOT SELL MILK</p>
            <p className="text-sm text-muted-foreground">Cow A125 (Willow) — withdrawal active until 3 Oct 2026</p>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-muted/50">
          <p className="text-xs font-medium text-muted-foreground">HEALTH EVENTS LOG</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Date</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Cow</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden sm:table-cell">Event</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground hidden md:table-cell">Vet</th>
                <th className="text-left px-4 py-2.5 font-medium text-muted-foreground">Status</th>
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
                  <td className="px-4 py-2.5 hidden sm:table-cell">{e.event}</td>
                  <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{e.vet}</td>
                  <td className="px-4 py-2.5">
                    {e.status === 'Active' ? (
                      <Badge variant="destructive" className="text-xs">Active</Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">{e.status}</Badge>
                    )}
                    {e.withdrawal && e.status === 'Active' && (
                      <span className="block text-xs text-destructive mt-0.5">Withdrawal: {e.withdrawal}</span>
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

function FinanceView() {
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Milk Income MTD" value="KSh 2.98M" icon={DollarSign} accent="success" trend="+2.4%" />
        <StatCard label="Expenses MTD" value="KSh 1.85M" icon={Calculator} accent="destructive" trend="+3.1%" />
        <StatCard label="Est. Profit" value="KSh 1.13M" icon={TrendingUp} accent="primary" trend="+8%" />
        <StatCard label="Cost / Litre" value="KSh 31.40" sub="margin: 18.60" icon={Droplets} accent="warning" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">REVENUE vs EXPENSES (6 MONTHS)</p>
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
            <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-success/70" /> Revenue</span>
            <span className="flex items-center gap-1.5"><div className="h-2.5 w-2.5 rounded bg-destructive/60" /> Expenses</span>
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted-foreground mb-3">EXPENSE BREAKDOWN</p>
          <div className="space-y-2.5">
            {expenseBreakdown.map((e) => {
              const total = expenseBreakdown.reduce((s, x) => s + x.amount, 0);
              const pct = (e.amount / total) * 100;
              return (
                <div key={e.category}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium">{e.category}</span>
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
        <p className="text-xs font-medium text-muted-foreground mb-3">KEY PROFITABILITY METRICS</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">Revenue / Cow</p>
            <p className="font-display text-lg font-bold mt-0.5">KSh 23.6k</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">Profit / Cow</p>
            <p className="font-display text-lg font-bold mt-0.5 text-success">KSh 9.0k</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">Feed Cost / L</p>
            <p className="font-display text-lg font-bold mt-0.5">KSh 15.40</p>
          </div>
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="text-xs text-muted-foreground">Margin / L</p>
            <p className="font-display text-lg font-bold mt-0.5 text-success">KSh 18.60</p>
          </div>
        </div>
      </Card>
    </div>
  );
}

function AIView() {
  const [messages, setMessages] = useState(aiConversations);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);

  const quickQuestions = [
    'Which cows are due for pregnancy checks?',
    'How profitable was the farm last month?',
    'Which cows have not been bred?',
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
          text: getAIResponse(q),
        },
      ]);
    }, 1200);
  };

  return (
    <div className="space-y-4 animate-fade-in h-full flex flex-col">
      <Card className="p-4 border-accent/20 bg-accent/5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/20">
            <Bot className="h-5 w-5 text-accent-foreground" />
          </div>
          <div>
            <p className="font-semibold">DairiQ AI — Your Farm Copilot</p>
            <p className="text-sm text-muted-foreground mt-0.5">Ask me anything about your farm. I answer from your actual data — never guess.</p>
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
          placeholder="Ask about your farm..."
          className="flex-1 rounded-lg border border-input bg-card px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/20 transition-all"
        />
        <Button size="icon" onClick={() => handleSend()} className="shrink-0">
          <Send className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function getAIResponse(q: string): string {
  const lower = q.toLowerCase();
  if (lower.includes('pregnancy') || lower.includes('pregnant')) {
    return '5 cows are due for pregnancy checks within the next 7 days:\n\n• A108 (Daisy) — AI on 26 Sep, check recommended by 17 Oct\n• A134 (Honey) — AI on 12 Sep, check recommended by 3 Oct\n• A139 (Maple) — AI on 12 Sep, check recommended by 3 Oct\n• A112 (Clover) — AI on 26 Sep, check recommended by 17 Oct\n• A130 (Pepper) — Heat detected 28 Sep, AI recommended\n\nWould you like me to schedule these checks?';
  }
  if (lower.includes('profit') || lower.includes('profitable') || lower.includes('last month')) {
    return 'Last month (August) your farm generated:\n\n**Revenue:** KSh 2,910,000\n**Expenses:** KSh 1,810,000\n**Net Profit:** KSh 1,100,000\n**Profit per cow:** KSh 8,730\n**Margin per litre:** KSh 17.90\n\nRevenue was up 1.6% vs July, but expenses rose 1.7% — mainly from a KSh 40,000 increase in feed costs. Your profit per cow improved by KSh 270.';
  }
  if (lower.includes('not been bred') || lower.includes('open') || lower.includes('bred')) {
    return '12 lactating cows have not been bred in the current lactation:\n\n• A104 (Bella) — DIM 142, eligible for breeding\n• A115 (Buttercup) — DIM 210, should be bred ASAP\n• A139 (Maple) — DIM 175, eligible\n• A130 (Pepper) — DIM 120, eligible\n• A148 (Luna) — DIM 65, early but approaching eligibility\n\n7 others are at various stages. Would you like the full list?';
  }
  return 'I can help with that. Based on your farm data, I can analyze production, breeding, health, and financial trends. Try asking about specific cows, time periods, or metrics like cost per litre or conception rate.';
}
