'use client';

import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { isNotificationSoundSupported, playNotificationSound, unlockNotificationSound, type NotificationSoundKind } from '@/lib/notification-sound';

export function NotificationSoundControl({
  enabled,
  soundEnabled,
  onSoundEnabledChange,
  tone = 'supplier',
}: {
  enabled: boolean;
  soundEnabled: boolean;
  onSoundEnabledChange: (enabled: boolean) => Promise<void>;
  tone?: NotificationSoundKind;
}) {
  const [saving, setSaving] = useState(false);
  if (!enabled) return null;

  const toggle = async () => {
    if (saving) return;
    if (soundEnabled) {
      setSaving(true);
      try {
        await onSoundEnabledChange(false);
        toast.success('Sound alerts turned off');
      } catch {
        toast.error('Could not save your sound preference. Please try again.');
      } finally { setSaving(false); }
      return;
    }

    if (!isNotificationSoundSupported()) {
      toast.error('Sound alerts are not supported by this browser. Update Safari, Chrome, Firefox or Edge.');
      return;
    }
    setSaving(true);
    try {
      const unlocked = await unlockNotificationSound();
      if (!unlocked) {
        toast.error('Browser playback is blocked. Tap again and check your device volume or silent mode.');
        return;
      }
      await onSoundEnabledChange(true);
      playNotificationSound(tone);
      toast.success('Sound alerts enabled', { description: 'Your preference is saved and will remain enabled after refresh.' });
    } catch {
      toast.error('Could not save your sound preference. Please try again.');
    } finally { setSaving(false); }
  };

  return (
    <Button type="button" variant="ghost" size="icon" onClick={toggle} disabled={saving}
      aria-label={soundEnabled ? 'Turn sound alerts off' : 'Turn sound alerts on'}
      title={soundEnabled ? 'Sound alerts on — click to turn off' : 'Sound alerts off — click to turn on'}
      className="shrink-0">
      {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
    </Button>
  );
}
