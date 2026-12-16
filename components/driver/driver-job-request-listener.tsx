'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchMyDriverProfile } from '@/lib/marketplace';
import { unlockNotificationSound } from '@/lib/notification-sound';

type AssignmentInsert = {
  id: string;
  driver_id: string;
  status: string;
};

export function DriverJobRequestListener({ enabled, soundEnabled }: { enabled: boolean; soundEnabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    // A user gesture unlocks Web Audio on Chrome, Firefox and Safari.
    // touchend is retained for older iOS Safari/WebViews.
    const unlockAudio = () => { void unlockNotificationSound().catch(() => undefined); };
    const resumeAudio = () => {
      if (document.visibilityState === 'visible') unlockAudio();
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('touchend', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio);
    window.addEventListener('pageshow', resumeAudio);
    document.addEventListener('visibilitychange', resumeAudio);

    const alertDriver = () => {
      // The driver portal owns the persistent offer dialog and repeating alert tone.
      window.dispatchEvent(new CustomEvent('dairiq:driver-job-request', { detail: { soundEnabled } }));
    };

    const subscribe = async () => {
      try {
        const profile = await fetchMyDriverProfile();
        if (cancelled || !profile) return;

        channel = supabase
          .channel(`driver-job-requests:${profile.id}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'delivery_assignments',
              filter: `driver_id=eq.${profile.id}`,
            },
            (payload) => {
              const assignment = payload.new as AssignmentInsert;
              if (assignment.status !== 'ASSIGNED' || assignment.driver_id !== profile.id) return;
              alertDriver();
            }
          )
          .subscribe();
      } catch {
        // The portal's normal queue refresh remains available if realtime is offline.
      }
    };

    void subscribe();

    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('touchend', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('pageshow', resumeAudio);
      document.removeEventListener('visibilitychange', resumeAudio);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [enabled, soundEnabled]);

  return null;
}
