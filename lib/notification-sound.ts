let notificationAudio: AudioContext | null = null;

type AudioContextWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  // Safari (including some iOS/iPadOS versions and embedded WebViews) has
  // historically exposed the prefixed constructor rather than AudioContext.
  const AudioContextConstructor =
    window.AudioContext || (window as AudioContextWindow).webkitAudioContext;

  if (!AudioContextConstructor) return null;

  if (!notificationAudio || notificationAudio.state === 'closed') {
    try {
      notificationAudio = new AudioContextConstructor();
    } catch {
      notificationAudio = null;
      return null;
    }
  }

  return notificationAudio;
}

/** True when this browser exposes a usable Web Audio implementation. */
export function isNotificationSoundSupported(): boolean {
  return getAudioContext() !== null;
}

/** Call from a user gesture to satisfy browser autoplay policies. */
export async function unlockNotificationSound(): Promise<boolean> {
  const audio = getAudioContext();
  if (!audio) return false;

  // iOS Safari may report "interrupted" after the app is backgrounded.
  if (audio.state !== 'running') {
    try {
      await audio.resume();
    } catch {
      return false;
    }
  }

  return audio.state === 'running';
}

export type NotificationSoundKind = 'driver' | 'supplier' | 'buyer';

function playTone(kind: NotificationSoundKind, audio: AudioContext): void {
  const frequencies = kind === 'buyer' ? [660, 990, 1320] : kind === 'supplier' ? [740, 880, 1040] : [880, 660, 880];
  const startAt = audio.currentTime + 0.025;

  frequencies.forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const start = startAt + index * 0.23;
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.17, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.19);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.2);
  });

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try { navigator.vibrate(kind === 'buyer' ? [120, 100, 200] : kind === 'supplier' ? [180, 100, 180] : [260, 120, 260, 120, 520]); } catch { /* some mobile browsers restrict vibration */ }
  }
}

/** Try only when audio is unlocked, so callers can defer one alert until the next gesture. */
export function playNotificationSoundIfReady(kind: NotificationSoundKind): boolean {
  const audio = getAudioContext();
  if (!audio || audio.state !== 'running') return false;
  try { playTone(kind, audio); return true; } catch { return false; }
}

/** Short, distinct in-app alert tone. The context is unlocked by a user gesture. */
export function playNotificationSound(kind: NotificationSoundKind = 'driver'): void {
  const audio = getAudioContext();
  if (!audio) return;

  if (audio.state === 'running') {
    playTone(kind, audio);
    return;
  }

  // Recover from iOS Safari's interrupted state when the user previously
  // enabled sound. If autoplay is still blocked, the next user gesture unlocks it.
  void audio.resume().then(() => {
    if (audio.state === 'running') playTone(kind, audio);
  }).catch(() => undefined);
}
