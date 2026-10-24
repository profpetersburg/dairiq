'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Building2, Loader2, Crown, UserCog, CreditCard, Check, ArrowUp, ArrowDown,
  TrendingUp, Beef, Droplets, Calendar, X, Zap,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';
import { usePreferences } from '@/lib/preferences-context';

type FarmSummary = {
  id: string;
  name: string;
  animal_count: number;
  today_milk: number;
  monthly_revenue: number;
  monthly_expenses: number;
};

type OrgMember = {
  id: string;
  user_id: string;
  role: string;
  status: string;
  email: string;
};

type Plan = {
  id: string;
  name: string;
  description: string;
  monthly_price: number;
  annual_price: number;
  currency: string;
  entitlements: any;
};

type Subscription = {
  id: string;
  status: string;
  billing_cycle: string;
  renews_at: string | null;
  started_at: string;
  trial_ends_at: string | null;
  pending_plan_id: string | null;
  pending_billing_cycle: string | null;
  pending_change_requested_at: string | null;
  subscription_plans: Plan | null;
};

function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function OrganisationPage() {
  const { organisation, isOrgOwner, farm, farms } = useFarm();
  const { user } = useAuth();
  const { t } = usePreferences();
  const [farmSummaries, setFarmSummaries] = useState<FarmSummary[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    if (!organisation) return;
    setLoading(true);

    const { data: orgFarms } = await supabase
      .from('farms')
      .select('id, name')
      .eq('org_id', organisation.id);

    const summaries: FarmSummary[] = [];
    for (const f of orgFarms || []) {
      const today = localDateStr(new Date());
      const monthStart = localDateStr(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
      const [animalsRes, milkRes, salesRes, expensesRes] = await Promise.all([
        supabase.from('animals').select('id', { count: 'exact' }).eq('farm_id', f.id),
        supabase.from('milk_records').select('litres').eq('farm_id', f.id).eq('date', today),
        supabase.from('milk_sales').select('total').eq('farm_id', f.id).gte('date', monthStart),
        supabase.from('expenses').select('amount').eq('farm_id', f.id).gte('date', monthStart),
      ]);
      summaries.push({
        id: f.id,
        name: f.name,
        animal_count: animalsRes.count || 0,
        today_milk: (milkRes.data || []).reduce((s, m) => s + Number(m.litres), 0),
        monthly_revenue: (salesRes.data || []).reduce((s, r) => s + Number(r.total), 0),
        monthly_expenses: (expensesRes.data || []).reduce((s, e) => s + Number(e.amount), 0),
      });
    }
    setFarmSummaries(summaries);

    const { data: orgMembers } = await supabase
      .from('org_memberships')
      .select('*')
      .eq('org_id', organisation.id);

    // Resolve emails via RPC
    const orgMemberList = (orgMembers || []) as any[];
    const orgUserIds = orgMemberList.map((m) => m.user_id);
    let orgEmailMap: Record<string, string> = {};
    if (orgUserIds.length > 0) {
      const { data: emails } = await supabase.rpc('get_user_emails', { p_user_ids: orgUserIds });
      if (emails) {
        orgEmailMap = Object.fromEntries(emails.map((e: any) => [e.user_id, e.email]));
      }
    }
    const enrichedMembers = orgMemberList.map((m) => ({
      ...m,
      email: orgEmailMap[m.user_id] || (m.user_id === user?.id ? user?.email : `User ${m.user_id.slice(0, 8)}`),
    }));
    setMembers(enrichedMembers);

    const [subRes, plansRes] = await Promise.all([
      supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(*)').eq('org_id', organisation.id).maybeSingle(),
      supabase.from('subscription_plans').select('*').eq('is_active', true).order('monthly_price', { ascending: true }),
    ]);
    if (subRes.error) console.error('Org subscription query error:', subRes.error.message);
    if (plansRes.error) console.error('Plans query error:', plansRes.error.message);
    setSubscription(subRes.data as Subscription | null);
    setPlans(plansRes.data || []);

    setLoading(false);
  }, [organisation, user]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (!organisation) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Building2 className="h-12 w-12 text-muted-foreground mb-4" />
        <p className="text-muted-foreground">{t('organisation.noOrg')}</p>
      </div>
    );
  }

  if (!isOrgOwner) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Building2 className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="font-display text-xl font-semibold mb-2">{t('organisation.accessRestricted')}</h2>
        <p className="text-muted-foreground">{t('organisation.ownerOnly')}</p>
      </div>
    );
  }

  const totalAnimals = farmSummaries.reduce((s, f) => s + f.animal_count, 0);
  const totalMilk = farmSummaries.reduce((s, f) => s + f.today_milk, 0);
  const totalRevenue = farmSummaries.reduce((s, f) => s + f.monthly_revenue, 0);
  const totalExpenses = farmSummaries.reduce((s, f) => s + f.monthly_expenses, 0);
  const totalProfit = totalRevenue - totalExpenses;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Building2 className="h-6 w-6 text-primary" />
          {organisation.name}
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {t('organisation.overview')}
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('organisation.stat.farms')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{farmSummaries.length}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Beef className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('organisation.stat.animals')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{totalAnimals}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Droplets className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('organisation.stat.todayMilk')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{totalMilk.toFixed(1)}L</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('organisation.stat.mtdProfit')}</p>
          </div>
          <p className={cn('mt-1 font-display text-2xl font-bold', totalProfit >= 0 ? 'text-success' : 'text-destructive')}>
            {totalProfit >= 0 ? '' : '-'}{Math.abs(totalProfit).toLocaleString()}
          </p>
        </Card>
      </div>

      <Tabs defaultValue="farms">
        <TabsList>
          <TabsTrigger value="farms">{t('organisation.tab.farms')}</TabsTrigger>
          <TabsTrigger value="members">{t('organisation.tab.members')}</TabsTrigger>
          <TabsTrigger value="subscription">{t('organisation.tab.subscription')}</TabsTrigger>
        </TabsList>

        <TabsContent value="farms" className="space-y-3">
          {loading ? (
            <div className="space-y-2">
              {[...Array(2)].map((_, i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : farmSummaries.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('organisation.noFarms')}</CardContent></Card>
          ) : (
            farmSummaries.map((f) => (
              <Card key={f.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{f.name}</p>
                    <div className="flex items-center gap-4 mt-1 text-sm">
                      <span className="text-muted-foreground">{t('organisation.farm.animals', { count: f.animal_count })}</span>
                      <span className="text-muted-foreground">{t('organisation.farm.todayMilk', { litres: f.today_milk.toFixed(1) })}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-success">+{f.monthly_revenue.toLocaleString()}</p>
                    <p className="text-sm text-destructive">-{f.monthly_expenses.toLocaleString()}</p>
                  </div>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="members" className="space-y-3">
          {members.map((m) => (
            <Card key={m.id} className="p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                    {m.role === 'ORG_OWNER' ? <Crown className="h-5 w-5 text-warning" /> : <UserCog className="h-5 w-5 text-primary" />}
                  </div>
                  <div>
                    <p className="font-medium">{m.email}</p>
                    <Badge variant="outline" className="text-xs mt-0.5">
                      {m.role === 'ORG_OWNER' ? t('organisation.role.owner') : t('organisation.role.admin')}
                    </Badge>
                  </div>
                </div>
                <Badge variant={m.status === 'ACTIVE' ? 'default' : 'secondary'} className="text-xs">
                  {m.status}
                </Badge>
              </div>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="subscription" className="space-y-3">
          {subscription ? (
            <SubscriptionManager
              subscription={subscription}
              plans={plans}
              orgId={organisation.id}
              onUpdate={fetchAll}
            />
          ) : (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <CreditCard className="h-10 w-10 text-muted-foreground mb-3" />
                <p className="font-medium">{t('organisation.noSubscription')}</p>
                <p className="text-sm text-muted-foreground mt-1">{t('organisation.trialPlan')}</p>
              </CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SubscriptionManager({
  subscription,
  plans,
  orgId,
  onUpdate,
}: {
  subscription: Subscription;
  plans: Plan[];
  orgId: string;
  onUpdate: () => void;
}) {
  const [selectedPlan, setSelectedPlan] = useState<string>('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const { t } = usePreferences();

  const currentPlan = subscription.subscription_plans;
  const pendingPlan = plans.find((p) => p.id === subscription.pending_plan_id) || null;
  const isUpgrade = currentPlan && pendingPlan
    ? Number(pendingPlan.monthly_price) > Number(currentPlan.monthly_price)
    : false;

  const handleScheduleChange = async () => {
    if (!selectedPlan) return;
    setLoading(true);
    setError('');
    setMessage('');

    const plan = plans.find((p) => p.id === selectedPlan);
    if (!plan) return;

    const { data: result, error: rpcError } = await supabase.rpc('schedule_plan_change', {
      p_org_id: orgId,
      p_plan_id: selectedPlan,
      p_billing_cycle: billingCycle,
    });

    if (rpcError) {
      setError(rpcError.message);
      setLoading(false);
      return;
    }

    if (result && result.success === false) {
      setError(result.error || t('organisation.scheduleFailed'));
      setLoading(false);
      return;
    }

    setMessage(result?.message || t('organisation.scheduleSuccess'));
    setSelectedPlan('');
    setLoading(false);
    onUpdate();
  };

  const handleCancelPending = async () => {
    setLoading(true);
    setError('');
    setMessage('');

    const { data: result, error: rpcError } = await supabase.rpc('cancel_pending_plan_change', {
      p_org_id: orgId,
    });

    if (rpcError) {
      setError(rpcError.message);
      setLoading(false);
      return;
    }

    if (result && result.success === false) {
      setError(result.error || t('organisation.cancelFailed'));
      setLoading(false);
      return;
    }

    setMessage(result?.message || t('organisation.cancelSuccess'));
    setLoading(false);
    onUpdate();
  };

  const renewsDate = subscription.renews_at ? new Date(subscription.renews_at) : null;
  const daysUntilRenewal = renewsDate ? Math.max(0, Math.ceil((renewsDate.getTime() - Date.now()) / 86400000)) : null;

  return (
    <div className="space-y-3">
      {/* Current plan card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            {t('organisation.currentSubscription')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted-foreground">{t('organisation.plan')}</p>
              <p className="font-medium">{currentPlan?.name || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('common.status')}</p>
              <Badge variant={subscription.status === 'ACTIVE' ? 'default' : 'secondary'}>
                {subscription.status}
              </Badge>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('organisation.billingCycle')}</p>
              <p className="font-medium capitalize">{subscription.billing_cycle}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{t('organisation.started')}</p>
              <p className="font-medium">{new Date(subscription.started_at).toLocaleDateString()}</p>
            </div>
          </div>

          {subscription.status === 'ACTIVE' && renewsDate && (
            <div className="flex items-center gap-2 rounded-lg bg-muted/50 p-3 mt-2">
              <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="text-sm">
                <span className="text-muted-foreground">{t('organisation.renewsOn')} </span>
                <span className="font-medium">{renewsDate.toLocaleDateString()}</span>
                {daysUntilRenewal !== null && (
                  <span className="text-muted-foreground"> {daysUntilRenewal === 1 ? t('organisation.daysLeft.one', { days: daysUntilRenewal }) : t('organisation.daysLeft.other', { days: daysUntilRenewal })}</span>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pending change banner */}
      {pendingPlan && (
        <Card className={cn('border', isUpgrade ? 'border-success/30 bg-success/5' : 'border-warning/30 bg-warning/5')}>
          <CardContent className="pt-4 pb-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg shrink-0', isUpgrade ? 'bg-success/10' : 'bg-warning/10')}>
                  {isUpgrade ? <ArrowUp className="h-5 w-5 text-success" /> : <ArrowDown className="h-5 w-5 text-warning" />}
                </div>
                <div>
                  <p className="font-medium text-sm">
                    {isUpgrade ? t('organisation.upgrade') : t('organisation.downgrade')} {t('organisation.scheduledTo')} <span className="font-semibold">{pendingPlan.name}</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t('organisation.takesEffect', { date: renewsDate?.toLocaleDateString() ?? '' })} <span className="capitalize">{subscription.pending_billing_cycle || billingCycle}</span>.
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t('organisation.newPrice', {
                      currency: pendingPlan.currency,
                      price: (subscription.pending_billing_cycle === 'annual' ? pendingPlan.annual_price : pendingPlan.monthly_price).toLocaleString(),
                      period: subscription.pending_billing_cycle === 'annual' ? t('organisation.period.year') : t('organisation.period.month'),
                    })}
                  </p>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={handleCancelPending} disabled={loading}>
                <X className="h-3.5 w-3.5 mr-1" />{t('common.cancel')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Plan comparison + change selector (only for ACTIVE subscriptions) */}
      {subscription.status === 'ACTIVE' && !pendingPlan && plans.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t('organisation.changePlan')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t('organisation.changePlanHint')}
            </p>

            {/* Plan grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {plans.map((plan) => {
                const isCurrent = plan.id === currentPlan?.id;
                const isSelected = selectedPlan === plan.id;
                const price = billingCycle === 'annual' ? Number(plan.annual_price) : Number(plan.monthly_price);
                return (
                  <button
                    key={plan.id}
                    onClick={() => !isCurrent && setSelectedPlan(plan.id)}
                    disabled={isCurrent}
                    className={cn(
                      'rounded-lg border p-3 text-left transition-colors relative',
                      isCurrent && 'border-primary bg-primary/5 cursor-default',
                      !isCurrent && isSelected && 'border-primary bg-primary/5',
                      !isCurrent && !isSelected && 'border-border hover:bg-muted/50',
                    )}
                  >
                    {isCurrent && (
                      <Badge variant="default" className="absolute top-2 right-2 text-[10px]">{t('organisation.current')}</Badge>
                    )}
                    <p className="font-medium text-sm pr-12">{plan.name}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{plan.description}</p>
                    <p className="text-sm font-medium mt-1">
                      {price === 0 ? t('organisation.free') : `${plan.currency} ${price.toLocaleString()}`}
                      <span className="text-xs text-muted-foreground">/{billingCycle === 'annual' ? t('organisation.period.year') : t('organisation.period.month')}</span>
                    </p>
                    <div className="mt-2 space-y-0.5">
                      {plan.entitlements?.max_animals && (
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Check className="h-3 w-3 text-success" />
                          {plan.entitlements.max_animals.limit === -1
                            ? t('organisation.unlimitedAnimals')
                            : t('organisation.upToAnimals', { limit: plan.entitlements.max_animals.limit })}
                        </p>
                      )}
                      {plan.entitlements?.ai_assistant && (
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Check className="h-3 w-3 text-success" />
                          {plan.entitlements.ai_assistant.limit === -1
                            ? t('organisation.unlimitedAiQueries')
                            : t('organisation.aiQueries', { count: plan.entitlements.ai_assistant.limit })}
                        </p>
                      )}
                      {plan.entitlements?.multi_farm && (
                        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                          <Check className="h-3 w-3 text-success" />
                          {t('organisation.multiFarm')}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Billing cycle toggle */}
            {selectedPlan && (
              <>
                <div className="space-y-2">
                  <p className="text-sm font-medium">{t('organisation.billingCycle')}</p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant={billingCycle === 'monthly' ? 'default' : 'outline'}
                      onClick={() => setBillingCycle('monthly')}
                    >
                      {t('organisation.monthly')}
                    </Button>
                    <Button
                      size="sm"
                      variant={billingCycle === 'annual' ? 'default' : 'outline'}
                      onClick={() => setBillingCycle('annual')}
                    >
                      {t('organisation.annual')}
                    </Button>
                  </div>
                </div>

                {/* Change summary */}
                {(() => {
                  const newPlan = plans.find((p) => p.id === selectedPlan);
                  if (!newPlan || !currentPlan) return null;
                  const newPrice = billingCycle === 'annual' ? Number(newPlan.annual_price) : Number(newPlan.monthly_price);
                  const currentPrice = Number(currentPlan.monthly_price);
                  const isUp = newPrice > currentPrice;
                  return (
                    <div className={cn('rounded-lg border p-3', isUp ? 'border-success/20 bg-success/5' : 'border-warning/20 bg-warning/5')}>
                      <div className="flex items-center gap-2">
                        {isUp ? <ArrowUp className="h-4 w-4 text-success" /> : <ArrowDown className="h-4 w-4 text-warning" />}
                        <p className="text-sm font-medium">
                          {t('organisation.changeSummary', { action: isUp ? t('organisation.upgrade') : t('organisation.downgrade'), from: currentPlan.name, to: newPlan.name })}
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {t('organisation.newPriceEffective', {
                          currency: newPlan.currency,
                          price: newPrice.toLocaleString(),
                          period: billingCycle === 'annual' ? t('organisation.period.year') : t('organisation.period.month'),
                          date: renewsDate?.toLocaleDateString() || t('organisation.nextRenewal'),
                        })}
                      </p>
                    </div>
                  );
                })()}

                {error && <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>}
                {message && <p className="text-sm text-success bg-success/10 rounded-lg px-3 py-2">{message}</p>}

                <Button onClick={handleScheduleChange} disabled={loading || !selectedPlan} className="w-full">
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4 mr-1.5" />}
                  {t('organisation.scheduleChange')}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Trial/expired notice */}
      {(subscription.status === 'TRIAL' || subscription.status === 'EXPIRED') && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="pt-4">
            <p className="text-sm">
              {subscription.status === 'TRIAL'
                ? t('organisation.trialActive')
                : t('organisation.trialExpired')}
            </p>
          </CardContent>
        </Card>
      )}

      {message && !pendingPlan && subscription.status === 'ACTIVE' && (
        <p className="text-sm text-success bg-success/10 rounded-lg px-3 py-2">{message}</p>
      )}
    </div>
  );
}
