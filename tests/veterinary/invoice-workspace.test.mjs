import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('vet invoice workspace supports completed consultations and standalone itemised invoices', async () => {
  const page = await read('../../app/app/vet/invoices/page.tsx');
  const edge = await read('../../supabase/functions/vet-create-invoice/index.ts');
  const migration = await read('../../supabase/migrations/20261204233513_veterinary_invoice_workspace.sql');
  const hardening = await read('../../supabase/migrations/20261205000235_vet_invoice_accepted_farm_and_account_setup.sql');
  assert.ok(page.includes('vet-create-invoice'));
  assert.ok(page.includes('Standalone invoice — not linked to a consultation'));
  assert.match(page, /Add item/);
  assert.match(page, /Issue invoice/);
  assert.match(edge, /auth\.getUser\(\)/);
  assert.match(edge, /create_vet_invoice/);
  assert.match(migration, /ALTER COLUMN consultation_id DROP NOT NULL/);
  assert.match(migration, /vet_consultation_invoice_items/);
  assert.match(hardening, /fv\.status = 'ACCEPTED'/);
  assert.match(hardening, /ensure_vet_individual_billing_account/);
  assert.match(migration, /Only approved veterinarians can issue invoices/);
  assert.match(migration, /INVOICE_ISSUED/);
});

test('farmer invoice page displays line items and offers both Paystack and M-Pesa', async () => {
  const invoices = await read('../../components/vet/vet-invoices.tsx');
  assert.match(invoices, /vet_consultation_invoice_items/);
  assert.match(invoices, /Pay with Paystack/);
  assert.match(invoices, /Pay by M-Pesa/);
  assert.match(invoices, /vet-paystack-checkout/);
  assert.match(invoices, /vet-mpesa-checkout/);
  assert.match(invoices, /invoice\.status === 'ISSUED'/);
});

test('vet dashboard links to the invoice workspace', async () => {
  const page = await read('../../app/app/vet/page.tsx');
  assert.ok(page.includes('href="/app/vet/invoices"'));
});


test('vet farm labels resolve independently of PostgREST relationship inference', async () => {
  const lib = await read('../../lib/vet.ts');
  assert.match(lib, /from\('farm_veterinarians'\)[\s\S]*?select\('id, farm_id, relationship_type, status, responded_at'\)/);
  assert.match(lib, /rpc\('get_my_vet_farm_labels'/);
  assert.match(lib, /farm_name: farm\?\.farm_name/);
  assert.match(lib, /const farm = labels\.get\(row\.farm_id\)/);
});

test('consultation completion cannot report offline queueing as a successful save', async () => {
  const lib = await read('../../lib/vet.ts');
  assert.match(lib, /if \(typeof navigator !== 'undefined' && !navigator\.onLine\)/);
  assert.match(lib, /Reconnect before completing this consultation/);
  assert.match(lib, /saved\?\.status !== 'COMPLETED'/);
  assert.doesNotMatch(lib, /enqueueOperation\('vet_consultation_save'/);
});


test('vet farm label RPC exposes only linked farm metadata', async () => {
  const migration = await read('../../supabase/migrations/20261205000411_vet_private_farm_labels.sql');
  assert.match(migration, /SECURITY DEFINER/);
  assert.match(migration, /fv\.veterinarian_user_id = auth\.uid\(\)/);
  assert.match(migration, /verification_status = 'APPROVED'/);
  assert.match(migration, /RETURNS TABLE\(farm_id uuid, farm_name text, farm_location text\)/);
  assert.doesNotMatch(migration, /CREATE POLICY.*farms/i);
});
