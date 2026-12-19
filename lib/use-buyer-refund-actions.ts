'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { RefundChoice } from '@/lib/marketplace-refunds';

export function useBuyerRefundActions(userId?: string, orderId?: string) {
  const scope = userId ? `${userId}:${orderId ?? 'all'}` : '';
  const [result, setResult] = useState<{ scope: string; choices: RefundChoice[] }>({ scope: '', choices: [] });
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    if (!userId) return;
    const { data, error } = await supabase.rpc('get_buyer_cancelled_refund_choices', { p_order_id: orderId ?? null });
    if (!error && request === generation.current) {
      setResult({ scope, choices: (data ?? []) as RefundChoice[] });
    }
  }, [userId, orderId, scope]);
  useEffect(() => {
    if (!userId) return;
    void refresh();
    const filter = orderId ? `order_id=eq.${orderId}` : `buyer_user_id=eq.${userId}`;
    const orderFilter = orderId ? `id=eq.${orderId}` : `buyer_user_id=eq.${userId}`;
    const channel = supabase.channel(`buyer-refund-actions:${scope}:${Math.random()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'marketplace_refund_cases', filter }, () => { void refresh(); })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'marketplace_refund_cases', filter }, () => { void refresh(); })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'marketplace_orders', filter: orderFilter }, () => { void refresh(); })
      .subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
    const onFocus = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(onFocus, 20000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [userId, orderId, refresh, scope]);
  return { choices: result.scope === scope ? result.choices : [], refresh };
}
