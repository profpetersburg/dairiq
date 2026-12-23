import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync('app/app/insurance/page.tsx', 'utf8');
const proxy = readFileSync('supabase/functions/modela-proxy/index.ts', 'utf8');
const TWELVE_HOURS = 43200000;

test('automatic underwriting checks are at least 12 hours apart, even after errors', () => {
  assert.match(source, /INSURANCE_POLL_INTERVAL_MS = 12 \* 60 \* 60 \* 1000/);
  assert.match(source, /INSURANCE_POLL_ERROR_INTERVAL_MS = INSURANCE_POLL_INTERVAL_MS/);
  assert.match(source, /Math\.max\(INSURANCE_POLL_INTERVAL_MS, result\.poll_interval_ms\)/);
  assert.match(source, /return INSURANCE_POLL_ERROR_INTERVAL_MS/);
  assert.match(source, /pollInFlightRef\.current/);
  assert.match(source, /await doPoll\(true\)/);
  assert.match(proxy, /poll_interval_ms: quoteAvailable \? 0 : \(\["SUBMITTED", "UNDERWRITING"\]\.includes\(syncedApp\?\.status \|\| "SUBMITTED"\) \? 43200000 : 300000\)/);
});

test('quote checks retain deadline over reloads and hidden tabs; manual refresh resets timer', async () => {
  const start = source.indexOf('  useEffect(() => {\n    if (!autoPollEnabled) return;');
  const end = source.indexOf('\n  const handleRequestQuote', start);
  assert.ok(start >= 0 && end > start);
  const js = ts.transpileModule(source.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
  }).outputText;
  let id = 0, listener, cleanup, visibility = 'visible', calls = 0;
  let result = TWELVE_HOURS, now = 1700000000000;
  const entries = new Map(), pending = new Map();
  const pollTimerRef = { current: null };
  const pollInFlightRef = { current: false };
  const reschedulePollRef = { current: () => {} };
  const document = {
    get visibilityState() { return visibility; },
    addEventListener: (_, fn) => { listener = fn; },
    removeEventListener: () => { listener = null; },
  };
  const window = { localStorage: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  } };
  const app = { id: 'fixture-application' };
  const Date = { now: () => now };
  const setTimeout = (fn, delay) => { pending.set(++id, { fn, delay }); return id; };
  const clearTimeout = key => pending.delete(key);
  const useEffect = fn => { cleanup = fn(); };
  const doPoll = async () => { calls++; return result; };
  const mount = () => new Function('useEffect', 'autoPollEnabled', 'INSURANCE_POLL_INTERVAL_MS',
    'pollTimerRef', 'pollInFlightRef', 'reschedulePollRef', 'document',
    'setTimeout', 'clearTimeout', 'doPoll', 'app', 'window', 'Date', js)(
    useEffect, true, TWELVE_HOURS, pollTimerRef, pollInFlightRef, reschedulePollRef,
    document, setTimeout, clearTimeout, doPoll, app, window, Date);
  const delay = () => [...pending.values()][0]?.delay;
  async function tick() {
    const [key, job] = [...pending.entries()][0];
    pending.delete(key);
    now += job.delay;
    await job.fn();
  }
  mount();
  assert.equal(pending.size, 1);
  assert.equal(delay(), TWELVE_HOURS);
  assert.equal(calls, 0);
  // Leaving and reopening halfway to the due date does not restart the clock.
  cleanup();
  now += TWELVE_HOURS / 2;
  mount();
  assert.equal(delay(), TWELVE_HOURS / 2);
  visibility = 'hidden'; listener();
  assert.equal(pending.size, 0);
  now += TWELVE_HOURS / 2;
  visibility = 'visible'; listener();
  assert.equal(delay(), 0);
  await tick();
  assert.equal(calls, 1);
  assert.equal(pending.size, 1);
  assert.equal(delay(), TWELVE_HOURS);
  // Even if the prior check failed, its returned retry interval is 12 hours.
  result = TWELVE_HOURS;
  await tick();
  assert.equal(calls, 2);
  assert.equal(delay(), TWELVE_HOURS);
  // A different tab can reserve the next slot; this tab must not duplicate it.
  const sharedKey = [...entries.keys()][0];
  entries.set(sharedKey, String(now + TWELVE_HOURS * 2));
  await tick();
  assert.equal(calls, 2);
  assert.equal(delay(), TWELVE_HOURS);
  // Manual check resets the automatic due time, without extra timer.
  reschedulePollRef.current(TWELVE_HOURS);
  assert.equal(pending.size, 1);
  assert.equal(delay(), TWELVE_HOURS);
  pollInFlightRef.current = true;
  await tick();
  assert.equal(calls, 2);
  assert.equal(pending.size, 0);
  pollInFlightRef.current = false;
  reschedulePollRef.current(TWELVE_HOURS);
  result = null;
  await tick();
  assert.equal(calls, 3);
  assert.equal(pending.size, 0);
  visibility = 'hidden'; listener();
  visibility = 'visible'; listener();
  assert.equal(pending.size, 0);
  cleanup();
  assert.equal(listener, null);
  assert.equal(pending.size, 0);
});
