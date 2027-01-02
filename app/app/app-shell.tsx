'use client';

import { driverLandingRedirect, isDedicatedDriverWorkspace } from '@/lib/driver-workspace';
import { signupIntentFromMetadata, standalonePartner, partnerLandingRedirect, farmerLandingRedirect, needsSignupRecovery, recoveryRedirect } from '@/lib/signup-journey';
import { OnboardingShell } from '@/components/app/onboarding-shell';
import { FarmerWelcome } from '@/components/app/farmer-welcome';
import { vetLandingRedirect } from '@/lib/vet-workspace';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  Menu, X, LogOut, ChevronDown, Plus, ShieldCheck, MoreHorizontal,
  AlertTriangle, XCircle, Loader2, KeyRound, User, Search, Compass,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { Logo, LogoMark } from '@/components/brand/logo';
import { CommandPalette, CommandPaletteTrigger } from '@/components/app/command-palette';
import { Breadcrumbs } from '@/components/app/breadcrumbs';
import { LanguageSwitcher } from '@/components/app/language-switcher';
import { GuidedTour } from '@/components/app/guided-tour';
import { SupportChatWidget } from '@/components/support/support-chat-widget';
import { Toaster } from '@/components/ui/sonner';
import { useAuth } from '@/lib/auth-context';
import { useAccountWorkspace } from '@/lib/use-account-workspace';
import { useFarm, type FarmRole } from '@/lib/farm-context';
import { isSubscriptionExemptPartnerRoute } from '@/lib/subscription-renewal';
import { isSubscriptionReminderEntry, subscriptionReminderAccessRedirect, SUBSCRIPTION_REMINDER_QUERY } from '@/lib/subscription-reminder-route';
import { SubscriptionRestrictionScreen } from '@/components/app/subscription-restriction';
import { useOffline } from '@/lib/offline/offline-context';
import { usePreferences } from '@/lib/preferences-context';
import { SyncStatusBar } from '@/components/offline/sync-status-bar';
import { InstallButton } from '@/components/offline/install-prompt';
import { navGroups, isNavItemVisible } from '@/lib/app-nav';
import { filterFeatureNavigation } from '@/lib/feature-navigation';
import { useFeatureAvailability } from '@/lib/feature-availability';
import { cn } from '@/lib/utils';
import { DriverJobRequestListener } from '@/components/driver/driver-job-request-listener';
import { BuyerDeliveryCodeListener } from '@/components/app/buyer-delivery-code-listener';
import { useBuyerDeliveryNotifications } from '@/lib/use-buyer-delivery-notifications';
import { BuyerRefundActionListener } from '@/components/app/buyer-refund-action-listener';
import { SupplierOrderNotificationListener } from '@/components/app/supplier-order-notification-listener';
import { NotificationSoundControl } from '@/components/app/notification-sound-control';
import { NotificationHub } from '@/components/app/notification-hub';

const roleBadgeConfig: Record<FarmRole, { labelKey: string; color: string }> = {
  FARM_OWNER: { labelKey: 'role.owner', color: 'bg-warning/10 text-warning border-warning/20' },
  FARM_ADMIN: { labelKey: 'role.admin', color: 'bg-primary/10 text-primary border-primary/20' },
  FARM_MANAGER: { labelKey: 'role.manager', color: 'bg-chart-3/10 text-chart-3 border-chart-3/20' },
  STAFF: { labelKey: 'role.staff', color: 'bg-muted text-muted-foreground border-border' },
  VETERINARIAN: { labelKey: 'role.vet', color: 'bg-chart-4/10 text-chart-4 border-chart-4/20' },
  ACCOUNTANT: { labelKey: 'role.accountant', color: 'bg-chart-2/10 text-chart-2 border-chart-2/20' },
};

const subscriptionLabel = (status: string, planName: string, t: (key: string) => string) => {
  if (status === 'ACTIVE') return planName;
  if (status === 'TRIAL') return t('sub.trial');
  if (status === 'EXPIRED') return t('sub.expired');
  if (status === 'CANCELLED') return t('sub.cancelled');
  return status;
};

