'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { playNotificationSound, unlockNotificationSound } from '@/lib/notification-sound';

type NewOrder = { id: string; supplier_id: string; order_number: string; status: string };

export function SupplierOrderNotificationListener({
  enabled,
  userId,
  soundEnabled,
}: {
  enabled: boolean;
  userId: string;
  soundEnabled: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const inSupplierWorkspace = pathname === '/app/supplier' || pathname.startsWith('/app/supplier/');

  useEffect(() => {
    if (!enabled || !userId) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const unlockAudio = () => { void unlockNotificationSound().catch(() => undefined); };
    const resumeAudio = () => {
      if (document.visibilityState === 'visible') unlockAudio();
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('touchend', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);
    window.addEventListener('pageshow', resumeAudio);
    document.addEventListener('visibilitychange', resumeAudio);

    const subscribe = async () => {
      const { data: supplier, error } = await supabase
        .from('suppliers')
        .select('id')
        .maybeSingle();
      if (cancelled || error || !supplier?.id) return;

      const alertedOrderIds = new Set<string>();
      const notifyPaidOrder = (record: NewOrder) => {
        if (record.supplier_id !== supplier.id || record.status !== 'PAID' || alertedOrderIds.has(record.id)) return;
        alertedOrderIds.add(record.id);
        if (soundEnabled) playNotificationSound('supplier');
        window.dispatchEvent(new CustomEvent('dairiq:supplier-new-order', { detail: { orderId: record.id } }));
        toast('New marketplace order received', {
          description: record.order_number ? `Order ${record.order_number} is awaiting your attention.` : 'A buyer has placed an order with your store.',
          duration: 14000,
          action: {
            label: 'View order',
            onClick: () => router.push('/app/supplier/orders'),
          },
        });
      };

      channel = supabase
        .channel(`supplier-new-orders:${supplier.id}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'marketplace_orders',
            filter: `supplier_id=eq.${supplier.id}`,
          },
          (payload) => notifyPaidOrder(payload.new as NewOrder)
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'marketplace_orders',
            filter: `supplier_id=eq.${supplier.id}`,
          },
          (payload) => notifyPaidOrder(payload.new as NewOrder)
        )
        .subscribe();
    };

    // The supplier workspace owns its single order/assignment channel and blocking decision prompt.
    if (!inSupplierWorkspace) void subscribe();
    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('touchend', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('pageshow', resumeAudio);
      document.removeEventListener('visibilitychange', resumeAudio);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [enabled, userId, router, soundEnabled, inSupplierWorkspace]);

  return null;
}

