import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('farmer context uses the authorised ongoing Starter entitlement, never client price guesses', () => {
  const source = load('lib/farm-context.tsx');
  assert.match(source, /const perpetualStarter = hasAccess && entitlement\?\.perpetual_starter === true/);
  assert.match(source, /org_id: activeFarm\.org_id/);
  assert.match(source, /status: perpetualStarter \? 'ACTIVE' : sub\.status/);
  for (const key of ['trial_ends_at','renews_at','paid_through_at','grace_period_ends_at']) {
    assert.ok(source.includes(key + ': perpetualStarter ? null : sub.' + key));
  }
  assert.match(source, /starter_eligibility_required: !entitlementError && entitlement\?\.starter_eligibility_required === true/);
});

test('ongoing Starter hides renew and cancel controls; upgrades and plan eligibility remain available', () => {
  const source = load('app/app/settings/page.tsx');
  assert.match(source, /entitlementSubscription\?\.perpetual_starter === true && !subscriptionAccessRestricted/);
  assert.match(source, /!perpetualStarter && subscriptionDisplayStatus === 'ACTIVE' && subscription\.renews_at/);
  assert.match(source, /!perpetualStarter && subscriptionDisplayStatus === 'ACTIVE' && !subscriptionAccessRestricted/);
  assert.match(source, /perpetualStarter && selectedPlan === subscription\.plan_id/);
  assert.match(source, /!eligiblePlan\(plan\)/);
  assert.match(source, /settings\.sub\.noRenewalRequired/);
  assert.match(source, /settings\.sub\.starterNeedsPlan/);
  assert.match(source, /entitlementSubscription\.org_id === subscriptionOrgId/);
  assert.match(source, /searchParams\.get\('destination'\) === 'subscription'/);
  assert.match(source, /document\.getElementById\('subscription'\)\?\.scrollIntoView/);
});

test('ineligible Starter has a plan-selection restriction instead of misleading expiry messaging', () => {
  const src = load('components/app/subscription-restriction.tsx');
  const i18n = load('lib/i18n/pages/settings.ts');
  assert.match(src,/starter_eligibility_required === true/);
  assert.match(src,/starterNeedsEligiblePlan \? 'sub\.restriction\.starterTitle'/);
  for (const key of ['settings.sub.noRenewalRequired','settings.sub.starterNeedsPlan','sub.restriction.starterBody']) {
    assert.equal(i18n.split("'" + key + "'").length - 1,2);
  }
});
