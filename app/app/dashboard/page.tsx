'use client';

import Link from 'next/link';
import {
  Beef, Droplets, Heart, AlertCircle, DollarSign, TrendingUp,
  Calendar, CheckCircle, Clock, Package, Sparkles, ArrowRight,
  Plus, Activity, ListTodo, Stethoscope, ClipboardList,
  AlertTriangle, CreditCard,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useFarm } from '@/lib/farm-context';
import { useDashboardData } from '@/lib/use-dashboard-data';
import { cn } from '@/lib/utils';

export default function DashboardPage() {
  const { farm, isAdmin, canAccessFinance, role, subscription } = useFarm();
  const { data, loading } = useDashboardData();

  const trialDaysLeft = subscription?.trial_ends_at
    ? Math.max(0, Math.ceil((new Date(subscription.trial_ends_at).getTime() - Date.now()) / 86400000))
    : null;

  if (!farm) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Beef className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="font-display text-xl font-semibold mb-2">No farm yet</h2>
        <p className="text-muted-foreground mb-6">Create your first farm to get started.</p>
        <Button asChild>
          <Link href="/app/settings">Create Farm</Link>
        </Button>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl bg-muted animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-muted animate-pulse" />
          ))}
        </div>
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="h-48 rounded-xl bg-muted animate-pulse" />
          <div className="h-48 rounded-xl bg-muted animate-pulse" />
        </div>
      </div>
    );
  }

  const d = data!;

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* Subscription status banner */}
      {subscription && (
        <>
          {subscription.status === 'TRIAL' && trialDaysLeft !== null && (
            <div className={cn(
              'flex items-center justify-between gap-3 rounded-xl border px-4 py-3',
              trialDaysLeft <= 3
                ? 'border-destructive/30 bg-destructive/5'
                : 'border-warning/30 bg-warning/5'
            )}>
              <div className="flex items-center gap-2">
                <Clock className={cn('h-4 w-4', trialDaysLeft <= 3 ? 'text-destructive' : 'text-warning')} />
                <span className="text-sm font-medium">
                  Trial: {trialDaysLeft} day{trialDaysLeft !== 1 ? 's' : ''} left
                </span>
                <span className="text-xs text-muted-foreground hidden sm:inline">
                  {subscription.plan_name} plan
                </span>
              </div>
              <Button size="sm" variant="outline" asChild>
                <Link href="/app/settings">Subscribe</Link>
              </Button>
            </div>
          )}
          {subscription.status === 'EXPIRED' && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-destructive" />
                <span className="text-sm font-medium">Subscription expired</span>
                <span className="text-xs text-muted-foreground hidden sm:inline">
                  Reactivate to keep full access
                </span>
              </div>
              <Button size="sm" variant="outline" asChild>
                <Link href="/app/settings">Renew</Link>
              </Button>
            </div>
          )}
          {subscription.status === 'CANCELLED' && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">Subscription cancelled</span>
              </div>
              <Button size="sm" variant="outline" asChild>
                <Link href="/app/settings">Resubscribe</Link>
              </Button>
            </div>
          )}
        </>
      )}

      {/* Daily briefing */}
      <div className="rounded-xl bg-gradient-to-r from-primary to-primary/80 p-5 text-primary-foreground">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <p className="text-sm opacity-80">Welcome back</p>
            <p className="font-display text-2xl font-bold mt-0.5">{farm.name}</p>
          </div>
          <div className="text-right">
            <p className="text-sm opacity-80">Today&apos;s Milk</p>
            <p className="font-display text-2xl font-bold">{d.todayMilkTotal.toFixed(1)}L</p>
          </div>
          {canAccessFinance && (
            <div className="text-right">
              <p className="text-sm opacity-80">Est. Profit (MTD)</p>
              <p className="font-display text-xl font-bold">{farm.currency} {d.estimatedProfit.toLocaleString()}</p>
            </div>
          )}
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" asChild>
          <Link href="/app/milk"><Plus className="h-3.5 w-3.5 mr-1" />Record Milk</Link>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link href="/app/health"><Plus className="h-3.5 w-3.5 mr-1" />Health Event</Link>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link href="/app/breeding"><Plus className="h-3.5 w-3.5 mr-1" />Record Breeding</Link>
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link href="/app/food"><Plus className="h-3.5 w-3.5 mr-1" />Feed Stock</Link>
        </Button>
        {canAccessFinance && (
          <Button size="sm" variant="outline" asChild>
            <Link href="/app/finance"><Plus className="h-3.5 w-3.5 mr-1" />Add Expense</Link>
          </Button>
        )}
        <Button size="sm" variant="outline" asChild>
          <Link href="/app/herd"><Plus className="h-3.5 w-3.5 mr-1" />Add Animal</Link>
        </Button>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Herd" value={String(d.animalCount)} sub={`${d.lactatingCount} lactating`} icon={Beef} accent="primary" />
        <StatCard label="Today's Milk" value={`${d.todayMilkTotal.toFixed(1)}L`} sub="from today's records" icon={Droplets} accent="accent" />
        <StatCard label="This Week" value={`${d.weekMilkTotal.toFixed(1)}L`} sub="last 7 days" icon={TrendingUp} accent="primary" />
        <StatCard label="This Month" value={`${d.monthMilkTotal.toFixed(1)}L`} sub="month to date" icon={Calendar} accent="warning" />
      </div>

      {/* Secondary stat row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Pregnant" value={String(d.pregnantCount)} sub="cows" icon={Heart} accent="warning" />
        <StatCard label="Sick" value={String(d.sickCount)} sub="need attention" icon={AlertCircle} accent="destructive" />
        {canAccessFinance ? (
          <StatCard label="Income (MTD)" value={`${farm.currency} ${d.mtdIncome.toLocaleString()}`} sub={`Exp: ${farm.currency} ${d.mtdExpenses.toLocaleString()}`} icon={DollarSign} accent="primary" />
        ) : (
          <StatCard label="Lactating" value={String(d.lactatingCount)} sub="in milk" icon={Droplets} accent="accent" />
        )}
        {canAccessFinance && (
          <StatCard label="Est. Profit" value={`${farm.currency} ${d.estimatedProfit.toLocaleString()}`} sub={d.estimatedProfit >= 0 ? 'profit' : 'loss'} icon={TrendingUp} accent={d.estimatedProfit >= 0 ? 'primary' : 'destructive'} />
        )}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Production chart */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">RECENT MILK PRODUCTION</CardTitle>
          </CardHeader>
          <CardContent>
            {d.recentMilk.length > 0 ? (
              <div className="flex items-end gap-2 h-40">
                {d.recentMilk.map((r, i) => {
                  const max = Math.max(...d.recentMilk.map((x) => x.litres), 1);
                  const h = (r.litres / max) * 100;
                  const dayName = new Date(r.date + 'T00:00:00').toLocaleDateString('en', { weekday: 'short' });
                  return (
                    <div key={i} className="flex-1 h-full flex flex-col">
                      <div className="flex-1 flex items-end">
                        <div className="w-full rounded-t-md bg-gradient-to-t from-primary to-primary/50 transition-all hover:from-primary hover:to-primary/70 relative" style={{ height: `${Math.max(h, 2)}%` }}>
                          <span className="absolute -top-6 left-1/2 -translate-x-1/2 text-[10px] font-medium opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                            {r.litres.toFixed(1)}L
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] text-muted-foreground text-center pt-1 h-4 leading-4">{dayName}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState text="No milk records yet" href="/app/milk" cta="Record milk" />
            )}
          </CardContent>
        </Card>

        {/* Alerts */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">ALERTS & ATTENTION</CardTitle>
          </CardHeader>
          <CardContent>
            {d.alerts.length > 0 ? (
              <div className="space-y-2">
                {d.alerts.map((alert, i) => {
                  const colorClass = alert.severity === 'critical' ? 'text-destructive bg-destructive/5' : 'text-warning bg-warning/5';
                  return (
                    <div key={i} className={cn('flex items-start gap-3 rounded-lg p-3', colorClass)}>
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium">{alert.title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{alert.detail}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                <CheckCircle className="h-4 w-4 text-success" />
                All clear — no alerts right now
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top producers */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">TOP PRODUCERS</CardTitle>
          </CardHeader>
          <CardContent>
            {d.topProducers.length > 0 ? (
              <div className="space-y-2">
                {d.topProducers.map((cow, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium">{cow.tag}</span>
                      <span className="text-muted-foreground">{cow.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold">{cow.today_milk.toFixed(1)}L</span>
                      {cow.avg_milk > 0 && cow.today_milk < cow.avg_milk && (
                        <span className="text-xs text-destructive">-{((1 - cow.today_milk / cow.avg_milk) * 100).toFixed(0)}%</span>
                      )}
                      {cow.avg_milk > 0 && cow.today_milk >= cow.avg_milk && (
                        <span className="text-xs text-success">+{((cow.today_milk / cow.avg_milk - 1) * 100).toFixed(0)}%</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState text="No milk data yet" href="/app/milk" cta="Record milk" />
            )}
          </CardContent>
        </Card>

        {/* Recent health events */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">RECENT HEALTH EVENTS</CardTitle>
          </CardHeader>
          <CardContent>
            {d.recentHealth.length > 0 ? (
              <div className="space-y-2">
                {d.recentHealth.map((e) => (
                  <div key={e.id} className="flex items-center justify-between text-sm border-b border-border/50 pb-2 last:border-0 last:pb-0">
                    <div>
                      <p className="font-medium">{e.event_type}</p>
                      <p className="text-xs text-muted-foreground">{e.tag} · {e.name}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {e.status === 'Active' ? (
                        <Badge variant="destructive" className="text-xs">Active</Badge>
                      ) : (
                        <Badge variant="secondary" className="text-xs">{e.status}</Badge>
                      )}
                      {e.withdrawal_end && e.status === 'Active' && (
                        <span className="text-xs text-destructive">Until {e.withdrawal_end}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState text="No health events yet" href="/app/health" cta="Add event" />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Tasks */}
      {d.recentTasks.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">RECENT TASKS</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {d.recentTasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between text-sm border-b border-border/50 pb-2 last:border-0 last:pb-0">
                  <div className="flex items-center gap-2">
                    <CheckCircle className={cn('h-4 w-4', t.status === 'Done' ? 'text-success' : 'text-muted-foreground')} />
                    <span className="font-medium">{t.title}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {t.due_date && <span className="text-xs text-muted-foreground">{t.due_date}</span>}
                    <Badge variant={t.priority === 'High' ? 'destructive' : t.priority === 'Medium' ? 'secondary' : 'outline'} className="text-xs">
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

function StatCard({ label, value, sub, icon: Icon, accent }: { label: string; value: string; sub: string; icon: React.ElementType; accent: 'primary' | 'accent' | 'warning' | 'destructive' }) {
  const accentClasses = {
    primary: 'bg-primary/10 text-primary',
    accent: 'bg-accent/10 text-accent-foreground',
    warning: 'bg-warning/10 text-warning',
    destructive: 'bg-destructive/10 text-destructive',
  };
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 font-display text-2xl font-bold">{value}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
        </div>
        <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', accentClasses[accent])}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </Card>
  );
}

function EmptyState({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-6 text-center">
      <p className="text-sm text-muted-foreground mb-3">{text}</p>
      <Button size="sm" variant="outline" asChild>
        <Link href={href}>{cta}<ArrowRight className="ml-1.5 h-3.5 w-3.5" /></Link>
      </Button>
    </div>
  );
}
