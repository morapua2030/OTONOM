/**
 * R10 (management 2026-12-07): the two price lists and their arithmetic. Pure functions only (unit-tested); the
 * database values come in as arguments. Money is whole EGP everywhere.
 *
 * - B2C (customers) is what the public site shows; B2B (contractors) never leaves the admin.
 * - A package total = Σ (unit + install) × qty over its items, per list. Nothing is rounded.
 * - A controller sold alone (online store, or a controller line on a staff order) is the unit price only.
 */
import type { ProductModel } from './products.ts';
import type { PackageItemKey } from './smart-home-packages.ts';

export type PriceKey = 'r16' | 'r6' | 'r4' | 'alexa' | 'ir' | 'gas' | 'lock' | 'panel';
export type PriceList = 'b2c' | 'b2b';
export type PricePart = 'unit' | 'install';
type Label = { ar: string; en: string };

export const PRICE_ITEMS: ReadonlyArray<{ key: PriceKey; label: Label; model?: ProductModel; itemKey?: Exclude<PackageItemKey, 'controller'> }> = [
  { key: 'r16', label: { ar: 'كنترولر 16R', en: '16R controller' }, model: '16r' },
  { key: 'r6', label: { ar: 'كنترولر 6R', en: '6R controller' }, model: '6r' },
  { key: 'r4', label: { ar: 'كنترولر 4R', en: '4R controller' }, model: '4r' },
  { key: 'alexa', label: { ar: 'Amazon Alexa', en: 'Amazon Alexa' }, itemKey: 'alexa' },
  { key: 'ir', label: { ar: 'ريموت IR', en: 'IR remote' }, itemKey: 'ir' },
  { key: 'gas', label: { ar: 'حساس غاز', en: 'Gas sensor' }, itemKey: 'gas' },
  { key: 'lock', label: { ar: 'قفل ذكي', en: 'Smart lock' }, itemKey: 'lock' },
  { key: 'panel', label: { ar: 'لوحة كهرباء وأسلاك', en: 'Electrical panel & wires' }, itemKey: 'panel' },
];
export const PRICE_KEYS = PRICE_ITEMS.map((i) => i.key) as readonly PriceKey[];
export const CONTROLLER_PRICE_KEYS = ['r16', 'r6', 'r4'] as const satisfies readonly PriceKey[];
export const PRICE_LISTS: ReadonlyArray<{ value: PriceList; label: Label }> = [
  { value: 'b2c', label: { ar: 'العملاء', en: 'Customers' } },
  { value: 'b2b', label: { ar: 'المقاولين', en: 'Contractors' } },
];
export const PRICE_PARTS: ReadonlyArray<{ value: PricePart; label: Label }> = [
  { value: 'unit', label: { ar: 'السعر', en: 'Price' } },
  { value: 'install', label: { ar: 'التركيب', en: 'Installation' } },
];

/** One item's four numbers, as stored in the `price-list` global group of the same key. */
export type ItemPrices = { unit: number; install: number; unitB2b: number; installB2b: number };
export type PriceTable = Record<PriceKey, ItemPrices>;

export const isControllerKey = (k: PriceKey) => (CONTROLLER_PRICE_KEYS as readonly string[]).includes(k);
export const modelKey = (m: ProductModel): PriceKey => (`r${m.replace('r', '')}` as PriceKey);

/** A package item as stored on catalog-packages.items (key + quantity; a controller item also has its model). */
export type PackageLine = { key: PackageItemKey; quantity: number; model?: ProductModel | null };

/** The price-table key of a package item, or null when it cannot be priced (a controller item without a model). */
export function packageLineKey(line: PackageLine): PriceKey | null {
  if (line.key === 'controller') return line.model ? modelKey(line.model) : null;
  return line.key;
}

/** (unit + install) of one item on one list. */
export function itemTotal(p: ItemPrices, list: PriceList): number {
  return list === 'b2c' ? p.unit + p.install : p.unitB2b + p.installB2b;
}

