import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isChristmasSeason, msUntilNextKenyaDay } from '../../lib/christmas-season.ts';
const date = value => new Date(value);
test('Christmas starts on 1 December and ends after 6 January in Kenya', () => {
  assert.equal(isChristmasSeason(date('2026-11-30T20:59:59.999Z')),false);
  assert.equal(isChristmasSeason(date('2026-11-30T21:00:00Z')),true);
  assert.equal(isChristmasSeason(date('2026-12-25T12:00:00Z')),true);
  assert.equal(isChristmasSeason(date('2026-12-31T21:00:00Z')),true);
  assert.equal(isChristmasSeason(date('2027-01-06T20:59:59.999Z')),true);
  assert.equal(isChristmasSeason(date('2027-01-06T21:00:00Z')),false);
  assert.equal(isChristmasSeason(date('2027-07-01T00:00:00Z')),false);
  assert.equal(isChristmasSeason(date('2027-12-01T09:00:00Z')),true);
});
test('the decoration re-evaluates at the next Kenyan midnight, not UTC midnight', () => {
  assert.equal(msUntilNextKenyaDay(date('2027-01-06T20:59:59.900Z')),200);
  assert.equal(msUntilNextKenyaDay(date('2027-01-06T21:00:00Z')),86400100);
});
test('the shared Q mark contains one decorative, noninteractive seasonal hat', () => {
  const read = p => readFileSync(new URL('../../'+p,import.meta.url),'utf8');
  assert.match(read('components/brand/logo.tsx'), /Q<ChristmasHat \/>/);
  const hat=read('components/brand/christmas-hat.tsx');
  assert.match(hat,/useState\(false\)/);
  assert.match(hat,/if \(!visible\) return null/);
  assert.match(hat,/aria-hidden="true"/);
  assert.match(hat,/pointer-events-none/);
  assert.match(hat,/document\.removeEventListener/);
  assert.doesNotMatch(hat,/fetch\(/);
});
