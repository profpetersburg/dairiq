'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

export type PaymentProvider = 'mpesa' | 'paystack';
export type PaymentProviderSettings = {
  mpesa_enabled: boolean;
  paystack_enabled: boolean;
  revision: number;
  updated_at: string;
};
export const PAYMENT_METHODS_UNAVAILABLE = 'Payment methods are temporarily unavailable. Refresh and try again.';
export const PAYMENT_PROVIDER_DISABLED = 'This payment method is temporarily unavailable. Choose an available method.';

export function providerEnabled(settings: PaymentProviderSettings | null, provider: PaymentProvider) {
  return settings !== null && (provider === 'mpesa' ? settings.mpesa_enabled : settings.paystack_enabled);
}

export function usePaymentProviders() {
  const [settings, setSettings] = useState<PaymentProviderSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++request.current;
    try {
      const { data, error } = await supabase.from('platform_payment_provider_settings')
        .select('mpesa_enabled,paystack_enabled,revision,updated_at').eq('id', true).single();
      if (error || !data || !(data.mpesa_enabled || data.paystack_enabled)) throw new Error(PAYMENT_METHODS_UNAVAILABLE);
      if (request.current === current) { setSettings(data); setError(''); }
    } catch {
      if (request.current === current) { setSettings(null); setError(PAYMENT_METHODS_UNAVAILABLE); }
    } finally {
      if (request.current === current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const onFocus = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const interval = setInterval(onFocus, 15000);
    return () => { request.current++; clearInterval(interval); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [refresh]);
  return { settings, loading, error, refresh };
}
