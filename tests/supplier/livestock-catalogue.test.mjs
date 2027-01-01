import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIVESTOCK_CATEGORIES, isLivestockCategory, isLivestockUnit, isWholeAnimalCount } from '../../lib/marketplace-livestock.ts';
import { marketplaceMessages } from '../../lib/i18n/pages/marketplace.ts';

test('all live animal categories are unique, translated and shared with the catalogue', () => {
  assert.equal(new Set(LIVESTOCK_CATEGORIES).size, LIVESTOCK_CATEGORIES.length);
  for (const category of LIVESTOCK_CATEGORIES) {
    assert.ok(isLivestockCategory(category));
    for (const language of ['en', 'sw']) assert.ok(marketplaceMessages[language]['mp.sui.category.' + category]);
  }
  assert.ok(!isLivestockCategory('Animal Feed'));
  assert.ok(!isLivestockCategory(null));
  assert.match(readFileSync(new URL('../../lib/marketplace.ts', import.meta.url), 'utf8'), /\.\.\.LIVESTOCK_CATEGORIES/);
});

test('head identifies live animals; only whole, bounded counts are accepted', () => {
  assert.ok(isLivestockUnit('head'));
  assert.ok(isLivestockUnit(' HEAD '));
  assert.ok(!isLivestockUnit('kg'));
  assert.ok(!isLivestockUnit(null));
  for (const value of [0, 1, 25, '3']) assert.ok(isWholeAnimalCount(value));
  for (const value of [-1, 0.5, '2.5', NaN, Infinity, 2147483648]) assert.ok(!isWholeAnimalCount(value));
});

test('buyer and seller UIs respect per-animal quantities and collection only', () => {
  const editor = readFileSync(new URL('../../components/supplier/product-editor.tsx', import.meta.url), 'utf8');
  const checkout = readFileSync(new URL('../../app/app/marketplace/checkout/page.tsx', import.meta.url), 'utf8');
  assert.match(editor, /unit: livestock \? 'head'/);
  assert.match(editor, /!livestock && form\.unit_weight_kg/);
  assert.match(checkout, /livestockBasket \? 'COLLECTION'/);
  assert.match(checkout, /disabled=\{livestockBasket\}/);
  assert.match(checkout, /livestockBasket && !collectionAddress/);
});
