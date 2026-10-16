'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  LayoutDashboard, Beef, Droplets, Heart, Stethoscope, Calculator, Bot,
  Menu, X, LogOut, ChevronDown, Plus, Settings, ShieldCheck, Shield, ListTodo,
  Globe, Building2, AlertTriangle, XCircle, Wheat, Bell, Loader2, KeyRound, User,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/lib/auth-context';
import { useFarm, type FarmRole } from '@/lib/farm-context';
import { useOffline } from '@/lib/offline/offline-context';
import { SyncStatusBar } from '@/components/offline/sync-status-bar';
import { InstallButton } from '@/components/offline/install-prompt';
import { cn } from '@/lib/utils';

type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
  staffVisible?: boolean;
};

const navItems: NavItem[] = [
  { href: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/app/herd', label: 'Herd', icon: Beef },
  { href: '/app/milk', label: 'Milk', icon: Droplets },
  { href: '/app/breeding', label: 'Breeding', icon: Heart },
  { href: '/app/health', label: 'Health', icon: Stethoscope },
  { href: '/app/food', label: 'Feed', icon: Wheat },
  { href: '/app/finance', label: 'Finance', icon: Calculator, adminOnly: true },
  { href: '/app/data-quality', label: 'Data Quality', icon: ShieldCheck, adminOnly: true },
  { href: '/app/alerts', label: 'Alerts', icon: Bell, adminOnly: true },
  { href: '/app/admin', label: 'Farm Admin', icon: Shield, adminOnly: true },
  { href: '/app/organisation', label: 'Organisation', icon: Building2, adminOnly: true },
  { href: '/app/platform', label: 'Platform', icon: Globe, adminOnly: true },
  { href: '/app/ai', label: 'AI Assistant', icon: Bot },
];

const roleBadgeConfig: Record<FarmRole, { label: string; color: string }> = {
  FARM_OWNER: { label: 'Owner', color: 'bg-warning/10 text-warning border-warning/20' },
  FARM_ADMIN: { label: 'Admin', color: 'bg-primary/10 text-primary border-primary/20' },
  FARM_MANAGER: { label: 'Manager', color: 'bg-chart-3/10 text-chart-3 border-chart-3/20' },
  STAFF: { label: 'Staff', color: 'bg-muted text-muted-foreground border-border' },
  VETERINARIAN: { label: 'Vet', color: 'bg-chart-4/10 text-chart-4 border-chart-4/20' },
  ACCOUNTANT: { label: 'Accountant', color: 'bg-chart-2/10 text-chart-2 border-chart-2/20' },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, signOut, twoFactorRequired, twoFactorVerified, twoFactorChecked } = useAuth();
  const { farm, farms, setFarm, loading: farmLoading, role, isAdmin, canAccessFinance, isPlatformAdmin, isOrgOwner, activeSupportSession, endSupportSession, subscription } = useFarm();
  const { isOnline } = useOffline();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handleEndSupport = async () => {
    await endSupportSession();
    router.push('/app/platform');
  };

  useEffect(() => {
    if (!loading && !user) {
      router.push('/signin');
    }
  }, [loading, user, router]);

  // Redirect to 2FA verification if required and not yet verified
  useEffect(() => {
    if (!loading && user && twoFactorRequired && !twoFactorVerified) {
      router.push(`/app/verify-2fa?uid=${user.id}`);
    }
  }, [loading, user, twoFactorRequired, twoFactorVerified, router]);

  // Auto-expire: if the support session's expiry time passes, reload to clear it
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

  if (loading || (user && !twoFactorChecked) || (user && farmLoading && !farm)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-xl animate-pulse">
            <span className="font-display">Q</span>
          </div>
          <p className="text-sm text-muted-foreground">Loading your farm...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  // Block access until 2FA is verified — but not on the verify page itself
  if (twoFactorRequired && !twoFactorVerified && pathname !== '/app/verify-2fa') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
            <ShieldCheck className="h-6 w-6 text-primary" />
          </div>
          <p className="text-sm text-muted-foreground">Two-factor authentication required. Redirecting...</p>
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  // On the verify-2fa page, render children directly without the shell chrome
  if (pathname === '/app/verify-2fa') {
    return <>{children}</>;
  }

  const visibleNavItems = navItems.filter((item) => {
    if (item.href === '/app/finance' && !canAccessFinance) return false;
    if (item.href === '/app/admin' && !isAdmin) return false;
    if (item.href === '/app/data-quality' && !isAdmin) return false;
    if (item.href === '/app/alerts' && !isAdmin) return false;
    if (item.href === '/app/organisation' && !isOrgOwner && !isPlatformAdmin) return false;
    if (item.href === '/app/platform' && !isPlatformAdmin) return false;
    return true;
  });

  const roleBadge = role ? roleBadgeConfig[role] : null;

  const renderNav = (onNavClick?: () => void) => (
    <nav className="flex-1 px-3 space-y-1">
      {visibleNavItems.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavClick}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            <item.icon className="h-4 w-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-background flex">
      {/* Sidebar - desktop */}
      <aside className="hidden lg:flex w-64 flex-col border-r border-border bg-card">
        <div className="flex h-16 items-center gap-2 px-6 border-b border-border">
          <Link href="/app/dashboard" className="flex items-center gap-2 group">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold">
              <span className="font-display">Q</span>
            </div>
            <span className="font-display text-lg font-bold tracking-tight">
              Dairi<span className="text-primary">Q</span>
            </span>
          </Link>
        </div>

        <div className="p-3">
          {farm && (
            <div className="space-y-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="w-full flex items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm font-medium hover:bg-muted transition-colors">
                    <span className="truncate">{farm.name}</span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-56">
                  <DropdownMenuLabel>Your farms</DropdownMenuLabel>
                  {farms.map((f) => (
                    <DropdownMenuItem
                      key={f.id}
                      onClick={() => setFarm(f)}
                      className={cn(f.id === farm.id && 'bg-primary/10')}
                    >
                      {f.name}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => router.push('/app/settings')}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add farm
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {roleBadge && (
                <div className={cn('inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium', roleBadge.color)}>
                  {roleBadge.label}
                </div>
              )}
              {subscription && (
                <Link
                  href="/app/settings"
                  className={cn(
                    'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-colors hover:opacity-80',
                    subscription.status === 'ACTIVE' && 'border-success/20 bg-success/10 text-success',
                    subscription.status === 'TRIAL' && 'border-warning/20 bg-warning/10 text-warning',
                    subscription.status === 'EXPIRED' && 'border-destructive/20 bg-destructive/10 text-destructive',
                    subscription.status === 'CANCELLED' && 'border-border bg-muted text-muted-foreground',
                  )}
                >
                  {subscription.status === 'ACTIVE' ? subscription.plan_name
                    : subscription.status === 'TRIAL' ? 'Trial'
                    : subscription.status === 'EXPIRED' ? 'Expired'
                    : subscription.status === 'CANCELLED' ? 'Cancelled'
                    : subscription.status}
                </Link>
              )}
            </div>
          )}
        </div>

        {renderNav()}

        {activeSupportSession && (
          <div className="px-3 pt-2">
            <div className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-warning mb-1">
                <AlertTriangle className="h-3.5 w-3.5" />
                Support Mode
              </div>
              <p className="text-xs text-muted-foreground mb-2">
                Expires {new Date(activeSupportSession.expires_at).toLocaleTimeString()}
              </p>
              <button
                onClick={handleEndSupport}
                className="w-full flex items-center justify-center gap-1 rounded-md bg-warning px-2 py-1 text-xs font-semibold text-warning-foreground hover:bg-warning/90 transition-colors"
              >
                <XCircle className="h-3 w-3" />
                End Session
              </button>
            </div>
          </div>
        )}

        <div className="p-3 border-t border-border">
          <Link
            href="/app/settings"
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
              pathname === '/app/settings'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            <Settings className="h-4 w-4 shrink-0" />
            Settings
          </Link>
          <div className="px-3 py-2">
            <InstallButton className="w-full justify-start" />
          </div>
          <button
            onClick={() => signOut().then(() => router.push('/'))}
            className="w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile sidebar */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/40" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-64 flex-col border-r border-border bg-card animate-slide-in-right flex h-full">
            <div className="flex h-16 items-center justify-between px-4 border-b border-border">
              <Link href="/app/dashboard" className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold">
                  <span className="font-display">Q</span>
                </div>
                <span className="font-display text-lg font-bold tracking-tight">
                  Dairi<span className="text-primary">Q</span>
                </span>
              </Link>
              <button onClick={() => setSidebarOpen(false)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNav(() => setSidebarOpen(false))}
            {farm && (
              <div className="p-3 space-y-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="w-full flex items-center justify-between rounded-lg border border-border px-3 py-2.5 text-sm font-medium hover:bg-muted transition-colors">
                      <span className="truncate">{farm.name}</span>
                      <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    <DropdownMenuLabel>Your farms</DropdownMenuLabel>
                    {farms.map((f) => (
                      <DropdownMenuItem
                        key={f.id}
                        onClick={() => { setFarm(f); setSidebarOpen(false); }}
                        className={cn(f.id === farm.id && 'bg-primary/10')}
                      >
                        {f.name}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => router.push('/app/settings')}>
                      <Plus className="h-4 w-4 mr-2" />
                      Add farm
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                {roleBadge && (
                  <div className={cn('inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium', roleBadge.color)}>
                    {roleBadge.label}
                  </div>
                )}
                {subscription && (
                  <Link
                    href="/app/settings"
                    onClick={() => setSidebarOpen(false)}
                    className={cn(
                      'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium transition-colors hover:opacity-80',
                      subscription.status === 'ACTIVE' && 'border-success/20 bg-success/10 text-success',
                      subscription.status === 'TRIAL' && 'border-warning/20 bg-warning/10 text-warning',
                      subscription.status === 'EXPIRED' && 'border-destructive/20 bg-destructive/10 text-destructive',
                      subscription.status === 'CANCELLED' && 'border-border bg-muted text-muted-foreground',
                    )}
                  >
                    {subscription.status === 'ACTIVE' ? subscription.plan_name
                      : subscription.status === 'TRIAL' ? 'Trial'
                      : subscription.status === 'EXPIRED' ? 'Expired'
                      : subscription.status === 'CANCELLED' ? 'Cancelled'
                      : subscription.status}
                  </Link>
                )}
              </div>
            )}
            {activeSupportSession && (
              <div className="px-3 pt-2">
                <div className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-warning mb-1">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Support Mode
                  </div>
                  <p className="text-xs text-muted-foreground mb-2">
                    Expires {new Date(activeSupportSession.expires_at).toLocaleTimeString()}
                  </p>
                  <button
                    onClick={() => { handleEndSupport(); setSidebarOpen(false); }}
                    className="w-full flex items-center justify-center gap-1 rounded-md bg-warning px-2 py-1 text-xs font-semibold text-warning-foreground hover:bg-warning/90 transition-colors"
                  >
                    <XCircle className="h-3 w-3" />
                    End Session
                  </button>
                </div>
              </div>
            )}
            <div className="p-3 border-t border-border">
              <div className="px-0 py-2">
                <InstallButton className="w-full justify-start" />
              </div>
              <button
                onClick={() => signOut().then(() => router.push('/'))}
                className="w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="h-16 border-b border-border bg-card/80 backdrop-blur-sm flex items-center justify-between px-4 lg:px-6 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden p-2 -ml-2"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold">
                <span className="font-display">Q</span>
              </div>
            </div>
            {farm && (
              <Badge variant="secondary" className="hidden sm:inline-flex">
                {farm.name}
              </Badge>
            )}
            {roleBadge && (
              <span className={cn('hidden sm:inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium', roleBadge.color)}>
                {roleBadge.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {activeSupportSession && (
              <button
                onClick={handleEndSupport}
                className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-1.5 text-xs font-semibold text-warning-foreground hover:bg-warning/90 transition-colors shadow-sm"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>End Support</span>
                <XCircle className="h-3.5 w-3.5" />
              </button>
            )}
            <span className={cn(
              'hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-md border',
              isOnline
                ? 'text-success border-success/20 bg-success/5'
                : 'text-warning border-warning/20 bg-warning/5'
            )}>
              <span className={cn('h-1.5 w-1.5 rounded-full', isOnline ? 'bg-success' : 'bg-warning')} />
              {isOnline ? 'Online' : 'Offline'}
            </span>
            <span className="text-sm text-muted-foreground hidden sm:inline">
              {user.email}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity">
                  {user.email?.[0]?.toUpperCase()}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium leading-none">{user.email}</p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push('/app/settings')}>
                  <User className="h-4 w-4 mr-2" />
                  Profile & Settings
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push('/app/settings#account')}>
                  <KeyRound className="h-4 w-4 mr-2" />
                  Change Password
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => signOut().then(() => router.push('/'))}>
                  <LogOut className="h-4 w-4 mr-2" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 overflow-auto pb-14">
          {activeSupportSession && (
            <div className="mb-4 flex items-center gap-3 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3">
              <AlertTriangle className="h-4 w-4 text-warning shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="font-medium text-sm">Support Mode Active</span>
                <span className="text-muted-foreground text-sm hidden sm:inline"> — {activeSupportSession.reason}</span>
                <span className="text-xs text-muted-foreground block sm:inline sm:ml-2">
                  Expires {new Date(activeSupportSession.expires_at).toLocaleTimeString()}
                </span>
              </div>
            </div>
          )}
          {children}
        </main>
        <SyncStatusBar />
      </div>
    </div>
  );
}
