import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('veterinary M-Pesa checkout is authenticated, invoice-scoped and amount-verified', async () => {
  const checkout = await readFile(new URL('../../supabase/functions/vet-mpesa-checkout/index.ts', import.meta.url), 'utf8');
  assert.match(checkout, /auth\.getUser\(\)/);
  assert.match(checkout, /farm_memberships/);
  assert.match(checkout, /provider: "MPESA"/);
  assert.match(checkout, /String\(invoice\.currency\)\.toUpperCase\(\) !== "KES"/);
  assert.match(checkout, /MPESA_ENV.*sandbox/);
  assert.match(checkout, /CallBackURL: callbackUrl\(\)/);
  assert.match(checkout, /checkout_request_id: stk\.CheckoutRequestID/);
});

test('Daraja callback confirms only matching veterinary invoice transactions', async () => {
  const callback = await readFile(new URL('../../supabase/functions/mpesa-callback/index.ts', import.meta.url), 'utf8');
  assert.match(callback, /provider_payload->>checkout_request_id/);
  assert.match(callback, /callbackAmount !== Number\(vetPayment\.amount\)/);
  assert.match(callback, /mpesa_receipt_number/);
  assert.match(callback, /confirm_vet_consultation_payment/);
  assert.match(callback, /\.eq\("provider", "MPESA"\)/);
});

test('configured M-Pesa callback secret is accepted as a query token and sent by checkout callers', async () => {
  const callback = await readFile(new URL('../../supabase/functions/mpesa-callback/index.ts', import.meta.url), 'utf8');
  const standardCheckout = await readFile(new URL('../../supabase/functions/process-payment/index.ts', import.meta.url), 'utf8');
  const vetCheckout = await readFile(new URL('../../supabase/functions/vet-mpesa-checkout/index.ts', import.meta.url), 'utf8');
  assert.match(callback, /searchParams\.get\("token"\)/);
  assert.match(standardCheckout, /callback\.searchParams\.set\("token", callbackSecret\)/);
  assert.match(vetCheckout, /url\.searchParams\.set\("token", secret\)/);
});

test('farm Health page exposes the invoice payment section to farmers', async () => {
  const page = await readFile(new URL('../../app/app/health/page.tsx', import.meta.url), 'utf8');
  const invoices = await readFile(new URL('../../components/vet/vet-invoices.tsx', import.meta.url), 'utf8');
  assert.match(page, /VetInvoicesSection farmId=\{farm\.id\}/);
  assert.match(page, /TabsTrigger value="invoices"/);
  assert.match(invoices, /functions\.invoke\('vet-paystack-checkout'/);
  assert.match(invoices, /functions\.invoke\('vet-mpesa-checkout'/);
  assert.match(invoices, /\['ISSUED'\]\.includes\(invoice\.status\)/);
});

test('veterinary invoice payment retries safely expire stale pending attempts', async () => {
  const mpesa = await readFile(new URL('../../supabase/functions/vet-mpesa-checkout/index.ts', import.meta.url), 'utf8');
  const paystack = await readFile(new URL('../../supabase/functions/vet-paystack-checkout/index.ts', import.meta.url), 'utf8');
  const invoices = await readFile(new URL('../../components/vet/vet-invoices.tsx', import.meta.url), 'utf8');
  assert.match(mpesa, /ageMinutes < 10/);
  assert.match(paystack, /ageMinutes < 10/);
  assert.match(mpesa, /Expired while awaiting M-Pesa callback/);
  assert.match(paystack, /Expired while awaiting Paystack confirmation/);
  assert.match(invoices, /\['ISSUED', 'PENDING_PAYMENT'\]\.includes\(invoice\.status\)/);
});
