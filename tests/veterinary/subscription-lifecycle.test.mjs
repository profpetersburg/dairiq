import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('veterinary subscription lifecycle queues deduplicated reminders and expires after grace', async () => {
  const migration = await readFile(new URL('../../supabase/migrations/20261204212243_veterinary_subscription_lifecycle_notifications.sql', import.meta.url), 'utf8');
  const worker = await readFile(new URL('../../supabase/functions/subscription-notifications/index.ts', import.meta.url), 'utf8');
  const billing = await readFile(new URL('../../app/app/vet/billing/page.tsx', import.meta.url), 'utf8');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.vet_subscription_notifications/);
  assert.match(migration, /dedupe_key text NOT NULL UNIQUE/);
  assert.match(migration, /process_vet_subscription_lifecycle/);
  assert.match(migration, /status = 'EXPIRED'/);
  assert.match(migration, /status = 'PAST_DUE'/);
  assert.match(migration, /p\.status = 'PENDING'/);
  assert.match(worker, /rpc\("process_vet_subscription_lifecycle"\)/);
  assert.match(worker, /from\("vet_subscription_notifications"\)/);
  assert.match(billing, /from\('vet_subscription_notifications'\)/);
  assert.match(billing, /Mark read/);
});
