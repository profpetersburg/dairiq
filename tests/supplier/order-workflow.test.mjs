import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderTab, orderStep, nextSupplierStatus, canReject, mergeOrders, salesWeek } from '../../components/supplier/order-workflow.ts';

test('all statuses have an explicit order queue', () => {
  const expected = {
    PENDING_PAYMENT: 'other', PAID: 'new', ACCEPTED: 'progress', PREPARING: 'progress',
    DISPATCHED: 'handover', OUT_FOR_DELIVERY: 'handover', DELIVERED: 'done',
    CANCELLED: 'done', REFUND_PENDING: 'other', REFUNDED: 'done', DISPUTED: 'other',
  };
  for (const [status, group] of Object.entries(expected)) assert.equal(orderTab(status), group);
});

test('supplier transitions stop at ready, never complete delivery or change financial statuses', () => {
  assert.equal(nextSupplierStatus('PAID'), 'ACCEPTED');
  assert.equal(nextSupplierStatus('ACCEPTED'), 'PREPARING');
  assert.equal(nextSupplierStatus('PREPARING'), 'DISPATCHED');
  for (const status of ['DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'REFUND_PENDING', 'DISPUTED', 'REFUNDED', 'CANCELLED', 'PENDING_PAYMENT']) {
    assert.equal(nextSupplierStatus(status), null);
    assert.equal(canReject(status), false);
  }
  assert.equal(canReject('PAID'), true);
  assert.equal(orderStep('DISPATCHED'), 3);
  assert.equal(orderStep('OUT_FOR_DELIVERY'), 4);
  assert.equal(orderStep('REFUND_PENDING'), -1);
});

test('older realtime responses never regress the order', () => {
  const current = { id: '1', status: 'PREPARING', created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-18T11:00:00Z' };
  const stale = { ...current, status: 'PAID', updated_at: '2026-12-18T10:00:00Z' };
  assert.deepEqual(mergeOrders([current], [stale]), [current]);
  const newOrder = { ...current, id: '2', created_at: '2026-12-18T12:00:00Z' };
  assert.deepEqual(mergeOrders([current], [newOrder]), [newOrder, current]);
});

test('net sales use Kenya calendar days and exclude unpaid, cancelled, disputed and refunded orders', () => {
  const now = new Date('2026-12-18T22:30:00Z'); // 19 December in Kenya
  const rows = [
    { status: 'PAID', created_at: '2026-12-18T21:10:00Z', supplier_payable: 1200 },
    { status: 'DELIVERED', created_at: '2026-12-18T20:10:00Z', supplier_payable: 600 },
    ...['PENDING_PAYMENT', 'CANCELLED', 'DISPUTED', 'REFUND_PENDING', 'REFUNDED'].map(status => ({
      status, created_at: '2026-12-18T21:10:00Z', supplier_payable: 9999,
    })),
  ];
  const days = salesWeek(rows, now);
  assert.equal(days.length, 7);
  assert.equal(days[6].key, '2026-12-19');
  assert.equal(days[6].value, 1200);
  assert.equal(days[5].value, 600);
});

test('new supplier translations are present in both languages', async () => {
  const { marketplaceMessages } = await import('../../lib/i18n/pages/marketplace.ts');
  const keys = Object.keys(marketplaceMessages.en).filter(key => key.startsWith('mp.sui.'));
  assert.ok(keys.length > 40);
  for (const key of keys) assert.ok(marketplaceMessages.sw[key], key);
});

test('supplier profile failure cannot be mistaken for onboarding, including direct onboarding visits', async () => {
  const { supplierView } = await import('../../components/supplier/portal-workflow.ts');
  assert.equal(supplierView('failed', false, false), 'failed');
  assert.equal(supplierView('failed', false, true), 'failed');
  assert.equal(supplierView('failed', true, false), 'workspace');
  assert.equal(supplierView('expired', true, false), 'expired');
  assert.equal(supplierView('none', false, false), 'onboarding');
  assert.equal(supplierView('none', false, true), 'workspace');
});

test('paid decision queue has no artificial deadline and blocks offline or busy writes', async () => {
  const { pendingOrders, decisionBlocked } = await import('../../components/supplier/portal-workflow.ts');
  const pending = pendingOrders([
    { id: 'later', status: 'PAID', created_at: '2026-12-18T10:00:00Z' },
    { id: 'accepted', status: 'ACCEPTED', created_at: '2026-12-17T10:00:00Z' },
    { id: 'old', status: 'PAID', created_at: '2026-11-18T10:00:00Z' },
  ]);
  assert.deepEqual(pending.map(order => order.id), ['old', 'later']);
  assert.equal(decisionBlocked(true, false, false), false);
  assert.equal(decisionBlocked(false, false, false), true);
  assert.equal(decisionBlocked(true, true, false), true);
  assert.equal(decisionBlocked(true, false, true), true);
});

test('payout amount must be positive, within the available balance, and at most two decimals', async () => {
  const { validPayoutAmount } = await import('../../components/supplier/portal-workflow.ts');
  assert.equal(validPayoutAmount(100.25, 100.25), true);
  for (const value of [0, -1, Infinity, NaN, 100.26, 0.005]) {
    assert.equal(validPayoutAmount(value, 100.25), false);
  }
});

test('delivery requires valid saved coordinates; zero-degree latitude or longitude is valid', async () => {
  const { validPickupLocation } = await import('../../components/supplier/portal-workflow.ts');
  assert.equal(validPickupLocation(0, 35.2), true);
  assert.equal(validPickupLocation(1.5, 0), true);
  for (const [lat, lng] of [[null, 35], [1, null], [NaN, 35], [91, 35], [1, 181]]) {
    assert.equal(validPickupLocation(lat, lng), false);
  }
});

test('inventory adjustment protects reserved stock and prevents negative counts', async () => {
  const { adjustedQuantity } = await import('../../components/supplier/portal-workflow.ts');
  assert.equal(adjustedQuantity('add', 10, '5', 3), 15);
  assert.equal(adjustedQuantity('remove', 10, '5', 3), 5);
  assert.equal(adjustedQuantity('set', 10, '3', 3), 3);
  assert.equal(adjustedQuantity('remove', 10, '8', 3), null);
  assert.equal(adjustedQuantity('set', 10, '-1', 0), null);
  assert.equal(adjustedQuantity('set', 10, '', 0), null);
});

test('ready orders can still be cancelled from detail but delivery completion is not exposed', async () => {
  const { canCancelOrder } = await import('../../components/supplier/order-workflow.ts');
  assert.equal(canCancelOrder('DISPATCHED'), true);
  assert.equal(canCancelOrder('OUT_FOR_DELIVERY'), false);
  assert.equal(canCancelOrder('DELIVERED'), false);
  assert.equal(canCancelOrder('REFUND_PENDING'), false);
});

test('dashboard reconciles the staging order ledger and includes paid orders awaiting handover', async () => {
  const { summarizeDashboard } = await import('../../components/supplier/order-workflow.ts');
  const row = (status, day, gross, net) => ({
    status, created_at: day, subtotal: String(gross), commission_amount: String(gross - net), supplier_payable: String(net),
  });
  const rows = [
    row('DELIVERED', '2026-12-18T12:00:00Z', 9000, 8280),
    row('DELIVERED', '2026-12-17T14:00:00Z', 3500, 3220),
    row('DISPATCHED', '2026-12-17T19:00:00Z', 3000, 2760),
    row('DELIVERED', '2026-12-08T12:00:00Z', 18000, 16560),
    row('DELIVERED', '2026-12-07T12:00:00Z', 500, 460),
    ...['CANCELLED', 'PENDING_PAYMENT', 'REFUNDED', 'REFUND_PENDING', 'DISPUTED'].map(status =>
      row(status, '2026-12-18T12:00:00Z', 9999, 9999)),
  ];
  const summary = summarizeDashboard(rows, new Date('2026-12-18T22:13:00Z'));
  assert.equal(summary.gross, 34000);
  assert.equal(summary.commission, 2720);
  assert.equal(summary.net, 31280);
  assert.equal(summary.weekTotal, 14260);
  assert.equal(summary.days[4].value, 5980);
  assert.equal(summary.days[5].value, 8280);
  assert.equal(summary.days[6].value, 0);
  assert.equal(summary.pending, 1);
  assert.equal(summary.refunds, 2);
});

test('week window crosses month and year boundaries, excludes future and old orders, and sums cents exactly', async () => {
  const { summarizeDashboard } = await import('../../components/supplier/order-workflow.ts');
  const row = (created_at, supplier_payable) => ({ status: 'PAID', created_at, supplier_payable, subtotal: supplier_payable, commission_amount: 0 });
  const result = summarizeDashboard([
    row('2026-12-25T21:00:00Z', 0.1),
    row('2026-12-25T21:30:00Z', 0.2),
    row('2026-12-25T20:59:59Z', 100),
    row('2027-01-02T00:00:00Z', 200),
  ], new Date('2027-01-01T12:00:00Z'));
  assert.equal(result.days[0].key, '2026-12-26');
  assert.equal(result.days[0].value, 0.3);
  assert.equal(result.weekTotal, 0.3);
});

test('dashboard pagination reads beyond the server row cap with no skipped orders', async () => {
  const { readDashboardPages } = await import('../../components/supplier/order-workflow.ts');
  const source = Array.from({ length: 1002 }, (_, i) => ({ id: String(i).padStart(4, '0') }));
  const rows = await readDashboardPages(async (after, limit) =>
    source.filter(row => !after || row.id > after).slice(0, Math.min(200, limit)));
  assert.deepEqual(rows, source);
  await assert.rejects(() => readDashboardPages(async () => [{ id: '0001' }]), /did not advance/);
});

test('supplier buyer contact uses only an explicitly recorded order phone', async () => {
  const { buyerCallHref } = await import('../../components/supplier/portal-workflow.ts');
  assert.equal(buyerCallHref(null), null); // legacy order
  assert.equal(buyerCallHref(undefined), null);
  assert.equal(buyerCallHref(''), null);
  assert.equal(buyerCallHref('-------'), null);
  assert.equal(buyerCallHref('abc1234567'), null);
  assert.equal(buyerCallHref('+254 700 000 001'), 'tel:+254700000001');
  assert.equal(buyerCallHref('0700 000 001'), 'tel:0700000001');
});

test('buyer section never requests a private profile or blocks order items', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../components/supplier/order-detail-content.tsx', import.meta.url), 'utf8');
  const buyer = source.slice(source.indexOf('export function BuyerDetails'), source.indexOf('export function PaymentDetails'));
  const items = source.slice(source.indexOf('export function OrderItems'), source.indexOf('export function BuyerDetails'));
  assert.doesNotMatch(buyer, /supabase|useSection|PortalError/);
  assert.match(buyer, /buyerCallHref\(order\.delivery_contact_phone\)/);
  assert.match(buyer, /mp\.sui\.buyerPhoneUnavailable/);
  assert.match(items, /fetchOrderItems\(\[order\.id\]\)/);
  assert.match(items, /items\.data\?\.map/);
});
