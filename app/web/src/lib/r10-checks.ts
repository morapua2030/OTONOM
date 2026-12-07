/**
 * R10 (F, management 2026-12-07): the pure parts of scripts/r10-db-checks.ts, unit-tested (test/r10-guard.test.ts).
 * Table and column names, the per-order fingerprint, the package-total check from raw rows and the before/after
 * compare. No database access here and nothing personal in what it returns (counts, booleans, hashes).
 */
import { createHash } from 'node:crypto';
import type { R10Checks } from './migrate-guard.ts';
import { PRICE_KEYS, packageTotal, type PackageLine, type PriceTable } from './pricing.ts';

export const R10_MIGRATION = '20261207_120000_r10_b2b_prices';
export const R10_TABLES = ['contractors', 'price_changes', 'price_list'] as const;

/** Columns the R10 migration adds to tables that existed before (excluded from the older-order fingerprint). */
export const R10_NEW_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  orders: ['customer_type', 'price_tier', 'source', 'contractor_id', 'created_by', 'discount_egp', 'extra_discount_egp', 'discount_status', 'quote_valid_days', 'discount_reason', 'discount_decided_by', 'discount_decided_at'],
  orders_items: ['kind', 'package_id'],
  _orders_v: ['version_customer_type', 'version_price_tier', 'version_source', 'version_contractor_id', 'version_created_by', 'version_discount_egp', 'version_extra_discount_egp', 'version_discount_status', 'version_quote_valid_days', 'version_discount_reason', 'version_discount_decided_by', 'version_discount_decided_at'],
  _orders_v_version_items: ['kind', 'package_id'],
};
export const R10_COLUMN_LIST: Array<[string, string]> = Object.entries(R10_NEW_COLUMNS).flatMap(([t, cols]) => cols.map((c) => [t, c] as [string, string]));

/** Tables whose rows must all still be there after the step (bookings, orders, customers, catalog and its versions). */
export const KEY_TABLES = [
  'cms.leads', 'cms.orders', 'cms.orders_items', 'cms.customers',
  'cms.catalog_controllers', 'cms.catalog_packages', 'cms.catalog_packages_items', 'cms._catalog_controllers_v', 'cms._catalog_packages_v',
] as const;

/** Tables the R10 step itself may grow: the migration log, the new tables and the catalog versions it publishes. */
export const R10_GROWS = ['cms.payload_migrations', 'cms.price_list', 'cms.price_changes', 'cms.contractors', 'cms._catalog_controllers_v', 'cms._catalog_packages_v', 'cms.catalog_packages_items', 'cms._catalog_packages_v_version_items'];

/** Short-lived rows the running site adds and removes on its own (limits, sessions, codes, locks, preferences). */
const VOLATILE = /rate_limit|session|login|otp|code|attempt|lock|preference|nonce|token/i;
/**
 * Children of a versions table (`_x_v_version_items`, `_x_v_locales`, `_x_v_rels`): Payload prunes the oldest versions
 * past maxPerDoc, so these may shrink on any save. The versions tables themselves (one row per version) never shrink:
 * a prune removes one row for the one it adds.
 */
const VERSION_CHILD = /^cms\._[a-z0-9_]+_v_(version_|locales$|rels$)/;

/** A stable JSON of one row: columns in name order, given columns left out. */
export function rowJson(row: Record<string, unknown>, leaveOut: readonly string[] = []): string {
  const keys = Object.keys(row).filter((k) => !leaveOut.includes(k)).sort();
  return JSON.stringify(keys.map((k) => [k, row[k] instanceof Date ? (row[k] as Date).toISOString() : row[k]]));
}

/**
 * One order's fingerprint: a hash of its row, its lines and its notes, without the columns R10 added. Equal before and
 * after = nothing of the order changed apart from the new defaults.
 */
