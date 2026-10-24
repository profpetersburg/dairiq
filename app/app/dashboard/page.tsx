'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Beef, Droplets, Heart, AlertCircle, DollarSign, TrendingUp,
  Calendar, CheckCircle, Clock, Sparkles, ArrowRight,
  Plus, Stethoscope, Wheat, CreditCard, AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useFarm } from '@/lib/farm-context';
import { useDashboardData } from '@/lib/use-dashboard-data';
import { usePreferences } from '@/lib/preferences-context';
import { cn } from '@/lib/utils';

const quickActions = [
  { href: '/app/milk', labelKey: 'dashboard.recordMilk', icon: Droplets },
  { href: '/app/health', labelKey: 'dashboard.healthEvent', icon: Stethoscope },
  { href: '/app/breeding', labelKey: 'dashboard.recordBreeding', icon: Heart },
  { href: '/app/food', labelKey: 'dashboard.feedStock', icon: Wheat },
  { href: '/app/herd', labelKey: 'dashboard.addAnimal', icon: Beef },
];

function greetingKey(hour: number) {
  if (hour < 12) return 'dashboard.goodMorning';
  if (hour < 17) return 'dashboard.goodAfternoon';
  return 'dashboard.goodEvening';
}

export default function DashboardPage() {
  const { language, t } = usePreferences();
  const { farm, canAccessFinance, subscription } = useFarm();
  const { data, loading } = useDashboardData();
  const [greetingKeyState, setGreetingKeyState] = useState('dashboard.welcomeBack');

  useEffect(() => {
    setGreetingKeyState(greetingKey(new Date().getHours()));
  }, []);

  const trialDaysLeft = subscription?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(subscription.trial_ends_at).getTime() - Date.now()) / 86400000))
    : null;

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Beef className="mb-4 h-12 w-12 text-muted-foreground" />
        <h2 className="mb-2 font-display text-xl font-semibold">{t('dashboard.noFarmTitle')}</h2>
        <p className="mb-6 text-muted-foreground">{t('dashboard.noFarmBody')}</p>
        <Button className="rounded-full" asChild>
          <Link href="/app/settings">{t('dashboard.createFarm')}</Link>
        </Button>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-muted" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-48 animate-pulse rounded-2xl bg-muted" />
          <div className="h-48 animate-pulse rounded-2xl bg-muted" />
        </div>
      </div>
    );
  }

  const d = data!;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {subscription && (
        <>
          {subscription.status === 'TRIAL' && trialDaysLeft !== null && (
            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3',
                trialDaysLeft <= 3 ? 'border-destructive/30 bg-destructive/5' : 'border-warning/30 bg-warning/5'
              )}
            >
              <div className="flex items-center gap-2">
                <Clock className={cn('h-4 w-4', trialDaysLeft <= 3 ? 'text-destructive' : 'text-warning')} />
                <span className="text-sm font-medium">
                  {t('dashboard.trialLeft', { days: trialDaysLeft })}
                </span>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {t('dashboard.planName', { plan: subscription.plan_name })}
                </span>
              </div>
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link href="/app/settings">{t('dashboard.subscribe')}</Link>
              </Button>
            </div>
          )}
          {subscription.status === 'EXPIRED' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-destructive" />
                <span className="text-sm font-medium">{t('dashboard.subExpired')}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {t('dashboard.reactivate')}
                </span>
              </div>
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link href="/app/settings">{t('dashboard.renew')}</Link>
              </Button>
            </div>
          )}
          {subscription.status === 'CANCELLED' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">{t('dashboard.subCancelled')}</span>
              </div>
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link href="/app/settings">{t('dashboard.resubscribe')}</Link>
              </Button>
            </div>
          )}
        </>
      )}

      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary via-primary to-primary/85 p-5 text-primary-foreground shadow-float lg:p-6">
        <div className="absolute inset-0 bg-dot opacity-10" />
        <div className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />

        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-sm text-primary-foreground/70">{t(greetingKeyState)}</p>
            <p className="mt-1 font-display text-2xl font-bold lg:text-3xl">{farm.name}</p>
          </div>

          <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-primary-foreground/60">{t('dashboard.todaysMilk')}</p>
              <p className="font-display text-2xl font-bold tabular-nums">{d.todayMilkTotal.toFixed(1)}L</p>
            </div>
            <div className="h-10 w-px bg-primary-foreground/20" />
            <div>
              <p className="text-xs uppercase tracking-wide text-primary-foreground/60">{t('dashboard.thisWeek')}</p>
              <p className="font-display text-2xl font-bold tabular-nums">{d.weekMilkTotal.toFixed(0)}L</p>
            </div>
            {canAccessFinance && (
              <>
                <div className="h-10 w-px bg-primary-foreground/20" />
                <div>
                  <p className="text-xs uppercase tracking-wide text-primary-foreground/60">{t('dashboard.estProfitMtd')}</p>
                  <p className="font-display text-2xl font-bold tabular-nums">
                    {farm.currency} {d.estimatedProfit.toLocaleString()}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t('dashboard.quickActions')}
        </h2>
        <div className="flex flex-wrap gap-2">
          {quickActions.map((action) => (
            <Link
              key={action.href}
              href={action.href}
              className="group flex items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-medium transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-elevate"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <action.icon className="h-3.5 w-3.5" />
              </span>
              {t(action.labelKey)}
            </Link>
          ))}
          {canAccessFinance && (
            <Link
              href="/app/finance"
              className="group flex items-center gap-2.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm font-medium transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-elevate"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <DollarSign className="h-3.5 w-3.5" />
              </span>
              {t('dashboard.addExpense')}
            </Link>          )}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t('dashboard.milkProduction')}
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label={t('dashboard.totalHerd')} value={String(d.animalCount)} sub={t('dashboard.lactatingCount', { count: d.lactatingCount })} icon={Beef} accent="primary" />
          <StatCard label={t('dashboard.today')} value={`${d.todayMilkTotal.toFixed(1)}L`} sub={t('dashboard.fromTodayRecords')} icon={Droplets} accent="accent" />
          <StatCard label={t('dashboard.thisWeek')} value={`${d.weekMilkTotal.toFixed(1)}L`} sub={t('dashboard.last7Days')} icon={TrendingUp} accent="primary" />
          <StatCard label={t('dashboard.thisMonth')} value={`${d.monthMilkTotal.toFixed(1)}L`} sub={t('dashboard.monthToDate')} icon={Calendar} accent="warning" />
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {t('dashboard.herdAndFinances')}
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label={t('dashboard.pregnant')} value={String(d.pregnantCount)} sub={t('dashboard.cows')} icon={Heart} accent="warning" />
          <StatCard label={t('dashboard.sick')} value={String(d.sickCount)} sub={t('dashboard.needAttention')} icon={AlertCircle} accent="destructive" />
          {canAccessFinance ? (
            <StatCard
              label={t('dashboard.incomeMtd')}
              value={`${farm.currency} ${d.mtdIncome.toLocaleString()}`}
              sub={t('dashboard.expenses', { amount: `${farm.currency} ${d.mtdExpenses.toLocaleString()}` })}
              icon={DollarSign}
              accent="primary"
            />
          ) : (
            <StatCard label={t('dashboard.lactating')} value={String(d.lactatingCount)} sub={t('dashboard.inMilk')} icon={Droplets} accent="accent" />
          )}
          {canAccessFinance && (
            <StatCard
              label={t('dashboard.estProfit')}
              value={`${farm.currency} ${d.estimatedProfit.toLocaleString()}`}
              sub={d.estimatedProfit >= 0 ? t('dashboard.profit') : t('dashboard.loss')}
              icon={TrendingUp}
              accent={d.estimatedProfit >= 0 ? 'primary' : 'destructive'}
            />
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="transition-shadow hover:shadow-elevate">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Droplets className="h-4 w-4 text-primary" />
              {t('dashboard.recentMilk')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.recentMilk.length > 0 ? (
              <div className="group flex h-40 items-end gap-2">
                {d.recentMilk.map((r, i) => {
                  const max = Math.max(...d.recentMilk.map((x) => x.litres), 1);
                  const h = (r.litres / max) * 100;
                  const dayName = new Date(r.date + 'T00:00:00').toLocaleDateString(language === 'sw' ? 'sw-KE' : 'en', { weekday: 'short' });
                  const isLast = i === d.recentMilk.length - 1;
                  return (
                    <div key={i} className="flex h-full flex-1 flex-col">
                      <div className="flex flex-1 items-end">
                        <div
                          className={cn(
                            'relative w-full rounded-t-md bg-gradient-to-t transition-all duration-300',
                            isLast ? 'from-primary to-primary/60' : 'from-primary/45 to-primary/15'
                          )}
                          style={{ height: `${Math.max(h, 2)}%` }}
                        >
                          <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium opacity-0 transition-opacity group-hover:opacity-100">
                            {r.litres.toFixed(1)}L
                          </span>
                        </div>
                      </div>
                      <span className="h-4 pt-1 text-center text-[10px] leading-4 text-muted-foreground">
                        {dayName}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState text={t('dashboard.noMilkRecords')} href="/app/milk" cta={t('dashboard.recordMilkCta')} />
            )}
          </CardContent>
        </Card>

        <Card className="transition-shadow hover:shadow-elevate">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertCircle className="h-4 w-4 text-warning" />
              {t('dashboard.alertsAttention')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.alerts.length > 0 ? (
              <div className="space-y-2">
                {d.alerts.map((alert, i) => {
                  const colorClass =
                    alert.severity === 'critical'
                      ? 'text-destructive bg-destructive/5 border-destructive/20'
                      : 'text-warning bg-warning/5 border-warning/20';
                  return (
                    <div key={i} className={cn('flex items-start gap-3 rounded-xl border p-3', colorClass)}>
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{alert.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{alert.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <CheckCircle className="h-4 w-4 text-success" />
                {t('dashboard.allClear')}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="transition-shadow hover:shadow-elevate">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <TrendingUp className="h-4 w-4 text-primary" />
              {t('dashboard.topProducers')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.topProducers.length > 0 ? (
              <div className="space-y-2.5">
                {d.topProducers.map((cow, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 font-mono text-[11px] font-semibold text-primary">
                        {cow.tag}
                      </span>
                      <span className="text-muted-foreground">{cow.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold tabular-nums">{cow.today_milk.toFixed(1)}L</span>
                      {cow.avg_milk > 0 && cow.today_milk < cow.avg_milk && (
                        <span className="text-xs font-medium text-destructive">
                          -{((1 - cow.today_milk / cow.avg_milk) * 100).toFixed(0)}%
                        </span>
                      )}
                      {cow.avg_milk > 0 && cow.today_milk >= cow.avg_milk && (
                        <span className="text-xs font-medium text-success">
                          +{((cow.today_milk / cow.avg_milk - 1) * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState text={t('dashboard.noMilkData')} href="/app/milk" cta={t('dashboard.recordMilkCta')} />
            )}
          </CardContent>
        </Card>

        <Card className="transition-shadow hover:shadow-elevate">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Stethoscope className="h-4 w-4 text-primary" />
              {t('dashboard.recentHealth')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.recentHealth.length > 0 ? (
              <div className="space-y-2.5">
                {d.recentHealth.map((e) => (
                  <div
                    key={e.id}
                    className="flex items-center justify-between border-b border-border/50 pb-2.5 text-sm last:border-0 last:pb-0"
                  >
                    <div>
                      <p className="font-medium">{e.event_type}</p>
                      <p className="text-xs text-muted-foreground">
                        {e.tag} · {e.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {e.status === 'Active' ? (
                        <Badge variant="destructive" className="text-xs">
                          {t('dashboard.active')}
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-xs">
                          {e.status}
                        </Badge>
                      )}
                      {e.withdrawal_end && e.status === 'Active' && (
                        <span className="text-xs text-destructive">{t('dashboard.until', { date: e.withdrawal_end })}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState text={t('dashboard.noHealthEvents')} href="/app/health" cta={t('dashboard.addEvent')} />
            )}
          </CardContent>
        </Card>
      </div>

      {d.recentTasks.length > 0 && (
        <Card className="transition-shadow hover:shadow-elevate">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-accent" />
              {t('dashboard.recentTasks')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2.5">
              {d.recentTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between border-b border-border/50 pb-2.5 text-sm last:border-0 last:pb-0"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle className={cn('h-4 w-4', t.status === 'Done' ? 'text-success' : 'text-muted-foreground')} />
                    <span className="font-medium">{t.title}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {t.due_date && <span className="text-xs text-muted-foreground">{t.due_date}</span>}
                    <Badge
                      variant={t.priority === 'High' ? 'destructive' : t.priority === 'Medium' ? 'secondary' : 'outline'}
                      className="text-xs"
                    >
                      {t.priority}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ElementType;
  accent: 'primary' | 'accent' | 'warning' | 'destructive';
}) {
  const accentClasses = {
    primary: 'bg-primary/10 text-primary',
    accent: 'bg-accent/10 text-accent-foreground',
    warning: 'bg-warning/10 text-warning',
    destructive: 'bg-destructive/10 text-destructive',
  };
  return (
    <Card className="group p-4 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-elevate">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 truncate font-display text-2xl font-bold tabular-nums">{value}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</p>
        </div>
        <div
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-transform duration-300 group-hover:scale-105',
            accentClasses[accent]
          )}
        >
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </Card>
  );
}

function EmptyState({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-6 text-center">
      <p className="mb-3 text-sm text-muted-foreground">{text}</p>
      <Button size="sm" variant="outline" className="rounded-full" asChild>
        <Link href={href}>
          {cta}
          <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
        </Link>
      </Button>
    </div>
  );
}
