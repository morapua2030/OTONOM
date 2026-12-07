/**
 * R10 (F, management 2026-12-07): the decisions of scripts/r10-seed-prices.ts as pure functions (unit-tested,
 * test/r10-seed.test.ts). The sheet values come in as an argument (lib/pricing-sheet.ts holds B2B numbers and is
 * imported only by the seed script and tests).
 *
 * - The price list: a group (one item's four numbers) is filled from the sheet only while all its numbers are 0; a
 *   group with any number in it is kept.
 * - Customer prices of the controllers move only where the stored published value still equals today's (R9) value:
 *   4R 4,000 → 4,500, 16R 8,000 → 9,000, 6R stays 5,000. Any other value is kept and reported.
 * - Then the price list's customer unit of each controller follows the controller's final stored price.
 * - Packages: a package with no items gets the built-in composition; a stored total that still equals today's value
 *   (Essential 24,000, Plus 32,000, Premium 44,000) becomes the computed customer total. Any other value is kept and
 *   reported.
 * A second run changes nothing.
 */
import { CONTROLLER_PRICE_KEYS, modelKey, packagePriceFor, PRICE_KEYS, type ItemPrices, type PackageLine, type PriceKey, type PriceTable } from './pricing.ts';
import type { ProductModel } from './products.ts';
import { SMART_HOME_PACKAGES, type SmartHomePackageId } from './smart-home-packages.ts';

/** Today's (R9) stored customer price of each controller → the R10 sheet price. */
export const CONTROLLER_PRICE_MOVES: Readonly<Record<ProductModel, { from: number; to: number }>> = {
  '4r': { from: 4000, to: 4500 },
  '6r': { from: 5000, to: 5000 },
  '16r': { from: 8000, to: 9000 },
};
/** Today's (R9) stored package totals. */
export const PACKAGE_PRICES_TODAY: Readonly<Record<SmartHomePackageId, number>> = { essential: 24_000, plus: 32_000, premium: 44_000 };

export type Skipped = { item: string; why: 'not-todays-price' | 'no-price' | 'missing' | 'unpriced-item' };

const isEmptyGroup = (g: ItemPrices) => [g.unit, g.install, g.unitB2b, g.installB2b].every((v) => !v);
const clone = (t: PriceTable): PriceTable => Object.fromEntries(PRICE_KEYS.map((k) => [k, { ...t[k] }])) as PriceTable;

/** Fills every empty group from the sheet; never overwrites a group that has a number. */
export function fillPriceList(stored: PriceTable, sheet: PriceTable): { table: PriceTable; filled: PriceKey[] } {
  const table = clone(stored);
  const filled: PriceKey[] = [];
  for (const k of PRICE_KEYS) {
    if (!isEmptyGroup(table[k])) continue;
    table[k] = { ...sheet[k] };
    filled.push(k);
  }
  return { table, filled };
}

export type ControllerPlan = { action: 'updated'; from: number; to: number } | { action: 'kept'; value: number } | { action: 'skipped'; value: number | null; why: Skipped['why'] };

/** One controller: move today's price to the sheet price, keep the sheet price, or keep (and report) anything else. */
export function planController(model: ProductModel, stored: unknown, exists = true): ControllerPlan {
  const move = CONTROLLER_PRICE_MOVES[model];
  if (!exists) return { action: 'skipped', value: null, why: 'missing' };
  if (typeof stored !== 'number' || !Number.isInteger(stored) || stored < 1) return { action: 'skipped', value: null, why: 'no-price' };
  if (stored === move.to) return { action: 'kept', value: stored };
  if (stored === move.from) return { action: 'updated', from: stored, to: move.to };
  return { action: 'skipped', value: stored, why: 'not-todays-price' };
}

/** The price list's customer unit of each controller = the controller's final stored price (when it has a valid one). */
export function mirrorControllers(table: PriceTable, finals: Partial<Record<ProductModel, number | null>>): { table: PriceTable; mirrored: PriceKey[] } {
  const out = clone(table);
  const mirrored: PriceKey[] = [];
  for (const [model, price] of Object.entries(finals) as Array<[ProductModel, number | null]>) {
    const key = modelKey(model);
    if (!(CONTROLLER_PRICE_KEYS as readonly string[]).includes(key)) continue;
    if (typeof price !== 'number' || !Number.isInteger(price) || price < 1 || out[key].unit === price) continue;
    out[key] = { ...out[key], unit: price };
    mirrored.push(key);
  }
  return { table: out, mirrored };
}

/** The built-in composition of a package, as catalog-packages items (key, both names, quantity, model). */
export function builtinItems(id: SmartHomePackageId): Array<{ key: string; nameAr: string; nameEn: string; quantity: number; model?: ProductModel }> {
  const pkg = SMART_HOME_PACKAGES.find((p) => p.id === id);
  return (pkg?.items ?? []).map((it) => ({ key: it.key, nameAr: it.name.ar, nameEn: it.name.en, quantity: it.quantity, ...(it.model ? { model: it.model } : {}) }));
}

export type PackagePlan =
  | { action: 'updated'; from: number | null; to: number; fillItems: boolean }
  | { action: 'kept'; value: number }
  | { action: 'skipped'; value: number | null; why: Skipped['why'] };

/**
 * One package: its items (stored, or the built-in composition when it has none) priced on the customer list. Today's
 * stored total (or an empty package) gets the computed total; a total already equal to it is kept; anything else is
 * kept and reported.
 */
export function planPackage(id: SmartHomePackageId, stored: unknown, items: readonly PackageLine[] | null | undefined, table: PriceTable): PackagePlan {
  const fillItems = !items?.length;
  const lines: readonly PackageLine[] = fillItems ? (builtinItems(id) as PackageLine[]) : (items as readonly PackageLine[]);
  const value = typeof stored === 'number' && Number.isFinite(stored) ? stored : null;
  // the same computation as the catalog-packages price hook (lib/pricing-sync.ts): null = cannot be priced
  const total = packagePriceFor(lines, table);
  if (total === null) return { action: 'skipped', value, why: 'unpriced-item' };
  if (fillItems) return { action: 'updated', from: value, to: total, fillItems: true };
  if (value === total) return { action: 'kept', value };
  if (value === PACKAGE_PRICES_TODAY[id]) return { action: 'updated', from: value, to: total, fillItems: false };
  return { action: 'skipped', value, why: value === null ? 'no-price' : 'not-todays-price' };
}
