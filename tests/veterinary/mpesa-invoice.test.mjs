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
  assert.doesNotMatch(vetCheckout, /MPESA_CALLBACK_URL/);
  assert.doesNotMatch(standardCheckout, /MPESA_CALLBACK_URL/);
  assert.match(vetCheckout, /environment !== "sandbox"/);
  assert.match(standardCheckout, /mpesaEnv !== "sandbox"/);
  assert.match(callback, /Authorization:.*SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(standardCheckout, /Authorization:.*SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(vetCheckout, /const apiHost = "https:\/\/sandbox\.safaricom\.co\.ke"/);
});

test('farm Health page exposes invoice payment with Paystack and M-Pesa', async () => {
  const page = await readFile(new URL('../../app/app/health/page.tsx', import.meta.url), 'utf8');
  const invoices = await readFile(new URL('../../components/vet/vet-invoices.tsx', import.meta.url), 'utf8');
  const paystack = await readFile(new URL('../../supabase/functions/vet-paystack-checkout/index.ts', import.meta.url), 'utf8');
  const webhook = await readFile(new URL('../../supabase/functions/paystack-webhook/index.ts', import.meta.url), 'utf8');
  assert.match(page, /VetInvoicesSection farmId=\{farm\.id\}/);
  assert.match(page, /TabsTrigger value="invoices"/);
  assert.match(invoices, /Pay with Paystack/);
  assert.match(invoices, /Pay by M-Pesa/);
  assert.match(invoices, /functions\.invoke\('vet-paystack-checkout'/);
  assert.match(invoices, /functions\.invoke\('vet-mpesa-checkout'/);
  assert.match(invoices, /invoice\.status === 'ISSUED'/);
  assert.match(paystack, /vet_consultation_invoices/);
  assert.match(paystack, /channels: currency === "KES" \? \["card", "mobile_money"\] : \["card"\]/);
  assert.match(invoices, /Pay with Paystack · M-Pesa or Card/);
  assert.match(webhook, /processVetConsultationEvent/);
  assert.match(webhook, /confirm_vet_consultation_payment/);
});
