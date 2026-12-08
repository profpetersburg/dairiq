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

export function DriverJobRequestListener({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    // Browsers require a user gesture before audio can play. Unlock audio on
    // the driver's first interaction with the app, then reuse the context.
    const unlockAudio = () => { void unlockNotificationSound().catch(() => undefined); };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);

    const alertDriver = () => {
      // The driver portal owns the persistent offer dialog and repeating alert tone.
      window.dispatchEvent(new CustomEvent('dairiq:driver-job-request'));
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
      window.removeEventListener('keydown', unlockAudio);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [enabled]);

  return null;
}
