'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2, CheckCircle2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { usePreferences } from '@/lib/preferences-context';
import {
  fetchPushSubscriptions,
  savePushSubscription,
  removePushSubscription,
} from '@/lib/marketplace';

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function PushNotifications() {
  const { t } = usePreferences();
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSupported('serviceWorker' in navigator && 'PushManager' in window);
    if ('Notification' in window) setPermission(Notification.permission);
  }, []);

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    (async () => {
      try {
        const subs = await fetchPushSubscriptions();
        if (!cancelled) setSubscribed(subs.length > 0);
      } catch {
        // ignore
      }
    })();
    return () => { cancelled = true; };
  }, [supported]);

  const enable = async () => {
    setLoading(true);
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result !== 'granted') {
          toast.error(t('mp.drv.pushDenied'));
          setLoading(false);
          return;
        }
      }

      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      let subscription = existing;

      if (!subscription) {
        // Generate a VAPID key — in production this would be a fixed server key.
        // For now we use a generated Application Server key pair.
        const keyPair = await crypto.subtle.generateKey(
          { name: 'ECDSA', namedCurve: 'P-256' },
          true,
          ['sign', 'verify']
        );
        const publicKey = await crypto.subtle.exportKey('raw', keyPair.publicKey);
        const vapidKey = arrayBufferToBase64(publicKey);
        if (!vapidKey) throw new Error('Failed to generate VAPID key');
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64ToArrayBuffer(vapidKey),
        });
      }

      const p256dh = subscription.getKey('p256dh');
      const auth = subscription.getKey('auth');

      await savePushSubscription({
        endpoint: subscription.endpoint,
        p256dhKey: arrayBufferToBase64(p256dh) ?? '',
        authSecret: arrayBufferToBase64(auth) ?? '',
      });

      setSubscribed(true);
      toast.success(t('mp.drv.pushEnabled'));
    } catch {
      toast.error(t('mp.drv.pushFailed'));
    }
    setLoading(false);
  };

  const disable = async () => {
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await sub.unsubscribe();
        await removePushSubscription(sub.endpoint);
      }
      setSubscribed(false);
      toast.success(t('mp.drv.pushDisabled'));
    } catch {
      toast.error(t('mp.drv.pushFailed'));
    }
    setLoading(false);
  };

  if (!supported) return null;

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-start gap-3">
          {subscribed ? (
            <Bell className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
          ) : (
            <BellOff className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium">{t('mp.drv.pushTitle')}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {subscribed ? t('mp.drv.pushOnHint') : t('mp.drv.pushOffHint')}
            </p>
            {permission === 'denied' && (
              <p className="mt-1 text-xs text-destructive">{t('mp.drv.pushDeniedHint')}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />}
          <Switch
            checked={subscribed}
            disabled={loading || permission === 'denied'}
            onCheckedChange={(checked) => (checked ? enable() : disable())}
            aria-label={t('mp.drv.pushTitle')}
          />
        </div>
      </CardContent>
    </Card>
  );
}
