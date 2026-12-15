import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const proxy = readFileSync('supabase/functions/modela-proxy/index.ts', 'utf8');
const page = readFileSync('app/app/insurance/page.tsx', 'utf8');
const migration = readFileSync(
  'supabase/migrations/20261215110000_insurance_quote_payment_terminal_state.sql',
  'utf8',
);

test('quote requests are server-gated by lifecycle and payment timestamps', () => {
  assert.match(proxy, /appRow\.payment_confirmed_at \|\| appRow\.payment_initiated_at/);
  assert.match(proxy, /quoteRequestableStatuses = \["SUBMITTED", "ADDITIONAL_INFO_REQUIRED", "REJECTED", "FAILED"\]/);
  assert.match(proxy, /This application is not in a state where a quote can be requested/);
});

test('payment initiation requires an unpaid available quote and atomically claims the application', () => {
  assert.match(proxy, /appRow\.status !== "QUOTATION_AVAILABLE"/);
  assert.match(proxy, /appRow\.payment_confirmed_at \|\| appRow\.payment_initiated_at/);
  assert.match(proxy, /\.eq\("status", "QUOTATION_AVAILABLE"\)[\s\S]*?\.is\("payment_initiated_at", null\)[\s\S]*?\.is\("payment_confirmed_at", null\)/);
  assert.match(proxy, /\.eq\("id", quote\.id\)\.eq\("status", "AVAILABLE"\)/);
});

test('the farmer UI hides quote and payment actions after initiation or confirmation', () => {
  assert.match(page, /!app\.payment_initiated_at && !app\.payment_confirmed_at/);
  assert.match(page, /quote\?\.status === 'AVAILABLE'/);
  assert.match(page, /quote\.status === 'PAID'/);
});

test('database marks confirmed quotes PAID and prevents stale syncs reopening them', () => {
  assert.match(migration, /'PAID'::text/);
  assert.match(migration, /CREATE TRIGGER trg_prevent_insurance_quote_reopening/);
  assert.match(migration, /BEFORE INSERT OR UPDATE OF status ON public\\.insurance_quotes/);
  assert.match(migration, /IF OLD\.status = 'PAID' THEN/);
  assert.match(migration, /CREATE TRIGGER trg_sync_insurance_quote_payment_state/);
  assert.match(migration, /a\.payment_confirmed_at IS NOT NULL/);
});

test('sandbox lifecycle automation remains intact when present in the deployed proxy', () => {
  if (proxy.includes('advanceSyntheticSandboxLifecycle')) {
    assert.match(proxy, /EdgeRuntime\.waitUntil/);
    assert.match(proxy, /verified\.environment !== "sandbox"/);
  } else {
    assert.match(proxy, /if \(action === "pay"\)/);
  }
});
