// R8 (owner 2026-11-30) READ-ONLY database checks for the owner DB script. Every statement is a SELECT on a read-only
// session; it prints (and with --out writes) one JSON object with no personal data and no secrets:
// - the R8 migration row, the new tables and columns;
// - the steps and `requires` of every simulator routine, and the two trigger texts;
// - the approval flags the R7.1 note asked to keep (privacy, orders part, accounts part, returns);
// - the row count of every table in the cms and domain schemas, so a second run with --compare <before.json> proves
//   that existing rows did not change (only the expected R8 tables may grow).
// Usage: tsx scripts/r8-db-checks.ts [--out file.json] [--compare before.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { getPayload } from 'payload';
import config from '../src/payload.config.ts';

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
/** Tables the R8 step is expected to grow: the migration log, the new step tables and the routine versions. */
export const R8_GROWS = ['cms.payload_migrations', 'cms.sim_routines_steps', 'cms._sim_routines_v', 'cms._sim_routines_v_version_steps'];
/** Short-lived rows the running site adds and removes on its own (limits, sessions, codes, locks, preferences). */
const VOLATILE = /rate_limit|session|login|otp|code|attempt|lock|preference|nonce|token/i;
const NEW_COLUMNS: Array<[string, string]> = [
  ['sim_routines', 'requires'], ['_sim_routines_v', 'version_requires'],
  ['privacy_policy', 'orders_approved_at'], ['privacy_policy', 'accounts_approved_at'],
  ['_privacy_policy_v', 'version_orders_approved_at'], ['_privacy_policy_v', 'version_accounts_approved_at'],
  ['sim_routines', 'actions_ar'], ['sim_routines', 'actions_en'],
];

async function main() {
  const payload = await getPayload({ config });
  const pool = (payload.db as unknown as { pool: { connect: () => Promise<{ query: (q: string, v?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>; release: () => void }> } }).pool;
  const c = await pool.connect();
  const q = async (text: string, values?: unknown[]) => { try { return (await c.query(text, values)).rows; } catch { return null; } };
  try {
    await c.query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY');
    const exists = async (table: string) => !!(await q(`SELECT to_regclass($1) AS t`, [`cms.${table}`]))?.[0]?.t;
    const col = async (table: string, column: string) => ((await q(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'cms' AND table_name = $1 AND column_name = $2`, [table, column])) ?? []).length === 1;
    const migration = ((await q(`SELECT name FROM cms.payload_migrations WHERE name = '20261130_120000_r8_routine_steps'`)) ?? []).length === 1;
    const tables = { sim_routines_steps: await exists('sim_routines_steps'), _sim_routines_v_version_steps: await exists('_sim_routines_v_version_steps') };
    const columns: Record<string, boolean> = {};
    for (const [t, cl] of NEW_COLUMNS) columns[`${t}.${cl}`] = await col(t, cl);
    const routines = tables.sim_routines_steps && columns['sim_routines.requires']
      ? await q(`SELECT r.routine_id AS id, r.requires, r._status AS status, count(s.id)::int AS steps, (r.actions_ar IS NOT NULL AND r.actions_en IS NOT NULL) AS "actionsKept"
                 FROM cms.sim_routines r LEFT JOIN cms.sim_routines_steps s ON s._parent_id = r.id GROUP BY r.id ORDER BY r."order", r.id`)
      : await q(`SELECT routine_id AS id, _status AS status FROM cms.sim_routines ORDER BY "order", id`);
    const triggers = await q(`SELECT routine_id AS id, trigger_ar AS ar, trigger_en AS en FROM cms.sim_routines WHERE routine_id IN ('guests', 'travel') ORDER BY routine_id`);
    const approvals = {
      privacy: (await q(`SELECT approved, orders_approved AS "ordersApproved", accounts_approved AS "accountsApproved" FROM cms.privacy_policy LIMIT 1`))?.[0] ?? null,
      returns: (await q(`SELECT approved FROM cms.returns_policy LIMIT 1`))?.[0] ?? null,
    };
    const counts: Record<string, number | null> = {};
    for (const t of (await q(`SELECT table_schema || '.' || table_name AS t FROM information_schema.tables WHERE table_schema IN ('cms', 'domain') AND table_type = 'BASE TABLE' ORDER BY 1`)) ?? []) {
      const [schema, name] = String(t.t).split('.');
      const n = (await q(`SELECT count(*)::int AS n FROM "${schema}"."${name}"`))?.[0]?.n;
      counts[String(t.t)] = typeof n === 'number' ? n : null;
    }
    const nineHaveSteps = Array.isArray(routines) && routines.length === 9 && routines.every((r) => Number(r.steps ?? 0) > 0);
    const out: Record<string, unknown> = { at: new Date().toISOString(), migration, tables, columns, routines, nineHaveSteps, triggers, approvals, counts };
    const before = arg('--compare');
    if (before) {
      const prev = JSON.parse(readFileSync(before, 'utf8')).counts as Record<string, number | null>;
      const others = Object.keys(prev).filter((t) => !R8_GROWS.includes(t) && prev[t] !== counts[t]);
      const changed = others.map((t) => `${t}: ${prev[t]} -> ${counts[t]}`);
      // The live site keeps working during the step: a new order, booking or page metric only ADDS rows, and the
      // short-lived tables (rate limits, sessions, login codes) come and go. The R8 step itself never removes a row,
      // so a table that LOST rows (other than those short-lived ones) is the failure signal.
      const lost = others.filter((t) => (counts[t] ?? -1) < (prev[t] ?? 0) && !VOLATILE.test(t)).map((t) => `${t}: ${prev[t]} -> ${counts[t]}`);
      const grew = R8_GROWS.map((t) => `${t}: ${prev[t] ?? 'none'} -> ${counts[t] ?? 'none'}`);
      out.compare = { existingRowCountsUnchanged: changed.length === 0, noRowsLost: lost.length === 0, lost, changed, grew, sim_routines: `${prev['cms.sim_routines']} -> ${counts['cms.sim_routines']}` };
    }
    const file = arg('--out');
    if (file) writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
    console.log(JSON.stringify(out));
  } finally {
    c.release();
  }
  process.exit(0);
}

main().catch((error) => {
  console.error(`r8-db-checks failed: ${error instanceof Error ? error.message.slice(0, 300) : 'unknown error'}`);
  process.exit(1);
});
