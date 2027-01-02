'use client';

import { createContext, useContext, useEffect, useState, useRef, ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import type { VetVerificationStatus } from '@/lib/vet';
import { useAuth } from '@/lib/auth-context';
import { classifyWorkspaceLookupFailure, loadPlatformAdminAccess, requireWorkspaceLookup, type WorkspaceLookupFailure } from '@/lib/workspace-lookup';

export type Farm = {
  id: string;
  name: string;
  location: string;
  country: string;
  county?: string | null;
  town?: string | null;
  currency: string;
  timezone?: string | null;
  org_id?: string;
};

export type FarmRole = 'FARM_OWNER' | 'FARM_ADMIN' | 'FARM_MANAGER' | 'STAFF' | 'VETERINARIAN' | 'ACCOUNTANT';

export type PlatformRole = 'SUPER_ADMIN' | 'SYSTEM_ADMIN' | 'PLATFORM_SUPPORT' | 'PLATFORM_BILLING' | 'PLATFORM_OPERATIONS' | 'PLATFORM_ANALYST' | null;

export type Organisation = {
  id: string;
  name: string;
  status: string;
};

export type SubscriptionStatus = {
  status: string;
  plan_name: string;
  billing_cycle: string;
  trial_ends_at: string | null;
  renews_at: string | null;
  paid_through_at: string | null;
  grace_period_ends_at: string | null;
  has_access: boolean;
  org_id?: string;
  perpetual_starter?: boolean;
  starter_eligibility_required?: boolean;
} | null;

export type SupportSession = {
  id: string;
  org_id: string;
  reason: string;
  expires_at: string;
} | null;

export type FarmCapacity = {org_id:string; can_manage:boolean; can_add:boolean; active_farms?:number; max_farms?:number|null; plan_name?:string|null; has_access?:boolean};

type FarmContextType = {
  farmCapacity: FarmCapacity | null;
  farm: Farm | null;
  farms: Farm[];
  supportFarms: Farm[];
  loading: boolean;
  workspaceError: WorkspaceLookupFailure | null;
  setFarm: (farm: Farm) => Promise<void>;
  refreshFarms: () => Promise<void>;
  role: FarmRole | null;
  isAdmin: boolean;
  isOwner: boolean;
  canAccessFinance: boolean;
  canManageUsers: boolean;
  platformRole: PlatformRole;
  isPlatformAdmin: boolean;
  isSuperAdmin: boolean;
  isSystemAdmin: boolean;
  isMarketplaceAdmin: boolean;
  isInsuranceAdmin: boolean;
  canManagePlatformUsers: boolean;
  organisation: Organisation | null;
  isOrgOwner: boolean;
  isSupplier: boolean;
  supplierStatus: string | null;
  isDriver: boolean;
  hasDriverProfile: boolean;
  driverVerified: boolean;
  isVeterinarian: boolean;
  vetVerificationStatus: VetVerificationStatus | null;
  subscription: SubscriptionStatus;
  subscriptionAccessRestricted: boolean;
  activeSupportSession: SupportSession;
  endSupportSession: () => Promise<void>;
};

const FarmContext = createContext<FarmContextType>({
  farmCapacity:null,
  farm: null,
  farms: [],
  supportFarms: [],
  loading: true,
  workspaceError: null,
  setFarm: async () => {},
  refreshFarms: async () => {},
  role: null,
  isAdmin: false,
  isOwner: false,
  canAccessFinance: false,
  canManageUsers: false,
  platformRole: null,
  isPlatformAdmin: false,
  isSuperAdmin: false,
  isSystemAdmin: false,
  isMarketplaceAdmin: false,
  isInsuranceAdmin: false,
  canManagePlatformUsers: false,
  organisation: null,
  isOrgOwner: false,
  isSupplier: false,
  supplierStatus: null,
  isDriver: false,
  hasDriverProfile: false,
  driverVerified: false,
  isVeterinarian: false,
  vetVerificationStatus: null,
  subscription: null,
  subscriptionAccessRestricted: false,
  activeSupportSession: null,
  endSupportSession: async () => {},
});

export function FarmProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [farms, setFarms] = useState<Farm[]>([]);
  const [farm, setFarmState] = useState<Farm | null>(null);
  const [loading, setLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<WorkspaceLookupFailure | null>(null);
  const workspaceRequest = useRef(0);
  // Track which identity has completed its first farm/workspace bootstrap.
  // This closes the render gap between auth becoming available and the effect running.
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [role, setRole] = useState<FarmRole | null>(null);
  const [platformRole, setPlatformRole] = useState<PlatformRole>(null);
  const [organisation, setOrganisation] = useState<Organisation | null>(null);
  const [isOrgOwner, setIsOrgOwner] = useState(false);
  const [isSupplier, setIsSupplier] = useState(false);
  const [supplierStatus, setSupplierStatus] = useState<string | null>(null);
  const [isDriver, setIsDriver] = useState(false);
  const [hasDriverProfile, setHasDriverProfile] = useState(false);
  const [driverVerified, setDriverVerified] = useState(false);
  const [isVeterinarian, setIsVeterinarian] = useState(false);
  const [vetVerificationStatus, setVetVerificationStatus] = useState<VetVerificationStatus | null>(null);
  const [hasMarketplaceAdmin, setHasMarketplaceAdmin] = useState(false);
  const [hasInsuranceAdmin, setHasInsuranceAdmin] = useState(false);
  const [activeSupportSession, setActiveSupportSession] = useState<SupportSession>(null);
  const [supportFarms, setSupportFarms] = useState<Farm[]>([]);
  const [farmCapacity,setFarmCapacity]=useState<FarmCapacity|null>(null);
  const [subscription, setSubscription] = useState<SubscriptionStatus>(null);
  const [subscriptionAccessRestricted, setSubscriptionAccessRestricted] = useState(false);

  const loadFarms = async () => {
    const request = ++workspaceRequest.current;
    setFarmCapacity(null);
    const checked = <T,>(result: { data: T; error: unknown }): T => {
      if (request !== workspaceRequest.current) throw new Error('Stale workspace request');
      return requireWorkspaceLookup(result);
    };
    if (!user) {
      setFarms([]);
      setSupportFarms([]);
      setFarmState(null);
      setRole(null);
      setPlatformRole(null);
      setOrganisation(null);
      setIsOrgOwner(false);
      setIsSupplier(false);
      setSupplierStatus(null);
      setIsDriver(false);
      setHasDriverProfile(false);
      setDriverVerified(false);
      setIsVeterinarian(false);
      setVetVerificationStatus(null);
      setHasMarketplaceAdmin(false);
      setHasInsuranceAdmin(false);
      setActiveSupportSession(null);
      setLoadedUserId(null);
      setWorkspaceError(null);
      setLoading(false);
      return;
    }

    try {
    // Check platform role
    const platformUser = checked(await supabase
      .from('platform_users')
      .select('platform_role')
      .eq('user_id', user.id)
      .maybeSingle());
    setPlatformRole((platformUser?.platform_role as PlatformRole) || null);

    // Consult the authenticated caller's effective permissions through the
    // existing role-check RPCs; the private grants table is not client-readable.
    const adminAccess = await loadPlatformAdminAccess(Boolean(platformUser), (name) => supabase.rpc(name));
    if (request !== workspaceRequest.current) return;
    setHasMarketplaceAdmin(adminAccess.marketplace);
    setHasInsuranceAdmin(adminAccess.insurance);

    const supplierRow = checked(await supabase
      .from('suppliers')
      .select('id, status')
      .eq('user_id', user.id)
      .maybeSingle());
    setIsSupplier(Boolean(supplierRow));
    setSupplierStatus(supplierRow?.status ?? null);

    // A vet workspace is only for users with a veterinarian profile on file —
    // farm membership alone never grants it.
    const vetRow = checked(await supabase
      .from('veterinarian_profiles')
      .select('user_id, verification_status')
      .eq('user_id', user.id)
      .maybeSingle());
    // A vet is recognized by having a profile on file, regardless of status.
    // Rejected applicants must still reach the vet portal to see their
    // rejection reason and resubmit, so we must not exclude them here.
    setIsVeterinarian(Boolean(vetRow));
    setVetVerificationStatus(
      vetRow ? (vetRow.verification_status as VetVerificationStatus) : null
    );

    // A driver workspace is only for users with an explicitly granted driver
    // profile — being a farmer or supplier never implies it.
    const driverRow = checked(await supabase
      .from('delivery_drivers')
      .select('id, verification_status, is_active')
      .eq('user_id', user.id)
      .maybeSingle());
    setHasDriverProfile(Boolean(driverRow));
    setDriverVerified(Boolean(driverRow && driverRow.is_active && driverRow.verification_status === 'VERIFIED'));
    setIsDriver(
      Boolean(driverRow) && driverRow!.verification_status !== 'REJECTED' && driverRow!.is_active !== false
    );

    // Get farms via memberships
    const memberships = checked(await supabase
      .from('farm_memberships')
      .select('farm_id, role, status')
      .eq('user_id', user.id)
      .eq('status', 'ACTIVE'));

    let farmList: Farm[] = [];

    if (memberships && memberships.length > 0) {
      const farmIds = memberships.map((m) => m.farm_id);
      const farmData = checked(await supabase
        .from('farms')
        .select('id, name, location, country, currency, county, town, org_id, timezone')
        .in('id', farmIds)
        .order('created_at', { ascending: true }));
      farmList = farmData || [];
    } else {
      // Fallback: try farms owned by user (backward compat)
      const ownedFarms = checked(await supabase
        .from('farms')
        .select('id, name, location, country, currency, county, town, org_id, timezone')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }));
      farmList = ownedFarms || [];
    }

    // For platform admins with an active support session, load those farms SEPARATELY
    // They must NOT appear in the farm dropdown — only the admin's own farms appear there
    let supportFarmList: Farm[] = [];
    if (platformUser) {
      const activeSessions = checked(await supabase
        .from('support_sessions')
        .select('org_id')
        .eq('platform_user_id', user.id)
        .eq('status', 'ACTIVE')
        .gt('expires_at', new Date().toISOString()));

      if (activeSessions && activeSessions.length > 0) {
        const supportOrgIds = activeSessions.map((s) => s.org_id);
        const supportFarmsData = checked(await supabase
          .from('farms')
          .select('id, name, location, country, currency, county, town, org_id, timezone')
          .in('org_id', supportOrgIds)
          .order('created_at', { ascending: true }));

        if (supportFarmsData) {
          supportFarmList = supportFarmsData;
        }
      }
    }
    setSupportFarms(supportFarmList);

    // farms array contains ONLY the user's own farms (not support session farms)
    setFarms(farmList);

    // Active farm: check stored ID across both own farms and support farms
    const stored = typeof window !== 'undefined' ? localStorage.getItem('activeFarmId') : null;
    let activeFarm: Farm | null = farmList.find((f) => f.id === stored) || null;
    if (!activeFarm && supportFarmList.length > 0) {
      activeFarm = supportFarmList.find((f) => f.id === stored) || null;
    }
    // Fall back to first own farm, then first support farm
    if (!activeFarm) activeFarm = farmList[0] || null;
    if (!activeFarm && supportFarmList.length > 0) activeFarm = supportFarmList[0] || null;
    setFarmState(activeFarm);

    if (activeFarm) {
      const active = activeFarm;
      const membership = memberships?.find((m) => m.farm_id === active.id);

      // Check for active support session — check ANY active session, not just for this farm's org
      let sessionForThisFarm: SupportSession = null;
      if (platformUser) {
        const supportSession = checked(await supabase
          .from('support_sessions')
          .select('id, org_id, reason, expires_at')
          .eq('platform_user_id', user.id)
          .eq('status', 'ACTIVE')
          .gt('expires_at', new Date().toISOString())
          .maybeSingle());
        sessionForThisFarm = supportSession as SupportSession;
        setActiveSupportSession(sessionForThisFarm);
      } else {
        setActiveSupportSession(null);
      }

      const hasSupportAccess = sessionForThisFarm !== null;
      setRole((membership?.role as FarmRole) || (hasSupportAccess ? 'FARM_ADMIN' : null));
      if (typeof window !== 'undefined') {
        localStorage.setItem('activeFarmId', activeFarm.id);
      }

      // Load organisation
      if (activeFarm.org_id) {
        const org = checked(await supabase
          .from('organisations')
          .select('id, name, status')
          .eq('id', activeFarm.org_id)
          .maybeSingle());
        setOrganisation(org || null);

        // Check org membership
        const orgMembership = checked(await supabase
          .from('org_memberships')
          .select('role')
          .eq('org_id', activeFarm.org_id)
          .eq('user_id', user.id)
          .eq('status', 'ACTIVE')
          .maybeSingle());
        setIsOrgOwner(orgMembership?.role === 'ORG_OWNER');

        // Fetch subscription details and entitlement independently. A missing
        // subscription must fail closed rather than silently granting access.
        const [{ data: sub }, { data: entitlement, error: entitlementError }, capacity] = await Promise.all([
          supabase
            .from('org_subscriptions')
            .select('status, billing_cycle, trial_ends_at, renews_at, paid_through_at, grace_period_ends_at, subscription_plans!org_subscriptions_plan_id_fkey(name)')
            .eq('org_id', activeFarm.org_id)
            .maybeSingle(),
          supabase.rpc('check_subscription_entitlement', {
            p_org_id: activeFarm.org_id,
          }),
          supabase.rpc('get_org_farm_capacity',{p_org_id:activeFarm.org_id}),
        ]);
        if (request !== workspaceRequest.current) return;
        setFarmCapacity(!capacity.error && capacity.data?.org_id===activeFarm.org_id ? capacity.data as FarmCapacity : null);
        const hasAccess = !entitlementError && entitlement?.has_access === true;
        if (sub) {
          const perpetualStarter = hasAccess && entitlement?.perpetual_starter === true;
          setSubscription({
            // The authoritative entitlement also represents eligible legacy trials before the hourly conversion.
            status: perpetualStarter ? 'ACTIVE' : sub.status,
            plan_name: (sub.subscription_plans as any)?.name || '—',
            billing_cycle: sub.billing_cycle,
            trial_ends_at: perpetualStarter ? null : sub.trial_ends_at,
            renews_at: perpetualStarter ? null : sub.renews_at,
            paid_through_at: perpetualStarter ? null : sub.paid_through_at,
            grace_period_ends_at: perpetualStarter ? null : sub.grace_period_ends_at,
            has_access: hasAccess,
            org_id: activeFarm.org_id,
            perpetual_starter: perpetualStarter,
            starter_eligibility_required: !entitlementError && entitlement?.starter_eligibility_required === true,
          });
        } else {
          setSubscription(null);
        }
        setSubscriptionAccessRestricted(!hasAccess);
      } else {
        // Farm records without an organisation cannot prove subscription
        // entitlement, so do not grant the farm workspace by default.
        setSubscription(null);
        setSubscriptionAccessRestricted(true);
      }
    } else {
      setRole(null);
      setOrganisation(null);
      setIsOrgOwner(false);
      setSubscription(null);
      setSubscriptionAccessRestricted(false);
      setActiveSupportSession(null);
      setSupportFarms([]);
    }

    } catch (error) {
      if (request !== workspaceRequest.current) return;
      // Never route using a failed profile/membership lookup. Keep the UI
      // gated until a successful retry or a fresh authenticated session.
      setWorkspaceError(classifyWorkspaceLookupFailure(error));
      setSubscriptionAccessRestricted(true);
      setLoadedUserId(user.id);
      setLoading(false);
      return;
    }
    if (request !== workspaceRequest.current) return;
    setWorkspaceError(null);
    setLoadedUserId(user.id);
    setLoading(false);
  };

  useEffect(() => {
    loadFarms();
  }, [user]);

  const setFarm = async (f: Farm) => {
    setFarmState(f);
    if (typeof window !== 'undefined') {
      localStorage.setItem('activeFarmId', f.id);
    }
    await loadFarms();
  };

  const refreshFarms = async () => {
    await loadFarms();
  };

  const isAdmin = role === 'FARM_OWNER' || role === 'FARM_ADMIN';
  const isOwner = role === 'FARM_OWNER';
  const canAccessFinance = isAdmin || role === 'ACCOUNTANT';
  const canManageUsers = isAdmin;
  const isPlatformAdmin = platformRole !== null;
  const isSuperAdmin = platformRole === 'SUPER_ADMIN';
  const isSystemAdmin = platformRole === 'SYSTEM_ADMIN';
  const isMarketplaceAdmin = isSuperAdmin || isSystemAdmin || hasMarketplaceAdmin;
  const isInsuranceAdmin = isSuperAdmin || isSystemAdmin || hasInsuranceAdmin;
  const canManagePlatformUsers = isSuperAdmin || isSystemAdmin;

  const endSupportSession = async () => {
    if (!activeSupportSession || !user) return;
    await supabase.from('support_sessions')
      .update({ status: 'ENDED', ended_at: new Date().toISOString() })
      .eq('id', activeSupportSession.id);
    setActiveSupportSession(null);
    // Clear the stored farm ID so the admin returns to their own farm, not the support farm
    if (typeof window !== 'undefined') {
      localStorage.removeItem('activeFarmId');
    }
    await loadFarms();
  };

  const isLoading = loading || (!!user && loadedUserId !== user.id);

  return (
    <FarmContext.Provider value={{
      farm, farms, farmCapacity, supportFarms, loading: isLoading, workspaceError, setFarm, refreshFarms,
      role, isAdmin, isOwner, canAccessFinance, canManageUsers,
      platformRole, isPlatformAdmin, isSuperAdmin, isSystemAdmin,
      isMarketplaceAdmin, isInsuranceAdmin, canManagePlatformUsers,
      organisation, isOrgOwner, isSupplier, supplierStatus, isDriver, hasDriverProfile, driverVerified, isVeterinarian, vetVerificationStatus,
      subscription, subscriptionAccessRestricted, activeSupportSession, endSupportSession,
    }}>
      {children}
    </FarmContext.Provider>
  );
}

export function useFarm() {
  return useContext(FarmContext);
}
