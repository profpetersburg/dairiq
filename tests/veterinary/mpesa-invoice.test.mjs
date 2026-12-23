import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const callbackUrlModule = new URL('../../supabase/functions/_shared/mpesa-callback-url.ts', import.meta.url);
const { buildMpesaCallbackUrl } = await import(callbackUrlModule.href).catch(async error => {
  if (error.code !== 'ERR_UNKNOWN_FILE_EXTENSION') throw error;
  const ts = (await import('typescript')).default;
  const { outputText } = ts.transpileModule(await readFile(callbackUrlModule, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
});

test('M-Pesa callback builder safely attaches token to the local endpoint', () => {
  const project = 'https://project.example';
  const local = project + '/functions/v1/mpesa-callback';
  assert.equal(buildMpesaCallbackUrl(project + '/', undefined), local);
  assert.equal(new URL(buildMpesaCallbackUrl(project, 'a&b+ c')).searchParams.get('token'), 'a&b+ c');
  const configured = local + '?source=daraja&token=old';
  const actual = new URL(buildMpesaCallbackUrl(project, 'current', configured));
  assert.equal(actual.searchParams.get('token'), 'current');
  assert.equal(actual.searchParams.getAll('token').length, 1);
  assert.equal(actual.searchParams.get('source'), 'daraja');
  assert.equal(buildMpesaCallbackUrl(project, undefined, configured), configured);
});

test('M-Pesa configured proxy/other endpoint never receives an injected secret', () => {
  const project = 'https://project.example';
  for (const configured of [
    'https://trusted-proxy.example/callback?key=existing',
    'https://project.example/functions/v1/another-function',
    'https://project.example.evil.example/functions/v1/mpesa-callback',
    'http://project.example/functions/v1/mpesa-callback',
    'https://user@project.example/functions/v1/mpesa-callback',
    'https://project.example/functions/v1/mpesa-callback#fragment',
    'misconfigured',
  ]) assert.equal(buildMpesaCallbackUrl(project, 'must-not-leak', configured), configured);
});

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
  assert.match(standardCheckout, /buildMpesaCallbackUrl\(\s*Deno\.env\.get\("SUPABASE_URL"\)!\s*,\s*Deno\.env\.get\("MPESA_CALLBACK_SECRET"\)/);
  assert.match(standardCheckout, /CallBackURL: callbackUrl/);
  assert.match(callback, /providedSecret !== callbackSecret/);
  assert.match(vetCheckout, /url\.searchParams\.set\("token", secret\)/);
  assert.doesNotMatch(vetCheckout, /MPESA_CALLBACK_URL/);
  assert.match(vetCheckout, /environment !== "sandbox"/);
  const sandboxOnly = /if \(mpesaEnv !== "sandbox"\)/.test(standardCheckout);
  // GitHub runs the same regression in both targeted branches; production
  // retains its configured override and live provider, staging cannot use it.
  if (process.env.GITHUB_BASE_REF === 'staging') assert.equal(sandboxOnly, true);
  if (process.env.GITHUB_BASE_REF === 'main') assert.equal(sandboxOnly, false);
  if (sandboxOnly) {
    assert.doesNotMatch(standardCheckout, /MPESA_CALLBACK_URL/);
  } else {
    assert.match(standardCheckout, /buildMpesaCallbackUrl\([\s\S]*?Deno\.env\.get\("MPESA_CALLBACK_URL"\)/);
    assert.match(standardCheckout, /https:\/\/api\.safaricom\.co\.ke\/mpesa\/stkpush\/v1\/processrequest/);
    assert.match(standardCheckout, /https:\/\/sandbox\.safaricom\.co\.ke\/mpesa\/stkpush\/v1\/processrequest/);
  }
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