const subscriptionColor = (status: string) =>
  cn(
    status === 'ACTIVE' && 'border-success/20 bg-success/10 text-success',
    status === 'TRIAL' && 'border-warning/20 bg-warning/10 text-warning',
    status === 'EXPIRED' && 'border-destructive/20 bg-destructive/10 text-destructive',
    status === 'CANCELLED' && 'border-border bg-muted text-muted-foreground'
  );

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, signOut, twoFactorRequired, twoFactorVerified, twoFactorChecked } = useAuth();
  const accountWorkspace = useAccountWorkspace(user?.id, user?.email);
  const {
    farm, farms, farmCapacity, setFarm, refreshFarms, loading: farmLoading, workspaceError, role, isAdmin, canAccessFinance,
    isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin, isInsuranceAdmin, isOrgOwner, isSupplier, supplierStatus, isDriver, hasDriverProfile, driverVerified, isVeterinarian, vetVerificationStatus, activeSupportSession, endSupportSession, subscription, subscriptionAccessRestricted,
  } = useFarm();
  const { isOnline } = useOffline();
  const { t, startTour, notificationSoundEnabled, setNotificationSoundEnabled } = usePreferences();
  const router = useRouter();
  const pathname = usePathname();
  const reminderEntry = isSubscriptionReminderEntry(pathname, typeof window === 'undefined' ? '' : window.location.search);
  const aiAvailable = useFeatureAvailability('ai_assistant', true);
  const insuranceAvailable = useFeatureAvailability('insurance', true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [platformMenuOpen, setPlatformMenuOpen] = useState(pathname.startsWith('/app/platform'));

  // Keep mobile layouts in sync with the actual visible viewport. This handles
  // browser chrome, rotation, PWA resume and the virtual keyboard after edits.
  useEffect(() => {
    const root = document.documentElement;
    const updateViewportHeight = () => {
      const height = window.visualViewport?.height ?? window.innerHeight;
      root.style.setProperty('--app-viewport-height', `${Math.round(height)}px`);
    };
    const refreshAfterFocus = () => window.requestAnimationFrame(updateViewportHeight);

    updateViewportHeight();
    window.addEventListener('resize', updateViewportHeight);
    window.addEventListener('orientationchange', updateViewportHeight);
    window.addEventListener('pageshow', updateViewportHeight);
    window.visualViewport?.addEventListener('resize', updateViewportHeight);
    document.addEventListener('focusout', refreshAfterFocus);

    return () => {
      window.removeEventListener('resize', updateViewportHeight);
      window.removeEventListener('orientationchange', updateViewportHeight);
      window.removeEventListener('pageshow', updateViewportHeight);
      window.visualViewport?.removeEventListener('resize', updateViewportHeight);
      document.removeEventListener('focusout', refreshAfterFocus);
    };
  }, [pathname]);

  // Keep the mobile drawer modal: prevent background scrolling and support Escape.
  useEffect(() => {
    if (!sidebarOpen) return;
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    const drawer = document.getElementById('mobile-navigation-drawer');
    const getFocusable = () =>
      drawer?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [];
    const focusFrame = window.requestAnimationFrame(() => (getFocusable()[0] ?? drawer)?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setSidebarOpen(false); return; }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(getFocusable()).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) { event.preventDefault(); drawer?.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [sidebarOpen]);

  const isFarmMember = farms.length > 0 || !!farm;
  const intent = signupIntentFromMetadata(user?.user_metadata);
  const hasActualWorkspace = isFarmMember || isOrgOwner || isSupplier || isVeterinarian || hasDriverProfile || isPlatformAdmin || isMarketplaceAdmin || isSuperAdmin;
  const needsResume = needsSignupRecovery(hasActualWorkspace,intent,pathname);
  const routeIntent = needsResume ? null : intent;
  const deliveryNotifications = useBuyerDeliveryNotifications(accountWorkspace === 'public' && isFarmMember && !loading && !farmLoading && twoFactorChecked && (!twoFactorRequired || twoFactorVerified) && (!subscriptionAccessRestricted || isPlatformAdmin) ? user?.id : undefined);
  const isDriverOnlyAccount = isDedicatedDriverWorkspace({
    activeDriver: isDriver, hasDriverProfile,
    driverIntent: routeIntent === 'driver',
    driverPath: !needsResume && (!routeIntent || routeIntent === 'driver') && (pathname === '/app/driver' || pathname.startsWith('/app/driver/')),
    hasOtherWorkspace: isFarmMember || isSupplier || isVeterinarian || isOrgOwner,
    isPlatformAdmin: isPlatformAdmin || isMarketplaceAdmin || isSuperAdmin,
  });
  const standaloneAdmin = isPlatformAdmin || isMarketplaceAdmin || isSuperAdmin;
  const isSupplierOnlyAccount = standalonePartner({profile:isSupplier,intent:routeIntent,role:'supplier',path:needsResume?'':pathname,
    hasOtherWorkspace:isFarmMember||isOrgOwner||isVeterinarian||hasDriverProfile||isDriverOnlyAccount,admin:standaloneAdmin});
  const isVeterinarianOnlyAccount = standalonePartner({profile:isVeterinarian,intent:routeIntent,role:'veterinarian',path:needsResume?'':pathname,
    hasOtherWorkspace:isFarmMember||isOrgOwner||isSupplier||hasDriverProfile||isDriverOnlyAccount,admin:standaloneAdmin});
  const vetOnboardingIncomplete = vetVerificationStatus !== 'APPROVED';
  const supplierOnboardingIncomplete = supplierStatus !== 'APPROVED';
  const needsFarmSetup = !isFarmMember && !isSupplier && !isVeterinarian && !hasDriverProfile && !standaloneAdmin
    && !isDriverOnlyAccount && !isSupplierOnlyAccount && !isVeterinarianOnlyAccount && routeIntent === 'farmer';

  const access = useMemo(
    () => ({ isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin, isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, isFarmMember, isVeterinarian }),
    [isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin, isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, isFarmMember, isVeterinarian]
  );

  const visibleGroups = useMemo(
    () =>
      filterFeatureNavigation(isDriverOnlyAccount
        ? navGroups.map((group) => ({
            ...group,
            items: group.items.filter((item) => item.href === '/app/driver' || item.href === '/app/settings'),
          }))
        : isSupplierOnlyAccount || isVeterinarianOnlyAccount
          ? navGroups.map(group=>({...group,items:group.items.filter(item=> {
            const root=isSupplierOnlyAccount?'/app/supplier':'/app/vet';
            return (item.href===root||item.href.startsWith(root+'/')||item.href==='/app/settings')&&isNavItemVisible(item,access);
          })}))
          : navGroups.map((group) => ({ ...group, items: group.items.filter((item) => isNavItemVisible(item, access)) })),
        { aiAvailable, insuranceAvailable }),
    [access, isDriverOnlyAccount, isSupplierOnlyAccount, isVeterinarianOnlyAccount, aiAvailable, insuranceAvailable]
  );

  // A small, role-aware set of high-frequency destinations. Everything else
  // remains available through the full navigation drawer.
  const isNavItemActive = (href: string) => {
    if (pathname === href) return true;
    if (!pathname.startsWith(href + '/')) return false;
    return !visibleGroups.flatMap((group) => group.items).some((item) =>
      item.href !== href && item.href.startsWith(href + '/') &&
      (pathname === item.href || pathname.startsWith(item.href + '/'))
    );
  };
  const mobileNavItems = useMemo(() => {
    const preferred = isDriverOnlyAccount
      ? ['/app/driver', '/app/settings']
      : isSupplier
        ? ['/app/supplier', '/app/supplier/orders', '/app/supplier/products', '/app/supplier/delivery']
        : isVeterinarianOnlyAccount
          ? ['/app/vet', '/app/vet/onboarding', '/app/settings']
          : isPlatformAdmin
            ? ['/app/platform', '/app/platform/vet-admin', '/app/platform/marketplace', '/app/platform/insurance']
            : isFarmMember
              ? ['/app/dashboard', '/app/herd', '/app/milk', '/app/health', '/app/marketplace']
              : ['/app/platform', '/app/admin', '/app/organisation', '/app/settings'];
    const available = new Map(visibleGroups.flatMap((group) => group.items).map((item) => [item.href, item] as const));
    return preferred.map((href) => available.get(href)).filter((item): item is NonNullable<typeof item> => !!item).slice(0, 4);
  }, [visibleGroups, isDriverOnlyAccount, isSupplier, isVeterinarianOnlyAccount, isFarmMember, isPlatformAdmin]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setSidebarOpen(false);
    if (pathname.startsWith('/app/platform')) setPlatformMenuOpen(true);
  }, [pathname]);

  // Re-check server-side entitlement while the app is open and whenever the
  // user returns to the tab. This makes expiry lock the workspace promptly
  // without requiring a sign-out or a fresh login.
  useEffect(() => {
    if (!user) return;
    const refreshEntitlement = () => {
      if (document.visibilityState === 'visible') void refreshFarms();
    };
    const interval = window.setInterval(refreshEntitlement, 30_000);
    window.addEventListener('focus', refreshEntitlement);
    document.addEventListener('visibilitychange', refreshEntitlement);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshEntitlement);
      document.removeEventListener('visibilitychange', refreshEntitlement);
    };
  }, [user?.id, refreshFarms]);

  const handleEndSupport = async () => {
    await endSupportSession();
    router.push('/app/platform');
  };

  useEffect(() => {
    if (!loading && !user) {
      router.push(reminderEntry ? '/signin?' + SUBSCRIPTION_REMINDER_QUERY : pathname.startsWith('/app/driver') ? '/signin?intent=driver' : pathname.startsWith('/app/supplier') ? '/signin?intent=supplier' : pathname.startsWith('/app/vet') ? '/signin?intent=veterinarian' : pathname === '/app/farm-onboarding' ? '/signin?intent=farmer' : '/signin');
    }
  }, [loading, user, router, pathname, reminderEntry]);

  useEffect(() => {
    if (!loading && user && accountWorkspace === 'public' && twoFactorRequired && !twoFactorVerified && pathname !== '/app/verify-2fa') {
      router.push(`/app/verify-2fa?uid=${user.id}${isDriverOnlyAccount ? '&intent=driver' : isSupplierOnlyAccount ? '&intent=supplier' : isVeterinarianOnlyAccount ? '&intent=veterinarian' : needsFarmSetup ? '&intent=farmer' : reminderEntry ? '&'+SUBSCRIPTION_REMINDER_QUERY : ''}`);
    }
  }, [loading, user, twoFactorRequired, twoFactorVerified, router, accountWorkspace, isDriverOnlyAccount, isSupplierOnlyAccount, isVeterinarianOnlyAccount, needsFarmSetup, reminderEntry, pathname]);

  useEffect(() => {
    if (user && accountWorkspace === 'staff') router.replace('/staff/login');
  }, [user, accountWorkspace, router]);

  useEffect(() => {
    if (!activeSupportSession) return;
    const msUntilExpiry = new Date(activeSupportSession.expires_at).getTime() - Date.now();
    if (msUntilExpiry <= 0) return;
    const timer = setTimeout(() => {
      endSupportSession();
      router.push('/app/platform');
    }, msUntilExpiry);
    return () => clearTimeout(timer);
  }, [activeSupportSession, router]);

  // Resolve the driver journey before mounting any legacy workspace or its tour.
  const driverRedirect = accountWorkspace === 'public' && user && !loading && !(farmLoading || workspaceError || !isDriverOnlyAccount) && twoFactorChecked
    && (!twoFactorRequired || twoFactorVerified)
    ? driverLandingRedirect(pathname, isDriverOnlyAccount, typeof window === 'undefined' ? '' : window.location.hash)
    : null;
  useEffect(() => {
    if (driverRedirect) router.replace(driverRedirect);
  }, [driverRedirect, router]);

  // Resolve the role before mounting the destination's children; an effect alone
  // lets the farmer dashboard briefly render for a vet-only account.
  const vetRedirect = accountWorkspace === 'public' && user && !loading && !farmLoading && !workspaceError && twoFactorChecked
    && (!twoFactorRequired || twoFactorVerified)
    ? vetLandingRedirect(pathname, isVeterinarianOnlyAccount, vetOnboardingIncomplete, typeof window === 'undefined' ? '' : window.location.hash)
    : null;
  useEffect(() => {
    if (vetRedirect) router.replace(vetRedirect);
  }, [vetRedirect, router]);

  const otherRedirect = accountWorkspace === 'public' && user && !loading && !farmLoading && !workspaceError && twoFactorChecked && (!twoFactorRequired || twoFactorVerified)
    ? recoveryRedirect(pathname,needsResume) || partnerLandingRedirect(pathname,'/app/supplier',isSupplierOnlyAccount,!supplierOnboardingIncomplete,typeof window==='undefined'?'':window.location.hash)
      || farmerLandingRedirect(pathname,needsFarmSetup)
      || subscriptionReminderAccessRedirect(reminderEntry && !isDriverOnlyAccount, isFarmMember, isOrgOwner || isAdmin) : null;
  useEffect(()=>{if(otherRedirect)router.replace(otherRedirect)},[otherRedirect,router]);

  if (user && (accountWorkspace === 'loading' || accountWorkspace === 'staff')) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <LogoMark className="h-12 w-12 rounded-xl text-xl animate-pulse" />
          <p className="text-sm text-muted-foreground">{t('shell.loading')}</p>
        </div>
      </div>
    );
  }

  if (loading || (user && !twoFactorChecked) || (user && farmLoading) || vetRedirect) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <LogoMark className="h-12 w-12 rounded-xl text-xl animate-pulse" />
          <p className="text-sm text-muted-foreground">{t('shell.loading')}</p>
        </div>
      </div>
    );
  }

  if (driverRedirect) return <div className="flex min-h-screen items-center justify-center bg-background" role="status"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label={t('shell.loading')}/></div>;

  if (otherRedirect) return <div role="status" className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label={t('shell.loading')}/></div>;
  if (!user) return null;

  if (accountWorkspace !== 'public') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-5">
        <section role="alert" className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-bold">Could not verify your workspace</h1>
          <p>Refresh the page or sign in again to continue.</p>
          <button className="rounded-xl border px-4 py-3" onClick={() => window.location.reload()}>Retry</button>
          <button className="rounded-xl border px-4 py-3" onClick={() => void signOut().then(() => router.replace('/signin'))}>Sign out</button>
        </section>
      </div>
    );
  }

  if (workspaceError && pathname !== '/app/verify-2fa') {
    const expired = workspaceError === 'session';
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-5">
        <section role="alert" className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-6 shadow-sm">
          <AlertTriangle className="h-7 w-7 text-warning" aria-hidden="true" />
          <h1 className="font-display text-xl font-bold">{t(expired ? 'shell.workspaceSessionExpired' : 'shell.workspaceLookupFailed')}</h1>
          <p className="text-sm text-muted-foreground">{t(expired ? 'shell.workspaceSessionExpiredBody' : 'shell.workspaceLookupFailedBody')}</p>
          <div className="flex flex-wrap gap-3">
            {!expired && <button className="min-h-touch rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground" onClick={() => void refreshFarms()}>{t('common.retry')}</button>}
            <button className="min-h-touch rounded-xl border border-border px-4 py-3 text-sm font-semibold" onClick={() => void signOut().then(() => router.replace('/signin'))}>{t(expired ? 'shell.workspaceSignInAgain' : 'shell.signOut')}</button>
          </div>
        </section>
      </div>
    );
  }

  if (twoFactorRequired && !twoFactorVerified && pathname !== '/app/verify-2fa') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <ShieldCheck className="h-6 w-6 text-primary" />
          </div>
          <p className="text-sm text-muted-foreground">{t('shell.twoFactorRequired')}</p>
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (pathname === '/app/verify-2fa') {
    return <>{children}</>;
  }

  // Expired farm accounts get a hard workspace lock. The only in-app route
  // left available is the subscription renewal screen in Settings; all other
  // routes, including help/contact, are replaced by the lock screen.
  // Standalone platform, supplier, driver and veterinarian workspaces remain exempt.
  const partnerRoute = isSubscriptionExemptPartnerRoute(pathname, { supplier: isSupplier, driver: isDriver || hasDriverProfile, vet: isVeterinarian });
  const isSubjectToSubscription = isFarmMember && !isPlatformAdmin && !partnerRoute;
  if (isSubjectToSubscription && subscriptionAccessRestricted) {
    if (pathname === '/app/settings') {
      return <div className="min-h-screen bg-background p-4 sm:p-6">{children}</div>;
    }
    return <SubscriptionRestrictionScreen subscription={subscription} partnerLinks={{supplier:isSupplier,driver:hasDriverProfile,vet:isVeterinarian}} />;
  }

  // The dedicated driver workspace owns its header and four tabs. Keep the
  // authentication, role and subscription gates above it, and retain the
  // app-wide job listener and notifications without a second navigation bar.
  if (isDriverOnlyAccount && pathname === '/app/driver') {
    return <div className="min-h-screen bg-background">
      <Toaster richColors position="top-center" />
      <DriverJobRequestListener enabled={driverVerified} soundEnabled={notificationSoundEnabled} />
      {children}
    </div>;
  }

  if (pathname === '/app/resume-onboarding' && !hasActualWorkspace) return <>{children}</>;
  if (pathname === '/app/farm-onboarding' && (!isSupplier && !isVeterinarian && !hasDriverProfile && !isPlatformAdmin)) {
    return <OnboardingShell role="farmer"><Toaster richColors position="top-center"/>{children}</OnboardingShell>;
  }
  if (isSupplierOnlyAccount && (supplierOnboardingIncomplete || pathname === '/app/supplier/settings' || pathname === '/app/supplier/onboarding')) {
    return <OnboardingShell role="supplier" approved={!supplierOnboardingIncomplete}><Toaster richColors position="top-center"/>{children}</OnboardingShell>;
  }
  if (isVeterinarianOnlyAccount && (vetOnboardingIncomplete || pathname === '/app/vet/settings' || pathname === '/app/vet/onboarding')) {
    return <OnboardingShell role="veterinarian" approved={!vetOnboardingIncomplete}><Toaster richColors position="top-center"/>{children}</OnboardingShell>;
  }
  const roleBadge = role ? roleBadgeConfig[role] : null;

  const farmSwitcher = (onSelect?: () => void) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-sm font-medium transition-colors hover:border-primary/30 hover:bg-muted">
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-[11px] font-bold text-primary">
              {farm?.name?.[0]?.toUpperCase() ?? 'F'}
            </span>
            <span className="truncate">{farm?.name}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>{t('shell.yourFarms')}</DropdownMenuLabel>
        {farms.map((f) => (
          <DropdownMenuItem
            key={f.id}
            onClick={() => {
              setFarm(f);
              onSelect?.();
            }}
            className={cn(f.id === farm?.id && 'bg-primary/10')}
          >
            {f.name}
          </DropdownMenuItem>
        ))}
        {farmCapacity?.org_id===farm?.org_id && farmCapacity?.can_manage && <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => router.push(farmCapacity.can_add && !subscriptionAccessRestricted ? '/app/settings?destination=add-farm#add-farm' : '/app/settings#subscription')}>
            <Plus className="mr-2 h-4 w-4" />
            {t(farmCapacity.can_add && !subscriptionAccessRestricted ? 'shell.addFarm' : 'settings.farms.viewPlans')}
          </DropdownMenuItem>
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const renderNav = (onNavClick?: () => void) => (
    <nav className="flex-1 space-y-7 overflow-y-auto px-4 py-5">
      {visibleGroups.map((group) => (
        <div key={group.labelKey}>
          <p className="px-3 pb-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground/65">
            {t(group.labelKey)}
          </p>
          <div className="space-y-1">
            {group.items.map((item) => {
              const active = isNavItemActive(item.href);
              if (item.href === '/app/platform' && isPlatformAdmin) {
                return (
                  <div key={item.href} className="space-y-1">
                    <button type="button" onClick={() => setPlatformMenuOpen((open) => !open)} aria-expanded={platformMenuOpen} aria-controls="platform-navigation-submenu" className={cn('flex min-h-touch w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium', active || platformMenuOpen ? 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200/70' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground')}>
                      <item.icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{t(item.labelKey)}</span>
                      <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', platformMenuOpen && 'rotate-180')} />
                    </button>
                    {platformMenuOpen && <div id="platform-navigation-submenu" className="ml-4 space-y-1 border-l border-border pl-3">
                      {[
                        ['Platform operations', '/app/platform?section=organisations'],
                        ['Users and security', '/app/platform?section=superusers'],
                        ['Platform settings', '/app/platform?section=site-settings'],
                        ['Platform audit', '/app/platform?section=audit'],
                        ...(isSuperAdmin ? [['Live operations command centre', '/app/platform/command-centre']] : []),
                        ...(isSuperAdmin ? [['Veterinary administration', '/app/platform/vet-admin']] : []),
                        ...(isMarketplaceAdmin ? [['Marketplace administration', '/app/platform/marketplace']] : []),
                        ...(isInsuranceAdmin ? [['Insurance administration', '/app/platform/insurance']] : []),
                      ].map(([label, href]) => <Link key={href} href={href} onClick={onNavClick} className="flex min-h-9 items-center rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground">{label}</Link>)}
                    </div>}
                  </div>
                );
              }
              return (
                <Link                  key={item.href}
                  href={item.href}
                  onClick={onNavClick}
                  id={`tour-nav-${item.href.replace(/^\/app\//, '').replaceAll('/', '-')}`}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'group relative flex min-h-touch items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-all duration-200',
                    active
                      ? 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200/70'
                      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-3 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-accent"
                    />
                  )}
                  <item.icon
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0 transition-transform duration-200',
                      !active && 'group-hover:scale-110'
                    )}
                  />
                  <span className="truncate">{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const supportCard = (onEnd: () => void) => (
    <div className="px-3 pb-3">
      <div className="rounded-xl border border-warning/30 bg-warning/5 px-3 py-2.5">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-warning">
          <AlertTriangle className="h-3.5 w-3.5" />
          {t('shell.supportMode')}
        </div>
        <p className="mb-2 text-xs text-muted-foreground">
          {t('shell.expires')} {new Date(activeSupportSession!.expires_at).toLocaleTimeString()}
        </p>
        <button
          onClick={onEnd}
          className="flex w-full items-center justify-center gap-1 rounded-md bg-warning px-2 py-1.5 text-xs font-semibold text-warning-foreground transition-colors hover:bg-warning/90"
        >
          <XCircle className="h-3 w-3" />
          {t('shell.endSession')}
        </button>
      </div>
    </div>
  );

  const sidebarFooter = (onNavClick?: () => void) => (
    <div className="border-t border-border p-3">
      <InstallButton className="mb-1 w-full justify-start" />
      <button
        onClick={() => {
          onNavClick?.();
          signOut().then(() => router.push('/'));
        }}
        className="flex min-h-touch w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <LogOut className="h-4 w-4 shrink-0" />
        {t('shell.signOut')}
      </button>
    </div>
  );

  const sidebarIdentity = (onSelect?: () => void) => (
    <div className="space-y-3 border-b border-border/80 p-4">
      {farm && farms.length > 0 && farmSwitcher(onSelect)}
      <div className="flex flex-wrap items-center gap-2">
        {roleBadge && (
          <span
            className={cn(
              'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
              roleBadge.color
            )}
          >
            {t(roleBadge.labelKey)}
          </span>
        )}
        {subscription && (
          <Link
            href="/app/settings"
            onClick={onSelect}
            className={cn(
              'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-opacity hover:opacity-80',
              subscriptionColor(subscription.status)
            )}
          >
            {subscriptionLabel(subscription.status, subscription.plan_name, t)}
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[hsl(var(--background))]">
      <a href="#main-content" className="sr-only z-[100] rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      {!isDriverOnlyAccount && !isSupplierOnlyAccount && !isVeterinarianOnlyAccount && <CommandPalette groups={visibleGroups} open={paletteOpen} onOpenChange={setPaletteOpen} />}
      <Toaster richColors position="top-center" />
      <DriverJobRequestListener enabled={driverVerified} soundEnabled={notificationSoundEnabled} />
      {isFarmMember && <BuyerDeliveryCodeListener key={user.id} userId={user.id} notifications={deliveryNotifications.items} markRead={deliveryNotifications.markRead} />}
      <BuyerRefundActionListener enabled={isFarmMember && !isSupplier && !isDriver && !isPlatformAdmin} userId={user.id} />
      <SupplierOrderNotificationListener enabled={isSupplier} userId={user.id} soundEnabled={notificationSoundEnabled} />
      {isFarmMember && !isPlatformAdmin && !isSupplierOnlyAccount && !isVeterinarianOnlyAccount && <FarmerWelcome />}
      {isPlatformAdmin && <GuidedTour groups={visibleGroups} />}

      <aside className="fixed inset-y-0 left-0 hidden w-[17rem] flex-col border-r border-border/80 bg-card lg:flex">
        <div className="flex h-[4.5rem] items-center border-b border-border/80 px-6">
          <Link href={isSupplier ? '/app/supplier' : isDriver ? '/app/driver' : isVeterinarianOnlyAccount ? (vetOnboardingIncomplete ? '/app/vet/onboarding' : '/app/vet') : '/app/dashboard'} className="group rounded-lg" aria-label="DairiQ home">
            <Logo />
          </Link>
        </div>
        {sidebarIdentity()}
        {renderNav()}
        {activeSupportSession && supportCard(handleEndSupport)}
        {sidebarFooter()}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          />
          <aside
            id="mobile-navigation-drawer"
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            aria-label="Navigation menu"
            className="relative flex h-[100dvh] w-[min(17rem,86vw)] animate-slide-in-right flex-col border-r border-border/80 bg-card shadow-float"
          >
            <div className="flex h-[4.5rem] items-center justify-between border-b border-border/80 px-5">
              <Link href={isSupplier ? '/app/supplier' : isDriver ? '/app/driver' : isVeterinarianOnlyAccount ? (vetOnboardingIncomplete ? '/app/vet/onboarding' : '/app/vet') : '/app/dashboard'} className="group" onClick={() => setSidebarOpen(false)}>
                <Logo />
              </Link>
              <button
                onClick={() => setSidebarOpen(false)}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-border/70 transition-colors hover:bg-muted"
                aria-label={t('shell.closeMenu')}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {sidebarIdentity(() => setSidebarOpen(false))}
            {renderNav(() => setSidebarOpen(false))}
            {activeSupportSession &&
              supportCard(() => {
                handleEndSupport();
                setSidebarOpen(false);
              })}
            {sidebarFooter(() => setSidebarOpen(false))}
          </aside>
        </div>
      )}

      <div className="ml-0 flex min-w-0 flex-1 flex-col lg:ml-[17rem]">
        <header className="sticky top-0 z-30 flex h-[4.5rem] items-center justify-between gap-3 border-b border-border/80 bg-card/95 px-4 shadow-[0_1px_0_rgba(15,61,46,0.025)] backdrop-blur-xl lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              className="-ml-2 flex h-11 w-11 items-center justify-center rounded-xl border border-border/70 transition-colors hover:bg-muted lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label={t('shell.openMenu')}
              aria-expanded={sidebarOpen}
              aria-controls="mobile-navigation-drawer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link href={isSupplier ? '/app/supplier' : isDriver ? '/app/driver' : isVeterinarianOnlyAccount ? (vetOnboardingIncomplete ? '/app/vet/onboarding' : '/app/vet') : '/app/dashboard'} className="group lg:hidden">
              <LogoMark className="h-8 w-8 rounded-lg text-base" />
            </Link>
            <Breadcrumbs pathname={pathname} />
            {farm && farms.length > 0 && (
              <Badge variant="secondary" className="hidden xl:inline-flex">
                {farm.name}
              </Badge>
            )}
            {roleBadge && (
              <span
                className={cn(
                  'hidden items-center rounded-md border px-2 py-0.5 text-xs font-medium xl:inline-flex',
                  roleBadge.color
                )}
              >
                {t(roleBadge.labelKey)}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {!isDriverOnlyAccount && !isSupplierOnlyAccount && !isVeterinarianOnlyAccount && <CommandPaletteTrigger onOpen={() => setPaletteOpen(true)} />}
            {!isDriverOnlyAccount && (
              <button
                onClick={() => setPaletteOpen(true)}
                className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-muted md:hidden"
                aria-label={t('shell.search')}
              >
                <Search className="h-4 w-4" />
              </button>
            )}

            {activeSupportSession && (
              <button
                onClick={handleEndSupport}
                className="hidden items-center gap-1.5 rounded-full bg-warning px-3 py-1.5 text-xs font-semibold text-warning-foreground shadow-sm transition-colors hover:bg-warning/90 sm:flex"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{t('shell.endSupport')}</span>
                <XCircle className="h-3.5 w-3.5" />
              </button>
            )}

            <span
              id="tour-offline"
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex',
                isOnline
                  ? 'border-success/20 bg-success/5 text-success'
                  : 'border-warning/20 bg-warning/5 text-warning'
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', isOnline ? 'bg-success' : 'bg-warning')} />
              {isOnline ? t('shell.online') : t('shell.offline')}
            </span>

            {!isDriverOnlyAccount && <div className="hidden sm:block"><LanguageSwitcher /></div>}
            <NotificationHub isSupplier={isSupplier} isDriver={isDriver} isVeterinarian={isVeterinarian} isPlatformAdmin={isPlatformAdmin} isFarmMember={isFarmMember} canManageFarmAlerts={isAdmin} deliveryNotifications={deliveryNotifications.items} markDeliveryNotificationRead={deliveryNotifications.markRead} />
            <div className="hidden sm:block"><NotificationSoundControl enabled={isSupplier || isDriver} soundEnabled={notificationSoundEnabled} onSoundEnabledChange={setNotificationSoundEnabled} /></div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground ring-2 ring-transparent transition-all hover:ring-primary/25"
                  aria-label={t('shell.accountMenu')}
                >
                  {user.email?.[0]?.toUpperCase()}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="truncate text-sm font-medium leading-none">{user.email}</p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push('/app/settings')}>
                  <User className="mr-2 h-4 w-4" />
                  {t('shell.profileSettings')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push('/app/settings#account')}>
                  <KeyRound className="mr-2 h-4 w-4" />
                  {t('shell.changePassword')}
                </DropdownMenuItem>
                {(isFarmMember||isPlatformAdmin)&&!isSupplierOnlyAccount&&!isVeterinarianOnlyAccount&&<DropdownMenuItem onClick={startTour}>
                  <Compass className="mr-2 h-4 w-4" />
                  {t('tour.take')}
                </DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => signOut().then(() => router.push('/'))}>
                  <LogOut className="mr-2 h-4 w-4" />
                  {t('shell.signOut')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main id="main-content" className="min-w-0 flex-1 overflow-x-hidden px-4 py-5 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6 lg:px-8 lg:py-8 lg:pb-20">
          {activeSupportSession && (
            <div className="mb-4 flex items-center gap-3 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium">{t('shell.supportActive')}</span>
                <span className="hidden text-sm text-muted-foreground sm:inline">
                  {' '}
                  — {activeSupportSession.reason}
                </span>
                <span className="block text-xs text-muted-foreground sm:ml-2 sm:inline">
                  {t('shell.expires')} {new Date(activeSupportSession.expires_at).toLocaleTimeString()}
                </span>
              </div>
            </div>
          )}
          {children}
        </main>
        <SyncStatusBar />
      </div>

      <nav
        id="tour-mobile-navigation"
        aria-label="Primary mobile navigation"
        style={{ gridTemplateColumns: `repeat(${mobileNavItems.length + 1}, minmax(0, 1fr))` }}
        className="fixed inset-x-0 bottom-0 z-30 grid min-h-[4.5rem] border-t border-border/80 bg-card/95 px-1 pt-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgba(15,61,46,0.06)] backdrop-blur-xl lg:hidden"
      >
        {mobileNavItems.map((item) => {
          const active = isNavItemActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-center transition-colors',
                active ? 'text-primary' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
              )}
            >
              <item.icon className={cn('h-5 w-5 shrink-0', active && 'stroke-[2.5]')} aria-hidden="true" />
              <span className="max-w-full truncate text-[10px] font-semibold leading-tight">{t(item.labelKey)}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open more navigation options"
          aria-expanded={sidebarOpen}
          aria-controls="mobile-navigation-drawer"
          className={cn(
            'flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground',
            sidebarOpen && 'bg-primary/10 text-primary'
          )}
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          <span className="text-[10px] font-semibold leading-tight">More</span>
        </button>
      </nav>

      <SupportChatWidget />
    </div>
  );
}

