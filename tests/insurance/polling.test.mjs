import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync('app/app/insurance/page.tsx', 'utf8');
const proxy = readFileSync('supabase/functions/modela-proxy/index.ts', 'utf8');

test('insurance polling advertises five minutes and backs off to ten minutes', () => {
  assert.match(source, /INSURANCE_POLL_INTERVAL_MS = 5 \* 60 \* 1000/);
  assert.match(source, /INSURANCE_POLL_ERROR_INTERVAL_MS = 10 \* 60 \* 1000/);
  assert.match(source, /Math\.max\(INSURANCE_POLL_INTERVAL_MS, result\.poll_interval_ms\)/);
  assert.match(source, /return INSURANCE_POLL_ERROR_INTERVAL_MS/);
  assert.match(source, /pollInFlightRef\.current/);
  assert.match(source, /await doPoll\(true\)/);
  assert.match(proxy, /poll_interval_ms: quoteAvailable \? 0 : 300000/);
});

test('actual polling effect schedules once, pauses in background and stops at terminal state', async () => {
  const start = source.indexOf('  useEffect(() => {\n    if (!autoPollEnabled) return;');
  const end = source.indexOf('\n  const handleRequestQuote', start);
  assert.ok(start >= 0 && end > start);
  const js = ts.transpileModule(source.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
  }).outputText;
  let id = 0, listener, cleanup, visibility = 'visible', calls = 0, result = 300000;
  const pending = new Map();
  const pollTimerRef = { current: null };
  const pollInFlightRef = { current: false };
  const reschedulePollRef = { current: () => {} };
  const document = {
    get visibilityState() { return visibility; },
    addEventListener: (_, fn) => { listener = fn; },
    removeEventListener: () => { listener = null; },
  };
  const setTimeout = (fn, delay) => { pending.set(++id, { fn, delay }); return id; };
  const clearTimeout = key => pending.delete(key);
  const useEffect = fn => { cleanup = fn(); };
  const doPoll = async () => { calls++; return result; };
  new Function('useEffect', 'autoPollEnabled', 'INSURANCE_POLL_INTERVAL_MS',
    'pollTimerRef', 'pollInFlightRef', 'reschedulePollRef', 'document',
    'setTimeout', 'clearTimeout', 'doPoll', js)(
    useEffect, true, 300000, pollTimerRef, pollInFlightRef, reschedulePollRef,
    document, setTimeout, clearTimeout, doPoll);
  const delay = () => [...pending.values()][0]?.delay;
  async function tick() {
    const [key, job] = [...pending.entries()][0];
    pending.delete(key);
    await job.fn();
  }
  assert.equal(pending.size, 1);
  assert.equal(delay(), 300000);
  assert.equal(calls, 0);
  visibility = 'hidden'; listener();
  assert.equal(pending.size, 0);
  visibility = 'visible'; listener();
  assert.equal(delay(), 300000);
  await tick();
  assert.equal(calls, 1);
  assert.equal(pending.size, 1);
  assert.equal(delay(), 300000);
  result = 600000;
  await tick();
  assert.equal(delay(), 600000);
  reschedulePollRef.current(300000);
  assert.equal(pending.size, 1);
  assert.equal(delay(), 300000);
  pollInFlightRef.current = true;
  await tick();
  assert.equal(calls, 2);
  assert.equal(pending.size, 0);
  pollInFlightRef.current = false;
  reschedulePollRef.current(300000);
  result = null;
  await tick();
  assert.equal(pending.size, 0);
  visibility = 'hidden'; listener();
  visibility = 'visible'; listener();
  assert.equal(pending.size, 0);
  cleanup();
  assert.equal(listener, null);
  assert.equal(pending.size, 0);
});
