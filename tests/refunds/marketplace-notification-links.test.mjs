import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../../supabase/functions/marketplace-notifications/index.ts', import.meta.url), 'utf8');
const workerSource = stripTypeScriptTypes(source.replace(/^import .*;\n/gm, ''));

function worker(project, queue = []) {
  const reads = [], sends = [], completed = [];
  let handler;
  const env = {
    SUPABASE_URL: project,
    SUPABASE_SERVICE_ROLE_KEY: 'mock-worker-key',
    RESEND_API_KEY: 'mock-email-key',
    TWILIO_ACCOUNT_SID: 'mock-sid',
    TWILIO_AUTH_TOKEN: 'mock-token',
    TWILIO_PHONE_NUMBER: '+254000000000',
  };
  const context = {
    Deno: {
      env: { get: key => {
        reads.push(key);
        assert.ok(Object.hasOwn(env, key), 'worker attempted an unexpected configuration lookup');
        return env[key];
      } },
      serve: fn => { handler = fn; },
    },
    URL, URLSearchParams, Request, Response, TextEncoder, crypto: globalThis.crypto, btoa, console,
    createClient: () => ({
      rpc: async (name, args) => {
        if (name === 'claim_marketplace_notifications') return { data: queue };
        if (name === 'resolve_delivery_code_notification') {
          return { data: args.p_notification_id === 'expired' ? null : 'Synthetic code 123456' };
        }
        if (name === 'complete_marketplace_notification') {
          completed.push(args);
          return { data: true };
        }
        throw new Error('Unexpected RPC: ' + name);
      },
    }),
    fetch: async (url, opts) => {
      sends.push({ url, opts });
      return new Response(JSON.stringify({ id: 'mock-email-id', sid: 'mock-sms-id' }), { status: 200 });
    },
  };
  runInNewContext(workerSource, context);
  return { handler, reads, sends, completed, link: context.refundOrderLink };
}

const prod = 'https://jnfnoaiacssshqjvzuag.supabase.co';
const staging = 'https://qggzkwovufvxcqyuxzla.supabase.co';
const row = (id, event_type, fields = {}) => ({ id, channel: 'EMAIL', recipient_address: 'qa@example.invalid',
  order_id: 'synthetic-order', subject: 'Test', body: 'Synthetic message', attempts: 1, event_type, ...fields });

test('canonical production and staging links preserve order destinations and anchors, without extra URL config', () => {
  const app = worker(prod);
  assert.equal(app.link(row('1', 'DELIVERY_BUYER_CODE')), 'https://dairiq.com/app/marketplace/orders/synthetic-order#delivery-confirmation-code');
  assert.equal(app.link(row('2', 'MARKETPLACE_REFUND_REQUESTED')), 'https://dairiq.com/app/supplier/orders/synthetic-order');
  assert.equal(app.link(row('3', 'MARKETPLACE_REFUND_APPROVED')), 'https://dairiq.com/app/marketplace/orders/synthetic-order#refund-decision');
  assert.equal(app.link(row('4', 'MARKETPLACE_WALLET_CREDITED')), 'https://dairiq.com/app/marketplace/orders/synthetic-order#refund-decision');
  assert.equal(app.link(row('5', 'OTHER_EVENT')), undefined);
  assert.equal(app.link(row('6', 'DELIVERY_BUYER_CODE', { order_id: null })), undefined);
  assert.equal(app.link(row('7', 'DELIVERY_BUYER_CODE', { order_id: '//elsewhere.invalid/a?b#c' })),
    'https://dairiq.com/app/marketplace/orders/%2F%2Felsewhere.invalid%2Fa%3Fb%23c#delivery-confirmation-code');
  assert.ok(app.reads.every(key => key === 'SUPABASE_URL'));
  assert.equal(worker(staging).link(row('8', 'DELIVERY_BUYER_CODE')),
    'https://profpetersburg-dairi-f71x.bolt.host/app/marketplace/orders/synthetic-order#delivery-confirmation-code');
});

test('authenticated worker preserves email, SMS, expiry, idempotency and skips unauthorized calls (mocked providers)', async () => {
  const app = worker(prod, [
    row('buyer', 'DELIVERY_BUYER_CODE'),
    row('supplier', 'MARKETPLACE_REFUND_REQUESTED'),
    row('wallet', 'MARKETPLACE_WALLET_CREDITED'),
    row('sms', 'DELIVERY_BUYER_CODE', { channel: 'SMS', recipient_address: '0000000000' }),
    row('expired', 'DELIVERY_BUYER_CODE'),
    row('retry', 'DELIVERY_BUYER_CODE', { channel: 'SMS', recipient_address: '0000000000', attempts: 2 }),
  ]);
  const request = (authenticated = false) => new Request('https://example.invalid/worker', { method: 'POST',
    headers: authenticated ? { Authorization: 'Bearer mock-worker-key' } : {} });
  assert.equal((await app.handler(request())).status, 401);
  assert.equal(app.sends.length, 0);
  const response = await app.handler(request(true));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { claimed: 6, sent: 4, skipped: 2, failed: 0 });
  assert.equal(app.sends.length, 4);
  for (const [index, suffix] of [
    [0, '/app/marketplace/orders/synthetic-order#delivery-confirmation-code'],
    [1, '/app/supplier/orders/synthetic-order'],
    [2, '/app/marketplace/orders/synthetic-order#refund-decision'],
  ]) {
    const { url, opts } = app.sends[index];
    assert.equal(url, 'https://api.resend.com/emails');
    const body = JSON.parse(opts.body);
    assert.ok(body.html.includes('https://dairiq.com' + suffix));
    assert.ok(body.text.includes('https://dairiq.com' + suffix));
    assert.ok(opts.headers['Idempotency-Key'].startsWith('marketplace-notification/'));
  }
  assert.match(app.sends[3].url, /api\.twilio\.com/);
  assert.equal(new URLSearchParams(app.sends[3].opts.body).get('Body'), 'Synthetic code 123456');
  assert.equal(app.completed.map(x => x.p_status).join(','), 'SENT,SENT,SENT,SENT,SKIPPED,SKIPPED');
  assert.ok(app.completed.every(x => !JSON.stringify(x).includes('123456')));
});
