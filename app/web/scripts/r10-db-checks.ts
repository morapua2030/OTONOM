// R10 (management 2026-12-07) READ-ONLY database checks, run before and after the R10 migration + seed by the guarded
// build step (OTONOM_SEED_EXPECT=r10-prices), or by hand. Every statement is a SELECT on a read-only session. It writes
// (with --out) one JSON object: the R10 migration row, the new tables and columns, the approval flags (privacy with its
// orders and accounts parts, returns), the row count of every cms/domain table, a fingerprint of every older order
// (a hash of its pre-R10 columns, lines and notes) and, once the price list exists, whether every published package's
// stored total equals its computed customer sum. With --compare <before.json> it adds the compare: no row lost, the key
// tables kept, the approvals and every older order unchanged. Any failed query → exit 1 (after writing the file).
// It prints counts and booleans only: no personal data, no prices, no secrets (the fingerprints stay in the file).
// Usage: tsx scripts/r10-db-checks.ts [--out file.json] [--compare before.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { getPayload } from 'payload';
import config from '../src/payload.config.ts';
import type { R10Checks } from '../src/lib/migrate-guard.ts';
import {
  compareR10, KEY_TABLES, orderFingerprint, packageTotalsFrom, priceListFilled, priceTableFromRow, R10_COLUMN_LIST, R10_GROWS, R10_MIGRATION, R10_NEW_COLUMNS, R10_TABLES,
} from '../src/lib/r10-checks.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
type Row = Record<string, unknown>;

