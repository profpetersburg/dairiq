'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export type BuyerDeliveryNotification = {
  id: string;
  assignment_id: string;
  order_id: string;
  order_number: string;
  created_at: string;
  read_at: string | null;
  status: 'ACTIVE' | 'CONFIRMED' | 'UNAVAILABLE';
};

export function useBuyerDeliveryNotifications(userId?: string) {
  const [result, setResult] = useState<{ userId: string; items: BuyerDeliveryNotification[] } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    let pending = false;
    const refresh = async () => {
      if (!live || pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const { data, error } = await supabase.rpc('get_my_delivery_code_notifications');
        if (live && !error && data) setResult(previous => {
          // A request started before a read action must not restore the unread badge.
          const read = new Map<string, string | null>(previous?.userId === userId ? previous.items.map(item => [item.id, item.read_at]) : []);
          const items = (data as BuyerDeliveryNotification[]).map(item => ({
            ...item, read_at: item.read_at ?? read.get(item.id) ?? null,
          }));
          return { userId, items };
        });
      } catch { /* retry on next poll; retain the last successful list */ }
      finally { pending = false; }
    };
    void refresh();
    const timer = window.setInterval(refresh, 4000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId]);

  const markRead = useCallback(async (id: string) => {
    if (!userId) return;
    try {
      const { data, error } = await supabase.rpc('mark_my_delivery_code_notification_read', { p_notification_id: id });
      if (error || data !== true) return;
      setResult(previous => previous?.userId === userId ? {
        userId, items: previous.items.map(item => item.id === id ? { ...item, read_at: item.read_at ?? new Date().toISOString() } : item),
      } : previous);
    } catch { /* leave unread; the buyer can open it again */ }
  }, [userId]);

  return { items: result?.userId === userId ? result?.items ?? [] : [], markRead };
}
