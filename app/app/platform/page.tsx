'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Shield, Building2, Users, Loader2, Ban, CheckCircle2, Search, Clock,
  Globe, CreditCard, ClipboardList, AlertTriangle, Eye, RotateCcw, Pencil, Save, X,
  UserPlus, Trash2, Crown, Mail, Phone, MapPin, ArrowUp, Beef, Plus, Minus,
  ShieldCheck, KeyRound, Lock, Sparkles, ExternalLink,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type OrgRow = {
  id: string;
  name: string;
  owner_user_id: string;
  status: string;
  country: string;
  currency: string;
  created_at: string;
};

type PlanRow = {
  id: string;
  name: string;
  description: string;
  monthly_price: number;
  annual_price: number;
  currency: string;
  is_active: boolean;
  entitlements: Record<string, any>;
};

type SubscriptionRow = {
  id: string;
  org_id: string;
  status: string;
  billing_cycle: string;
  started_at: string;
  trial_ends_at: string | null;
  renews_at: string | null;
  payment_method: string | null;
  pending_plan_id: string | null;
  pending_billing_cycle: string | null;
  pending_change_requested_at: string | null;
  subscription_plans: { name: string; monthly_price: number; currency: string } | null;
  organisations: { name: string } | null;
};

type PaymentRow = {
  id: string;
  org_id: string;
  amount: number;
  currency: string;
  payment_method: string;
  status: string;
  billing_cycle: string;
  phone: string | null;
  mpesa_receipt_number: string | null;
  checkout_request_id: string | null;
  created_at: string;
  completed_at: string | null;
  organisations: { name: string } | null;
  subscription_plans: { name: string } | null;
};

type PlatformAuditRow = {
  id: string;
  action: string;
  entity_type: string;
  reason: string;
  created_at: string;
};

type PlatformUserRow = {
  id: string;
  user_id: string;
  platform_role: string;
  created_at: string;
  email?: string;
  two_factor_required?: boolean;
};

type OrgMemberRow = {
  user_id: string;
  email: string;
  role: string;
  org_id: string;
  org_name: string;
  two_factor_required: boolean;
};

type FarmMemberRow = {
  user_id: string;
  email: string;
  role: string;
  farm_id: string;
  farm_name: string;
  two_factor_required: boolean;
};

const platformRoleLabels: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  PLATFORM_SUPPORT: 'Support',
  PLATFORM_BILLING: 'Billing',
  PLATFORM_OPERATIONS: 'Operations',
  PLATFORM_ANALYST: 'Analyst',
};

