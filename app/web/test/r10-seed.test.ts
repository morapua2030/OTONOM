// R10 (F, management 2026-12-07): the decisions of scripts/r10-seed-prices.ts (src/lib/price-seed.ts). Fill only where
// empty; customer prices move only from today's value; anything else is kept and reported; a second run changes nothing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { builtinItems, CONTROLLER_PRICE_MOVES, fillPriceList, mirrorControllers, PACKAGE_PRICES_TODAY, planController, planPackage } from '../src/lib/price-seed.ts';
import { SHEET_PACKAGE_TOTALS, SHEET_PRICES } from '../src/lib/pricing-sheet.ts';
import { PRICE_KEYS, priceTableFrom, type PackageLine, type PriceTable } from '../src/lib/pricing.ts';
import { SMART_HOME_PACKAGES, type SmartHomePackageId } from '../src/lib/smart-home-packages.ts';

const EMPTY = priceTableFrom(null);
const linesOf = (id: SmartHomePackageId): PackageLine[] => SMART_HOME_PACKAGES.find((p) => p.id === id)!.items.map((i) => ({ key: i.key, quantity: i.quantity, model: i.model ?? null }));

test('price list: an empty list is filled from the sheets; a group with any number is never overwritten', () => {
  const first = fillPriceList(EMPTY, SHEET_PRICES);
  assert.deepEqual(first.table, SHEET_PRICES);
  assert.deepEqual(first.filled, [...PRICE_KEYS]);
  assert.deepEqual(fillPriceList(first.table, SHEET_PRICES).filled, [], 'second run fills nothing');
  const edited: PriceTable = { ...EMPTY, lock: { unit: 11000, install: 0, unitB2b: 0, installB2b: 0 } };
  const partial = fillPriceList(edited, SHEET_PRICES);
  assert.deepEqual(partial.table.lock, { unit: 11000, install: 0, unitB2b: 0, installB2b: 0 }, 'kept as it is');
  assert.equal(partial.filled.length, PRICE_KEYS.length - 1);
  assert.deepEqual(EMPTY.r16, { unit: 0, install: 0, unitB2b: 0, installB2b: 0 }, 'the input is not changed');
});

test('controllers: 4R 4,000 → 4,500 and 16R 8,000 → 9,000 only from today’s value; 6R stays 5,000; anything else is reported', () => {
  assert.deepEqual(CONTROLLER_PRICE_MOVES, { '4r': { from: 4000, to: 4500 }, '6r': { from: 5000, to: 5000 }, '16r': { from: 8000, to: 9000 } });
  assert.deepEqual(planController('4r', 4000), { action: 'updated', from: 4000, to: 4500 });
  assert.deepEqual(planController('16r', 8000), { action: 'updated', from: 8000, to: 9000 });
  assert.deepEqual(planController('6r', 5000), { action: 'kept', value: 5000 });
  assert.deepEqual(planController('4r', 4500), { action: 'kept', value: 4500 }, 'second run');
  assert.deepEqual(planController('16r', 9000), { action: 'kept', value: 9000 }, 'second run');
  assert.deepEqual(planController('16r', 8200), { action: 'skipped', value: 8200, why: 'not-todays-price' });
  assert.deepEqual(planController('6r', 5200), { action: 'skipped', value: 5200, why: 'not-todays-price' });
  assert.deepEqual(planController('4r', null), { action: 'skipped', value: null, why: 'no-price' });
  assert.deepEqual(planController('4r', undefined, false), { action: 'skipped', value: null, why: 'missing' });
});

test('mirror: the list’s customer unit of each controller follows its final stored price', () => {
  const { table, mirrored } = mirrorControllers(SHEET_PRICES, { '4r': 4500, '6r': 5000, '16r': 9000 });
  assert.deepEqual(mirrored, [], 'already equal: nothing to do');
  assert.deepEqual(table, SHEET_PRICES);
  const odd = mirrorControllers(SHEET_PRICES, { '4r': 4200, '6r': null, '16r': 9000 });
  assert.deepEqual(odd.mirrored, ['r4']);
  assert.equal(odd.table.r4.unit, 4200);
  assert.equal(odd.table.r4.unitB2b, 4000, 'the contractor price is never touched');
  assert.equal(odd.table.r6.unit, 5000, 'no valid price: unchanged');
  assert.equal(SHEET_PRICES.r4.unit, 4500, 'the input is not changed');
});

test('packages: today’s totals → the computed customer total; already computed → kept; any other value → reported', () => {
  assert.deepEqual(PACKAGE_PRICES_TODAY, { essential: 24_000, plus: 32_000, premium: 44_000 });
  for (const id of ['essential', 'plus', 'premium'] as const) {
    assert.deepEqual(planPackage(id, PACKAGE_PRICES_TODAY[id], linesOf(id), SHEET_PRICES), { action: 'updated', from: PACKAGE_PRICES_TODAY[id], to: SHEET_PACKAGE_TOTALS[id].b2c, fillItems: false });
    assert.deepEqual(planPackage(id, SHEET_PACKAGE_TOTALS[id].b2c, linesOf(id), SHEET_PRICES), { action: 'kept', value: SHEET_PACKAGE_TOTALS[id].b2c }, 'second run');
  }
  assert.deepEqual(planPackage('plus', 33_000, linesOf('plus'), SHEET_PRICES), { action: 'skipped', value: 33_000, why: 'not-todays-price' });
  assert.deepEqual(planPackage('plus', 32_000, [{ key: 'controller', quantity: 2, model: null }], SHEET_PRICES), { action: 'skipped', value: 32_000, why: 'unpriced-item' });
  assert.deepEqual(planPackage('plus', 32_000, linesOf('plus'), EMPTY), { action: 'skipped', value: 32_000, why: 'unpriced-item' }, 'an empty price list never prices a package');
  // a package with no items gets the built-in composition (and its computed total)
  assert.deepEqual(planPackage('premium', 44_000, [], SHEET_PRICES), { action: 'updated', from: 44_000, to: 46_900, fillItems: true });
  assert.deepEqual(builtinItems('essential').map((i) => `${i.key}×${i.quantity}${i.model ? `:${i.model}` : ''}`), ['alexa×1', 'ir×1', 'gas×1', 'controller×1:16r', 'panel×1']);
  assert.ok(builtinItems('premium').every((i) => i.nameAr && i.nameEn));
});

test('the seed script: one transaction, published changes only, systemSeed, one JSON line last, never a B2B number', () => {
  const src = readFileSync(new URL('../scripts/r10-seed-prices.ts', import.meta.url), 'utf8');
  assert.match(src, /initTransaction\(req\)/);
  assert.match(src, /commitTransaction\(req\)/);
  assert.match(src, /killTransaction\(req\)/);
  assert.match(src, /const ctx = \{ systemSeed: true \};/);
  assert.match(src, /where: \{ _status: \{ equals: 'published' \} \}/);
  assert.match(src, /console\.log\(JSON\.stringify\(\{ seed: 'r10-prices',/);
  assert.equal((src.match(/console\.log\(/g) ?? []).length, 1, 'one report line');
  assert.doesNotMatch(src, /unitB2b|installB2b|process\.env/, 'the report never names a B2B field or reads the environment');
});
