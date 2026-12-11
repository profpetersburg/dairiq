'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Beef, Droplets, Heart, AlertCircle, DollarSign, TrendingUp,
  Calendar, CheckCircle, Clock, ArrowRight,
  Plus, Stethoscope, Wheat, CreditCard, AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StatTile } from '@/components/ui/stat-tile';
import { SectionHeading } from '@/components/ui/page-header';
import { EmptyState } from '@/components/ui/empty-state';
import { useFarm } from '@/lib/farm-context';
import { useDashboardData } from '@/lib/use-dashboard-data';
import { usePreferences } from '@/lib/preferences-context';
import { WeatherWidget } from '@/components/app/weather-widget';
import { FarmTelemetryPanel } from '@/components/app/farm-telemetry-panel';
import { useAuth } from '@/lib/auth-context';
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
  const { farm, canAccessFinance, subscription, isSupplier, isDriver } = useFarm();
  const { data, loading } = useDashboardData();
  const [greetingKeyState, setGreetingKeyState] = useState('dashboard.welcomeBack');
  const router = useRouter();

  useEffect(() => {
    setGreetingKeyState(greetingKey(new Date().getHours()));
  }, []);

  const trialDaysLeft = subscription?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(subscription.trial_ends_at).getTime() - Date.now()) / 86400000))
    : null;

  if (!farm) {
    if (isSupplier) {
      router.push('/app/supplier');
      return null;
    }
    if (isDriver) {
      router.push('/app/driver');
      return null;
    }
    return (
      <EmptyState
        icon={Beef}
        title={t('dashboard.noFarmTitle')}
        description={t('dashboard.noFarmBody')}
        action={
          <Button asChild>
            <Link href="/app/settings">{t('dashboard.createFarm')}</Link>
          </Button>
        }
        className="mx-auto mt-16 max-w-lg py-16"
      />
    );
  }

  if (loading || !data) {
    return (
      <div className="mx-auto max-w-[90rem] space-y-7">
        <div className="h-28 animate-pulse rounded-panel bg-muted" />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <StatTile key={i} label="" value="" loading />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-48 animate-pulse rounded-tile bg-muted" />
          <div className="h-48 animate-pulse rounded-tile bg-muted" />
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

      <div className="relative overflow-hidden rounded-2xl bg-brand-800 p-6 text-white shadow-elevate sm:p-7 lg:p-8">
        <div className="absolute inset-0 bg-dot opacity-[0.06]" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-gold-400/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative flex flex-col gap-6">
          <div className="flex flex-row items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-primary-foreground/75">{t(greetingKeyState)}</p>
              <p className="mt-2 break-words font-display text-2xl font-bold tracking-tight sm:text-3xl lg:text-4xl">
                {farm.name}
              </p>
            </div>
            <div className="ml-auto shrink-0">
              <WeatherWidget location={farm.location} country={farm.country} language={language} />
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-x-7 gap-y-4 sm:gap-x-8">
            <div>
              <p className="text-xs uppercase tracking-wide text-primary-foreground/70">
                {t('dashboard.todaysMilk')}
              </p>
              <p data-numeric className="font-display text-2xl font-bold tabular-nums">
                {d.todayMilkTotal.toFixed(1)}L
              </p>
            </div>
            <div className="h-10 w-px bg-primary-foreground/25" aria-hidden="true" />
            <div>
              <p className="text-xs uppercase tracking-wide text-primary-foreground/70">
                {t('dashboard.thisWeek')}
              </p>
              <p data-numeric className="font-display text-2xl font-bold tabular-nums">
                {d.weekMilkTotal.toFixed(0)}L
              </p>
            </div>
            {canAccessFinance && (
              <>
                <div className="h-10 w-px bg-primary-foreground/25" aria-hidden="true" />
                <div>
                  <p className="text-xs uppercase tracking-wide text-primary-foreground/70">
                    {t('dashboard.estProfitMtd')}
                  </p>
                  <p data-numeric className="font-display text-2xl font-bold tabular-nums">
                    {farm.currency} {d.estimatedProfit.toLocaleString()}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <FarmTelemetryPanel
        data={d}
        currency={farm.currency}
        canAccessFinance={canAccessFinance}
        language={language}
      />

      <section aria-labelledby="quick-actions">
        <SectionHeading title={t('dashboard.quickActions')} />
        <div className="flex flex-wrap gap-2.5">
          {[...quickActions, ...(canAccessFinance ? [{ href: '/app/finance', labelKey: 'dashboard.addExpense', icon: DollarSign }] : [])].map(
            (action) => (
              <Link
                key={action.href}
                href={action.href}
                className="group flex min-h-touch items-center gap-2.5 rounded-xl border border-border/80 bg-card px-4 py-3 text-[13px] font-semibold shadow-[0_1px_2px_rgba(15,61,46,0.035)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-elevate"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-secondary text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                  <action.icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                {t(action.labelKey)}
              </Link>
            )
          )}
        </div>
      </section>

      <section aria-labelledby="milk-production">
        <SectionHeading title={t('dashboard.milkProduction')} />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={t('dashboard.totalHerd')} value={String(d.animalCount)} hint={t('dashboard.lactatingCount', { count: d.lactatingCount })} icon={Beef} tone="primary" />
          <StatTile label={t('dashboard.today')} value={`${d.todayMilkTotal.toFixed(1)}L`} hint={t('dashboard.fromTodayRecords')} icon={Droplets} tone="info" />
          <StatTile label={t('dashboard.thisWeek')} value={`${d.weekMilkTotal.toFixed(1)}L`} hint={t('dashboard.last7Days')} icon={TrendingUp} tone="success" />
          <StatTile label={t('dashboard.thisMonth')} value={`${d.monthMilkTotal.toFixed(1)}L`} hint={t('dashboard.monthToDate')} icon={Calendar} tone="warning" />
        </div>
      </section>

      <section aria-labelledby="herd-finances">
        <SectionHeading title={t('dashboard.herdAndFinances')} />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label={t('dashboard.pregnant')} value={String(d.pregnantCount)} hint={t('dashboard.cows')} icon={Heart} tone="warning" />
          <StatTile label={t('dashboard.sick')} value={String(d.sickCount)} hint={t('dashboard.needAttention')} icon={AlertCircle} tone="danger" />
          {canAccessFinance ? (
            <StatTile
              label={t('dashboard.incomeMtd')}
              value={`${farm.currency} ${d.mtdIncome.toLocaleString()}`}
              hint={t('dashboard.expenses', { amount: `${farm.currency} ${d.mtdExpenses.toLocaleString()}` })}
              icon={DollarSign}
              tone="success"
            />
          ) : (
            <StatTile label={t('dashboard.lactating')} value={String(d.lactatingCount)} hint={t('dashboard.inMilk')} icon={Droplets} tone="info" />
          )}
          {canAccessFinance && (
            <StatTile
              label={t('dashboard.estProfit')}
              value={`${farm.currency} ${d.estimatedProfit.toLocaleString()}`}
              hint={d.estimatedProfit >= 0 ? t('dashboard.profit') : t('dashboard.loss')}
              icon={TrendingUp}
              tone={d.estimatedProfit >= 0 ? 'success' : 'danger'}
            />
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card variant="interactive">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Droplets className="h-4 w-4 text-primary" aria-hidden="true" />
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
                            isLast ? 'from-primary to-brand-400' : 'from-primary/40 to-brand-200'
                          )}
                          style={{ height: `${Math.max(h, 2)}%` }}
                        >
                          <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium tabular-nums opacity-0 transition-opacity group-hover:opacity-100">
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
              <EmptyState
                bordered={false}
                icon={Droplets}
                title={t('dashboard.noMilkRecords')}
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/app/milk">
                      {t('dashboard.recordMilkCta')}
                      <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                }
                className="py-6"
              />
            )}
          </CardContent>
        </Card>

        <Card variant="interactive">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertCircle className="h-4 w-4 text-warning" aria-hidden="true" />
              {t('dashboard.alertsAttention')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.alerts.length > 0 ? (
              <div className="space-y-2">
                {d.alerts.map((alert, i) => {
                  const critical = alert.severity === 'critical';
                  return (
                    <div
                      key={i}
                      className={cn(
                        'flex items-start gap-3 rounded-tile border p-3',
                        critical
                          ? 'border-danger-500/25 bg-danger-50 text-danger-700'
                          : 'border-gold-200 bg-gold-50 text-gold-700'
                      )}
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{alert.title}</p>
                        <p className="mt-0.5 text-xs opacity-80">{alert.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <CheckCircle className="h-4 w-4 text-success" aria-hidden="true" />
                {t('dashboard.allClear')}
              </div>
            )}
          </CardContent>
        </Card>

        <Card variant="interactive">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <TrendingUp className="h-4 w-4 text-primary" aria-hidden="true" />
              {t('dashboard.topProducers')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {d.topProducers.length > 0 ? (
              <div className="space-y-2.5">
                {d.topProducers.map((cow, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-secondary font-mono text-[11px] font-semibold text-secondary-foreground">
                        {cow.tag}
                      </span>
                      <span className="text-muted-foreground">{cow.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span data-numeric className="font-semibold tabular-nums">
                        {cow.today_milk.toFixed(1)}L
                      </span>
                      {cow.avg_milk > 0 && cow.today_milk < cow.avg_milk && (
                        <span className="text-xs font-medium text-danger-600">
                          -{((1 - cow.today_milk / cow.avg_milk) * 100).toFixed(0)}%
                        </span>
                      )}
                      {cow.avg_milk > 0 && cow.today_milk >= cow.avg_milk && (
                        <span className="text-xs font-medium text-leaf-600">
                          +{((cow.today_milk / cow.avg_milk - 1) * 100).toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                bordered={false}
                icon={Beef}
                title={t('dashboard.noMilkData')}
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/app/milk">
                      {t('dashboard.recordMilkCta')}
                      <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                }
                className="py-6"
              />
            )}
          </CardContent>
        </Card>

        <Card variant="interactive">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Stethoscope className="h-4 w-4 text-primary" aria-hidden="true" />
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
                        <Badge variant="danger" className="text-xs">
                          {t('dashboard.active')}
                        </Badge>
                      ) : (
                        <Badge variant="neutral" className="text-xs">
                          {e.status}
                        </Badge>
                      )}
                      {e.withdrawal_end && e.status === 'Active' && (
                        <span className="text-xs text-danger-600">
                          {t('dashboard.until', { date: e.withdrawal_end })}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                bordered={false}
                icon={Stethoscope}
                title={t('dashboard.noHealthEvents')}
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/app/health">
                      {t('dashboard.addEvent')}
                      <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                }
                className="py-6"
              />
            )}
          </CardContent>
        </Card>
      </div>

      {d.recentTasks.length > 0 && (
        <Card variant="interactive">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CheckCircle className="h-4 w-4 text-primary" aria-hidden="true" />
              {t('dashboard.recentTasks')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2.5">
              {d.recentTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between border-b border-border/50 pb-2.5 text-sm last:border-0 last:pb-0"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle
                      className={cn(
                        'h-4 w-4',
                        task.status === 'Done' ? 'text-success' : 'text-muted-foreground'
                      )}
                      aria-hidden="true"
                    />
                    <span className="font-medium">{task.title}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {task.due_date && (
                      <span className="text-xs text-muted-foreground">{task.due_date}</span>
                    )}
                    <Badge
                      variant={
                        task.priority === 'High'
                          ? 'danger'
                          : task.priority === 'Medium'
                            ? 'warning'
                            : 'neutral'
                      }
                      className="text-xs"
                    >
                      {task.priority}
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

function EmptyStateLink({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <EmptyState
      bordered={false}
      title={text}
      action={
        <Button size="sm" variant="outline" asChild>
          <Link href={href}>
            {cta}
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </Button>
      }
      className="py-6"
    />
  );
}
