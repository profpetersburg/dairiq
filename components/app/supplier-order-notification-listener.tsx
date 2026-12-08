'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { playNotificationSound, unlockNotificationSound } from '@/lib/notification-sound';

type NewOrder = { id: string; supplier_id: string; order_number: string; status: string };

export function SupplierOrderNotificationListener({
  enabled,
  userId,
}: {
  enabled: boolean;
  userId: string;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!enabled || !userId) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const unlockAudio = () => { void unlockNotificationSound().catch(() => undefined); };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);

    const subscribe = async () => {
      const { data: supplier, error } = await supabase
        .from('suppliers')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle();
      if (cancelled || error || !supplier?.id) return;

      const alertedOrderIds = new Set<string>();
      const notifyPaidOrder = (record: NewOrder) => {
        if (record.supplier_id !== supplier.id || record.status !== 'PAID' || alertedOrderIds.has(record.id)) return;
        alertedOrderIds.add(record.id);
        playNotificationSound('supplier');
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

    void subscribe();
    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [enabled, userId, router]);

  return null;
}
