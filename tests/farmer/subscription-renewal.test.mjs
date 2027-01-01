import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { availableRenewalPlans, freeActivationError } from '../../lib/subscription-renewal.ts';

const free = { id:'starter', monthly_price:0, annual_price:0 };
const paid = { id:'growth', monthly_price:1499, annual_price:17900 };
const other = { id:'other', monthly_price:0, annual_price:0 };
const plans = [free,paid,other];
const now = Date.parse('2027-01-01T00:00:00Z');

test('restricted Starter retains its current zero-price plan, but not other free tiers', () => {
  assert.deepEqual(availableRenewalPlans(plans, {plan_id:'starter'}, true, now), [free,paid]);
  assert.deepEqual(availableRenewalPlans(plans, {plan_id:'growth'}, true, now), [paid]);
  assert.deepEqual(availableRenewalPlans(plans, null, true, now), [paid]);
  assert.deepEqual(availableRenewalPlans(plans, {plan_id:'growth'}, false, now), plans);
});

test('paid account can only see an exact free downgrade when it was scheduled and is due', () => {
  const sub = {plan_id:'growth',pending_plan_id:'starter',pending_change_requested_at:'2026-12-01',paid_through_at:'2027-01-02'};
  assert.deepEqual(availableRenewalPlans(plans, sub, true, now), [paid]);
  assert.deepEqual(availableRenewalPlans(plans, {...sub,paid_through_at:'2026-12-31'}, true, now), [free,paid]);
  assert.deepEqual(availableRenewalPlans(plans, {...sub,paid_through_at:'2026-12-31',pending_change_requested_at:null}, true, now), [paid]);
});

test('HTTP success carrying a business rejection or malformed response is not activation success', () => {
  assert.equal(freeActivationError({success:true},null,'Retry'), null);
  assert.equal(freeActivationError({success:false,error:'Paid subscription required'},null,'Retry'), 'Paid subscription required');
  for (const response of [null, {}, {success:'true'}, {success:false}]) assert.equal(freeActivationError(response,null,'Retry'), 'Retry');
  assert.equal(freeActivationError({success:true},{message:'Network failed'},'Retry'), 'Network failed');
});

test('settings uses the eligible plan filter and checks the JSON payload before success', () => {
  const source = readFileSync(new URL('../../app/app/settings/page.tsx',import.meta.url),'utf8');
  assert.match(source,/availableRenewalPlans\(plansRes\.data, subRes\.data, subscriptionAccessRestricted\)/);
  assert.match(source,/const activationError = freeActivationError\(data, error,/);
  assert.match(source,/if \(activationError\) \{[\s\S]*?setPayError\(activationError\);[\s\S]*?return;[\s\S]*?setPayStatus\('success'\)/);
  assert.match(source,/subscriptionAccessRestricted \|\| subscription\.status === 'TRIAL'/);
});
