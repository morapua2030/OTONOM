// R10 (management 2026-12-07, Tests item 1): package math. A package total = Σ (unit + installation) × qty over its
// items, per list; a controller sold alone is its unit price only. Both lists must give exactly the two official sheets'
// totals, with no rounding, and the site's built-in fallbacks are the customer (B2C) sheet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { controllerUnit, packageTotal, type PackageLine } from '../src/lib/pricing.ts';
import { SHEET_PACKAGE_TOTALS, SHEET_PRICES } from '../src/lib/pricing-sheet.ts';
import { SMART_HOME_PACKAGES, type SmartHomePackageId } from '../src/lib/smart-home-packages.ts';
import { DEFAULT_PRICES } from '../src/lib/store.ts';
import { DEFAULT_SITE_CONTENT } from '../src/lib/site-content.ts';

/** The compositions as the prompt states them (composition × qty). */
const COMPOSITION: Record<SmartHomePackageId, PackageLine[]> = {
  essential: [{ key: 'controller', model: '16r', quantity: 1 }, { key: 'alexa', quantity: 1 }, { key: 'ir', quantity: 1 }, { key: 'gas', quantity: 1 }, { key: 'panel', quantity: 1 }],
  plus: [{ key: 'controller', model: '16r', quantity: 2 }, { key: 'alexa', quantity: 1 }, { key: 'ir', quantity: 1 }, { key: 'gas', quantity: 1 }, { key: 'panel', quantity: 1 }],
  premium: [{ key: 'controller', model: '16r', quantity: 2 }, { key: 'alexa', quantity: 1 }, { key: 'ir', quantity: 1 }, { key: 'gas', quantity: 1 }, { key: 'panel', quantity: 1 }, { key: 'lock', quantity: 1 }],
};
const EXPECTED = { essential: { b2c: 25_400, b2b: 23_400 }, plus: { b2c: 34_400, b2b: 30_400 }, premium: { b2c: 46_900, b2b: 42_900 } } as const;

test('the sheet prices are the management table', () => {
  assert.deepEqual(SHEET_PRICES, {
    r16: { unit: 9000, install: 0, unitB2b: 7000, installB2b: 0 },
    r6: { unit: 5000, install: 0, unitB2b: 4350, installB2b: 0 },
    r4: { unit: 4500, install: 0, unitB2b: 4000, installB2b: 0 },
    alexa: { unit: 4500, install: 1150, unitB2b: 4500, installB2b: 1150 },
    ir: { unit: 1600, install: 400, unitB2b: 1600, installB2b: 400 },
    gas: { unit: 1000, install: 250, unitB2b: 1000, installB2b: 250 },
    lock: { unit: 10000, install: 2500, unitB2b: 10000, installB2b: 2500 },
    panel: { unit: 6000, install: 1500, unitB2b: 6000, installB2b: 1500 },
  });
});

test('package totals on both lists equal the two sheets exactly (no rounding)', () => {
  for (const id of ['essential', 'plus', 'premium'] as const) {
    for (const list of ['b2c', 'b2b'] as const) {
      assert.equal(packageTotal(COMPOSITION[id], SHEET_PRICES, list), EXPECTED[id][list], `${id} ${list}`);
      assert.equal(SHEET_PACKAGE_TOTALS[id][list], EXPECTED[id][list], `sheet constant ${id} ${list}`);
    }
  }
  // Premium = Plus + a smart lock, on both lists
  for (const list of ['b2c', 'b2b'] as const) assert.equal(EXPECTED.premium[list] - EXPECTED.plus[list], packageTotal([{ key: 'lock', quantity: 1 }], SHEET_PRICES, list));
});

test('the built-in package registry has the same compositions and the B2C totals (the site fallback)', () => {
  for (const pkg of SMART_HOME_PACKAGES) {
    const lines: PackageLine[] = pkg.items.map((i) => ({ key: i.key, quantity: i.quantity, model: i.model ?? null }));
    const norm = (l: PackageLine[]) => l.map((x) => `${x.key}:${x.model ?? ''}:${x.quantity}`).sort();
    assert.deepEqual(norm(lines), norm(COMPOSITION[pkg.id]), `${pkg.id} composition`);
    assert.equal(pkg.priceEgp, EXPECTED[pkg.id].b2c, `${pkg.id} built-in price`);
    assert.equal(packageTotal(lines, SHEET_PRICES, 'b2c'), pkg.priceEgp);
  }
  assert.deepEqual(DEFAULT_SITE_CONTENT.packages.map((p) => [p.id, p.priceEgp]), [['premium', 46_900], ['plus', 34_400], ['essential', 25_400]]);
});

test('a controller sold alone is its unit price only; the built-in store prices are the B2C units', () => {
  assert.deepEqual([controllerUnit('4r', SHEET_PRICES, 'b2c'), controllerUnit('6r', SHEET_PRICES, 'b2c'), controllerUnit('16r', SHEET_PRICES, 'b2c')], [4500, 5000, 9000]);
  assert.deepEqual([controllerUnit('4r', SHEET_PRICES, 'b2b'), controllerUnit('6r', SHEET_PRICES, 'b2b'), controllerUnit('16r', SHEET_PRICES, 'b2b')], [4000, 4350, 7000]);
  assert.deepEqual(DEFAULT_PRICES, { '4r': 4500, '6r': 5000, '16r': 9000 });
  assert.deepEqual(Object.fromEntries(Object.entries(DEFAULT_SITE_CONTENT.controllers).map(([m, c]) => [m, c.priceEgp])), { '4r': 4500, '6r': 5000, '16r': 9000 });
  // the E2E order of the prompt: 16R × 2 = 18,000 (customer); the switched contractor order 16R × 2 = 14,000
  assert.equal(controllerUnit('16r', SHEET_PRICES, 'b2c') * 2, 18_000);
  assert.equal(controllerUnit('16r', SHEET_PRICES, 'b2b') * 2, 14_000);
});

test('a package item that cannot be priced fails closed', () => {
  assert.throws(() => packageTotal([{ key: 'controller', quantity: 1, model: null }], SHEET_PRICES, 'b2c'), /PACKAGE_ITEM_UNPRICED/);
});

test('A1: the calculator and the simulator take the page’s (published) packages, the built-in list only without them', async () => {
  const { selectorModel } = await import('../src/lib/selector-message.ts');
  const { applySimContent, PK, UPSELL } = await import('../src/lib/simulator/rules.ts');
  // a published Plus with three 16R boards: the calculator names its controllers, not the built-in two
  const published = SMART_HOME_PACKAGES.map((p) => (p.id === 'plus' ? { ...p, priceEgp: 43_400, items: p.items.map((i) => (i.model === '16r' ? { ...i, quantity: 3 } : i)) } : p));
  assert.equal(selectorModel('en', 40, published), '3 × 16R');
  assert.equal(selectorModel('en', 20), '2 × 16R', 'built-in fallback');
  applySimContent({ packages: published });
  assert.equal(PK.Plus.price, 43_400);
  assert.equal(UPSELL.toPlus, 43_400 - 25_400);
  applySimContent({});
  assert.deepEqual([PK.Essential.price, PK.Plus.price, PK.Premium.price], [25_400, 34_400, 46_900]);
});
