'use client';

import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
  isNotificationSoundSupported,
  playNotificationSound,
  unlockNotificationSound,
} from '@/lib/notification-sound';

export function NotificationSoundControl({ enabled }: { enabled: boolean }) {
  const [ready, setReady] = useState(false);
  if (!enabled) return null;

  const enable = async () => {
    if (!isNotificationSoundSupported()) {
      setReady(false);
      toast.error('Sound alerts are not supported by this browser. Update Safari, Chrome, Firefox or Edge to the latest version.');
      return;
    }

    try {
      const unlocked = await unlockNotificationSound();
      setReady(unlocked);
      if (unlocked) {
        playNotificationSound('supplier');
        toast.success('Sound alerts enabled', {
          description: 'You will hear alerts while DairiQ is open. Keep this app tab active for the most reliable alerts.',
        });
      } else {
        toast.error('Sound is supported but playback is blocked. Tap the sound button again, then check your device volume and silent mode.');
      }
    } catch {
      setReady(false);
      toast.error('Could not enable sound alerts. Check your browser audio settings and device volume.');
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={enable}
      aria-label={ready ? 'Sound alerts enabled' : 'Enable sound alerts'}
      title={ready ? 'Sound alerts enabled' : 'Tap to enable sound alerts'}
      className="shrink-0"
    >
      {ready ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
    </Button>
  );
}
