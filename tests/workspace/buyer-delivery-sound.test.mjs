import assert from 'node:assert/strict';
import test from 'node:test';

// The browser may initially suspend the AudioContext until a trusted gesture.
// Check that a buyer chime is short, distinct, and only emitted when playback is ready.
test('buyer arrival sound uses existing audio context and waits until unlocked', async () => {
  const frequencies = [];
  const startTimes = [];
  class FakeAudioContext {
    state = 'suspended';
    currentTime = 5;
    destination = {};
    async resume() { this.state = 'running'; }
    createOscillator() {
      const frequency = { value: 0 };
      return {
        type: '', frequency,
        connect() {},
        start(time) { frequencies.push(frequency.value); startTimes.push(time); },
        stop() {},
      };
    }
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    }
  }
  globalThis.window = { AudioContext: FakeAudioContext };
  try {
    const { playNotificationSoundIfReady, unlockNotificationSound } = await import('../../lib/notification-sound.ts');
    assert.equal(playNotificationSoundIfReady('buyer'), false);
    assert.deepEqual(frequencies, []);
    assert.equal(await unlockNotificationSound(), true);
    assert.equal(playNotificationSoundIfReady('buyer'), true);
    assert.deepEqual(frequencies, [660, 990, 1320]);
    assert.equal(startTimes.length, 3);
    assert.ok(startTimes[2] - startTimes[0] < 0.6);
    assert.equal(playNotificationSoundIfReady('driver'), true);
    assert.deepEqual(frequencies.slice(3), [880, 660, 880]);
  } finally { delete globalThis.window; }
});