async function main() {
  const payload = await getPayload({ config });
  const pool = (payload.db as unknown as { pool: { connect: () => Promise<{ query: (q: string, v?: unknown[]) => Promise<{ rows: Row[] }>; release: () => void }> } }).pool;
  const c = await pool.connect();
  const errors: string[] = [];
  /** A query that must work: a failure is recorded (its first words only, never a value) and fails the run. */
  const q = async (label: string, text: string, values?: unknown[]): Promise<Row[]> => {
    try { return (await c.query(text, values)).rows; } catch (e) { errors.push(`${label}: ${e instanceof Error ? e.message.split('\n')[0].slice(0, 120) : 'error'}`); return []; }
  };
  try {
    await c.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
    const exists = async (table: string) => !!(await q(`exists ${table}`, `SELECT to_regclass($1) AS t`, [`cms.${table}`]))[0]?.t;
    const columnsOf = async (table: string) => (await q(`columns ${table}`, `SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'cms' AND table_name = $1`, [table])).map((r) => String(r.c));

    const migration = (await q('migration', `SELECT name FROM cms.payload_migrations WHERE name = $1`, [R10_MIGRATION])).length === 1;
    const tables: Record<string, boolean> = {};
    for (const t of R10_TABLES) tables[t] = await exists(t);
    const columns: Record<string, boolean> = {};
    const known = new Map<string, string[]>();
    for (const [t, col] of R10_COLUMN_LIST) {
      if (!known.has(t)) known.set(t, await columnsOf(t));
      columns[`${t}.${col}`] = known.get(t)!.includes(col);
    }

    const approvals = {
      privacy: (await q('privacy', `SELECT approved, orders_approved AS "ordersApproved", accounts_approved AS "accountsApproved" FROM cms.privacy_policy LIMIT 1`))[0] ?? null,
      returns: (await q('returns', `SELECT approved FROM cms.returns_policy LIMIT 1`))[0] ?? null,
    };

    const counts: Record<string, number | null> = {};
    for (const t of await q('tables', `SELECT table_schema || '.' || table_name AS t FROM information_schema.tables WHERE table_schema IN ('cms', 'domain') AND table_type = 'BASE TABLE' ORDER BY 1`)) {
      const [schema, name] = String(t.t).split('.');
      const n = (await q(`count ${schema}.${name}`, `SELECT count(*)::int AS n FROM "${schema}"."${name}"`))[0]?.n;
      counts[String(t.t)] = typeof n === 'number' ? n : null;
    }

    // older orders: a hash of the pre-R10 columns of the order, its lines and its notes (the new columns left out)
    const pick = async (table: string) => (await columnsOf(table)).filter((col) => !(R10_NEW_COLUMNS[table] ?? []).includes(col));
    const sel = (cols: string[]) => cols.map((col) => `"${col}"`).join(', ');
    const orderCols = await pick('orders');
    const itemCols = await pick('orders_items');
    const noteCols = (await exists('orders_notes')) ? await pick('orders_notes') : [];
    const orders = orderCols.length ? await q('orders', `SELECT ${sel(orderCols)} FROM cms.orders ORDER BY id`) : [];
    const items = itemCols.length ? await q('orders_items', `SELECT ${sel(itemCols)} FROM cms.orders_items`) : [];
    const notes = noteCols.length ? await q('orders_notes', `SELECT ${sel(noteCols)} FROM cms.orders_notes`) : [];
    const byParent = (rows: Row[]) => {
      const m = new Map<string, Row[]>();
      for (const r of rows) m.set(String(r._parent_id), [...(m.get(String(r._parent_id)) ?? []), r]);
      return m;
    };
    const itemsOf = byParent(items), notesOf = byParent(notes);
    const fingerprints: Record<string, string> = {};
    for (const o of orders) fingerprints[String(o.id)] = orderFingerprint(o, itemsOf.get(String(o.id)) ?? [], notesOf.get(String(o.id)) ?? []);

    // the price list and the package totals (only once the migration made the price list)
    let priceList = false;
    let packageTotals: Record<string, boolean> | null = null;
    if (tables.price_list) {
      const table = priceTableFromRow((await q('price_list', `SELECT * FROM cms.price_list ORDER BY id LIMIT 1`))[0]);
      priceList = priceListFilled(table);
      const pkgs = await q('packages', `SELECT id, package_id AS "packageId", price_egp AS "priceEgp" FROM cms.catalog_packages WHERE _status = 'published' ORDER BY id`);
      const lines = await q('package items', `SELECT _parent_id AS "parentId", key, quantity, model FROM cms.catalog_packages_items ORDER BY _parent_id, _order`);
      packageTotals = packageTotalsFrom(table, pkgs.map((p) => ({ id: p.id, packageId: p.packageId, priceEgp: p.priceEgp })), lines.map((l) => ({ parentId: l.parentId, key: l.key, quantity: l.quantity, model: l.model })));
    }
    const packageTotalsOk = packageTotals ? Object.keys(packageTotals).length > 0 && Object.values(packageTotals).every(Boolean) : null;

    const out: R10Checks & { at: string; keyCounts: Record<string, number | null>; grew?: string[] } = {
      at: new Date().toISOString(), migration, tables, columns, approvals, counts,
      keyCounts: Object.fromEntries(KEY_TABLES.map((t) => [t, counts[t] ?? null])),
      orders: Object.keys(fingerprints).length, fingerprints, priceList, packageTotals, packageTotalsOk, errors,
    };
    const before = arg('--compare');
    if (before) {
      const prev = JSON.parse(readFileSync(before, 'utf8')) as R10Checks;
      out.compare = compareR10(prev, out);
      out.grew = R10_GROWS.map((t) => `${t}: ${prev.counts?.[t] ?? 'none'} -> ${counts[t] ?? 'none'}`);
    }
    const file = arg('--out');
    if (file) writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
    // stdout: counts and booleans only (no fingerprints, no prices)
    console.log(JSON.stringify({ ...out, fingerprints: undefined }));
  } finally {
    c.release();
  }
  process.exit(errors.length ? 1 : 0);
}

main().catch((error) => {
  console.error(`r10-db-checks failed: ${error instanceof Error ? error.message.slice(0, 300) : 'unknown error'}`);
  process.exit(1);
});