export default function PlatformAdminPage() {
  const { isPlatformAdmin, platformRole, setFarm, refreshFarms } = useFarm();
  const { user } = useAuth();
  const router = useRouter();
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [paymentFilter, setPaymentFilter] = useState<string>('ALL');
  const [auditLog, setAuditLog] = useState<PlatformAuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stats, setStats] = useState({ totalOrgs: 0, activeOrgs: 0, totalFarms: 0, totalUsers: 0, activeSubs: 0, trialSubs: 0, expiredSubs: 0, totalRevenue: 0 });
  const [statsLoading, setStatsLoading] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportOrg, setSupportOrg] = useState<OrgRow | null>(null);
  const [supportReason, setSupportReason] = useState('');
  const [editPlan, setEditPlan] = useState<PlanRow | null>(null);
  const [editPlanLoading, setEditPlanLoading] = useState(false);
  const [editPlanError, setEditPlanError] = useState('');
  const [deletePlan, setDeletePlan] = useState<PlanRow | null>(null);
  const [deletePlanLoading, setDeletePlanLoading] = useState(false);
  const [reinstateSub, setReinstateSub] = useState<SubscriptionRow | null>(null);
  const [reinstateLoading, setReinstateLoading] = useState(false);
  const [reinstateReason, setReinstateReason] = useState('');
  const [platformUsers, setPlatformUsers] = useState<PlatformUserRow[]>([]);
  const [orgMembers2fa, setOrgMembers2fa] = useState<OrgMemberRow[]>([]);
  const [farmMembers2fa, setFarmMembers2fa] = useState<FarmMemberRow[]>([]);
  const [addPlatformUserOpen, setAddPlatformUserOpen] = useState(false);
  const [newPlatformEmail, setNewPlatformEmail] = useState('');
  const [newPlatformRole, setNewPlatformRole] = useState('PLATFORM_SUPPORT');
  const [platformUserLoading, setPlatformUserLoading] = useState(false);
  const [platformUserError, setPlatformUserError] = useState('');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [orgsRes, plansRes, auditRes, platformUsersRes, subsRes, paymentsRes, orgMembersRes, farmMembersRes] = await Promise.all([
      supabase.from('organisations').select('*').order('created_at', { ascending: false }),
      supabase.from('subscription_plans').select('*').order('monthly_price', { ascending: true }),
      supabase.from('platform_audit_log').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.rpc('get_platform_users_with_email'),
      supabase.from('org_subscriptions').select('*, subscription_plans!org_subscriptions_plan_id_fkey(name, monthly_price, currency), organisations(name)').order('started_at', { ascending: false }),
      supabase.from('payments').select('*, organisations(name), subscription_plans!payments_plan_id_fkey(name)').order('created_at', { ascending: false }).limit(100),
      supabase.rpc('get_org_members_with_2fa'),
      supabase.rpc('get_farm_members_with_2fa'),
    ]);

    if (orgMembersRes.error) console.error('Org members 2FA query error:', orgMembersRes.error.message);
    if (farmMembersRes.error) console.error('Farm members 2FA query error:', farmMembersRes.error.message);

    if (orgsRes.error) console.error('Platform orgs query error:', orgsRes.error.message);
    if (subsRes.error) console.error('Platform subs query error:', subsRes.error.message);
    if (paymentsRes.error) console.error('Platform payments query error:', paymentsRes.error.message);
    if (auditRes.error) console.error('Platform audit query error:', auditRes.error.message);
    if (platformUsersRes.error) console.error('Platform users query error:', platformUsersRes.error.message);

    setOrgs(orgsRes.data || []);
    setPlans(plansRes.data || []);
    setAuditLog(auditRes.data || []);
    setPlatformUsers(platformUsersRes.data || []);
    setSubscriptions(subsRes.data || []);
    setPayments(paymentsRes.data || []);
    setOrgMembers2fa(orgMembersRes.data || []);
    setFarmMembers2fa(farmMembersRes.data || []);

    // Fetch platform stats via SECURITY DEFINER function (bypasses RLS)
    setStatsLoading(true);
    const { data: platformStatsRaw, error: statsErr } = await supabase.rpc('get_platform_stats');
    if (statsErr) {
      console.error('Platform stats error:', statsErr.message);
    }
    const platformStats = Array.isArray(platformStatsRaw) ? platformStatsRaw[0] : platformStatsRaw;
    if (platformStats) {
      setStats({
        totalOrgs: platformStats.total_orgs || 0,
        activeOrgs: platformStats.active_orgs || 0,
        totalFarms: platformStats.total_farms || 0,
        totalUsers: platformStats.total_users || 0,
        activeSubs: platformStats.active_subs || 0,
        trialSubs: platformStats.trial_subs || 0,
        expiredSubs: platformStats.expired_subs || 0,
        totalRevenue: Number(platformStats.total_revenue) || 0,
      });
    }
    setStatsLoading(false);
    setLoading(false);
  }, []);

  useEffect(() => { if (isPlatformAdmin) fetchAll(); }, [fetchAll, isPlatformAdmin]);

  if (!isPlatformAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Shield className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="font-display text-xl font-semibold mb-2">Platform Access Required</h2>
        <p className="text-muted-foreground">This area is restricted to Dairiq platform administrators.</p>
      </div>
    );
  }

  const filteredOrgs = orgs.filter((o) =>
    o.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleSuspendOrg = async (orgId: string, currentStatus: string) => {
    const newStatus = currentStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await supabase.from('organisations').update({ status: newStatus }).eq('id', orgId);
    await supabase.from('platform_audit_log').insert({
      user_id: user?.id,
      action: newStatus === 'SUSPENDED' ? 'ORG_SUSPENDED' : 'ORG_REACTIVATED',
      entity_type: 'organisation',
      entity_id: orgId,
      reason: `Status changed to ${newStatus}`,
    });
    fetchAll();
  };

  const handleReinstateSubscription = async () => {
    if (!reinstateSub || !user) return;
    setReinstateLoading(true);
    const renewsAt = new Date(Date.now() + 30 * 86400000).toISOString();
    await supabase.from('org_subscriptions').update({
      status: 'ACTIVE',
      renews_at: renewsAt,
      cancelled_at: null,
    }).eq('id', reinstateSub.id);
    await supabase.from('platform_audit_log').insert({
      user_id: user.id,
      action: 'SUBSCRIPTION_REINSTATED',
      entity_type: 'org_subscriptions',
      entity_id: reinstateSub.id,
      reason: reinstateReason.trim() || 'Subscription reinstated by platform admin',
      new_value: JSON.stringify({ status: 'ACTIVE', renews_at: renewsAt }),
    });
    setReinstateSub(null);
    setReinstateReason('');
    setReinstateLoading(false);
    fetchAll();
  };

  const handleSavePlan = async () => {
    if (!editPlan || !user) return;
    setEditPlanLoading(true);
    setEditPlanError('');

    if (!editPlan.name.trim()) {
      setEditPlanError('Plan name is required.');
      setEditPlanLoading(false);
      return;
    }

    const payload = {
      name: editPlan.name.trim(),
      description: editPlan.description,
      monthly_price: editPlan.monthly_price,
      annual_price: editPlan.annual_price,
      is_active: editPlan.is_active,
      entitlements: editPlan.entitlements,
    };

    let result;
    if (editPlan.id) {
      result = await supabase.from('subscription_plans').update(payload).eq('id', editPlan.id);
    } else {
      result = await supabase.from('subscription_plans').insert({ ...payload, currency: editPlan.currency || 'KES' });
    }
    if (result.error) {
      setEditPlanError(result.error.message);
      setEditPlanLoading(false);
      return;
    }
    await supabase.from('platform_audit_log').insert({
      user_id: user.id,
      action: editPlan.id ? 'PLAN_UPDATED' : 'PLAN_CREATED',
      entity_type: 'subscription_plans',
      entity_id: editPlan.id || null,
      reason: `${editPlan.id ? 'Updated' : 'Created'} plan "${editPlan.name}" — monthly: ${editPlan.monthly_price}, annual: ${editPlan.annual_price}`,
      new_value: JSON.stringify(payload),
    });
    setEditPlan(null);
    setEditPlanLoading(false);
    fetchAll();
  };

  const handleDeletePlan = async () => {
    if (!deletePlan || !user) return;
    setDeletePlanLoading(true);
    const { error } = await supabase.from('subscription_plans').delete().eq('id', deletePlan.id);
    if (error) {
      toast.error('Failed to delete plan: ' + error.message);
      setDeletePlanLoading(false);
      return;
    }
    await supabase.from('platform_audit_log').insert({
      user_id: user.id,
      action: 'PLAN_DELETED',
      entity_type: 'subscription_plans',
      entity_id: deletePlan.id,
      reason: `Deleted plan "${deletePlan.name}"`,
    });
    toast.success(`Plan "${deletePlan.name}" deleted`);
    setDeletePlan(null);
    setDeletePlanLoading(false);
    fetchAll();
  };

  const handleStartSupport = async () => {
    if (!supportOrg || !user || !supportReason.trim()) return;
    const expires = new Date();
    expires.setHours(expires.getHours() + 1);
    await supabase.from('support_sessions').insert({
      platform_user_id: user.id,
      org_id: supportOrg.id,
      reason: supportReason.trim(),
      status: 'ACTIVE',
      expires_at: expires.toISOString(),
    });
    await supabase.from('platform_audit_log').insert({
      user_id: user.id,
      action: 'SUPPORT_ACCESS_STARTED',
      entity_type: 'organisation',
      entity_id: supportOrg.id,
      reason: supportReason.trim(),
    });
    setSupportOpen(false);
    setSupportOrg(null);
    setSupportReason('');
    // Reload farms so the new support session is detected, then switch to a farm in this org
    await refreshFarms();
    const { data: orgFarms } = await supabase
      .from('farms')
      .select('id, name, location, country, currency, org_id')
      .eq('org_id', supportOrg.id)
      .limit(1);
    if (orgFarms && orgFarms.length > 0) {
      await setFarm(orgFarms[0]);
    }
    router.push('/app/dashboard');
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Globe className="h-6 w-6 text-primary" />
          Platform Administration
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Dairiq platform control centre — {platformRoleLabels[platformRole || ''] || platformRole}
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Organisations</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.totalOrgs}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Beef className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Farms</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.totalFarms}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-success" />
            <p className="text-xs font-medium text-muted-foreground">Active Subs</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.activeSubs}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-warning" />
            <p className="text-xs font-medium text-muted-foreground">Trials</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.trialSubs}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Users</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.totalUsers}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">Revenue</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : `KES ${stats.totalRevenue.toLocaleString()}`}</p>
        </Card>
      </div>

      <Tabs defaultValue="organisations">
        <TabsList>
          <TabsTrigger value="organisations">Organisations</TabsTrigger>
          <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
          <TabsTrigger value="plans">Plans</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="superusers">Super Users</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="site-settings">Site Settings</TabsTrigger>
          <TabsTrigger value="audit">Audit</TabsTrigger>
        </TabsList>

        {/* Organisations */}
        <TabsContent value="organisations" className="space-y-3">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search organisations..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="max-w-xs"
            />
          </div>

          {loading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : filteredOrgs.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No organisations found.</CardContent></Card>
          ) : (
            filteredOrgs.map((org) => (
              <Card key={org.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{org.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <Badge
                        variant={org.status === 'ACTIVE' ? 'default' : org.status === 'SUSPENDED' ? 'destructive' : 'secondary'}
                        className="text-xs"
                      >
                        {org.status}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{org.country || '—'}</span>
                      <span className="text-xs text-muted-foreground">
                        Created {new Date(org.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setSupportOrg(org); setSupportOpen(true); }}
                    >
                      <Eye className="h-3.5 w-3.5 mr-1" />
                      Support
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSuspendOrg(org.id, org.status)}
                    >
                      {org.status === 'ACTIVE' ? (
                        <><Ban className="h-3.5 w-3.5 mr-1" />Suspend</>
                      ) : (
                        <><CheckCircle2 className="h-3.5 w-3.5 mr-1" />Reactivate</>
                      )}
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        {/* Subscriptions */}
        <TabsContent value="subscriptions" className="space-y-3">
          {loading ? (
            <div className="space-y-2">
              {[...Array(3)].map((_, i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}
            </div>
          ) : subscriptions.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No subscriptions yet.</CardContent></Card>
          ) : (
            subscriptions.map((sub) => {
              const pendingPlan = plans.find((p) => p.id === sub.pending_plan_id);
              return (
              <Card key={sub.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">
                      {sub.organisations?.name || 'Unknown org'}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <Badge
                        variant={sub.status === 'ACTIVE' ? 'default' : sub.status === 'TRIAL' ? 'secondary' : sub.status === 'EXPIRED' ? 'destructive' : 'outline'}
                        className="text-xs"
                      >
                        {sub.status}
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        {sub.subscription_plans?.name || 'No plan'}
                      </Badge>
                      <span className="text-xs text-muted-foreground capitalize">{sub.billing_cycle}</span>
                      {sub.subscription_plans && (
                        <span className="text-xs text-muted-foreground">
                          {sub.subscription_plans.currency} {sub.subscription_plans.monthly_price.toLocaleString()}/mo
                        </span>
                      )}
                      {sub.trial_ends_at && sub.status === 'TRIAL' && (
                        <span className="text-xs text-muted-foreground">
                          Trial ends {new Date(sub.trial_ends_at).toLocaleDateString()}
                        </span>
                      )}
                      {sub.renews_at && sub.status === 'ACTIVE' && (
                        <span className="text-xs text-muted-foreground">
                          Renews {new Date(sub.renews_at).toLocaleDateString()}
                        </span>
                      )}
                      {sub.pending_plan_id && (
                        <Badge variant="outline" className="text-xs text-warning border-warning/30">
                          <ArrowUp className="h-3 w-3 mr-0.5" />
                          Pending: {pendingPlan?.name || 'Plan change'}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {sub.status === 'TRIAL' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          const { error } = await supabase.from('org_subscriptions').update({
                            trial_ends_at: new Date(Date.now() + 14 * 86400000).toISOString(),
                          }).eq('id', sub.id);
                          if (error) { toast.error('Failed to extend trial: ' + error.message); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'TRIAL_EXTENDED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Extended trial by 14 days for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success('Trial extended by 14 days');
                          fetchAll();
                        }}
                      >
                        Extend Trial
                      </Button>
                    )}
                    {sub.status === 'EXPIRED' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          const { error } = await supabase.from('org_subscriptions').update({
                            status: 'TRIAL',
                            trial_ends_at: new Date(Date.now() + 7 * 86400000).toISOString(),
                          }).eq('id', sub.id);
                          if (error) { toast.error('Failed to grant extension: ' + error.message); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'TRIAL_GRANTED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Granted 7-day extension for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success('7-day extension granted');
                          fetchAll();
                        }}
                      >
                        Grant 7-day Extension
                      </Button>
                    )}
                    {sub.pending_plan_id && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-warning hover:text-warning"
                        onClick={async () => {
                          const { error } = await supabase.from('org_subscriptions').update({
                            pending_plan_id: null,
                            pending_billing_cycle: null,
                            pending_change_requested_at: null,
                          }).eq('id', sub.id);
                          if (error) { toast.error('Failed to clear pending change: ' + error.message); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'PENDING_CHANGE_CLEARED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Cleared pending plan change for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success('Pending change cleared');
                          fetchAll();
                        }}
                      >
                        Clear Pending
                      </Button>
                    )}
                    {(sub.status === 'CANCELLED' || sub.status === 'EXPIRED') && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-success hover:text-success"
                        onClick={() => { setReinstateSub(sub); setReinstateReason(''); }}
                      >
                        <RotateCcw className="h-3.5 w-3.5 mr-1" />
                        Reinstate
                      </Button>
                    )}
                    {sub.status !== 'CANCELLED' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={async () => {
                          const { error } = await supabase.from('org_subscriptions').update({
                            status: 'CANCELLED',
                            cancelled_at: new Date().toISOString(),
                          }).eq('id', sub.id);
                          if (error) { toast.error('Failed to cancel subscription: ' + error.message); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'SUBSCRIPTION_CANCELLED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Cancelled subscription for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success('Subscription cancelled');
                          fetchAll();
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
              );
            })
          )}
        </TabsContent>

        {/* Plans */}
        <TabsContent value="plans" className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => { setEditPlan({ id: '', name: '', description: '', monthly_price: 0, annual_price: 0, currency: 'KES', is_active: true, entitlements: {} } as PlanRow); setEditPlanError(''); }}>
              <Pencil className="h-4 w-4 mr-1.5" />
              New Plan
            </Button>
          </div>
          {plans.map((plan) => (
            <Card key={plan.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-medium">{plan.name}</p>
                    <Badge variant={plan.is_active ? 'default' : 'secondary'} className="text-xs">
                      {plan.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground mt-0.5">{plan.description}</p>
                  <div className="flex items-center gap-4 mt-2">
                    <span className="text-sm font-medium">{plan.currency} {plan.monthly_price.toLocaleString()}/mo</span>
                    <span className="text-sm text-muted-foreground">{plan.currency} {plan.annual_price.toLocaleString()}/yr</span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setEditPlan({ ...plan }); setEditPlanError(''); }}
                    >
                      <Pencil className="h-3.5 w-3.5 mr-1" />
                      Edit Plan
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeletePlan(plan)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-medium text-muted-foreground mb-1">ENTITLEMENTS</p>
                    <div className="space-y-0.5">
                      {Object.entries(plan.entitlements || {}).map(([key, val]: [string, any]) => (
                        <p key={key} className="text-xs text-muted-foreground">
                          {key}: {val.enabled ? '✓' : '✕'} {val.limit > 0 ? `(${val.limit} ${val.unit})` : val.limit === -1 ? '(unlimited)' : ''}
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </TabsContent>

        {/* Payments */}
        <TabsContent value="payments" className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            {['ALL', 'COMPLETED', 'PENDING', 'FAILED', 'CANCELLED'].map((f) => (
              <Button
                key={f}
                size="sm"
                variant={paymentFilter === f ? 'default' : 'outline'}
                onClick={() => setPaymentFilter(f)}
              >
                {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
              </Button>
            ))}
          </div>
          {(() => {
            const filtered = paymentFilter === 'ALL' ? payments : payments.filter((p) => p.status === paymentFilter);
            if (filtered.length === 0) {
              return <Card><CardContent className="py-12 text-center text-muted-foreground">No {paymentFilter !== 'ALL' ? paymentFilter.toLowerCase() : ''} payments found.</CardContent></Card>;
            }
            return filtered.map((pay) => (
              <Card key={pay.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium truncate">
                      {pay.organisations?.name || 'Unknown org'}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <Badge
                        variant={pay.status === 'COMPLETED' ? 'default' : pay.status === 'FAILED' || pay.status === 'CANCELLED' ? 'destructive' : 'secondary'}
                        className="text-xs"
                      >
                        {pay.status}
                      </Badge>
                      <Badge variant="outline" className="text-xs capitalize">{pay.payment_method}</Badge>
                      {pay.subscription_plans?.name && (
                        <span className="text-xs text-muted-foreground">{pay.subscription_plans.name}</span>
                      )}
                      <span className="text-xs text-muted-foreground capitalize">{pay.billing_cycle}</span>
                      {pay.phone && (
                        <span className="text-xs text-muted-foreground">{pay.phone}</span>
                      )}
                      {pay.mpesa_receipt_number && (
                        <span className="text-xs text-muted-foreground">Receipt: {pay.mpesa_receipt_number}</span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {new Date(pay.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    {pay.checkout_request_id && (
                      <p className="text-xs text-muted-foreground mt-1">Checkout: {pay.checkout_request_id}</p>
                    )}
                  </div>
                  <p className="font-display font-bold text-sm shrink-0">
                    {pay.currency} {Number(pay.amount).toLocaleString()}
                  </p>
                </div>
              </Card>
            ));
          })()}
        </TabsContent>

        {/* Super Users */}
        <TabsContent value="superusers" className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">Manage platform administrators. Only Super Admins can add or remove other admins.</p>
            </div>
            {platformRole === 'SUPER_ADMIN' && (
              <Button size="sm" onClick={() => { setAddPlatformUserOpen(true); setNewPlatformEmail(''); setNewPlatformRole('PLATFORM_SUPPORT'); setPlatformUserError(''); }}>
                <UserPlus className="h-4 w-4 mr-1.5" />
                Add Platform User
              </Button>
            )}
          </div>
          {platformUsers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No platform users found.</CardContent></Card>
          ) : (
            platformUsers.map((pu) => (
              <Card key={pu.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      {pu.platform_role === 'SUPER_ADMIN' ? (
                        <Crown className="h-5 w-5 text-warning" />
                      ) : (
                        <Shield className="h-5 w-5 text-primary" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{pu.email || `User ${pu.user_id.slice(0, 8)}`}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge
                          variant={pu.platform_role === 'SUPER_ADMIN' ? 'default' : 'secondary'}
                          className="text-xs"
                        >
                          {platformRoleLabels[pu.platform_role] || pu.platform_role}
                        </Badge>
                        {pu.user_id === user?.id && (
                          <Badge variant="outline" className="text-xs">You</Badge>
                        )}
                        <span className="text-xs text-muted-foreground">
                          Added {new Date(pu.created_at).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  </div>
                  {platformRole === 'SUPER_ADMIN' && pu.user_id !== user?.id && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      disabled={pu.platform_role === 'SUPER_ADMIN'}
                      onClick={async () => {
                        const { error } = await supabase.from('platform_users').delete().eq('id', pu.id);
                        if (error) {
                          setPlatformUserError(error.message);
                          return;
                        }
                        await supabase.from('platform_audit_log').insert({
                          user_id: user?.id,
                          action: 'PLATFORM_USER_REMOVED',
                          entity_type: 'platform_users',
                          entity_id: pu.id,
                          reason: `Removed ${pu.email || pu.user_id} (${pu.platform_role})`,
                        });
                        fetchAll();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Remove
                    </Button>
                  )}
                </div>
              </Card>
            ))
          )}
          {platformUserError && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
              <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
              <p className="text-sm text-destructive">{platformUserError}</p>
            </div>
          )}
        </TabsContent>

        {/* Security — 2FA Management */}
        <TabsContent value="security" className="space-y-3">
          <PlatformSecurityTab
            platformUsers={platformUsers}
            orgMembers={orgMembers2fa}
            farmMembers={farmMembers2fa}
            platformRole={platformRole}
            onRefresh={fetchAll}
          />
        </TabsContent>

        {/* Site Settings */}
        <TabsContent value="site-settings" className="space-y-3">
          <ContactSettings />
        </TabsContent>

        {/* Platform Audit */}
        <TabsContent value="audit" className="space-y-3">
          {auditLog.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <ClipboardList className="h-10 w-10 text-muted-foreground mb-3" />
                <p className="font-medium">No platform audit entries yet</p>
              </CardContent>
            </Card>
          ) : (
            auditLog.map((entry) => (
              <Card key={entry.id} className="p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted shrink-0">
                    <ClipboardList className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-xs">{entry.action}</Badge>
                      {entry.entity_type && <Badge variant="secondary" className="text-xs">{entry.entity_type}</Badge>}
                    </div>
                    {entry.reason && <p className="text-sm text-muted-foreground mt-1">{entry.reason}</p>}
                    <p className="text-xs text-muted-foreground mt-1">
                      {new Date(entry.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>
              </Card>
            ))
          )}
        </TabsContent>
      </Tabs>

      {/* Add Platform User Dialog */}
      <Dialog open={addPlatformUserOpen} onOpenChange={setAddPlatformUserOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" />
              Add Platform User
            </DialogTitle>
            <DialogDescription>
              Grant platform access to an existing user. The user must have a DairiQ account with this email.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="platform-email">User Email</Label>
              <Input
                id="platform-email"
                type="email"
                value={newPlatformEmail}
                onChange={(e) => setNewPlatformEmail(e.target.value)}
                placeholder="admin@dairiq.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="platform-role">Platform Role</Label>
              <Select value={newPlatformRole} onValueChange={setNewPlatformRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PLATFORM_SUPPORT">Support — view orgs, start support sessions</SelectItem>
                  <SelectItem value="PLATFORM_BILLING">Billing — manage plans & subscriptions</SelectItem>
                  <SelectItem value="PLATFORM_OPERATIONS">Operations — manage orgs & farms</SelectItem>
                  <SelectItem value="PLATFORM_ANALYST">Analyst — view-only access to all data</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Super Admin role cannot be assigned here. Only the existing Super Admin can promote users.</p>
            </div>
            {platformUserError && (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
                <p className="text-sm text-destructive">{platformUserError}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddPlatformUserOpen(false)}>Cancel</Button>
            <Button
              onClick={async () => {
                if (!newPlatformEmail.trim() || !user) return;
                setPlatformUserLoading(true);
                setPlatformUserError('');
                const { data: userId, error: rpcErr } = await supabase.rpc('get_user_id_by_email', { user_email: newPlatformEmail.trim().toLowerCase() });
                if (rpcErr || !userId) {
                  setPlatformUserError('No user found with that email. The person must create a DairiQ account first.');
                  setPlatformUserLoading(false);
                  return;
                }
                const { error: insertErr } = await supabase.from('platform_users').insert({
                  user_id: userId,
                  platform_role: newPlatformRole,
                });
                if (insertErr) {
                  setPlatformUserError(insertErr.message);
                  setPlatformUserLoading(false);
                  return;
                }
                await supabase.from('platform_audit_log').insert({
                  user_id: user.id,
                  action: 'PLATFORM_USER_ADDED',
                  entity_type: 'platform_users',
                  reason: `Added ${newPlatformEmail.trim()} as ${newPlatformRole}`,
                });
                setAddPlatformUserOpen(false);
                setNewPlatformEmail('');
                setPlatformUserLoading(false);
                fetchAll();
              }}
              disabled={platformUserLoading || !newPlatformEmail.trim()}
            >
              {platformUserLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4 mr-1.5" />}
              Add User
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reinstate Subscription Dialog */}
      <Dialog open={!!reinstateSub} onOpenChange={(open) => !open && setReinstateSub(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-success" />
              Reinstate Subscription
            </DialogTitle>
            <DialogDescription>
              Reinstate the subscription for {reinstateSub?.organisations?.name || 'this organisation'}. The subscription will be set to ACTIVE with a 30-day renewal period.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-lg bg-success/5 border border-success/20 p-3">
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <span>Current status: <Badge variant="destructive" className="text-xs ml-1">{reinstateSub?.status}</Badge></span>
              </div>
              <p className="text-xs text-muted-foreground mt-2">After reinstating, the subscription will be ACTIVE and will renew in 30 days.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reinstate-reason">Reason for reinstatement</Label>
              <Input
                id="reinstate-reason"
                value={reinstateReason}
                onChange={(e) => setReinstateReason(e.target.value)}
                placeholder="Customer requested reinstatement after payment..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReinstateSub(null)}>Cancel</Button>
            <Button onClick={handleReinstateSubscription} disabled={reinstateLoading}>
              {reinstateLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4 mr-1.5" />}
              Reinstate Subscription
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Plan Dialog */}
      <Dialog open={!!editPlan} onOpenChange={(open) => !open && setEditPlan(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-5 w-5 text-primary" />
              {editPlan?.id ? `Edit Plan — ${editPlan.name}` : 'Create New Plan'}
            </DialogTitle>
            <DialogDescription>
              Edit the plan name, pricing, description, and feature entitlements. Changes appear on the pricing page immediately.
            </DialogDescription>
          </DialogHeader>
          {editPlan && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="plan-name">Plan Name</Label>
                  <Input
                    id="plan-name"
                    value={editPlan.name}
                    onChange={(e) => setEditPlan({ ...editPlan, name: e.target.value })}
                    placeholder="Professional"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="plan-currency">Currency</Label>
                  <Select
                    value={editPlan.currency || 'KES'}
                    onValueChange={(val) => setEditPlan({ ...editPlan, currency: val })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="KES">KES (KSh)</SelectItem>
                      <SelectItem value="UGX">UGX</SelectItem>
                      <SelectItem value="TZS">TZS</SelectItem>
                      <SelectItem value="RWF">RWF</SelectItem>
                      <SelectItem value="NGN">NGN</SelectItem>
                      <SelectItem value="USD">USD</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="plan-desc">Description</Label>
                <Input
                  id="plan-desc"
                  value={editPlan.description}
                  onChange={(e) => setEditPlan({ ...editPlan, description: e.target.value })}
                  placeholder="For growing dairy operations"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="plan-monthly">Monthly Price</Label>
                  <Input
                    id="plan-monthly"
                    type="number"
                    value={editPlan.monthly_price}
                    onChange={(e) => setEditPlan({ ...editPlan, monthly_price: parseFloat(e.target.value) || 0 })}
                    min={0}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="plan-annual">Annual Price</Label>
                  <Input
                    id="plan-annual"
                    type="number"
                    value={editPlan.annual_price}
                    onChange={(e) => setEditPlan({ ...editPlan, annual_price: parseFloat(e.target.value) || 0 })}
                    min={0}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="plan-active"
                  type="checkbox"
                  checked={editPlan.is_active}
                  onChange={(e) => setEditPlan({ ...editPlan, is_active: e.target.checked })}
                  className="h-4 w-4"
                />
                <Label htmlFor="plan-active" className="cursor-pointer">Plan is active (visible on pricing page)</Label>
              </div>

              {/* Entitlements Editor */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Plan Features (Entitlements)</Label>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const newKey = `feature_${Date.now()}`;
                      setEditPlan({
                        ...editPlan,
                        entitlements: {
                          ...editPlan.entitlements,
                          [newKey]: { enabled: true, limit: 0, unit: '' },
                        },
                      });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Add Feature
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  These features appear as bullet points on the pricing page. Set limit to -1 for unlimited, 0 for no limit display.
                </p>
                <div className="space-y-2">
                  {Object.entries(editPlan.entitlements || {}).map(([key, val]: [string, any]) => (
                    <div key={key} className="flex items-start gap-2 rounded-lg border border-border p-3">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <Input
                            value={key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                            onChange={(e) => {
                              const newKey = e.target.value.toLowerCase().replace(/\s+/g, '_');
                              const updated = { ...editPlan.entitlements };
                              delete updated[key];
                              updated[newKey] = val;
                              setEditPlan({ ...editPlan, entitlements: updated });
                            }}
                            placeholder="Feature name"
                            className="text-sm"
                          />
                          <label className="flex items-center gap-1 text-xs text-muted-foreground shrink-0">
                            <input
                              type="checkbox"
                              checked={val.enabled !== false}
                              onChange={(e) => {
                                setEditPlan({
                                  ...editPlan,
                                  entitlements: {
                                    ...editPlan.entitlements,
                                    [key]: { ...val, enabled: e.target.checked },
                                  },
                                });
                              }}
                              className="h-3.5 w-3.5"
                            />
                            On
                          </label>
                        </div>
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            value={val.limit ?? 0}
                            onChange={(e) => {
                              setEditPlan({
                                ...editPlan,
                                entitlements: {
                                  ...editPlan.entitlements,
                                  [key]: { ...val, limit: parseInt(e.target.value) || 0 },
                                },
                              });
                            }}
                            placeholder="Limit (-1 = unlimited)"
                            className="text-sm w-40"
                          />
                          <Input
                            value={val.unit || ''}
                            onChange={(e) => {
                              setEditPlan({
                                ...editPlan,
                                entitlements: {
                                  ...editPlan.entitlements,
                                  [key]: { ...val, unit: e.target.value },
                                },
                              });
                            }}
                            placeholder="Unit (e.g. animals, farms, requests)"
                            className="text-sm flex-1"
                          />
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive shrink-0"
                        onClick={() => {
                          const updated = { ...editPlan.entitlements };
                          delete updated[key];
                          setEditPlan({ ...editPlan, entitlements: updated });
                        }}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  {Object.keys(editPlan.entitlements || {}).length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4 border border-dashed border-border rounded-lg">
                      No features yet. Click "Add Feature" to create one.
                    </p>
                  )}
                </div>
              </div>

              {editPlanError && (
                <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                  <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
                  <p className="text-sm text-destructive">{editPlanError}</p>
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditPlan(null)}>Cancel</Button>
            <Button onClick={handleSavePlan} disabled={editPlanLoading || !editPlan?.name}>
              {editPlanLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
              {editPlan?.id ? 'Save Changes' : 'Create Plan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Plan Confirmation Dialog */}
      <Dialog open={!!deletePlan} onOpenChange={(open) => !open && setDeletePlan(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-destructive" />
              Delete Plan
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the <strong>{deletePlan?.name}</strong> plan? This cannot be undone.
              Existing subscriptions on this plan will remain active but cannot be changed to this plan again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletePlan(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDeletePlan} disabled={deletePlanLoading}>
              {deletePlanLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1.5" />}
              Delete Plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Support Mode Dialog */}
      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning" />
              Start Support Session
            </DialogTitle>
            <DialogDescription>
              You are about to enter {supportOrg?.name} in Support Mode. This will be time-limited to 1 hour and fully audited.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="support-reason">Reason for support access *</Label>
              <Input
                id="support-reason"
                value={supportReason}
                onChange={(e) => setSupportReason(e.target.value)}
                placeholder="Investigating sync issue..."
                required
              />
            </div>
            <div className="rounded-lg bg-warning/5 border border-warning/20 p-3">
              <p className="text-xs text-muted-foreground">
                A persistent banner will be shown during the support session. All actions will be recorded in the platform audit log. The session will automatically expire after 1 hour.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSupportOpen(false)}>Cancel</Button>
            <Button onClick={handleStartSupport} disabled={!supportReason.trim()}>
              Start Support Session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ContactSettings() {
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [helpUrl, setHelpUrl] = useState('');
  const [fromEmail, setFromEmail] = useState('');
  const [promoEnabled, setPromoEnabled] = useState(false);
  const [promoText, setPromoText] = useState('');
  const [promoLinkUrl, setPromoLinkUrl] = useState('');
  const [promoLinkLabel, setPromoLinkLabel] = useState('');
  const [promoStartAt, setPromoStartAt] = useState('');
  const [promoEndAt, setPromoEndAt] = useState('');
  const [autoLogoutMinutes, setAutoLogoutMinutes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from('site_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }
      if (data) {
        setEmail(data.contact_email || '');
        setPhone(data.contact_phone || '');
        setAddress(data.office_address || '');
        setHelpUrl(data.help_centre_url || '');
        setFromEmail(data.from_email || '');
        setPromoEnabled(data.promo_enabled || false);
        setPromoText(data.promo_text || '');
        setPromoLinkUrl(data.promo_link_url || '');
        setPromoLinkLabel(data.promo_link_label || '');
        setPromoStartAt(data.promo_start_at ? data.promo_start_at.slice(0, 16) : '');
        setPromoEndAt(data.promo_end_at ? data.promo_end_at.slice(0, 16) : '');
        setAutoLogoutMinutes(data.auto_logout_minutes || 0);
      }
      setLoading(false);
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaved(false);

    const { error: upsertError } = await supabase
      .from('site_settings')
      .upsert({
        id: 1,
        contact_email: email,
        contact_phone: phone,
        office_address: address,
        help_centre_url: helpUrl,
        from_email: fromEmail,
        promo_enabled: promoEnabled,
        promo_text: promoText,
        promo_link_url: promoLinkUrl,
        promo_link_label: promoLinkLabel,
        promo_start_at: promoStartAt ? new Date(promoStartAt).toISOString() : null,
        promo_end_at: promoEndAt ? new Date(promoEndAt).toISOString() : null,
        auto_logout_minutes: autoLogoutMinutes,
      });

    if (upsertError) {
      setError(upsertError.message);
    } else {
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    }
    setSaving(false);
  };

  if (loading) {
    return (
      <Card className="p-8">
        <div className="space-y-3">
          <div className="h-6 w-48 bg-muted animate-pulse rounded" />
          <div className="h-10 bg-muted animate-pulse rounded" />
          <div className="h-10 bg-muted animate-pulse rounded" />
          <div className="h-20 bg-muted animate-pulse rounded" />
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Promo Banner Management */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Promo Banner
          </CardTitle>
          <CardDescription>
            Configure the promotional banner shown at the top of the landing page. Visitors can dismiss it per browser session.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <p className="font-medium text-sm">Show banner on landing page</p>
                <p className="text-xs text-muted-foreground mt-0.5">When enabled, the banner appears for all visitors.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={promoEnabled}
                onClick={() => setPromoEnabled(!promoEnabled)}
                className={cn(
                  'relative inline-flex h-6 w-11 items-center rounded-full transition-colors',
                  promoEnabled ? 'bg-primary' : 'bg-muted',
                )}
              >
                <span className={cn(
                  'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                  promoEnabled ? 'translate-x-5' : 'translate-x-0.5',
                )} />
              </button>
            </div>

            {promoEnabled && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="promo-text">Banner message</Label>
                  <Input
                    id="promo-text"
                    value={promoText}
                    onChange={(e) => setPromoText(e.target.value)}
                    placeholder="Coming Soon: Feed & Inventory Management with automatic low-stock alerts"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="promo-link-label">Link button text (optional)</Label>
                    <Input
                      id="promo-link-label"
                      value={promoLinkLabel}
                      onChange={(e) => setPromoLinkLabel(e.target.value)}
                      placeholder="Learn more"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="promo-link-url">Link URL (optional)</Label>
                    <Input
                      id="promo-link-url"
                      value={promoLinkUrl}
                      onChange={(e) => setPromoLinkUrl(e.target.value)}
                      placeholder="/features"
                    />
                  </div>
                </div>

                {/* Schedule */}
                <div className="space-y-2">
                  <Label>Schedule (optional)</Label>
                  <p className="text-xs text-muted-foreground">
                    Set when the banner should appear and disappear. Leave both blank for it to show whenever the banner is enabled.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="promo-start" className="text-xs text-muted-foreground">Start date &amp; time</Label>
                      <Input
                        id="promo-start"
                        type="datetime-local"
                        value={promoStartAt}
                        onChange={(e) => setPromoStartAt(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="promo-end" className="text-xs text-muted-foreground">End date &amp; time</Label>
                      <Input
                        id="promo-end"
                        type="datetime-local"
                        value={promoEndAt}
                        onChange={(e) => setPromoEndAt(e.target.value)}
                      />
                    </div>
                  </div>
                  {promoStartAt && promoEndAt && new Date(promoEndAt) <= new Date(promoStartAt) && (
                    <p className="text-xs text-destructive">End date must be after the start date.</p>
                  )}
                </div>

                {/* Live preview */}
                {promoText && (
                  <div className="space-y-1">
                    <Label>Preview</Label>
                    <div className="relative bg-gradient-to-r from-primary to-primary/80 text-primary-foreground rounded-lg overflow-hidden">
                      <div className="mx-auto max-w-7xl px-4">
                        <div className="flex items-center justify-center gap-3 py-2.5 text-center">
                          <Sparkles className="h-4 w-4 shrink-0 animate-pulse" />
                          <p className="text-sm font-medium">{promoText}</p>
                          {promoLinkUrl && promoLinkLabel && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-3 py-0.5 text-xs font-medium">
                              {promoLinkLabel}
                              <ExternalLink className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Auto-Logout Setting */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-primary" />
            Auto-Logout
          </CardTitle>
          <CardDescription>
            Set an idle timeout that automatically signs users out after a period of inactivity. Set to 0 to disable.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label htmlFor="auto-logout">Idle timeout (minutes)</Label>
            <Input
              id="auto-logout"
              type="number"
              min={0}
              max={1440}
              value={autoLogoutMinutes}
              onChange={(e) => setAutoLogoutMinutes(parseInt(e.target.value) || 0)}
            />
            <p className="text-xs text-muted-foreground">
              {autoLogoutMinutes === 0
                ? 'Auto-logout is currently disabled. Users stay signed in until their session expires.'
                : `Users will be signed out after ${autoLogoutMinutes} minute${autoLogoutMinutes === 1 ? '' : 's'} of inactivity.`}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Contact Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            Contact Page Settings
          </CardTitle>
          <CardDescription>
            These details appear on the public Contact Us page and control invitation email sending.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="contact-email" className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                Contact Email
              </Label>
              <Input
                id="contact-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="hello@dairiq.com"
                required
              />
              <p className="text-xs text-muted-foreground">The email address shown on the Contact Us page.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="contact-phone" className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                Contact Phone
              </Label>
              <Input
                id="contact-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+254 700 000 000"
                required
              />
              <p className="text-xs text-muted-foreground">Include the country code (e.g. +254 for Kenya).</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="office-address" className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                Office Address
              </Label>
              <Textarea
                id="office-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                rows={4}
                placeholder={'Nairobi, Kenya\nNgong Lane Plaza\nNgong Road'}
                required
              />
              <p className="text-xs text-muted-foreground">Use line breaks to separate address lines.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="help-url">Help Centre URL</Label>
              <Input
                id="help-url"
                type="text"
                value={helpUrl}
                onChange={(e) => setHelpUrl(e.target.value)}
                placeholder="/help"
                required
              />
              <p className="text-xs text-muted-foreground">The link shown for the Help Centre card on the Contact Us page.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="from-email" className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                From Email (for sending invitations)
              </Label>
              <Input
                id="from-email"
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder="noreply@yourdomain.com"
                required
              />
              <p className="text-xs text-muted-foreground">
                This is the sender address used when emailing invitations. The domain must be verified in your Resend account —
                if emails are not arriving, change this to an address on a verified domain (e.g. a Gmail address for testing,
                or your own domain added to Resend).
              </p>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
                <p className="text-sm text-destructive">{error}</p>
              </div>
            )}

            {saved && (
              <div className="flex items-center gap-2 rounded-lg border border-success/20 bg-success/5 px-3 py-2">
                <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
                <p className="text-sm text-success">Settings saved successfully.</p>
              </div>
            )}

            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
              Save All Settings
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function PlatformSecurityTab({ platformUsers, orgMembers, farmMembers, platformRole, onRefresh }: {
  platformUsers: PlatformUserRow[];
  orgMembers: OrgMemberRow[];
  farmMembers: FarmMemberRow[];
  platformRole: string | null;
  onRefresh: () => void;
}) {
  const { user } = useAuth();
  const [loading, setLoading] = useState<string | null>(null);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeSection, setActiveSection] = useState<'platform' | 'organisation' | 'farm'>('platform');
  const [roleRules, setRoleRules] = useState<{ role_layer: string; role_name: string; two_factor_required: boolean }[]>([]);
  const [roleRuleLoading, setRoleRuleLoading] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data, error: rErr } = await supabase.rpc('get_role_2fa_requirements');
      if (!rErr && data) setRoleRules(data);
    })();
  }, [platformUsers, orgMembers, farmMembers]);

  const handleToggleRoleRule = async (layer: string, role: string, currentRequired: boolean) => {
    setRoleRuleLoading(`${layer}:${role}`);
    setError('');
    const { error: rpcError } = await supabase.rpc('set_role_2fa_required', {
      p_role_layer: layer,
      p_role_name: role,
      p_required: !currentRequired,
    });
    if (rpcError) {
      setError(rpcError.message);
    } else {
      toast.success(!currentRequired ? `Mandatory 2FA enabled for all ${role} users` : `Mandatory 2FA cleared for all ${role} users`);
      const { data } = await supabase.rpc('get_role_2fa_requirements');
      if (data) setRoleRules(data);
      onRefresh();
    }
    setRoleRuleLoading(null);
  };

  const isRoleRequired = (layer: string, role: string) =>
    roleRules.some((r) => r.role_layer === layer && r.role_name === role && r.two_factor_required);

  const handleToggleRequired = async (targetUserId: string, currentRequired: boolean) => {
    setLoading(targetUserId);
    setError('');
    const { error: rpcError } = await supabase.rpc('set_platform_2fa_required', {
      p_target_user_id: targetUserId,
      p_required: !currentRequired,
    });
    if (rpcError) {
      setError(rpcError.message);
    } else {
      toast.success(!currentRequired ? 'Mandatory 2FA enabled for this admin' : 'Mandatory 2FA cleared for this admin');
      onRefresh();
    }
    setLoading(null);
  };

  const handleToggleOrgMember = async (targetUserId: string, orgId: string, currentRequired: boolean) => {
    setLoading(`${orgId}:${targetUserId}`);
    setError('');
    const { error: rpcError } = await supabase.rpc('set_org_member_2fa_required', {
      p_target_user_id: targetUserId,
      p_org_id: orgId,
      p_required: !currentRequired,
    });
    if (rpcError) {
      setError(rpcError.message);
    } else {
      toast.success(!currentRequired ? 'Mandatory 2FA enabled for this org member' : 'Mandatory 2FA cleared for this org member');
      onRefresh();
    }
    setLoading(null);
  };

  const handleToggleFarmMember = async (targetUserId: string, farmId: string, currentRequired: boolean) => {
    setLoading(`${farmId}:${targetUserId}`);
    setError('');
    const { error: rpcError } = await supabase.rpc('set_farm_member_2fa_required', {
      p_target_user_id: targetUserId,
      p_farm_id: farmId,
      p_required: !currentRequired,
    });
    if (rpcError) {
      setError(rpcError.message);
    } else {
      toast.success(!currentRequired ? 'Mandatory 2FA enabled for this farm member' : 'Mandatory 2FA cleared for this farm member');
      onRefresh();
    }
    setLoading(null);
  };

  const handleBulkToggle = async (required: boolean) => {
    setBulkLoading(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('set_all_platform_2fa_required', {
      p_required: required,
    });
    if (rpcError) {
      setError(rpcError.message);
    } else if (data?.success === false) {
      setError(data.error || 'Failed to update 2FA settings');
    } else {
      toast.success(
        required
          ? `Mandatory 2FA enabled for ${data?.affected_count ?? 'all'} platform admins`
          : `Mandatory 2FA cleared for ${data?.affected_count ?? 'all'} platform admins`
      );
      onRefresh();
    }
    setBulkLoading(false);
  };

  const isSuperAdmin = platformRole === 'SUPER_ADMIN';
  const otherUsers = platformUsers.filter((pu) => pu.user_id !== user?.id);
  const allRequired = otherUsers.length > 0 && otherUsers.every((pu) => pu.two_factor_required);
  const noneRequired = otherUsers.every((pu) => !pu.two_factor_required);

  const orgRoleLabels: Record<string, string> = {
    ORG_OWNER: 'Org Owner',
    ORG_ADMIN: 'Org Admin',
  };

  const farmRoleLabels: Record<string, string> = {
    FARM_OWNER: 'Farm Owner',
    FARM_ADMIN: 'Farm Admin',
    FARM_MANAGER: 'Farm Manager',
    STAFF: 'Staff',
    VETERINARIAN: 'Veterinarian',
    ACCOUNTANT: 'Accountant',
  };

  return (
    <div className="space-y-4">
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="pt-4 pb-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-sm">Mandatory Two-Factor Authentication</p>
              <p className="text-xs text-muted-foreground mt-1">
                When mandatory 2FA is enabled for a user, they must complete a verification code challenge on every login before accessing any Dairiq resources — even if they haven&apos;t enabled 2FA themselves. Super Admins can enforce 2FA across all three role layers: platform, organisation, and farm.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
          <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {/* Role-Level 2FA Rules */}
      {isSuperAdmin && (
        <Card className="border-border bg-card">
          <CardContent className="pt-4 pb-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-medium text-sm">2FA by Role Type</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Toggle mandatory 2FA for everyone holding a specific role. When enabled, any user with that role must complete 2FA on login — regardless of their individual setting.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-3">
                  {/* Platform roles */}
                  {['SUPER_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_OPERATIONS', 'PLATFORM_ANALYST'].map((role) => {
                    const required = isRoleRequired('platform', role);
                    const key = `platform:${role}`;
                    return (
                      <div key={key} className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{platformRoleLabels[role] || role}</p>
                          <p className="text-xs text-muted-foreground">Platform</p>
                        </div>
                        <button
                          type="button"
                          disabled={roleRuleLoading === key}
                          onClick={() => handleToggleRoleRule('platform', role, required)}
                          className={cn(
                            'relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 ml-2',
                            required ? 'bg-primary' : 'bg-muted',
                          )}
                        >
                          {roleRuleLoading === key ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin absolute left-1/2 -translate-x-1/2" />
                          ) : (
                            <span className={cn('inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform', required ? 'translate-x-4' : 'translate-x-0.5')} />
                          )}
                        </button>
                      </div>
                    );
                  })}
                  {/* Org roles */}
                  {['ORG_OWNER', 'ORG_ADMIN'].map((role) => {
                    const required = isRoleRequired('organisation', role);
                    const key = `organisation:${role}`;
                    return (
                      <div key={key} className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{orgRoleLabels[role] || role}</p>
                          <p className="text-xs text-muted-foreground">Organisation</p>
                        </div>
                        <button
                          type="button"
                          disabled={roleRuleLoading === key}
                          onClick={() => handleToggleRoleRule('organisation', role, required)}
                          className={cn(
                            'relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 ml-2',
                            required ? 'bg-primary' : 'bg-muted',
                          )}
                        >
                          {roleRuleLoading === key ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin absolute left-1/2 -translate-x-1/2" />
                          ) : (
                            <span className={cn('inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform', required ? 'translate-x-4' : 'translate-x-0.5')} />
                          )}
                        </button>
                      </div>
                    );
                  })}
                  {/* Farm roles */}
                  {['FARM_OWNER', 'FARM_ADMIN', 'FARM_MANAGER', 'STAFF', 'VETERINARIAN', 'ACCOUNTANT'].map((role) => {
                    const required = isRoleRequired('farm', role);
                    const key = `farm:${role}`;
                    return (
                      <div key={key} className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{farmRoleLabels[role] || role}</p>
                          <p className="text-xs text-muted-foreground">Farm</p>
                        </div>
                        <button
                          type="button"
                          disabled={roleRuleLoading === key}
                          onClick={() => handleToggleRoleRule('farm', role, required)}
                          className={cn(
                            'relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 ml-2',
                            required ? 'bg-primary' : 'bg-muted',
                          )}
                        >
                          {roleRuleLoading === key ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin absolute left-1/2 -translate-x-1/2" />
                          ) : (
                            <span className={cn('inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform', required ? 'translate-x-4' : 'translate-x-0.5')} />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Per-User 2FA Management */}
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Per-User Enforcement</p>

      <Tabs value={activeSection} onValueChange={(v) => setActiveSection(v as 'platform' | 'organisation' | 'farm')}>
        <TabsList className="w-full">
          <TabsTrigger value="platform" className="flex-1">
            <Shield className="h-3.5 w-3.5 mr-1.5" />
            Platform ({platformUsers.length})
          </TabsTrigger>
          <TabsTrigger value="organisation" className="flex-1">
            <Building2 className="h-3.5 w-3.5 mr-1.5" />
            Organisation ({orgMembers.length})
          </TabsTrigger>
          <TabsTrigger value="farm" className="flex-1">
            <Beef className="h-3.5 w-3.5 mr-1.5" />
            Farm ({farmMembers.length})
          </TabsTrigger>
        </TabsList>

        {/* Platform Users */}
        <TabsContent value="platform" className="space-y-3 mt-3">
          {isSuperAdmin && (
            <Card className="border-border bg-card">
              <CardContent className="pt-4 pb-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium text-sm">Bulk Actions</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Enforce or clear mandatory 2FA for all platform admins at once (excludes yourself).
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="default"
                      size="sm"
                      disabled={bulkLoading || allRequired || otherUsers.length === 0}
                      onClick={() => handleBulkToggle(true)}
                    >
                      {bulkLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />}
                      Enable 2FA for All
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={bulkLoading || noneRequired || otherUsers.length === 0}
                      onClick={() => handleBulkToggle(false)}
                    >
                      {bulkLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5 mr-1.5" />}
                      Clear 2FA for All
                    </Button>
                  </div>
                </div>
                {otherUsers.length === 0 && (
                  <p className="text-xs text-muted-foreground mt-2">No other platform admins to manage.</p>
                )}
              </CardContent>
            </Card>
          )}

          {platformUsers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No platform users found.</CardContent></Card>
          ) : (
            platformUsers.map((pu) => (
              <Card key={pu.id} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      {pu.platform_role === 'SUPER_ADMIN' ? (
                        <Crown className="h-5 w-5 text-warning" />
                      ) : (
                        <Shield className="h-5 w-5 text-primary" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{pu.email || `User ${pu.user_id.slice(0, 8)}`}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge
                          variant={pu.platform_role === 'SUPER_ADMIN' ? 'default' : 'secondary'}
                          className="text-xs"
                        >
                          {platformRoleLabels[pu.platform_role] || pu.platform_role}
                        </Badge>
                        {pu.user_id === user?.id && (
                          <Badge variant="outline" className="text-xs">You</Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {isSuperAdmin && pu.user_id !== user?.id ? (
                      <Button
                        variant={pu.two_factor_required ? 'default' : 'outline'}
                        size="sm"
                        disabled={loading === pu.user_id}
                        onClick={() => handleToggleRequired(pu.user_id, pu.two_factor_required || false)}
                      >
                        {loading === pu.user_id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : pu.two_factor_required ? (
                          <><Lock className="h-3.5 w-3.5 mr-1" /> 2FA Required</>
                        ) : (
                          <><ShieldCheck className="h-3.5 w-3.5 mr-1" /> Enforce 2FA</>
                        )}
                      </Button>
                    ) : pu.two_factor_required ? (
                      <Badge variant="default" className="text-xs">
                        <Lock className="h-3 w-3 mr-1" />
                        2FA Required
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">2FA Optional</Badge>
                    )}
                  </div>
                </div>
              </Card>
            ))
          )}

          {!isSuperAdmin && (
            <p className="text-xs text-muted-foreground text-center">
              Only Super Admins can manage mandatory 2FA settings for platform users.
            </p>
          )}
        </TabsContent>

        {/* Organisation Members */}
        <TabsContent value="organisation" className="space-y-3 mt-3">
          {orgMembers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No organisation members found.</CardContent></Card>
          ) : (
            orgMembers.map((om) => (
              <Card key={`${om.org_id}:${om.user_id}`} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      <Building2 className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{om.email || `User ${om.user_id.slice(0, 8)}`}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge variant={om.role === 'ORG_OWNER' ? 'default' : 'secondary'} className="text-xs">
                          {orgRoleLabels[om.role] || om.role}
                        </Badge>
                        <span className="text-xs text-muted-foreground truncate">{om.org_name}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {isSuperAdmin ? (
                      <Button
                        variant={om.two_factor_required ? 'default' : 'outline'}
                        size="sm"
                        disabled={loading === `${om.org_id}:${om.user_id}`}
                        onClick={() => handleToggleOrgMember(om.user_id, om.org_id, om.two_factor_required)}
                      >
                        {loading === `${om.org_id}:${om.user_id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : om.two_factor_required ? (
                          <><Lock className="h-3.5 w-3.5 mr-1" /> 2FA Required</>
                        ) : (
                          <><ShieldCheck className="h-3.5 w-3.5 mr-1" /> Enforce 2FA</>
                        )}
                      </Button>
                    ) : om.two_factor_required ? (
                      <Badge variant="default" className="text-xs">
                        <Lock className="h-3 w-3 mr-1" />
                        2FA Required
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">2FA Optional</Badge>
                    )}
                  </div>
                </div>
              </Card>
            ))
          )}
          {!isSuperAdmin && (
            <p className="text-xs text-muted-foreground text-center">
              Only Super Admins can manage mandatory 2FA settings for organisation members.
            </p>
          )}
        </TabsContent>

        {/* Farm Members */}
        <TabsContent value="farm" className="space-y-3 mt-3">
          {farmMembers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">No farm members found.</CardContent></Card>
          ) : (
            farmMembers.map((fm) => (
              <Card key={`${fm.farm_id}:${fm.user_id}`} className="p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      <Beef className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{fm.email || `User ${fm.user_id.slice(0, 8)}`}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge variant={fm.role === 'FARM_OWNER' ? 'default' : 'secondary'} className="text-xs">
                          {farmRoleLabels[fm.role] || fm.role}
                        </Badge>
                        <span className="text-xs text-muted-foreground truncate">{fm.farm_name}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {isSuperAdmin ? (
                      <Button
                        variant={fm.two_factor_required ? 'default' : 'outline'}
                        size="sm"
                        disabled={loading === `${fm.farm_id}:${fm.user_id}`}
                        onClick={() => handleToggleFarmMember(fm.user_id, fm.farm_id, fm.two_factor_required)}
                      >
                        {loading === `${fm.farm_id}:${fm.user_id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : fm.two_factor_required ? (
                          <><Lock className="h-3.5 w-3.5 mr-1" /> 2FA Required</>
                        ) : (
                          <><ShieldCheck className="h-3.5 w-3.5 mr-1" /> Enforce 2FA</>
                        )}
                      </Button>
                    ) : fm.two_factor_required ? (
                      <Badge variant="default" className="text-xs">
                        <Lock className="h-3 w-3 mr-1" />
                        2FA Required
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">2FA Optional</Badge>
                    )}
                  </div>
                </div>
              </Card>
            ))
          )}
          {!isSuperAdmin && (
            <p className="text-xs text-muted-foreground text-center">
              Only Super Admins can manage mandatory 2FA settings for farm members.
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
