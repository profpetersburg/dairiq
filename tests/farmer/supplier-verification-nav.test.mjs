import assert from 'node:assert/strict';
import test from 'node:test';
import { navGroups, isNavItemVisible } from '../../lib/app-nav.ts';

const farmer = {
  isAdmin: true, canAccessFinance: true, isPlatformAdmin: false, isSuperAdmin: false,
  isMarketplaceAdmin: false, isInsuranceAdmin: false, isOrgOwner: true,
  isSupplier: false, isDriver: false, isFarmMember: true, isVeterinarian: false,
};
const visible = (access) => navGroups.flatMap(group => group.items)
  .filter(item => isNavItemVisible(item, access)).map(item => item.href);
const verification = '/app/supplier/onboarding';

test('farmers do not see supplier verification in navigation or search', () => {
  const links = visible(farmer);
  assert.ok(!links.includes(verification));
  assert.ok(links.includes('/app/dashboard'));
  assert.ok(links.includes('/app/marketplace'));
  assert.ok(links.includes('/app/marketplace/orders'));
  assert.ok(links.includes('/app/marketplace/deliveries'));
  assert.ok(links.includes('/app/settings'));
});

test('supplier applicants and farmer-suppliers retain business verification', () => {
  assert.ok(visible({ ...farmer, isSupplier: true, isFarmMember: false }).includes(verification));
  assert.ok(visible({ ...farmer, isSupplier: true }).includes(verification));
});

test('non-supplier and veterinary-only accounts do not see supplier verification', () => {
  assert.ok(!visible({ ...farmer, isFarmMember: false }).includes(verification));
  assert.ok(!visible({ ...farmer, isFarmMember: false, isVeterinarian: true }).includes(verification));
});
