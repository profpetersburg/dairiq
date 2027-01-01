import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { orderTab, summarizeDashboard } from '../../components/supplier/order-workflow.ts';
import { marketplaceMessages } from '../../lib/i18n/pages/marketplace.ts';

test('unpaid livestock reservations appear in the supplier new queue without revenue', () => {
  assert.equal(orderTab('PENDING_PAYMENT', true),'new');
  assert.equal(orderTab('PENDING_PAYMENT', false),'other');
  const row={id:'synthetic',status:'PENDING_PAYMENT',livestock_reserved_until:'2027-01-02T12:00:00Z',subtotal:50000,commission_amount:2500,supplier_payable:47500,currency:'KES',created_at:'2027-01-01T12:00:00Z'};
  const result=summarizeDashboard([row],new Date('2027-01-01T13:00:00Z'));
  assert.equal(result.newOrders,1);
  assert.equal(result.pending,1);
  assert.equal(result.gross,0);
  assert.equal(result.net,0);
  assert.equal(result.weekTotal,0);
});

test('reservation checkout exits before wallet or provider initialization', () => {
  const checkout=readFileSync(new URL('../../app/app/marketplace/checkout/page.tsx',import.meta.url),'utf8');
  const reserve=checkout.indexOf('if (placed.livestock_reserved_until || livestockBasket)');
  assert.ok(reserve>0);
  assert.ok(reserve<checkout.indexOf("rpc('apply_marketplace_wallet_to_order'"));
  assert.match(checkout.slice(reserve,reserve+450),/router\.replace[\s\S]*return;/);
  assert.match(checkout,/!livestockBasket && amountDuePreview > 0 && method === 'paystack'/);
});

test('seller and buyer controls are distinct; Paystack opens in PWA top-level', () => {
  const panel=readFileSync(new URL('../../components/marketplace/livestock-reservation.tsx',import.meta.url),'utf8');
  assert.match(panel,/confirm_livestock_arrival/);
  assert.match(panel,/confirm_livestock_inspection/);
  assert.match(panel,/prepare_livestock_handover/);
  assert.match(panel,/window\.location\.assign\(checkout\)/);
  assert.match(panel,/checkout\.paystack\.com/);
  assert.match(panel,/inFlight && !checking/);
});

test('all livestock UI strings are available in English and Kiswahili', () => {
  for (const key of Object.keys(marketplaceMessages.en).filter(key=>key.startsWith('mp.livestock.'))) assert.ok(marketplaceMessages.sw[key],key);
});