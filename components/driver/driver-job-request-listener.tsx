'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { fetchMyDriverProfile } from '@/lib/marketplace';
import { playNotificationSound, unlockNotificationSound } from '@/lib/notification-sound';

type AssignmentInsert = {
  id: string;
  driver_id: string;
  status: string;
};

export function DriverJobRequestListener({ enabled }: { enabled: boolean }) {
  const router = useRouter();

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
      playNotificationSound('driver');

      window.dispatchEvent(new CustomEvent('dairiq:driver-job-request'));
      toast('New delivery request', {
        description: 'A supplier has offered you a delivery. Review the details and accept or decline in your driver portal.',
        duration: 12000,
        action: {
          label: 'Review request',
          onClick: () => router.push('/app/driver'),
        },
      });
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
  }, [enabled, router]);

  return null;
}
