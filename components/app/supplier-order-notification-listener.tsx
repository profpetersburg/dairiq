'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { playNotificationSound } from '@/lib/notification-sound';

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

    const subscribe = async () => {
      const { data: supplier, error } = await supabase
        .from('suppliers')
        .select('id')
        .eq('user_id', userId)
        .maybeSingle();
      if (cancelled || error || !supplier?.id) return;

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
          (payload) => {
            const order = payload.new as NewOrder;
            if (order.supplier_id !== supplier.id) return;
            playNotificationSound('supplier');
            window.dispatchEvent(new CustomEvent('dairiq:supplier-new-order', { detail: { orderId: order.id } }));
            toast('New marketplace order received', {
              description: order.order_number ? `Order ${order.order_number} is awaiting your attention.` : 'A buyer has placed an order with your store.',
              duration: 14000,
              action: {
                label: 'View order',
                onClick: () => router.push('/app/supplier/orders'),
              },
            });
          }
        )
        .subscribe();
    };

    void subscribe();
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [enabled, userId, router]);

  return null;
}