export function orderFingerprint(order: Record<string, unknown>, items: Array<Record<string, unknown>>, notes: Array<Record<string, unknown>>): string {
  const byOrder = (a: Record<string, unknown>, b: Record<string, unknown>) => Number(a._order ?? 0) - Number(b._order ?? 0) || String(a.id).localeCompare(String(b.id));
  const parts = [
    rowJson(order, R10_NEW_COLUMNS.orders),
    ...[...items].sort(byOrder).map((r) => rowJson(r, R10_NEW_COLUMNS.orders_items)),
    '|notes|',
    ...[...notes].sort(byOrder).map((r) => rowJson(r)),
  ];
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 32);
}

/** The `price_list` row (snake_case columns, numerics as strings) → the price table. */
export function priceTableFromRow(row: Record<string, unknown> | null | undefined): PriceTable {
  const n = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v));
  return Object.fromEntries(PRICE_KEYS.map((k) => [k, {
    unit: n(row?.[`${k}_unit`]), install: n(row?.[`${k}_install`]), unitB2b: n(row?.[`${k}_unit_b2b`]), installB2b: n(row?.[`${k}_install_b2b`]),
  }])) as PriceTable;
}

/** The price list holds prices (at least one number above 0). */
export const priceListFilled = (table: PriceTable) => PRICE_KEYS.some((k) => Object.values(table[k]).some((v) => Number.isFinite(v) && v > 0));

/**
 * Every published package: its stored price equals the B2C sum of its stored items over the price list. A package
 * whose items cannot be priced, or with no items, does not pass.
 */
export function packageTotalsFrom(
  table: PriceTable,
  packages: Array<{ id: unknown; packageId: unknown; priceEgp: unknown }>,
  items: Array<{ parentId: unknown; key: unknown; quantity: unknown; model: unknown }>,
): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const p of packages) {
    const lines = items
      .filter((i) => String(i.parentId) === String(p.id))
      .map((i) => ({ key: i.key, quantity: Number(i.quantity), model: i.model ?? null }) as PackageLine);
    let ok = false;
    try {
      ok = lines.length > 0 && packageTotal(lines, table, 'b2c') === Number(p.priceEgp);
    } catch {
      ok = false;
    }
    out[String(p.packageId)] = ok;
  }
  return out;
}

/** The before/after compare: rows lost (key tables and every other table), approvals, and the older orders. */
export function compareR10(prev: Pick<R10Checks, 'counts' | 'approvals' | 'fingerprints'>, now: Pick<R10Checks, 'counts' | 'approvals' | 'fingerprints'>): NonNullable<R10Checks['compare']> {
  const keyLost = KEY_TABLES.filter((t) => typeof prev.counts[t] !== 'number' || typeof now.counts[t] !== 'number' || (now.counts[t] as number) < (prev.counts[t] as number))
    .map((t) => `${t}: ${prev.counts[t] ?? 'none'} -> ${now.counts[t] ?? 'none'}`);
  // The live site keeps working during the step: a new order, booking or metric only ADDS rows, short-lived tables come
  // and go, and version history is pruned by Payload. The R10 step itself never removes a row.
  const lost = Object.keys(prev.counts)
    .filter((t) => !VOLATILE.test(t) && !VERSION_CHILD.test(t) && (now.counts[t] ?? -1) < (prev.counts[t] ?? 0))
    .map((t) => `${t}: ${prev.counts[t]} -> ${now.counts[t] ?? 'none'}`);
  const ids = Object.keys(prev.fingerprints ?? {});
  const missingOrders = ids.filter((id) => !(id in (now.fingerprints ?? {}))).length;
  const changedOrders = ids.filter((id) => id in (now.fingerprints ?? {}) && now.fingerprints[id] !== prev.fingerprints[id]).length;
  return {
    noRowsLost: lost.length === 0,
    lost,
    keyTablesKept: keyLost.length === 0,
    keyLost,
    ordersUnchanged: missingOrders === 0 && changedOrders === 0,
    changedOrders,
    missingOrders,
    approvalsUnchanged: JSON.stringify(prev.approvals) === JSON.stringify(now.approvals),
  };
}
