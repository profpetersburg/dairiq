import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('veterinary payout reconciliation is superadmin-only and never transfers funds', async () => {
  const migration = await readFile(new URL('../../supabase/migrations/20261204212242_veterinary_payout_reconciliation.sql', import.meta.url), 'utf8');
  const page = await readFile(new URL('../../app/app/vet/admin/payouts/page.tsx', import.meta.url), 'utf8');
  const billing = await readFile(new URL('../../app/app/vet/admin/billing/page.tsx', import.meta.url), 'utf8');
  assert.match(migration, /public\.is_platform_super_admin\(\)/);
  assert.match(migration, /v_ledger\.status <> 'AVAILABLE'/);
  assert.match(migration, /status = 'PAID'/);
  assert.match(migration, /payout_reference = v_reference/);
  assert.match(migration, /REVOKE EXECUTE ON FUNCTION public\.record_vet_payout_reconciliation/);
  assert.match(page, /supabase\.rpc\('record_vet_payout_reconciliation'/);
  assert.match(page, /does not transfer money/i);
  assert.match(page, /Record completed payout/);
  assert.match(billing, /\/app\/vet\/admin\/payouts/);
});
