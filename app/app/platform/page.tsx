'use client';

import { planHerdLimit } from '@/lib/subscription-renewal';
import { PaymentProviderSettingsCard } from './payment-provider-settings';

import { useEffect, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Shield, Building2, Users, Loader2, Ban, CheckCircle2, Search, Clock,
  Globe, CreditCard, ClipboardList, AlertTriangle, Eye, RotateCcw, Pencil, Save, X,
  UserPlus, Trash2, Crown, Mail, Phone, MapPin, ArrowUp, Beef, Plus, Minus,
  ShieldCheck, KeyRound, Lock, Sparkles, ExternalLink, Receipt, Info, Send, Stethoscope,
} from 'lucide-react';
import MessageTester from './message-tester';
import AllUsersTab from './all-users-tab';
import CorporateContentSettings from './corporate-content-settings';
import EntitlementManagement from './entitlement-management';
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
import { usePreferences } from '@/lib/preferences-context';

type OrgRow = {
  id: string;
  name: string;
  owner_user_id: string;
  status: string;
  country: string;
  currency: string;
  created_at: string;
};

type EntitlementDefinition = {
  entitlement_key: string;
  display_name: string;
  description: string;
  entitlement_type: 'BOOLEAN' | 'QUOTA' | 'LIMIT';
  unit: string;
  default_period: 'DAY' | 'MONTH' | 'YEAR' | 'LIFETIME';
  is_active: boolean;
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
  has_marketplace_admin?: boolean;
  has_insurance_admin?: boolean;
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

const platformRoleKeys: Record<string, string> = {
  SUPER_ADMIN: 'platform.role.superAdmin',
  SYSTEM_ADMIN: 'platform.role.systemAdmin',
  PLATFORM_SUPPORT: 'platform.role.support',
  PLATFORM_BILLING: 'platform.role.billing',
  PLATFORM_OPERATIONS: 'platform.role.operations',
  PLATFORM_ANALYST: 'platform.role.analyst',
};

const paymentFilterLabels: Record<string, string> = {
  ALL: 'common.all',
  COMPLETED: 'platform.paymentStatus.completed',
  PENDING: 'platform.paymentStatus.pending',
  FAILED: 'platform.paymentStatus.failed',
  CANCELLED: 'platform.paymentStatus.cancelled',
};

export default function PlatformAdminPage() {
  const { t } = usePreferences();
  const { isPlatformAdmin, platformRole, isSuperAdmin, isSystemAdmin, isMarketplaceAdmin, isInsuranceAdmin, isAdmin, canManagePlatformUsers, setFarm, refreshFarms } = useFarm();
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [orgs, setOrgs] = useState<OrgRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [entitlementDefinitions, setEntitlementDefinitions] = useState<EntitlementDefinition[]>([]);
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
  const [editPlanImpact, setEditPlanImpact] = useState<any>(null);
  const [editPlanImpactSignature, setEditPlanImpactSignature] = useState<string | null>(null);
  const [editPlanImpactLoading, setEditPlanImpactLoading] = useState(false);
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
  const [activeTab, setActiveTab] = useState('organisations');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [orgsRes, plansRes, auditRes, platformUsersRes, adminGrantsRes, subsRes, paymentsRes, orgMembersRes, farmMembersRes] = await Promise.all([
      supabase.from('organisations').select('*').order('created_at', { ascending: false }),
      supabase.from('subscription_plans').select('*').order('monthly_price', { ascending: true }),
      supabase.from('platform_audit_log').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.rpc('get_platform_users_with_email'),
      supabase.rpc('list_platform_admin_grants'),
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

    if (platformUsersRes.data) {
      const grants = (adminGrantsRes.data || []) as any[];
      const enriched = platformUsersRes.data.map((pu: any) => ({
        ...pu,
        has_marketplace_admin: grants.some((g: any) => g.user_id === pu.user_id && g.grant_type === 'MARKETPLACE_ADMIN' && !g.revoked_at),
        has_insurance_admin: grants.some((g: any) => g.user_id === pu.user_id && g.grant_type === 'INSURANCE_ADMIN' && !g.revoked_at),
      }));
      setPlatformUsers(enriched as PlatformUserRow[]);
    } else {
      setPlatformUsers([]);
    }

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

  useEffect(() => {
    const section = searchParams.get('section');
    const availableSections = ['organisations', 'subscriptions', 'plans', 'payments', 'users', 'superusers', 'security', 'site-settings', 'corporate-content', 'audit', 'messages'];
    if (section && availableSections.includes(section)) setActiveTab(section);
  }, [searchParams]);

  if (!isPlatformAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <Shield className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="font-display text-xl font-semibold mb-2">{t('platform.accessRequired')}</h2>
        <p className="text-muted-foreground">{t('platform.accessRestricted')}</p>
      </div>
    );
  }

  const filteredOrgs = orgs.filter((o) =>
    o.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleSuspendOrg = async (orgId: string, currentStatus: string) => {
    const newStatus = currentStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const { error: statusError } = await supabase.rpc('set_organisation_status', {
      p_org_id: orgId,
      p_status: newStatus,
    });
    if (statusError) {
      console.error('[platform] organisation status change failed', { code: statusError.code ?? 'UNKNOWN' });
      toast.error(t('platform.toast.orgStatusFailed', 'Could not update this organisation.'));
      return;
    }
    await supabase.from('platform_audit_log').insert({
      user_id: user?.id,
      action: newStatus === 'SUSPENDED' ? 'ORG_SUSPENDED' : 'ORG_REACTIVATED',
      entity_type: 'organisation',
      entity_id: orgId,
      reason: `Status changed to ${newStatus}`,
    });
    fetchAll();
  };

  const handleDeleteOrganisation = async (org: OrgRow) => {
    if (!isSuperAdmin) return;
    const confirmation = window.prompt(
      `Permanently delete "${org.name}"? This removes its memberships and subscription records. Farms will be retained without an organisation link. Organisations with payment history cannot be deleted. Type the exact organisation name to continue.`
    );
    if (confirmation !== org.name) return;
    const { data, error } = await supabase.functions.invoke('platform-account-admin', {
      body: { action: 'delete_organisation', organisation_id: org.id, reason: 'Deleted from Super Admin organisation management' },
    });
    if (error || data?.error) {
      toast.error(data?.error || error?.message || 'Could not delete organisation.');
      return;
    }
    toast.success('Organisation deleted. Farm records were retained.');
    await fetchAll();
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
    if (!editPlanImpactSignature || editPlanImpactSignature !== JSON.stringify(editPlan.entitlements || {})) {
      setEditPlanError('Preview the current entitlement settings before saving this plan.');
      return;
    }
    setEditPlanLoading(true);
    setEditPlanError('');

    if (!editPlan.name.trim()) {
      setEditPlanError(t('platform.planNameRequired'));
      setEditPlanLoading(false);
      return;
    }

    if (editPlan.is_active && planHerdLimit(editPlan) === null) {
      setEditPlanError('An active farm subscription plan requires an enabled Active animals allowance (0 or more, or unlimited).');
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
      previous_value: editPlan.id ? plans.find((plan) => plan.id === editPlan.id) || null : null,
      new_value: payload,
    });
    setEditPlan(null);
    setEditPlanLoading(false);
    fetchAll();
  };

  const handlePreviewEditPlan = async () => {
    if (!editPlan) return;
    if (!editPlan.id) {
      setEditPlanImpact({ active_subscribers: 0, affected_organisations: 0, affected_by_entitlement: {}, preview_scope: 'A new plan has no current subscribers. Preview again after organisations are assigned.' });
      setEditPlanImpactSignature(JSON.stringify(editPlan.entitlements || {}));
      return;
    }
    setEditPlanImpactLoading(true);
    setEditPlanImpact(null);
    setEditPlanImpactSignature(null);
    const { data, error } = await supabase.rpc('get_plan_entitlement_impact', {
      p_plan_id: editPlan.id,
      p_entitlements: editPlan.entitlements || {},
    });
    if (error) toast.error('Could not calculate the impact of these changes.');
    else {
      setEditPlanImpact(data);
      setEditPlanImpactSignature(JSON.stringify(editPlan.entitlements || {}));
    }
    setEditPlanImpactLoading(false);
  };

  const handleDeletePlan = async () => {
    if (!deletePlan || !user) return;
    setDeletePlanLoading(true);
    const { error } = await supabase.from('subscription_plans').delete().eq('id', deletePlan.id);
    if (error) {
      toast.error(t('platform.toast.deletePlanFailed', { error: error.message }));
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
    toast.success(t('platform.toast.planDeleted', { name: deletePlan.name }));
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
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <Globe className="h-6 w-6 text-primary" />
          {t('platform.title')}
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {t('platform.subtitle', { role: platformRole ? t(platformRoleKeys[platformRole], platformRole) : '' })}
        </p>
      </div>

      <section aria-label="Platform administration menu" className="rounded-2xl border border-border bg-card p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold">Platform workspace</h2>
            <p className="text-sm text-muted-foreground">Expand a section to access its tools. Your existing permissions are retained.</p>
          </div>
          <Badge variant="outline">{isSuperAdmin ? 'Super Admin' : isSystemAdmin ? 'System Admin' : 'Platform Admin'}</Badge>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <details className="group rounded-xl border border-border bg-background" open>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2"><Building2 className="h-4 w-4 text-primary" />Platform operations</span>
              <span className="text-xs text-muted-foreground group-open:rotate-180 transition-transform">⌄</span>
            </summary>
            <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-2">
              {[
                ['organisations', 'Organisations'],
                ['subscriptions', 'Subscriptions'],
                ['plans', 'Subscription plans'],
                ['payments', 'Payments'],
              ].map(([tab, label]) => <Button key={tab} size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab(tab)}>{label}</Button>)}
              {isSuperAdmin && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/feature-management">Feature Management</Link></Button>}
            </div>
          </details>
          <details className="group rounded-xl border border-border bg-background">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Users and security</span>
              <span className="text-xs text-muted-foreground group-open:rotate-180 transition-transform">⌄</span>
            </summary>
            <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-2">
              <Button size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab('superusers')}>Super users</Button>
              {canManagePlatformUsers && <Button size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab('users')}>All users</Button>}
              {isSuperAdmin && ['https://qggzkwovufvxcqyuxzla.supabase.co', 'https://jnfnoaiacssshqjvzuag.supabase.co'].includes(process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') ?? '') && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/staff">Staff management</Link></Button>}
              <Button size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab('security')}>Security &amp; 2FA</Button>
              <Button size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab('audit')}>Platform audit</Button>
              {isAdmin && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/admin">Farm administration</Link></Button>}
            </div>
          </details>
          <details className="group rounded-xl border border-border bg-background">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2"><Globe className="h-4 w-4 text-primary" />Platform settings</span>
              <span className="text-xs text-muted-foreground group-open:rotate-180 transition-transform">⌄</span>
            </summary>
            <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-2">
              <Button size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab('site-settings')}>Platform settings</Button>
              <Button size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab('corporate-content')}>Partners &amp; careers</Button>
              <Button size="sm" variant="outline" className="justify-start" onClick={() => setActiveTab('messages')}>Message delivery tools</Button>
            </div>
          </details>
          <details className="group rounded-xl border border-border bg-background">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2"><ClipboardList className="h-4 w-4 text-primary" />Specialist operations</span>
              <span className="text-xs text-muted-foreground group-open:rotate-180 transition-transform">⌄</span>
            </summary>
            <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-2">
              {isSuperAdmin && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/command-centre">Live operations command centre</Link></Button>}
              {(isSuperAdmin || isSystemAdmin) && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/vet-admin">Veterinary administration</Link></Button>}
              {isPlatformAdmin && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/vet-verification">Veterinarian verification</Link></Button>}
              {isMarketplaceAdmin && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/marketplace">Marketplace administration</Link></Button>}
              {isInsuranceAdmin && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/insurance">Insurance administration</Link></Button>}
              {isInsuranceAdmin && <Button size="sm" variant="outline" className="justify-start" asChild><Link href="/app/platform/insurance/logs">Insurance integration logs</Link></Button>}
            </div>
          </details>
        </div>
      </section>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('platform.stat.organisations')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.totalOrgs}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Beef className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('platform.stat.farms')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.totalFarms}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-success" />
            <p className="text-xs font-medium text-muted-foreground">{t('platform.stat.activeSubs')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.activeSubs}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-warning" />
            <p className="text-xs font-medium text-muted-foreground">{t('platform.stat.trials')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.trialSubs}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('platform.stat.users')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : stats.totalUsers}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-muted-foreground" />
            <p className="text-xs font-medium text-muted-foreground">{t('platform.stat.revenue')}</p>
          </div>
          <p className="mt-1 font-display text-2xl font-bold">{statsLoading ? '—' : `KES ${stats.totalRevenue.toLocaleString()}`}</p>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        {/* Organisations */}
        <TabsContent value="organisations" className="space-y-3">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t('platform.searchOrgs')}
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
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('platform.noOrgs')}</CardContent></Card>
          ) : (
            filteredOrgs.map((org) => (
              <Card key={org.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
                        {t('platform.createdOn', { date: new Date(org.created_at).toLocaleDateString() })}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setSupportOrg(org); setSupportOpen(true); }}
                    >
                      <Eye className="h-3.5 w-3.5 mr-1" />
                      {t('platform.support')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSuspendOrg(org.id, org.status)}
                    >
                      {org.status === 'ACTIVE' ? (
                        <><Ban className="h-3.5 w-3.5 mr-1" />{t('platform.suspend')}</>
                      ) : (
                        <><CheckCircle2 className="h-3.5 w-3.5 mr-1" />{t('platform.reactivate')}</>
                      )}
                    </Button>
                    {isSuperAdmin && (
                      <Button variant="destructive" size="sm" onClick={() => handleDeleteOrganisation(org)}>
                        <Trash2 className="h-3.5 w-3.5 mr-1" />Delete
                      </Button>
                    )}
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
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('platform.noSubscriptions')}</CardContent></Card>
          ) : (
            subscriptions.map((sub) => {
              const pendingPlan = plans.find((p) => p.id === sub.pending_plan_id);
              return (
              <Card key={sub.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">
                      {sub.organisations?.name || t('platform.unknownOrg')}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <Badge
                        variant={sub.status === 'ACTIVE' ? 'default' : sub.status === 'TRIAL' ? 'secondary' : sub.status === 'EXPIRED' ? 'destructive' : 'outline'}
                        className="text-xs"
                      >
                        {sub.status}
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        {sub.subscription_plans?.name || t('platform.noPlan')}
                      </Badge>
                      <span className="text-xs text-muted-foreground capitalize">{sub.billing_cycle}</span>
                      {sub.subscription_plans && (
                        <span className="text-xs text-muted-foreground">
                          {sub.subscription_plans.currency} {sub.subscription_plans.monthly_price.toLocaleString()}{t('platform.perMonth')}
                        </span>
                      )}
                      {sub.trial_ends_at && sub.status === 'TRIAL' && (
                        <span className="text-xs text-muted-foreground">
                          {t('platform.trialEnds', { date: new Date(sub.trial_ends_at).toLocaleDateString() })}
                        </span>
                      )}
                      {sub.renews_at && sub.status === 'ACTIVE' && (
                        <span className="text-xs text-muted-foreground">
                          {t('platform.renews', { date: new Date(sub.renews_at).toLocaleDateString() })}
                        </span>
                      )}
                      {sub.pending_plan_id && (
                        <Badge variant="outline" className="text-xs text-warning border-warning/30">
                          <ArrowUp className="h-3 w-3 mr-0.5" />
                          {t('platform.pendingPlan', { name: pendingPlan?.name || t('platform.planChange') })}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {sub.status === 'TRIAL' && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          const { error } = await supabase.from('org_subscriptions').update({
                            trial_ends_at: new Date(Date.now() + 14 * 86400000).toISOString(),
                          }).eq('id', sub.id);
                          if (error) { toast.error(t('platform.toast.extendTrialFailed', { error: error.message })); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'TRIAL_EXTENDED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Extended trial by 14 days for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success(t('platform.toast.trialExtended'));
                          fetchAll();
                        }}
                      >
                        {t('platform.extendTrial')}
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
                          if (error) { toast.error(t('platform.toast.grantFailed', { error: error.message })); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'TRIAL_GRANTED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Granted 7-day extension for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success(t('platform.toast.extensionGranted'));
                          fetchAll();
                        }}
                      >
                        {t('platform.grantExtension')}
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
                          if (error) { toast.error(t('platform.toast.clearPendingFailed', { error: error.message })); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'PENDING_CHANGE_CLEARED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Cleared pending plan change for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success(t('platform.toast.pendingCleared'));
                          fetchAll();
                        }}
                      >
                        {t('platform.clearPending')}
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
                        {t('platform.reinstate')}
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
                          if (error) { toast.error(t('platform.toast.cancelFailed', { error: error.message })); return; }
                          await supabase.from('platform_audit_log').insert({
                            user_id: user?.id,
                            action: 'SUBSCRIPTION_CANCELLED',
                            entity_type: 'org_subscriptions',
                            entity_id: sub.id,
                            reason: `Cancelled subscription for ${sub.organisations?.name || 'org'}`,
                          });
                          toast.success(t('platform.toast.subCancelled'));
                          fetchAll();
                        }}
                      >
                        {t('common.cancel')}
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
          {isSuperAdmin && (
            <EntitlementManagement
              plans={plans.map((plan) => ({ id: plan.id, name: plan.name, entitlements: plan.entitlements }))}
              isSuperAdmin={isSuperAdmin}
              onDefinitionsChange={setEntitlementDefinitions}
            />
          )}
          {!isSuperAdmin && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/20 bg-warning/5 px-3 py-2">
              <Info className="h-4 w-4 text-warning shrink-0 mt-0.5" />
              <p className="text-sm text-muted-foreground">{t('platform.superAdminOnly')}</p>
            </div>
          )}
          {isSuperAdmin && (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => { setEditPlan({ id: '', name: '', description: '', monthly_price: 0, annual_price: 0, currency: 'KES', is_active: true, entitlements: {} } as PlanRow); setEditPlanError(''); setEditPlanImpact(null); setEditPlanImpactSignature(null); }}>
                <Pencil className="h-4 w-4 mr-1.5" />
                {t('platform.newPlan')}
              </Button>
            </div>
          )}
          {plans.map((plan) => (
            <Card key={plan.id} className="p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-medium">{plan.name}</p>
                    <Badge variant={plan.is_active ? 'default' : 'secondary'} className="text-xs">
                      {plan.is_active ? t('platform.planActive') : t('platform.planInactive')}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground mt-0.5">{plan.description}</p>
                  <div className="flex items-center gap-4 mt-2">
                    <span className="text-sm font-medium">{plan.currency} {plan.monthly_price.toLocaleString()}{t('platform.perMonth')}</span>
                    <span className="text-sm text-muted-foreground">{plan.currency} {plan.annual_price.toLocaleString()}{t('platform.perYear')}</span>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  {isSuperAdmin && (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => { setEditPlan({ ...plan }); setEditPlanError(''); setEditPlanImpact(null); setEditPlanImpactSignature(null); }}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" />
                        {t('platform.editPlan')}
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
                  )}
                  <div className="text-right">
                    <p className="text-xs font-medium text-muted-foreground mb-1">{t('platform.entitlements')}</p>
                    <div className="space-y-0.5">
                      {Object.entries(plan.entitlements || {}).map(([key, val]: [string, any]) => (
                        <p key={key} className="text-xs text-muted-foreground">
                          {key}: {val.enabled ? '✓' : '✕'} {val.limit > 0 ? `(${val.limit} ${val.unit})` : val.limit === -1 ? t('platform.unlimited') : ''}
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
          {isSuperAdmin && <PaymentProviderSettingsCard/>}
          <div className="flex items-center gap-2 flex-wrap">
            {['ALL', 'COMPLETED', 'PENDING', 'FAILED', 'CANCELLED'].map((f) => (
              <Button
                key={f}
                size="sm"
                variant={paymentFilter === f ? 'default' : 'outline'}
                onClick={() => setPaymentFilter(f)}
              >
                {t(paymentFilterLabels[f], f.charAt(0) + f.slice(1).toLowerCase())}
              </Button>
            ))}
          </div>
          {(() => {
            const filtered = paymentFilter === 'ALL' ? payments : payments.filter((p) => p.status === paymentFilter);
            if (filtered.length === 0) {
              return <Card><CardContent className="py-12 text-center text-muted-foreground">{paymentFilter === 'ALL' ? t('platform.payments.noneAll') : t('platform.payments.noneFiltered', { status: t(paymentFilterLabels[paymentFilter], paymentFilter).toLowerCase() })}</CardContent></Card>;
            }
            return filtered.map((pay) => (
              <Card key={pay.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium truncate">
                      {pay.organisations?.name || t('platform.unknownOrg')}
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
                        <span className="text-xs text-muted-foreground">{t('platform.payments.receipt', { receipt: pay.mpesa_receipt_number })}</span>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {new Date(pay.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    {pay.checkout_request_id && (
                      <p className="text-xs text-muted-foreground mt-1">{t('platform.payments.checkout', { id: pay.checkout_request_id })}</p>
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

        {canManagePlatformUsers && (
          <TabsContent value="users" className="space-y-3">
            <AllUsersTab
              onOpenPlatformUsers={() => setActiveTab('superusers')}
              onOpenSecurity={() => setActiveTab('security')}
              canDeleteAccounts={isSuperAdmin}
            />
          </TabsContent>
        )}

        {/* Super Users */}
        <TabsContent value="superusers" className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t('platform.superUsers.desc')}</p>
            </div>
            {canManagePlatformUsers && (
              <Button size="sm" onClick={() => { setAddPlatformUserOpen(true); setNewPlatformEmail(''); setNewPlatformRole('PLATFORM_SUPPORT'); setPlatformUserError(''); }}>
                <UserPlus className="h-4 w-4 mr-1.5" />
                {t('platform.addUser.title')}
              </Button>
            )}
          </div>
          {platformUsers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('platform.noPlatformUsers')}</CardContent></Card>
          ) : (
            platformUsers.map((pu) => (
              <Card key={pu.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      {pu.platform_role === 'SUPER_ADMIN' ? (
                        <Crown className="h-5 w-5 text-warning" />
                      ) : pu.platform_role === 'SYSTEM_ADMIN' ? (
                        <ShieldCheck className="h-5 w-5 text-primary" />
                      ) : (
                        <Shield className="h-5 w-5 text-primary" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{pu.email || t('platform.userFallback', { id: pu.user_id.slice(0, 8) })}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <Badge
                          variant={pu.platform_role === 'SUPER_ADMIN' ? 'default' : 'secondary'}
                          className="text-xs"
                        >
                          {t(platformRoleKeys[pu.platform_role], pu.platform_role)}
                        </Badge>
                        {pu.has_marketplace_admin && (
                          <Badge variant="outline" className="border-brand-200 bg-brand-50 text-xs text-brand-700">
                            {t('platform.role.marketplaceAdmin')}
                          </Badge>
                        )}
                        {pu.has_insurance_admin && (
                          <Badge variant="outline" className="border-leaf-200 bg-leaf-50 text-xs text-leaf-700">
                            {t('platform.role.insuranceAdmin')}
                          </Badge>
                        )}
                        {pu.user_id === user?.id && (
                          <Badge variant="outline" className="text-xs">{t('platform.you')}</Badge>
                        )}
                        <span className="text-xs text-muted-foreground">
                          {t('platform.addedOn', { date: new Date(pu.created_at).toLocaleDateString() })}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
                    {isSuperAdmin && pu.user_id !== user?.id && pu.platform_role !== 'SUPER_ADMIN' && pu.platform_role !== 'SYSTEM_ADMIN' && (
                      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                        <Button variant="outline" size="sm" onClick={async () => {
                          const grantType = 'MARKETPLACE_ADMIN';
                          const { data, error } = await supabase.rpc(
                            pu.has_marketplace_admin ? 'revoke_platform_admin' : 'grant_platform_admin',
                            { p_target_user_id: pu.user_id, p_grant_type: grantType },
                          );
                          if (error || data?.success === false) {
                            setPlatformUserError(data?.error || error?.message || 'Could not update Marketplace Admin access.');
                            return;
                          }
                          toast.success(pu.has_marketplace_admin ? 'Marketplace Admin access revoked.' : 'Marketplace Admin access granted.');
                          fetchAll();
                        }}>
                          {pu.has_marketplace_admin ? 'Revoke Marketplace' : 'Grant Marketplace'}
                        </Button>
                        <Button variant="outline" size="sm" onClick={async () => {
                          const grantType = 'INSURANCE_ADMIN';
                          const { data, error } = await supabase.rpc(
                            pu.has_insurance_admin ? 'revoke_platform_admin' : 'grant_platform_admin',
                            { p_target_user_id: pu.user_id, p_grant_type: grantType },
                          );
                          if (error || data?.success === false) {
                            setPlatformUserError(data?.error || error?.message || 'Could not update Insurance Admin access.');
                            return;
                          }
                          toast.success(pu.has_insurance_admin ? 'Insurance Admin access revoked.' : 'Insurance Admin access granted.');
                          fetchAll();
                        }}>
                          {pu.has_insurance_admin ? 'Revoke Insurance' : 'Grant Insurance'}
                        </Button>
                      </div>
                    )}
                    {canManagePlatformUsers && pu.user_id !== user?.id && pu.platform_role !== 'SUPER_ADMIN' && (
                      <div className="w-full sm:w-44">
                        <Select value={pu.platform_role} onValueChange={async (nextRole) => {
                          setPlatformUserError('');
                          const { data, error } = await supabase.rpc('change_platform_user_role', {
                            p_target_user_id: pu.user_id,
                            p_new_role: nextRole,
                          });
                          if (error || data?.success === false) {
                            setPlatformUserError(data?.error || error?.message || 'Could not update platform role.');
                            return;
                          }
                          toast.success('Platform role updated.');
                          fetchAll();
                        }}>
                          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="PLATFORM_SUPPORT">Platform Support</SelectItem>
                            <SelectItem value="PLATFORM_BILLING">Platform Billing</SelectItem>
                            <SelectItem value="PLATFORM_OPERATIONS">Platform Operations</SelectItem>
                            <SelectItem value="PLATFORM_ANALYST">Platform Analyst</SelectItem>
                            {isSuperAdmin && <SelectItem value="SYSTEM_ADMIN">System Admin</SelectItem>}
                            {isSuperAdmin && <SelectItem value="SUPER_ADMIN">Super Admin</SelectItem>}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    {canManagePlatformUsers && pu.user_id !== user?.id && pu.platform_role !== 'SUPER_ADMIN' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={async () => {
                          const { data, error } = await supabase.rpc('remove_platform_user', {
                            p_target_user_id: pu.user_id,
                          });
                          if (error || data?.success === false) {
                            setPlatformUserError(data?.error || error?.message || 'Could not remove platform access.');
                            return;
                          }
                          toast.success('Platform access removed.');
                          fetchAll();
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        {t('platform.remove')}
                      </Button>
                    )}
                  </div>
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
          <ContactSettings canEdit={isSuperAdmin} />
        </TabsContent>

        <TabsContent value="corporate-content" className="space-y-3">
          <CorporateContentSettings canEdit={isSuperAdmin} />
        </TabsContent>

        {/* Platform Audit */}
        <TabsContent value="audit" className="space-y-3">
          {auditLog.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <ClipboardList className="h-10 w-10 text-muted-foreground mb-3" />
                <p className="font-medium">{t('platform.noAudit')}</p>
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

        {/* Message delivery test */}
        <TabsContent value="messages" className="space-y-3">
          <MessageTester />
        </TabsContent>
      </Tabs>

      {/* Add Platform User Dialog */}
      <Dialog open={addPlatformUserOpen} onOpenChange={setAddPlatformUserOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-primary" />
              {t('platform.addUser.title')}
            </DialogTitle>
            <DialogDescription>
              {t('platform.addUser.desc')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="platform-email">{t('platform.addUser.email')}</Label>
              <Input
                id="platform-email"
                type="email"
                value={newPlatformEmail}
                onChange={(e) => setNewPlatformEmail(e.target.value)}
                placeholder="admin@dairiq.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="platform-role">{t('platform.addUser.role')}</Label>
              <Select value={newPlatformRole} onValueChange={setNewPlatformRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PLATFORM_SUPPORT">{t('platform.addUser.roleSupport')}</SelectItem>
                  <SelectItem value="PLATFORM_BILLING">{t('platform.addUser.roleBilling')}</SelectItem>
                  <SelectItem value="PLATFORM_OPERATIONS">{t('platform.addUser.roleOperations')}</SelectItem>
                  <SelectItem value="PLATFORM_ANALYST">{t('platform.addUser.roleAnalyst')}</SelectItem>
                  {isSuperAdmin && (
                    <SelectItem value="SYSTEM_ADMIN">{t('platform.addUser.roleSystemAdmin')}</SelectItem>
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t('platform.addUser.roleHint')}</p>
            </div>
            {platformUserError && (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2">
                <AlertTriangle className="h-4 w-4 text-destructive shrink-0" />
                <p className="text-sm text-destructive">{platformUserError}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddPlatformUserOpen(false)}>{t('common.cancel')}</Button>
            <Button
              onClick={async () => {
                if (!newPlatformEmail.trim() || !user) return;
                setPlatformUserLoading(true);
                setPlatformUserError('');
                const { data, error: rpcErr } = await supabase.rpc('add_platform_user', {
                  p_email: newPlatformEmail.trim().toLowerCase(),
                  p_role: newPlatformRole,
                });
                if (rpcErr || (data && data.success === false)) {
                  setPlatformUserError(data?.error || rpcErr?.message || t('platform.addUser.noUser'));
                  setPlatformUserLoading(false);
                  return;
                }
                setAddPlatformUserOpen(false);
                setNewPlatformEmail('');
                setPlatformUserLoading(false);
                fetchAll();
              }}
              disabled={platformUserLoading || !newPlatformEmail.trim()}
            >
              {platformUserLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4 mr-1.5" />}
              {t('platform.addUser.action')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reinstate Subscription Dialog */}
      <Dialog open={!!reinstateSub} onOpenChange={(open) => !open && setReinstateSub(null)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-success" />
              {t('platform.reinstate.title')}
            </DialogTitle>
            <DialogDescription>
              {t('platform.reinstate.desc', { org: reinstateSub?.organisations?.name || t('platform.reinstate.thisOrg') })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-lg bg-success/5 border border-success/20 p-3">
              <div className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <span>{t('platform.reinstate.currentStatus')} <Badge variant="destructive" className="text-xs ml-1">{reinstateSub?.status}</Badge></span>
              </div>
              <p className="text-xs text-muted-foreground mt-2">{t('platform.reinstate.after')}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reinstate-reason">{t('platform.reinstate.reasonLabel')}</Label>
              <Input
                id="reinstate-reason"
                value={reinstateReason}
                onChange={(e) => setReinstateReason(e.target.value)}
                placeholder={t('platform.reinstate.reasonPlaceholder')}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReinstateSub(null)}>{t('common.cancel')}</Button>
            <Button onClick={handleReinstateSubscription} disabled={reinstateLoading}>
              {reinstateLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4 mr-1.5" />}
              {t('platform.reinstate.action')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Plan Dialog */}
      <Dialog open={!!editPlan} onOpenChange={(open) => !open && setEditPlan(null)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-5 w-5 text-primary" />
              {editPlan?.id ? t('platform.editPlan.titleEdit', { name: editPlan.name }) : t('platform.editPlan.titleNew')}
            </DialogTitle>
            <DialogDescription>
              {t('platform.editPlan.desc')}
            </DialogDescription>
          </DialogHeader>
          {editPlan && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="plan-name">{t('platform.planName')}</Label>
                  <Input
                    id="plan-name"
                    value={editPlan.name}
                    onChange={(e) => setEditPlan({ ...editPlan, name: e.target.value })}
                    placeholder={t('platform.planNamePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="plan-currency">{t('platform.currency')}</Label>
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
                <Label htmlFor="plan-desc">{t('platform.description')}</Label>
                <Input
                  id="plan-desc"
                  value={editPlan.description}
                  onChange={(e) => setEditPlan({ ...editPlan, description: e.target.value })}
                  placeholder={t('platform.planDescPlaceholder')}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="plan-monthly">{t('platform.monthlyPrice')}</Label>
                  <Input
                    id="plan-monthly"
                    type="number"
                    value={editPlan.monthly_price}
                    onChange={(e) => setEditPlan({ ...editPlan, monthly_price: parseFloat(e.target.value) || 0 })}
                    min={0}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="plan-annual">{t('platform.annualPrice')}</Label>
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
                <Label htmlFor="plan-active" className="cursor-pointer">{t('platform.planIsActive')}</Label>
              </div>

              {/* Entitlements Editor */}
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Label>{t('platform.planFeatures')}</Label>
                  <Select
                    value=""
                    onValueChange={(newKey) => {
                      const definition = entitlementDefinitions.find((item) => item.entitlement_key === newKey);
                      if (!definition || editPlan.entitlements?.[newKey]) return;
                      setEditPlan({
                        ...editPlan,
                        entitlements: {
                          ...editPlan.entitlements,
                          [newKey]: {
                            enabled: true,
                            limit: definition.entitlement_type === 'BOOLEAN' ? -1 : 0,
                            unit: definition.unit,
                            period: definition.default_period,
                          },
                        },
                      });
                    }}
                  >
                    <SelectTrigger className="w-full sm:w-64"><SelectValue placeholder="Add from catalogue" /></SelectTrigger>
                    <SelectContent>
                      {entitlementDefinitions.filter((item) => item.is_active && !editPlan.entitlements?.[item.entitlement_key]).map((item) => (
                        <SelectItem key={item.entitlement_key} value={item.entitlement_key}>{item.display_name} · {item.entitlement_key}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('platform.featuresHint')}
                </p>
                <div className="space-y-2">
                  {Object.entries(editPlan.entitlements || {}).map(([key, val]: [string, any]) => (
                    <div key={key} className="flex items-start gap-2 rounded-lg border border-border p-3">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">
                              {entitlementDefinitions.find((item) => item.entitlement_key === key)?.display_name || key.replace(/_/g, ' ')}
                            </p>
                            <p className="text-xs font-mono text-muted-foreground">{key}</p>
                          </div>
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
                            {t('platform.on')}
                          </label>
                        </div>
                        {entitlementDefinitions.find((item) => item.entitlement_key === key)?.entitlement_type === 'BOOLEAN' ? (
                          <p className="text-xs text-muted-foreground">Feature access only — no usage quota or resource limit.</p>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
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
                              placeholder={t('platform.limitPlaceholder')}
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
                              placeholder={t('platform.unitPlaceholder')}
                              className="text-sm flex-1"
                            />
                            <Select
                              value={String(val.period || 'MONTH').toUpperCase()}
                              onValueChange={(period) => setEditPlan({
                                ...editPlan,
                                entitlements: {
                                  ...editPlan.entitlements,
                                  [key]: { ...val, period },
                                },
                              })}
                            >
                              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="DAY">Daily</SelectItem>
                                <SelectItem value="MONTH">Monthly</SelectItem>
                                <SelectItem value="YEAR">Yearly</SelectItem>
                                <SelectItem value="LIFETIME">Lifetime</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )}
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
                      {t('platform.noFeaturesYet')}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">Existing customer impact</p>
                    <p className="text-xs text-muted-foreground">Preview the unsaved entitlement values against organisations currently on this plan. Any entitlement change requires a fresh preview before saving.</p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={handlePreviewEditPlan} disabled={editPlanImpactLoading}>
                    {editPlanImpactLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Eye className="mr-2 h-4 w-4" />}
                    Preview changes
                  </Button>
                </div>
                {editPlanImpact && (
                  <>
                  {editPlanImpactSignature !== JSON.stringify(editPlan.entitlements || {}) && (
                    <p className="text-xs font-medium text-warning">Entitlements changed since this preview. Run the preview again before saving.</p>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md bg-muted/50 p-2"><p className="text-xs text-muted-foreground">Active subscribers</p><p className="text-lg font-semibold">{editPlanImpact.active_subscribers ?? 0}</p></div>
                    <div className="rounded-md bg-muted/50 p-2"><p className="text-xs text-muted-foreground">Potentially over limit</p><p className="text-lg font-semibold">{editPlanImpact.affected_organisations ?? 0}</p></div>
                    <p className="sm:col-span-2 text-xs text-muted-foreground">{editPlanImpact.preview_scope}</p>
                  </div>
                  </>
                )}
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
            <Button variant="outline" onClick={() => setEditPlan(null)}>{t('common.cancel')}</Button>
            <Button onClick={handleSavePlan} disabled={editPlanLoading || !editPlan?.name || !editPlanImpactSignature || editPlanImpactSignature !== JSON.stringify(editPlan.entitlements || {})}>
              {editPlanLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
              {editPlan?.id ? t('platform.saveChanges') : t('platform.createPlan')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Plan Confirmation Dialog */}
      <Dialog open={!!deletePlan} onOpenChange={(open) => !open && setDeletePlan(null)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-destructive" />
              {t('platform.deletePlan')}
            </DialogTitle>
            <DialogDescription>
              {t('platform.deletePlan.bodyA')}<strong>{deletePlan?.name}</strong>{t('platform.deletePlan.bodyB')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletePlan(null)}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={handleDeletePlan} disabled={deletePlanLoading}>
              {deletePlanLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4 mr-1.5" />}
              {t('platform.deletePlan')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Support Mode Dialog */}
      <Dialog open={supportOpen} onOpenChange={setSupportOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning" />
              {t('platform.support.title')}
            </DialogTitle>
            <DialogDescription>
              {t('platform.support.desc', { org: supportOrg?.name ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="support-reason">{t('platform.support.reasonLabel')}</Label>
              <Input
                id="support-reason"
                value={supportReason}
                onChange={(e) => setSupportReason(e.target.value)}
                placeholder={t('platform.support.reasonPlaceholder')}
                required
              />
            </div>
            <div className="rounded-lg bg-warning/5 border border-warning/20 p-3">
              <p className="text-xs text-muted-foreground">
                {t('platform.support.notice')}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSupportOpen(false)}>{t('common.cancel')}</Button>
            <Button onClick={handleStartSupport} disabled={!supportReason.trim()}>
              {t('platform.support.start')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ContactSettings({ canEdit }: { canEdit: boolean }) {
  const { t } = usePreferences();
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('254701406894');
  const [whatsappEnabled, setWhatsappEnabled] = useState(true);
  const [inAppSupportEnabled, setInAppSupportEnabled] = useState(true);
  const [whatsappMessage, setWhatsappMessage] = useState('Hello DairiQ, I need assistance.');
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
  const [receiptEmailsEnabled, setReceiptEmailsEnabled] = useState(true);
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
        setWhatsappPhone(data.whatsapp_phone || '');
        setWhatsappEnabled(data.whatsapp_enabled !== false);
        setInAppSupportEnabled(data.support_in_app_enabled !== false);
        setWhatsappMessage(data.whatsapp_message || 'Hello DairiQ, I need assistance.');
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
        setReceiptEmailsEnabled(data.receipt_emails_enabled !== false);
      }
      setLoading(false);
    })();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (whatsappEnabled && !/^[0-9]{8,15}$/.test(whatsappPhone.replace(/[^0-9]/g, ''))) {
      setError('Enter a valid WhatsApp number with country code (8–15 digits).');
      return;
    }
    if (whatsappEnabled && !whatsappMessage.trim()) {
      setError('Enter a prefilled WhatsApp greeting or disable WhatsApp support.');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);

    const { error: upsertError } = await supabase
      .from('site_settings')
      .upsert({
        id: 1,
        contact_email: email,
        contact_phone: phone,
        whatsapp_phone: whatsappPhone.replace(/[^0-9]/g, ''),
        whatsapp_enabled: whatsappEnabled,
        whatsapp_message: whatsappMessage.trim(),
        support_in_app_enabled: inAppSupportEnabled,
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
        receipt_emails_enabled: receiptEmailsEnabled,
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
            {t('platform.promo.title')}
          </CardTitle>
          <CardDescription>
            {t('platform.promo.desc')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium text-sm">{t('platform.promo.showLabel')}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{t('platform.promo.showHint')}</p>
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
                  <Label htmlFor="promo-text">{t('platform.promo.messageLabel')}</Label>
                  <Input
                    id="promo-text"
                    value={promoText}
                    onChange={(e) => setPromoText(e.target.value)}
                    placeholder={t('platform.promo.messagePlaceholder')}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="promo-link-label">{t('platform.promo.linkTextLabel')}</Label>
                    <Input
                      id="promo-link-label"
                      value={promoLinkLabel}
                      onChange={(e) => setPromoLinkLabel(e.target.value)}
                      placeholder={t('platform.promo.linkTextPlaceholder')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="promo-link-url">{t('platform.promo.linkUrlLabel')}</Label>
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
                  <Label>{t('platform.promo.scheduleLabel')}</Label>
                  <p className="text-xs text-muted-foreground">
                    {t('platform.promo.scheduleHint')}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="promo-start" className="text-xs text-muted-foreground">{t('platform.promo.startLabel')}</Label>
                      <Input
                        id="promo-start"
                        type="datetime-local"
                        value={promoStartAt}
                        onChange={(e) => setPromoStartAt(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="promo-end" className="text-xs text-muted-foreground">{t('platform.promo.endLabel')}</Label>
                      <Input
                        id="promo-end"
                        type="datetime-local"
                        value={promoEndAt}
                        onChange={(e) => setPromoEndAt(e.target.value)}
                      />
                    </div>
                  </div>
                  {promoStartAt && promoEndAt && new Date(promoEndAt) <= new Date(promoStartAt) && (
                    <p className="text-xs text-destructive">{t('platform.promo.endBeforeStart')}</p>
                  )}
                </div>

                {/* Live preview */}
                {promoText && (
                  <div className="space-y-1">
                    <Label>{t('platform.promo.preview')}</Label>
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
            {t('platform.autoLogout.title')}
          </CardTitle>
          <CardDescription>
            {t('platform.autoLogout.desc')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label htmlFor="auto-logout">{t('platform.autoLogout.label')}</Label>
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
                ? t('platform.autoLogout.disabled')
                : t(autoLogoutMinutes === 1 ? 'platform.autoLogout.one' : 'platform.autoLogout.many', { minutes: autoLogoutMinutes })}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Payment Receipt Emails */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" />
            {t('platform.receipts.title')}
          </CardTitle>
          <CardDescription>
            {t('platform.receipts.desc')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-sm">{t('platform.receipts.toggleLabel')}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{t('platform.receipts.toggleHint')}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={receiptEmailsEnabled}
              onClick={() => setReceiptEmailsEnabled(!receiptEmailsEnabled)}
              className={cn(
                'relative inline-flex h-6 w-11 items-center rounded-full transition-colors',
                receiptEmailsEnabled ? 'bg-primary' : 'bg-muted',
              )}
            >
              <span className={cn(
                'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                receiptEmailsEnabled ? 'translate-x-5' : 'translate-x-0.5',
              )} />
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Contact Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-primary" />
            {t('platform.contact.title')}
          </CardTitle>
          <CardDescription>
            {t('platform.contact.desc')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            {!canEdit && (
              <div className="flex items-start gap-2 rounded-lg border border-warning/20 bg-warning/5 px-3 py-2">
                <Info className="h-4 w-4 text-warning shrink-0 mt-0.5" />
                <p className="text-sm text-muted-foreground">{t('platform.superAdminOnly')}</p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="contact-email" className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                {t('platform.contact.emailLabel')}
              </Label>
              <Input
                id="contact-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="hello@dairiq.com"
                required
              />
              <p className="text-xs text-muted-foreground">{t('platform.contact.emailHint')}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="contact-phone" className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                {t('platform.contact.phoneLabel')}
              </Label>
              <Input
                id="contact-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+254 700 000 000"
                required
              />
              <p className="text-xs text-muted-foreground">{t('platform.contact.phoneHint')}</p>
            </div>

            <div className="space-y-3 rounded-lg border border-border p-4">
              <div>
                <p className="font-semibold text-sm">Support Channels</p>
                <p className="text-xs text-muted-foreground">Choose which support channels are available to users. You can use WhatsApp on its own.</p>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div><Label htmlFor="in-app-support-enabled">Enable in-app support chat</Label><p className="text-xs text-muted-foreground">Turn off to remove DairiQ chat and support tickets from the launcher.</p></div>
                <input id="in-app-support-enabled" type="checkbox" checked={inAppSupportEnabled} onChange={(e) => setInAppSupportEnabled(e.target.checked)} className="h-4 w-4" disabled={!canEdit} />
              </div>
              <div className="border-t border-border pt-3">
                <p className="font-semibold text-sm">WhatsApp Support</p>
                <p className="text-xs text-muted-foreground">Controls the WhatsApp option shown in the in-app support launcher and public contact details.</p>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div><Label htmlFor="whatsapp-enabled">Enable WhatsApp support</Label><p className="text-xs text-muted-foreground">Hide WhatsApp when disabled. Enable in-app support separately if you want both channels.</p></div>
                <input id="whatsapp-enabled" type="checkbox" checked={whatsappEnabled} onChange={(e) => setWhatsappEnabled(e.target.checked)} className="h-4 w-4" disabled={!canEdit} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="whatsapp-phone">WhatsApp number (international format)</Label>
                <Input id="whatsapp-phone" type="tel" value={whatsappPhone} onChange={(e) => setWhatsappPhone(e.target.value)} placeholder="254701406894" disabled={!canEdit || !whatsappEnabled} />
                <p className="text-xs text-muted-foreground">Enter country code and number only. Do not include +, spaces or leading zero.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="whatsapp-message">Prefilled greeting</Label>
                <Textarea id="whatsapp-message" value={whatsappMessage} onChange={(e) => setWhatsappMessage(e.target.value)} rows={2} maxLength={500} disabled={!canEdit || !whatsappEnabled} />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="office-address" className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                {t('platform.contact.addressLabel')}
              </Label>
              <Textarea
                id="office-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                rows={4}
                placeholder={'Nairobi, Kenya\nNgong Lane Plaza\nNgong Road'}
                required
              />
              <p className="text-xs text-muted-foreground">{t('platform.contact.addressHint')}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="help-url">{t('platform.contact.helpUrlLabel')}</Label>
              <Input
                id="help-url"
                type="text"
                value={helpUrl}
                onChange={(e) => setHelpUrl(e.target.value)}
                placeholder="/help"
                required
              />
              <p className="text-xs text-muted-foreground">{t('platform.contact.helpUrlHint')}</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="from-email" className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                {t('platform.contact.fromEmailLabel')}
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
                {t('platform.contact.fromEmailHint')}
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
                <p className="text-sm text-success">{t('platform.contact.saved')}</p>
              </div>
            )}

            {canEdit && (
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Save className="h-4 w-4 mr-1.5" />}
                {t('platform.contact.saveAll')}
              </Button>
            )}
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
  const { t } = usePreferences();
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
      toast.success(!currentRequired ? t('platform.toast.roleRuleOn', { role: t(platformRoleKeys[role], role) }) : t('platform.toast.roleRuleOff', { role: t(platformRoleKeys[role], role) }));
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
      toast.success(!currentRequired ? t('platform.toast.adminOn') : t('platform.toast.adminOff'));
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
      toast.success(!currentRequired ? t('platform.toast.orgMemberOn') : t('platform.toast.orgMemberOff'));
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
      toast.success(!currentRequired ? t('platform.toast.farmMemberOn') : t('platform.toast.farmMemberOff'));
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
      setError(data.error || t('platform.toast.bulkFailed'));
    } else {
      toast.success(
        t(required ? 'platform.toast.bulkOn' : 'platform.toast.bulkOff', {
          count: data?.affected_count ?? t('platform.allCount'),
        })
      );
      onRefresh();
    }
    setBulkLoading(false);
  };

  const isSuperAdmin = platformRole === 'SUPER_ADMIN';
  const otherUsers = platformUsers.filter((pu) => pu.user_id !== user?.id);
  const allRequired = otherUsers.length > 0 && otherUsers.every((pu) => pu.two_factor_required);
  const noneRequired = otherUsers.every((pu) => !pu.two_factor_required);

  const orgRoleKeys: Record<string, string> = {
    ORG_OWNER: 'platform.role.orgOwner',
    ORG_ADMIN: 'platform.role.orgAdmin',
  };

  const farmRoleKeys: Record<string, string> = {
    FARM_OWNER: 'platform.role.farmOwner',
    FARM_ADMIN: 'platform.role.farmAdmin',
    FARM_MANAGER: 'platform.role.farmManager',
    STAFF: 'platform.role.staff',
    VETERINARIAN: 'platform.role.veterinarian',
    ACCOUNTANT: 'platform.role.accountant',
  };

  return (
    <div className="space-y-4">
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="pt-4 pb-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-sm">{t('platform.security.mandatoryTitle')}</p>
              <p className="text-xs text-muted-foreground mt-1">
                {t('platform.security.mandatoryDesc')}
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
                <p className="font-medium text-sm">{t('platform.security.byRoleTitle')}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('platform.security.byRoleDesc')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-3">
                  {/* Platform roles */}
                  {['SUPER_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING', 'PLATFORM_OPERATIONS', 'PLATFORM_ANALYST'].map((role) => {
                    const required = isRoleRequired('platform', role);
                    const key = `platform:${role}`;
                    return (
                      <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{t(platformRoleKeys[role], role)}</p>
                          <p className="text-xs text-muted-foreground">{t('platform.security.layer.platform')}</p>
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
                      <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{t(orgRoleKeys[role], role)}</p>
                          <p className="text-xs text-muted-foreground">{t('platform.security.layer.organisation')}</p>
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
                      <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{t(farmRoleKeys[role], role)}</p>
                          <p className="text-xs text-muted-foreground">{t('platform.security.layer.farm')}</p>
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
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{t('platform.security.perUser')}</p>

      <Tabs value={activeSection} onValueChange={(v) => setActiveSection(v as 'platform' | 'organisation' | 'farm')}>
        <div className="w-full overflow-x-auto pb-2">
        <TabsList className="inline-flex min-w-max sm:min-w-full">
          <TabsTrigger value="platform" className="flex-1">
            <Shield className="h-3.5 w-3.5 mr-1.5" />
            {t('platform.security.tab.platform', { count: platformUsers.length })}
          </TabsTrigger>
          <TabsTrigger value="organisation" className="flex-1">
            <Building2 className="h-3.5 w-3.5 mr-1.5" />
            {t('platform.security.tab.organisation', { count: orgMembers.length })}
          </TabsTrigger>
          <TabsTrigger value="farm" className="flex-1">
            <Beef className="h-3.5 w-3.5 mr-1.5" />
            {t('platform.security.tab.farm', { count: farmMembers.length })}
          </TabsTrigger>
        </TabsList>
        </div>

        {/* Platform Users */}
        <TabsContent value="platform" className="space-y-3 mt-3">
          {isSuperAdmin && (
            <Card className="border-border bg-card">
              <CardContent className="pt-4 pb-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium text-sm">{t('platform.security.bulkTitle')}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {t('platform.security.bulkDesc')}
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
                      {t('platform.security.enableAll')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={bulkLoading || noneRequired || otherUsers.length === 0}
                      onClick={() => handleBulkToggle(false)}
                    >
                      {bulkLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5 mr-1.5" />}
                      {t('platform.security.clearAll')}
                    </Button>
                  </div>
                </div>
                {otherUsers.length === 0 && (
                  <p className="text-xs text-muted-foreground mt-2">{t('platform.security.noOtherAdmins')}</p>
                )}
              </CardContent>
            </Card>
          )}

          {platformUsers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('platform.noPlatformUsers')}</CardContent></Card>
          ) : (
            platformUsers.map((pu) => (
              <Card key={pu.id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      {pu.platform_role === 'SUPER_ADMIN' ? (
                        <Crown className="h-5 w-5 text-warning" />
                      ) : (
                        <Shield className="h-5 w-5 text-primary" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{pu.email || t('platform.userFallback', { id: pu.user_id.slice(0, 8) })}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge
                          variant={pu.platform_role === 'SUPER_ADMIN' ? 'default' : 'secondary'}
                          className="text-xs"
                        >
                          {t(platformRoleKeys[pu.platform_role], pu.platform_role)}
                        </Badge>
                        {pu.user_id === user?.id && (
                          <Badge variant="outline" className="text-xs">{t('platform.you')}</Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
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
                          <><Lock className="h-3.5 w-3.5 mr-1" /> {t('platform.security.required')}</>
                        ) : (
                          <><ShieldCheck className="h-3.5 w-3.5 mr-1" /> {t('platform.security.enforce')}</>
                        )}
                      </Button>
                    ) : pu.two_factor_required ? (
                      <Badge variant="default" className="text-xs">
                        <Lock className="h-3 w-3 mr-1" />
                        {t('platform.security.required')}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">{t('platform.security.optional')}</Badge>
                    )}
                  </div>
                </div>
              </Card>
            ))
          )}

          {!isSuperAdmin && (
            <p className="text-xs text-muted-foreground text-center">
              {t('platform.security.onlySuperAdminsPlatform')}
            </p>
          )}
        </TabsContent>

        {/* Organisation Members */}
        <TabsContent value="organisation" className="space-y-3 mt-3">
          {orgMembers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('platform.security.noOrgMembers')}</CardContent></Card>
          ) : (
            orgMembers.map((om) => (
              <Card key={`${om.org_id}:${om.user_id}`} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      <Building2 className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{om.email || t('platform.userFallback', { id: om.user_id.slice(0, 8) })}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge variant={om.role === 'ORG_OWNER' ? 'default' : 'secondary'} className="text-xs">
                          {t(orgRoleKeys[om.role], om.role)}
                        </Badge>
                        <span className="text-xs text-muted-foreground truncate">{om.org_name}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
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
                          <><Lock className="h-3.5 w-3.5 mr-1" /> {t('platform.security.required')}</>
                        ) : (
                          <><ShieldCheck className="h-3.5 w-3.5 mr-1" /> {t('platform.security.enforce')}</>
                        )}
                      </Button>
                    ) : om.two_factor_required ? (
                      <Badge variant="default" className="text-xs">
                        <Lock className="h-3 w-3 mr-1" />
                        {t('platform.security.required')}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">{t('platform.security.optional')}</Badge>
                    )}
                  </div>
                </div>
              </Card>
            ))
          )}
          {!isSuperAdmin && (
            <p className="text-xs text-muted-foreground text-center">
              {t('platform.security.onlySuperAdminsOrg')}
            </p>
          )}
        </TabsContent>

        {/* Farm Members */}
        <TabsContent value="farm" className="space-y-3 mt-3">
          {farmMembers.length === 0 ? (
            <Card><CardContent className="py-12 text-center text-muted-foreground">{t('platform.security.noFarmMembers')}</CardContent></Card>
          ) : (
            farmMembers.map((fm) => (
              <Card key={`${fm.farm_id}:${fm.user_id}`} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 shrink-0">
                      <Beef className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{fm.email || t('platform.userFallback', { id: fm.user_id.slice(0, 8) })}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <Badge variant={fm.role === 'FARM_OWNER' ? 'default' : 'secondary'} className="text-xs">
                          {t(farmRoleKeys[fm.role], fm.role)}
                        </Badge>
                        <span className="text-xs text-muted-foreground truncate">{fm.farm_name}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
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
                          <><Lock className="h-3.5 w-3.5 mr-1" /> {t('platform.security.required')}</>
                        ) : (
                          <><ShieldCheck className="h-3.5 w-3.5 mr-1" /> {t('platform.security.enforce')}</>
                        )}
                      </Button>
                    ) : fm.two_factor_required ? (
                      <Badge variant="default" className="text-xs">
                        <Lock className="h-3 w-3 mr-1" />
                        {t('platform.security.required')}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">{t('platform.security.optional')}</Badge>
                    )}
                  </div>
                </div>
              </Card>
            ))
          )}
          {!isSuperAdmin && (
            <p className="text-xs text-muted-foreground text-center">
              {t('platform.security.onlySuperAdminsFarm')}
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
