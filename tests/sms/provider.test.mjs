import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSmsPhone, queuedCelcomBlock, sendProviderSms } from '../../supabase/functions/_shared/sms-provider.ts';

const base = {
  SMS_PROVIDER: 'celcom',
  SUPABASE_URL: 'https://qggzkwovufvxcqyuxzla.supabase.co',
  CELCOM_API_KEY: 'synthetic-not-a-key',
  CELCOM_PARTNER_ID: 'test-partner',
  CELCOM_SENDER_ID: 'TESTONLY',
  CELCOM_STAGING_ALLOWED_NUMBERS: '0712345678',
  CELCOM_SMS_NOT_BEFORE: '2026-01-01T00:00:00Z',
};
const env = (overrides = {}) => (key) => ({ ...base, ...overrides })[key];
const response = (row) => new Response(JSON.stringify({ responses: [row] }));
const accept = () => response({ 'respose-code': 200, messageid: 1234 });
const never = () => assert.fail('provider call must not be made');

test('normalizes Kenyan local, international and 01 numbers', () => {
  for (const phone of ['0712345678', '712345678', '+254712345678', '254712345678']) {
    assert.equal(normalizeSmsPhone(phone), '+254712345678');
  }
  assert.equal(normalizeSmsPhone('0112345678'), '+254112345678');
  assert.equal(normalizeSmsPhone('0712345678,0712345679'), '');
});

test('posts the Celcom contract and records acceptance, not delivery', async () => {
  const outcome = await sendProviderSms('0712345678', 'A + B & C', env(), async (url, init) => {
    assert.equal(url, 'https://isms.celcomafrica.com/api/services/sendsms/');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), {
      partnerID: 'test-partner', apikey: 'synthetic-not-a-key',
      mobile: '254712345678', message: 'A + B & C', shortcode: 'TESTONLY', pass_type: 'plain',
    });
    return accept();
  });
  assert.deepEqual(outcome, { ok: true, provider: 'celcom', ref: '1234', to: '+254712345678' });
});

test('routes authentication messages to the OTP endpoint', async () => {
  const outcome = await sendProviderSms('0712345678', 'test only', env(), async (url) => {
    assert.match(url, /\/sendotp\/$/);
    return accept();
  }, 'otp');
  assert.equal(outcome.ok, true);
});

test('blocks bad or non-allowlisted recipients and missing configuration', async () => {
  for (const [phone, settings] of [
    ['0712345679', {}], ['+447123456789', {}], ['invalid', {}],
    ['0712345678', { CELCOM_API_KEY: '' }], ['0712345678', { SUPABASE_URL: 'https://example.test' }],
  ]) {
    const result = await sendProviderSms(phone, 'test', env(settings), never);
    assert.equal(result.ok, false);
    assert.equal(result.stop, true);
  }
});

test('HTTP success does not mask Celcom rejection or missing reference', async () => {
  for (const row of [
    { 'respose-code': '1004', 'response-description': 'Do not echo this' },
    { 'response-code': 200 },
    { 'response-code': 200, messageid: 'not safe' },
  ]) {
    const result = await sendProviderSms('0712345678', 'test', env(), async () => response(row));
    assert.equal(result.ok, false);
    assert.equal(result.stop, true);
    assert.doesNotMatch(result.error, /Do not echo/);
  }
});

test('an ambiguous send is not retried or sent to another provider', async () => {
  let calls = 0;
  const result = await sendProviderSms('0712345678', 'test', env(), async () => {
    calls++;
    throw new Error('private transport detail');
  });
  assert.equal(calls, 1);
  assert.equal(result.stop, true);
  assert.doesNotMatch(result.error, /private transport/);
});

test('Celcom queues only send fresh first attempts after explicit cutover', () => {
  assert.match(queuedCelcomBlock(env(), '2025-12-31T23:59:59Z'), /predates/);
  assert.match(queuedCelcomBlock(env(), '2026-01-01T00:00:00Z', 1), /previously attempted/);
  assert.match(queuedCelcomBlock(env({ CELCOM_SMS_NOT_BEFORE: '' }), '2026-01-01T00:00:00Z'), /not configured/);
  assert.equal(queuedCelcomBlock(env(), '2026-01-01T00:00:00Z'), undefined);
  assert.equal(queuedCelcomBlock(env({ SMS_PROVIDER: '' }), undefined), undefined);
});

test('keeps Twilio as the default until explicitly switched', async () => {
  const out = await sendProviderSms('0712345678', 'test', env({
    SMS_PROVIDER: '', TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'test', TWILIO_PHONE_NUMBER: '+12345678901',
  }), async (url) => {
    assert.match(url, /^https:\/\/api.twilio.com\//);
    return new Response(JSON.stringify({ sid: 'SM-test' }));
  });
  assert.equal(out.provider, 'twilio');
  assert.equal(out.ref, 'SM-test');
});
