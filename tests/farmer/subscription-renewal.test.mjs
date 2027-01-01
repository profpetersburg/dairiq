import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planHerdLimit, planHerdEligibility, planChangeNeedsSchedule, isSubscriptionExemptPartnerRoute, freeActivationError } from '../../lib/subscription-renewal.ts';

const free = {id:'starter',monthly_price:0,annual_price:0,entitlements:{max_animals:{enabled:true,limit:10}}};
const growth = {id:'growth',monthly_price:1499,annual_price:17900,entitlements:{animals:{enabled:true,limit:50}}};
const enterprise = {id:'enterprise',monthly_price:6999,annual_price:80000,entitlements:{max_animals:{enabled:true,limit:-1}}};
const now = Date.parse('2027-01-01T00:00:00Z');

test('plan qualification uses dynamic canonical or legacy limit, includes equality and unlimited', () => {
  assert.equal(planHerdLimit(growth),50);
  assert.equal(planHerdEligibility(free,10),true);
  assert.equal(planHerdEligibility(free,11),false);
  assert.equal(planHerdEligibility(growth,50),true);
  assert.equal(planHerdEligibility(enterprise,5000),true);
  assert.equal(planHerdEligibility(enterprise,null),false);
  assert.equal(planHerdEligibility({...free,entitlements:{}},0),false);
  assert.equal(planHerdEligibility({...free,entitlements:{max_animals:{enabled:false,limit:10}}},0),false);
  assert.equal(planHerdEligibility({...free,entitlements:{max_animals:{enabled:true,limit:null}}},0),false);
});
test('active paid account schedules eligible downgrade; expired account activates any eligible plan', () => {
  const sub={plan_id:'growth',status:'ACTIVE',paid_through_at:'2027-01-02',billing_cycle:'monthly'};
  assert.equal(planChangeNeedsSchedule(free,growth,sub,'monthly',now),true);
  assert.equal(planChangeNeedsSchedule(free,growth,{...sub,status:'CANCELLED'},'monthly',now),true);
  assert.equal(planChangeNeedsSchedule(free,growth,{...sub,status:'EXPIRED'},'monthly',now),false);
  assert.equal(planChangeNeedsSchedule(free,growth,{...sub,paid_through_at:'2026-12-31'},'monthly',now),false);
  assert.equal(planChangeNeedsSchedule(growth,growth,sub,'annual',now),false);
  assert.equal(planChangeNeedsSchedule(enterprise,growth,sub,'monthly',now),false);
  assert.equal(planChangeNeedsSchedule(growth,enterprise,{...sub,plan_id:'enterprise'},'monthly',now),true);
});
test('a partner profile exempts only its own workspace routes', () => {
  const roles={supplier:true,driver:true,vet:true};
  for (const path of ['/app/supplier','/app/driver/settings','/app/vet']) assert.equal(isSubscriptionExemptPartnerRoute(path,roles),true);
  for (const path of ['/app','/app/herd','/app/milk','/app/suppliers','/app/settings']) assert.equal(isSubscriptionExemptPartnerRoute(path,roles),false);
  assert.equal(isSubscriptionExemptPartnerRoute('/app/supplier',{supplier:false,driver:true,vet:true}),false);
});
test('HTTP success carrying a business rejection or malformed response is not activation success', () => {
  assert.equal(freeActivationError({success:true},null,'Retry'),null);
  assert.equal(freeActivationError({success:false,error:'Not eligible'},null,'Retry'),'Not eligible');
  for (const response of [null,{}, {success:'true'}, {success:false}]) assert.equal(freeActivationError(response,null,'Retry'),'Retry');
  assert.equal(freeActivationError({success:true},{message:'Network failed'},'Retry'),'Network failed');
});
test('settings exposes all plans with eligibility and checks server before checkout', () => {
  const source=readFileSync(new URL('../../app/app/settings/page.tsx',import.meta.url),'utf8');
  assert.match(source,/setPlans\(plansRes\.error \? \[\] : plansRes\.data \|\| \[\]\)/);
  assert.match(source,/disabled=\{paymentControlsLocked \|\| !eligiblePlan\(plan\)\}/);
  assert.match(source,/rpc\('subscription_plan_eligibility'/);
  assert.match(source,/const activationError = freeActivationError\(data, error,/);
  assert.match(source,/if \(activationError\) \{[\s\S]*?setPayError\(activationError\);[\s\S]*?return;[\s\S]*?setPayStatus\('success'\)/);
});
test('provider checkout validates before opening a paid transaction', () => {
  for (const slug of ['paystack-checkout','process-payment']) {
    const source=readFileSync(new URL('../../supabase/functions/'+slug+'/index.ts',import.meta.url),'utf8');
    assert.ok(source.indexOf("rpc('subscription_plan_eligibility'")>=0);
    assert.ok(source.indexOf("rpc('subscription_plan_eligibility'")<source.indexOf('.from("payments")'));
  }
});
