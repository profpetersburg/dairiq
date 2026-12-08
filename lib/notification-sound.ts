let notificationAudio: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  if (!notificationAudio || notificationAudio.state === 'closed') {
    notificationAudio = new AudioContext();
  }
  return notificationAudio;
}

/** Call from a user gesture to satisfy browser autoplay policies. */
export async function unlockNotificationSound(): Promise<boolean> {
  const audio = getAudioContext();
  if (!audio) return false;
  if (audio.state === 'suspended') await audio.resume();
  return audio.state === 'running';
}

/** Short, distinct in-app alert tone. Audio must first be unlocked by a user gesture. */
export function playNotificationSound(kind: 'driver' | 'supplier' = 'driver'): void {
  const audio = notificationAudio;
  if (!audio || audio.state !== 'running') return;

  const frequencies = kind === 'supplier' ? [740, 880, 1040] : [880, 660, 880];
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

  if ('vibrate' in navigator) navigator.vibrate(kind === 'supplier' ? [180, 100, 180] : [260, 120, 260, 120, 520]);
}
