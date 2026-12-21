'use client';

import Link from 'next/link';
import { useRef } from 'react';
import { Bell, ChevronRight, ShieldCheck, Stethoscope, Truck, Store, HeartPulse } from 'lucide-react';
import { NotificationSoundControl } from '@/components/app/notification-sound-control';
import { usePreferences } from '@/lib/preferences-context';
import type { BuyerDeliveryNotification } from '@/lib/use-buyer-delivery-notifications';

type NotificationHubProps = {
  isSupplier: boolean;
  isDriver: boolean;
  isVeterinarian: boolean;
  isPlatformAdmin: boolean;
  isFarmMember: boolean;
  canManageFarmAlerts: boolean;
  deliveryNotifications: BuyerDeliveryNotification[];
  markDeliveryNotificationRead: (id: string) => Promise<void>;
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
  deliveryNotifications,
  markDeliveryNotificationRead,
}: NotificationHubProps) {
  const { notificationSoundEnabled, setNotificationSoundEnabled, preferencesLoaded } = usePreferences();
  const unread = deliveryNotifications.filter(item => !item.read_at).length;
  const menu = useRef<HTMLDetailsElement>(null);
  const closeMenu = () => { if (menu.current) menu.current.open = false; };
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
    <details ref={menu} className="relative">
      <summary
        aria-label={unread ? `Open notifications, ${unread} unread delivery alerts` : "Open notifications"}
        title="Notifications"
        className="relative flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[1.2rem] rounded-full bg-primary px-1 text-center text-[10px] font-bold leading-5 text-primary-foreground">{unread > 9 ? "9+" : unread}</span>}
      </summary>
      <div className="absolute right-0 z-50 mt-2 w-[min(21rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notifications</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Activity and alerts for your workspace</p>
          </div>
          <NotificationSoundControl enabled={isFarmMember && preferencesLoaded} soundEnabled={notificationSoundEnabled} onSoundEnabledChange={setNotificationSoundEnabled} tone="buyer" />
        </div>
        <div className="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
          {isFarmMember && deliveryNotifications.length > 0 && <section aria-label="Delivery notifications" className="mb-2 border-b border-border pb-2">
            <p className="px-3 py-2 text-xs font-semibold text-muted-foreground">Delivery notifications</p>
            {deliveryNotifications.map(item => (
              <Link key={item.id} href={`/app/marketplace/orders/${item.order_id}${item.status === 'ACTIVE' ? '#delivery-confirmation-code' : ''}`}
                onClick={() => { if (!item.read_at) void markDeliveryNotificationRead(item.id); closeMenu(); }}
                className={`flex min-h-[3.75rem] items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${!item.read_at ? 'bg-primary/5' : ''}`}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="h-4 w-4" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{item.status === 'ACTIVE' ? 'Your driver has arrived' : item.status === 'CONFIRMED' ? 'Delivery confirmed' : 'Delivery code no longer active'}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">Order {item.order_number}{item.status === 'ACTIVE' ? ' · View your delivery code' : ''}</span>
                  <time dateTime={item.created_at} className="mt-0.5 block text-[11px] text-muted-foreground">{new Date(item.created_at).toLocaleString()}</time>
                </span>
                {!item.read_at && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            ))}
          </section>}
          {destinations.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={closeMenu}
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
