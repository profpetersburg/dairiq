'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { fetchPushSubscriptions, savePushSubscription, removePushSubscription } from '@/lib/marketplace';

// Public VAPID key only. Its matching private key remains in the production Supabase Vault.
const VAPID_PUBLIC_KEY = 'BBZfuBz6Ll6_i8ZKkXtdF0jENj1tYoUUpHal_UTe3MORiOFPPa4kfk44YiyIT91o_ObTFyS2pvL-MRqMfGazt5o';

function base64UrlToArrayBuffer(value: string): ArrayBuffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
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
function sameKey(current: BufferSource | null, expected: ArrayBuffer): boolean {
  if (!current) return false;
  const a = current instanceof ArrayBuffer
    ? new Uint8Array(current)
    : new Uint8Array(current.buffer, current.byteOffset, current.byteLength);
  const b = new Uint8Array(expected);
  return a.byteLength === b.byteLength && a.every((value, index) => value === b[index]);
}

export function PushNotifications({ audience = 'driver' }: { audience?: 'driver' | 'supplier' }) {
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const isSupplier = audience === 'supplier';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSupported('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window);
    if ('Notification' in window) setPermission(Notification.permission);
  }, []);
  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    void (async () => {
      try {
        const subs = await fetchPushSubscriptions();
        if (!cancelled) setSubscribed(subs.length > 0);
      } catch { /* allow retry through the control */ }
    })();
    return () => { cancelled = true; };
  }, [supported]);

  const enable = async () => {
    setLoading(true);
    try {
      if (Notification.permission === 'default') {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result !== 'granted') {
          toast.error('Allow notifications in your browser settings to receive background alerts.');
          return;
        }
      }
      if (Notification.permission !== 'granted') {
        setPermission(Notification.permission);
        toast.error('Notifications are blocked for this site. Change the permission in your browser settings.');
        return;
      }
      const applicationServerKey = base64UrlToArrayBuffer(VAPID_PUBLIC_KEY);
      const reg = await navigator.serviceWorker.ready;
      let subscription = await reg.pushManager.getSubscription();
      // Replace subscriptions created with the previous per-device random key.
      if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      if (!subscription) subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const p256dhKey = arrayBufferToBase64(subscription.getKey('p256dh'));
      const authSecret = arrayBufferToBase64(subscription.getKey('auth'));
      if (!p256dhKey || !authSecret || !subscription.endpoint) throw new Error('Incomplete browser push subscription');
      await savePushSubscription({ endpoint: subscription.endpoint, p256dhKey, authSecret });
      setSubscribed(true);
      toast.success(isSupplier ? 'Background order alerts enabled.' : 'Background delivery alerts enabled.');
    } catch (error) {
      console.error('[marketplace-push] subscription failed', error);
      toast.error('Could not enable background alerts. Check site notification permissions and try again.');
    } finally { setLoading(false); }
  };
  const disable = async () => {
    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const subscription = await reg.pushManager.getSubscription();
      if (subscription) {
        await removePushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setSubscribed(false);
      toast.success('Background alerts disabled on this device.');
    } catch (error) {
      console.error('[marketplace-push] unsubscribe failed', error);
      toast.error('Could not disable background alerts. Please try again.');
    } finally { setLoading(false); }
  };

  if (!supported) return null;
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-start gap-3">
          {subscribed ? <Bell className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden /> : <BellOff className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
          <div className="min-w-0">
            <p className="text-sm font-medium">{isSupplier ? 'Background order alerts' : 'Background delivery alerts'}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {subscribed
                ? 'This device is registered for alerts when DairiQ is not open.'
                : 'Enable notifications on this device to receive new orders or delivery offers when DairiQ is not open.'}
            </p>
            {permission === 'denied' && <p className="mt-1 text-xs text-destructive">Notifications are blocked. Enable them in your browser or device settings.</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden />}
          <Switch checked={subscribed} disabled={loading || permission === 'denied'} onCheckedChange={(checked) => (checked ? enable() : disable())} aria-label={isSupplier ? 'Background order alerts' : 'Background delivery alerts'} />
        </div>
      </CardContent>
    </Card>
  );
}
