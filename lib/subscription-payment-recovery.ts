// In-memory gate for one hosted checkout. No storage, no network, no charge.
const AUTO_DELAYS = [15_000, 30_000, 60_000, 120_000, 240_000] as const;
const MIN_INTERVAL = 10_000;
export type CheckMode = 'automatic' | 'return' | 'manual';
export function createSubscriptionVerificationGate(now = Date.now()) {
 let nextAuto = now + AUTO_DELAYS[0];
 let autoCount = 0;
 let lastStarted = -Infinity;
 let inFlight = false;
 return {
  begin(mode: CheckMode, time = Date.now()) {
   if (inFlight || time - lastStarted < MIN_INTERVAL) return false;
   if (mode !== 'manual' && (autoCount >= AUTO_DELAYS.length || (mode === 'automatic' && time < nextAuto))) return false;
   inFlight = true;
   lastStarted = time;
   if (mode !== 'manual') autoCount++;
   nextAuto = time + (AUTO_DELAYS[Math.min(autoCount, AUTO_DELAYS.length - 1)] ?? 240_000);
   return true;
  },
  finish() { inFlight = false; },
 };
}
// An HTTP error, ongoing status, malformed payload or review hold is never
// a terminal result. Only the server's provider-confirmed status unlocks.
export function classifySubscriptionVerification(ok: boolean, result: { status?: string } | null) {
 if (ok && result?.status === 'COMPLETED') return 'completed';
 if (ok && result?.status === 'FAILED') return 'failed';
 return 'checking';
}
