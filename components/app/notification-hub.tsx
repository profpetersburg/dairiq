'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Bell, ChevronRight, ShieldCheck, Stethoscope, Truck, Store, HeartPulse,
  RefreshCw, Clock, AlertCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useFarm } from '@/lib/farm-context';
import { useAuth } from '@/lib/auth-context';

type NotificationHubProps = {
  isSupplier: boolean;
  isDriver: boolean;
  isVeterinarian: boolean;
  isPlatformAdmin: boolean;
  isFarmMember: boolean;
  canManageFarmAlerts: boolean;
};

type Destination = {
  href: string;
  label: string;
  description: string;
  icon: typeof Bell;
};

type ActivityItem = {
  id: string;
  title: string;
  detail: string;
  status?: string | null;
  createdAt: string;
  href: string;
  source: string;
};

function readableStatus(value?: string | null) {
  if (!value) return '';
  return value.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function readableDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Recently'
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function NotificationHub({
  isSupplier,
  isDriver,
  isVeterinarian,
  isPlatformAdmin,
  isFarmMember,
  canManageFarmAlerts,
}: NotificationHubProps) {
  const { farm } = useFarm();
  const { user } = useAuth();
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const destinations: Destination[] = [];
  if (isSupplier) destinations.push({
    href: '/app/supplier/alerts',
    label: 'Supplier alerts',
    description: 'Order, stock, payout and verification activity',
    icon: Store,
  });
  if (isDriver) destinations.push({
    href: '/app/driver',
    label: 'Driver activity',
    description: 'Delivery offers and active assignments',
    icon: Truck,
  });
  if (isVeterinarian) destinations.push({
    href: '/app/vet',
    label: 'Veterinary workspace',
    description: 'Farm requests and clinical work',
    icon: Stethoscope,
  });
  if (isFarmMember) destinations.push({
    href: canManageFarmAlerts ? '/app/alerts' : '/app/health',
    label: canManageFarmAlerts ? 'Farm alerts' : 'Farm health activity',
    description: canManageFarmAlerts
      ? 'Alert history and notification preferences'
      : 'Health events and follow-up activity',
    icon: HeartPulse,
  });
  if (isPlatformAdmin) destinations.push({
    href: '/app/platform',
    label: 'Platform activity',
    description: 'Administration and operational oversight',
    icon: ShieldCheck,
  });

  const loadActivity = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setLoadFailed(false);
    const rows: ActivityItem[] = [];
    const jobs: Promise<void>[] = [];

    if (isFarmMember && canManageFarmAlerts && farm?.id) {
      jobs.push((async () => {
        const { data, error } = await supabase
          .from('alert_log')
          .select('id, alert_type, subject, status, created_at')
          .eq('farm_id', farm.id)
          .order('created_at', { ascending: false })
          .limit(6);
        if (error) throw error;
        (data ?? []).forEach((item) => rows.push({
          id: `farm:${item.id}`,
          title: item.subject || readableStatus(item.alert_type),
          detail: readableStatus(item.alert_type),
          status: item.status,
          createdAt: item.created_at,
          href: '/app/alerts',
          source: 'Farm',
        }));
      })());
    }

    if (isSupplier) {
      jobs.push((async () => {
        const { data: supplier, error: supplierError } = await supabase
          .from('suppliers').select('id').maybeSingle();
        if (supplierError) throw supplierError;
        if (!supplier?.id) return;
        const { data, error } = await supabase.rpc('supplier_alert_log', {
          p_supplier_id: supplier.id,
          p_limit: 6,
        });
        if (error) throw error;
        (data ?? []).forEach((item: {
          id: string; event_type: string; subject?: string | null; body?: string | null;
          status: string; created_at: string;
        }) => rows.push({
          id: `supplier:${item.id}`,
          title: item.subject || readableStatus(item.event_type),
          detail: item.body || readableStatus(item.event_type),
          status: item.status,
          createdAt: item.created_at,
          href: '/app/supplier/alerts',
          source: 'Supplier',
        }));
      })());
    }

    if (isDriver) {
      jobs.push((async () => {
        const { data: driver, error: driverError } = await supabase
          .from('delivery_drivers').select('id').maybeSingle();
        if (driverError) throw driverError;
        if (!driver?.id) return;
        const { data, error } = await supabase
          .from('delivery_assignments')
          .select('id, status, created_at')
          .eq('driver_id', driver.id)
          .order('created_at', { ascending: false })
          .limit(6);
        if (error) throw error;
        (data ?? []).forEach((item) => rows.push({
          id: `driver:${item.id}`,
          title: 'Delivery assignment',
          detail: 'Your delivery queue has an assignment update.',
          status: item.status,
          createdAt: item.created_at,
          href: '/app/driver',
          source: 'Driver',
        }));
      })());
    }

    if (isVeterinarian) {
      jobs.push((async () => {
        const { data, error } = await supabase
          .from('vet_service_requests')
          .select('id, service_type, priority, status, created_at')
          .eq('veterinarian_user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(6);
        if (error) throw error;
        (data ?? []).forEach((item) => rows.push({
          id: `vet:${item.id}`,
          title: item.service_type || 'Veterinary service request',
          detail: `${readableStatus(item.priority)} priority service request`,
          status: item.status,
          createdAt: item.created_at,
          href: '/app/vet',
          source: 'Veterinary',
        }));
      })());
    }

    if (isPlatformAdmin) {
      jobs.push((async () => {
        const { data, error } = await supabase
          .from('platform_audit_log')
          .select('id, action, entity_type, reason, created_at')
          .order('created_at', { ascending: false })
          .limit(6);
        if (error) throw error;
        (data ?? []).forEach((item) => rows.push({
          id: `platform:${item.id}`,
          title: readableStatus(item.action),
          detail: item.reason || readableStatus(item.entity_type),
          createdAt: item.created_at,
          href: '/app/platform',
          source: 'Platform',
        }));
      })());
    }

    const results = await Promise.allSettled(jobs);
    const failed = results.some((result) => result.status === 'rejected');
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    setActivity(rows.slice(0, 10));
    setLoadFailed(failed);
    setLoading(false);
  }, [user, farm?.id, isSupplier, isDriver, isVeterinarian, isPlatformAdmin, isFarmMember, canManageFarmAlerts]);

  useEffect(() => {
    void loadActivity();
  }, [loadActivity]);

  if (destinations.length === 0) return null;

  return (
    <details className="relative">
      <summary
        aria-label="Open notifications"
        title="Notifications"
        className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
      </summary>
      <div className="absolute right-0 z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notifications</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Recent activity across your workspaces</p>
          </div>
          <button
            type="button"
            onClick={() => void loadActivity()}
            disabled={loading}
            aria-label="Refresh notifications"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[min(26rem,65vh)] overflow-y-auto p-2">
          {loading && activity.length === 0 ? (
            <div className="flex items-center justify-center gap-2 px-3 py-8 text-xs text-muted-foreground" role="status">
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading recent activity…
            </div>
          ) : activity.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
              <Bell className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
              <p className="text-sm font-medium">You’re all caught up</p>
              <p className="text-xs text-muted-foreground">New activity will appear here when available.</p>
            </div>
          ) : (
            <div className="space-y-1">
              {activity.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  className="block rounded-xl px-3 py-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 text-sm font-medium">{item.title}</span>
                    {item.status && (
                      <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                        {readableStatus(item.status)}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.detail}</p>
                  <div className="mt-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>{item.source}</span><span aria-hidden="true">·</span><span>{readableDate(item.createdAt)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
          {loadFailed && (
            <div className="mx-1 mt-2 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-2.5 text-xs text-muted-foreground" role="status">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              Some workspace activity could not be loaded. Refresh to try again.
            </div>
          )}
        </div>

        <div className="border-t border-border p-2">
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Workspace shortcuts</p>
          {destinations.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium">{item.label}</span>
                  <span className="block text-[10px] text-muted-foreground">{item.description}</span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </Link>
            );
          })}
        </div>
        <p className="border-t border-border px-4 py-2 text-[10px] text-muted-foreground">
          Activity is read-only. Existing sound, email and SMS notification settings are unchanged.
        </p>
      </div>
    </details>
  );
}
