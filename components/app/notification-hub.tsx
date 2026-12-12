'use client';

import Link from 'next/link';
import { Bell, ChevronRight, ShieldCheck, Stethoscope, Truck, Store, HeartPulse } from 'lucide-react';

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

export function NotificationHub({
  isSupplier,
  isDriver,
  isVeterinarian,
  isPlatformAdmin,
  isFarmMember,
  canManageFarmAlerts,
}: NotificationHubProps) {
  const destinations: Destination[] = [];

  if (isSupplier) {
    destinations.push({
      href: '/app/supplier/alerts',
      label: 'Supplier alerts',
      description: 'Order, stock, payout and verification activity',
      icon: Store,
    });
  }
  if (isDriver) {
    destinations.push({
      href: '/app/driver',
      label: 'Driver activity',
      description: 'Delivery offers and active assignments',
      icon: Truck,
    });
  }
  if (isVeterinarian) {
    destinations.push({
      href: '/app/vet',
      label: 'Veterinary workspace',
      description: 'Farm requests and clinical work',
      icon: Stethoscope,
    });
  }
  if (isFarmMember) {
    destinations.push({
      href: canManageFarmAlerts ? '/app/alerts' : '/app/health',
      label: canManageFarmAlerts ? 'Farm alerts' : 'Farm health activity',
      description: canManageFarmAlerts
        ? 'Alert history and notification preferences'
        : 'Health events and follow-up activity',
      icon: HeartPulse,
    });
  }
  if (isPlatformAdmin) {
    destinations.push({
      href: '/app/platform',
      label: 'Platform activity',
      description: 'Administration and operational oversight',
      icon: ShieldCheck,
    });
  }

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
      <div className="absolute right-0 z-50 mt-2 w-[min(21rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl">
        <div className="border-b border-border px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Activity and alerts for your workspace
          </p>
        </div>
        <div className="p-2">
          {destinations.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-[3.75rem] items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{item.description}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            );
          })}
        </div>
        <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
          Live order and delivery alerts continue to use your existing notification settings.
        </p>
      </div>
    </details>
  );
}
