'use client';

import { useCallback, useEffect, useRef } from 'react';
import { playNotificationSoundIfReady, unlockNotificationSound } from '@/lib/notification-sound';

/** One chime per arrival in the current app session, with no code persisted. */
export function useBuyerDeliverySound(arrivalId: string | undefined, enabled: boolean, preferencesLoaded: boolean) {
  const seen = useRef(new Set<string>());
  const pending = useRef<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const unlock = useCallback(async () => {
    try {
      if (await unlockNotificationSound() && mounted.current && pending.current && playNotificationSoundIfReady('buyer')) {
        pending.current = null;
      }
    } catch { /* browser may require another gesture */ }
  }, []);

  useEffect(() => {
    if (pending.current && pending.current !== arrivalId) pending.current = null;
    if (!enabled || !preferencesLoaded || !arrivalId) {
      pending.current = null;
      if (preferencesLoaded && arrivalId) seen.current.add(arrivalId);
      return;
    }
    if (seen.current.has(arrivalId)) return;
    seen.current.add(arrivalId);
    pending.current = arrivalId;
    if (playNotificationSoundIfReady('buyer')) pending.current = null;
    else void unlock();
  }, [arrivalId, enabled, preferencesLoaded, unlock]);

  useEffect(() => {
    if (!enabled || !preferencesLoaded) return;
    const gesture = () => { void unlock(); };
    const resume = () => { if (document.visibilityState === 'visible') gesture(); };
    window.addEventListener('pointerdown', gesture);
    window.addEventListener('touchend', gesture, { passive: true });
    window.addEventListener('keydown', gesture);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.removeEventListener('pointerdown', gesture);
      window.removeEventListener('touchend', gesture);
      window.removeEventListener('keydown', gesture);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [enabled, preferencesLoaded, unlock]);
}
