import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('resume endpoint never initializes a fresh payment and checks exact reference',()=>{
  const entry=readFileSync(new URL('../../supabase/functions/marketplace-paystack/index.ts',import.meta.url),'utf8');
  const start=entry.indexOf('if (action === "resume") {');
  const end=entry.indexOf('if (action === "verify" && split)',start);
  assert.ok(start>0 && end>start);
  const block=entry.slice(start,end);
  assert.doesNotMatch(block,/\.insert\(|initializeSplit\(|initializeMpesaCheckout\(|transaction\/initialize/);
  assert.match(block,/recoverMarketplaceSwitch/);
  assert.match(block,/verifySplitPayment/);
  assert.match(block,/eq\("reference", attempt\.provider_checkout_id\)/);
  assert.match(block,/safeCheckoutUrl/);
});
test('buyer can reopen an existing pending authorization after reloading',()=>{
  const panel=readFileSync(new URL('../../components/marketplace/livestock-reservation.tsx',import.meta.url),'utf8');
  assert.match(panel,/\(inFlight \|\| checking\) && !url/);
  assert.match(panel,/request\('resume'\)/);
});