/** A package total on one list: Σ (unit + install) × qty. Throws on an item it cannot price (fail closed). */
export function packageTotal(items: readonly PackageLine[], table: PriceTable, list: PriceList): number {
  let sum = 0;
  for (const line of items) {
    const key = packageLineKey(line);
    if (!key) throw new Error('PACKAGE_ITEM_UNPRICED');
    sum += itemTotal(table[key], list) * line.quantity;
  }
  return sum;
}

/** A controller sold alone: the unit price only (no installation). */
export function controllerUnit(model: ProductModel, table: PriceTable, list: PriceList): number {
  const p = table[modelKey(model)];
  return list === 'b2c' ? p.unit : p.unitB2b;
}

/** The B2B saving in %, one decimal (0 when there is no B2C price). */
export function discountPercent(b2c: number, b2b: number): number {
  if (!(b2c > 0)) return 0;
  return Math.round(((b2c - b2b) / b2c) * 1000) / 10;
}

export type PriceIssue =
  | { code: 'NOT_WHOLE'; key: PriceKey; field: keyof ItemPrices }
  | { code: 'NEGATIVE'; key: PriceKey; field: keyof ItemPrices }
  | { code: 'CONTROLLER_ZERO'; key: PriceKey }
  | { code: 'B2B_ABOVE_B2C'; key: PriceKey; field: 'unitB2b' | 'installB2b' };

/** B3: the checks that refuse a save. Controllers have no installation (forced to 0 by the caller). */
export function priceIssues(table: PriceTable): PriceIssue[] {
  const out: PriceIssue[] = [];
  for (const key of PRICE_KEYS) {
    const p = table[key];
    for (const field of ['unit', 'install', 'unitB2b', 'installB2b'] as const) {
      const v = p[field];
      if (!Number.isInteger(v)) out.push({ code: 'NOT_WHOLE', key, field });
      else if (v < 0) out.push({ code: 'NEGATIVE', key, field });
    }
    if (isControllerKey(key) && p.unit === 0) out.push({ code: 'CONTROLLER_ZERO', key });
    if (p.unitB2b > p.unit) out.push({ code: 'B2B_ABOVE_B2C', key, field: 'unitB2b' });
    if (p.installB2b > p.install) out.push({ code: 'B2B_ABOVE_B2C', key, field: 'installB2b' });
  }
  return out;
}

/** B3: changes of more than 50% in one save (they need a second confirmation). */
export function bigChanges(before: PriceTable, after: PriceTable): Array<{ key: PriceKey; field: keyof ItemPrices; from: number; to: number }> {
  const out: Array<{ key: PriceKey; field: keyof ItemPrices; from: number; to: number }> = [];
  for (const key of PRICE_KEYS) {
    for (const field of ['unit', 'install', 'unitB2b', 'installB2b'] as const) {
      const from = before[key][field];
      const to = after[key][field];
      if (from === to) continue;
      if (from === 0 ? to !== 0 : Math.abs(to - from) / from > 0.5) out.push({ key, field, from, to });
    }
  }
  return out;
}

/** B4: the field-by-field differences of one save, in table order. */
export function priceDiff(before: PriceTable, after: PriceTable): Array<{ item: PriceKey; list: PriceList; part: PricePart; oldValue: number; newValue: number }> {
  const out: Array<{ item: PriceKey; list: PriceList; part: PricePart; oldValue: number; newValue: number }> = [];
  for (const item of PRICE_KEYS) {
    for (const [field, list, part] of [['unit', 'b2c', 'unit'], ['install', 'b2c', 'install'], ['unitB2b', 'b2b', 'unit'], ['installB2b', 'b2b', 'install']] as const) {
      if (before[item][field] !== after[item][field]) out.push({ item, list, part, oldValue: before[item][field], newValue: after[item][field] });
    }
  }
  return out;
}

