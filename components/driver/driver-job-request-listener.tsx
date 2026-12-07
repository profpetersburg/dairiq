'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { fetchMyDriverProfile } from '@/lib/marketplace';

type AssignmentInsert = {
  id: string;
  driver_id: string;
  status: string;
};

export function DriverJobRequestListener({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    // Browsers require a user gesture before audio can play. Unlock audio on
    // the driver's first interaction with the app, then reuse the context.
    const unlockAudio = () => {
      if (!audioContextRef.current && 'AudioContext' in window) {
        audioContextRef.current = new AudioContext();
      }
      if (audioContextRef.current?.state === 'suspended') {
        void audioContextRef.current.resume().catch(() => undefined);
      }
    };

    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    const alertDriver = () => {
      if ('vibrate' in navigator) {
        navigator.vibrate([260, 120, 260, 120, 520]);
      }

      const audio = audioContextRef.current;
      if (audio?.state === 'running') {
        const startAt = audio.currentTime + 0.02;
        [880, 660, 880].forEach((frequency, index) => {
          const oscillator = audio.createOscillator();
          const gain = audio.createGain();
          const start = startAt + index * 0.24;
          oscillator.type = 'sine';
          oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(0.0001, start);
          gain.gain.exponentialRampToValueAtTime(0.16, start + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
          oscillator.connect(gain);
          gain.connect(audio.destination);
          oscillator.start(start);
          oscillator.stop(start + 0.19);
        });
      }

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
