'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export type BuyerDeliveryCode = {
  assignment_id: string;
  order_id: string;
  order_number: string;
  code: string;
};

/** Codes never leave React memory; the RPC is restricted to the authenticated buyer. */
export function useBuyerDeliveryCodes(userId?: string) {
  const [result, setResult] = useState<{ userId: string; codes: BuyerDeliveryCode[] } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    let pending = false;
    const refresh = async () => {
      if (!live || pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const { data, error } = await supabase.rpc('get_my_active_delivery_codes');
        if (live) setResult({ userId, codes: error ? [] : (data ?? []) as BuyerDeliveryCode[] });
      } catch {
        if (live) setResult({ userId, codes: [] });
      } finally { pending = false; }
    };
    void refresh();
    const interval = window.setInterval(refresh, 4000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      live = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [userId]);
  return result?.userId === userId ? result?.codes ?? [] : [];
}