/** The stored `price-list` global → a full table (missing numbers read as 0). */
export function priceTableFrom(doc: Partial<Record<PriceKey, Partial<ItemPrices> | null>> | null | undefined): PriceTable {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return Object.fromEntries(PRICE_KEYS.map((k) => {
    const g = doc?.[k] ?? {};
    return [k, { unit: n(g.unit), install: n(g.install), unitB2b: n(g.unitB2b), installB2b: n(g.installB2b) }];
  })) as PriceTable;
}

// ---- R10 (B): the «الأسعار» page -------------------------------------------------------------------------------------
export const PRICE_FIELDS = ['unit', 'install', 'unitB2b', 'installB2b'] as const satisfies ReadonlyArray<keyof ItemPrices>;
/** The highest price a list field stores (collections/Pricing.ts `max`). */
export const PRICE_MAX = 1_000_000;
/** The stored package price range (catalog-packages.priceEgp is validated 1,000..1,000,000). */
export const PACKAGE_PRICE_MIN = 1_000;

/** Which list and part a table field belongs to. */
export const fieldListPart = (field: keyof ItemPrices): { list: PriceList; part: PricePart } => ({
  list: field === 'unit' || field === 'install' ? 'b2c' : 'b2b',
  part: field === 'unit' || field === 'unitB2b' ? 'unit' : 'install',
});

/**
 * A typed price → a number: Arabic-Indic digits are read as 0-9 and thousands separators are dropped. Anything else
 * (empty, letters, two dots) is NaN, so the save refuses it as "not a whole number".
 */
export function parseMoney(raw: string): number {
  const s = String(raw ?? '')
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[,٬\s]/g, '')
    .replace(/٫/g, '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}

/** The 32 numbers sent by the Prices page → a table. Only numbers are taken; anything else is NaN (refused). */
export function priceTableFromInput(raw: unknown): PriceTable {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const n = (v: unknown) => (typeof v === 'number' ? v : Number.NaN);
  return Object.fromEntries(PRICE_KEYS.map((k) => {
    const g = src[k] && typeof src[k] === 'object' ? (src[k] as Record<string, unknown>) : {};
    return [k, { unit: n(g.unit), install: n(g.install), unitB2b: n(g.unitB2b), installB2b: n(g.installB2b) }];
  })) as PriceTable;
}

/** Controllers have no installation: both installation numbers are always 0, whatever was sent. */
export function withControllerInstallZero(table: PriceTable): PriceTable {
  const out = Object.fromEntries(PRICE_KEYS.map((k) => [k, { ...table[k] }])) as PriceTable;
  for (const k of CONTROLLER_PRICE_KEYS) {
    out[k].install = 0;
    out[k].installB2b = 0;
  }
  return out;
}

/** A price above the stored maximum (checked with `priceIssues` before a save). */
export type PriceLimitIssue = { code: 'TOO_HIGH'; key: PriceKey; field: keyof ItemPrices };
export function priceLimitIssues(table: PriceTable): PriceLimitIssue[] {
  const out: PriceLimitIssue[] = [];
  for (const key of PRICE_KEYS) for (const field of PRICE_FIELDS) if (Number.isFinite(table[key][field]) && table[key][field] > PRICE_MAX) out.push({ code: 'TOO_HIGH', key, field });
  return out;
}

/** The price list was never filled (the columns default to 0 before the seed runs). */
export const priceListEmpty = (table: PriceTable) => PRICE_KEYS.every((k) => PRICE_FIELDS.every((f) => table[k][f] === 0));

/**
 * B2: the stored package price (B2C total) for these items, or null to keep the stored value (fail safe): the price
 * list is still empty, an item cannot be priced, or the total falls outside the stored range (never 0).
 */
export function packagePriceFor(items: readonly PackageLine[] | null | undefined, table: PriceTable): number | null {
  if (!items?.length || priceListEmpty(table)) return null;
  let total: number;
  try {
    total = packageTotal(items, table, 'b2c');
  } catch {
    return null;
  }
  return Number.isInteger(total) && total >= PACKAGE_PRICE_MIN && total <= PRICE_MAX ? total : null;
}
