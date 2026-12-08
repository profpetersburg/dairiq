'use client';

import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { playNotificationSound, unlockNotificationSound } from '@/lib/notification-sound';

export function NotificationSoundControl({ enabled }: { enabled: boolean }) {
  const [ready, setReady] = useState(false);
  if (!enabled) return null;

  const enable = async () => {
    try {
      const unlocked = await unlockNotificationSound();
      setReady(unlocked);
      if (unlocked) {
        playNotificationSound('supplier');
        toast.success('Sound alerts enabled', { description: 'You will hear an alert for new delivery requests and supplier orders while DairiQ is open.' });
      } else {
        toast.error('Sound is unavailable in this browser.');
      }
    } catch {
      toast.error('Could not enable sound alerts. Check your browser audio settings.');
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={enable}
      aria-label={ready ? 'Sound alerts enabled' : 'Enable sound alerts'}
      title={ready ? 'Sound alerts enabled' : 'Enable sound alerts'}
      className="shrink-0"
    >
      {ready ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
    </Button>
  );
}
