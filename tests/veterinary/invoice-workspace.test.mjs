import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('vet invoice workspace supports completed consultations and standalone itemised invoices', async () => {
  const page = await read('../../app/app/vet/invoices/page.tsx');
  const edge = await read('../../supabase/functions/vet-create-invoice/index.ts');
  const migration = await read('../../supabase/migrations/20261204233513_veterinary_invoice_workspace.sql');
  assert.ok(page.includes('/app/vet/invoices'));
  assert.ok(page.includes('Standalone invoice — not linked to a consultation'));
  assert.match(page, /Add item/);
  assert.match(page, /Issue invoice/);
  assert.match(page, /vet-create-invoice/);
  assert.match(edge, /auth\.getUser\(\)/);
  assert.match(edge, /create_vet_invoice/);
  assert.match(migration, /ALTER COLUMN consultation_id DROP NOT NULL/);
  assert.match(migration, /vet_consultation_invoice_items/);
  assert.match(migration, /vet_has_farm_access/);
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
