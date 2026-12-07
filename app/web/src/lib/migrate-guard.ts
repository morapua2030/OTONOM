/**
 * Guarded build-time migration (owner decision 2026-11-29, R6): the Vercel Production build may apply exactly ONE
 * expected Payload migration, and only when it is switched on on purpose. Pure logic, unit-tested; the runner is
 * scripts/migrate-on-build.ts. Without the switch the build behaves exactly as before (nothing runs).
 */
export const MIGRATION_NAME_RE = /^\d{8}_\d{6}_[a-z0-9_]+$/;
/** The migration that must already be applied before R6 (the R5 store). */
export const MUST_BE_DONE = '20261129_103215_r5_store';

export type Verdict = { ok: true } | { ok: false; why: string };

/** The read-only check report of scripts/r8-db-checks.ts (only the fields the gate reads). */
export type R8Checks = {
  migration: boolean;
  tables: Record<string, boolean>;
  columns: Record<string, boolean>;
  nineHaveSteps: boolean;
  approvals: unknown;
  counts: Record<string, number | null>;
  compare?: { noRowsLost: boolean; lost: string[]; existingRowCountsUnchanged: boolean };
};

/** R8 gate after migrate + seed: everything exists, 9 routines have steps, no row lost, approvals and routines unchanged. */
export function verifyR8(before: R8Checks, after: R8Checks): Verdict {
  if (!after.migration) return { ok: false, why: 'the R8 migration row is missing' };
  const missing = [...Object.entries(after.tables), ...Object.entries(after.columns)].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) return { ok: false, why: `missing: ${missing.join(', ')}` };
  if (!after.nineHaveSteps) return { ok: false, why: 'a routine has no steps' };
  if (!after.compare) return { ok: false, why: 'no compare with the before report' };
  if (!after.compare.noRowsLost) return { ok: false, why: `rows lost in ${after.compare.lost.length} table(s)` };
  if (before.counts['cms.sim_routines'] !== after.counts['cms.sim_routines']) return { ok: false, why: 'the number of routines changed' };
  if (JSON.stringify(before.approvals) !== JSON.stringify(after.approvals)) return { ok: false, why: 'an approval flag changed' };
  return { ok: true };
}

/** The read-only check report of scripts/r10-db-checks.ts (counts, booleans and per-order hashes only). */
export type R10Checks = {
  migration: boolean;
  tables: Record<string, boolean>;
  columns: Record<string, boolean>;
  approvals: unknown;
  counts: Record<string, number | null>;
  /** Pre-existing orders that got a fingerprint (a hash of their pre-R10 columns, lines and notes). */
  orders: number;
  /** order id → fingerprint (in the --out file only; never printed). */
  fingerprints: Record<string, string>;
  /** The price list has a row with prices in it. */
  priceList: boolean;
  /** Per published package: stored priceEgp = its computed B2C sum from the price list (null before the migration). */
  packageTotals: Record<string, boolean> | null;
  packageTotalsOk: boolean | null;
  /** Any query that failed (a short message, no data). */
  errors: string[];
  compare?: {
    noRowsLost: boolean;
    lost: string[];
    keyTablesKept: boolean;
    keyLost: string[];
    ordersUnchanged: boolean;
    changedOrders: number;
    missingOrders: number;
    approvalsUnchanged: boolean;
  };
};

/**
 * R10 gate after migrate + seed: no check error, everything exists, no row lost (bookings, orders, customers,
 * controllers, packages and their versions), approvals unchanged, every older order unchanged apart from the new
 * defaults, the price list filled and every package total equal to its computed sum.
 */
export function verifyR10(before: R10Checks, after: R10Checks): Verdict {
  const errors = (before.errors?.length ?? 0) + (after.errors?.length ?? 0);
  if (errors) return { ok: false, why: `${errors} check quer${errors === 1 ? 'y' : 'ies'} failed` };
  if (!after.migration) return { ok: false, why: 'the R10 migration row is missing' };
  const missing = [...Object.entries(after.tables), ...Object.entries(after.columns)].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) return { ok: false, why: `missing: ${missing.join(', ')}` };
  if (!after.compare) return { ok: false, why: 'no compare with the before report' };
  if (!after.compare.keyTablesKept) return { ok: false, why: `rows lost in: ${after.compare.keyLost.join(', ')}` };
  if (!after.compare.noRowsLost) return { ok: false, why: `rows lost in ${after.compare.lost.length} table(s)` };
  if (!after.compare.approvalsUnchanged || JSON.stringify(before.approvals) !== JSON.stringify(after.approvals)) return { ok: false, why: 'an approval flag changed' };
  if (!after.compare.ordersUnchanged) return { ok: false, why: `older orders changed: ${after.compare.changedOrders} changed, ${after.compare.missingOrders} missing` };
  if (!after.priceList) return { ok: false, why: 'the price list is empty' };
  if (after.packageTotalsOk !== true || !after.packageTotals || !Object.keys(after.packageTotals).length) {
    const off = Object.entries(after.packageTotals ?? {}).filter(([, v]) => !v).map(([k]) => k);
    return { ok: false, why: `package total is not the computed sum: ${off.join(', ') || 'no package'}` };
  }
  return { ok: true };
}

// ---- The data steps, table-driven: seed name → its migration, scripts, gate and log lines --------------------------
/** A log word from a child report, or 'other' (a child's free text is never echoed into the build log). */
const word = (v: unknown, allowed: readonly string[]) => (typeof v === 'string' && allowed.includes(v) ? v : 'other');
const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);
const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

type SeedRead = { ok: true; line: string } | { ok: false; why: string };
export type SeedStep<C> = {
  migration: string;
  seedScript: string;
  checksScript: string;
  verify: (before: C, after: C) => Verdict;
  /** One log line for a check report: names, counts and booleans only. */
  describeChecks: (phase: 'before' | 'after', checks: C, before?: C) => string;
  /** The seed's last stdout line (its JSON report) → one log line of names and counts, or why it is not a report. */
  readSeed: (last: string) => SeedRead;
};

const parseJson = (last: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(last) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const R8_STEP: SeedStep<R8Checks> = {
  migration: '20261130_120000_r8_routine_steps',
  seedScript: 'scripts/r8-seed-routines.ts',
  checksScript: 'scripts/r8-db-checks.ts',
  verify: verifyR8,
  describeChecks: (phase, c, before) =>
    phase === 'before'
      ? `checks before: R8 migration applied ${c.migration}, step tables ${Object.values(c.tables).filter(Boolean).length}/2, tables counted ${Object.keys(c.counts).length}`
      : `checks after: migration ${c.migration}, nine routines with steps ${c.nineHaveSteps}, no rows lost ${c.compare?.noRowsLost}, other counts unchanged ${c.compare?.existingRowCountsUnchanged}, approvals unchanged ${JSON.stringify(before?.approvals) === JSON.stringify(c.approvals)}`,
  readSeed: (last) => {
    const report = parseJson(last);
    if (!report) return { ok: false, why: 'gave no report' };
    const rows = Object.values(asRecord(report.report)).map((r) => (Array.isArray(r) ? r.filter((x): x is string => typeof x === 'string') : []));
    const filled = rows.filter((r) => r.some((x) => x.startsWith('steps:'))).length;
    const steps = rows.flat().filter((x) => x.startsWith('steps:')).reduce((a, x) => a + (Number(x.slice(6)) || 0), 0);
    const triggers = rows.flat().filter((x) => x === 'triggerAr' || x === 'triggerEn').length;
    const skipped = rows.filter((r) => r.some((x) => x.startsWith('SKIPPED'))).length;
    const routines = typeof report.routines === 'number' ? report.routines : 0;
    return { ok: true, line: `routines ${routines}, missing ${count(report.missing)}, filled ${filled} (${steps} steps), trigger texts ${triggers}, kept ${rows.filter((r) => r[0] === 'kept').length}, skipped ${skipped}` };
  },
};

const R10_ACTIONS = ['updated', 'kept', 'skipped', 'missing', 'filled'] as const;
const R10_STEP: SeedStep<R10Checks> = {
  migration: '20261207_120000_r10_b2b_prices',
  seedScript: 'scripts/r10-seed-prices.ts',
  checksScript: 'scripts/r10-db-checks.ts',
  verify: verifyR10,
  describeChecks: (phase, c) => {
    const tables = `${Object.values(c.tables ?? {}).filter(Boolean).length}/${Object.keys(c.tables ?? {}).length}`;
    const columns = `${Object.values(c.columns ?? {}).filter(Boolean).length}/${Object.keys(c.columns ?? {}).length}`;
    if (phase === 'before') return `checks before: R10 migration applied ${c.migration}, new tables ${tables}, older orders fingerprinted ${c.orders}, tables counted ${Object.keys(c.counts ?? {}).length}, errors ${c.errors?.length ?? 0}`;
    const p = c.compare;
    return `checks after: migration ${c.migration}, new tables ${tables}, new columns ${columns}, key tables kept ${p?.keyTablesKept}, no rows lost ${p?.noRowsLost}, approvals unchanged ${p?.approvalsUnchanged}, older orders unchanged ${p?.ordersUnchanged} (changed ${p?.changedOrders ?? 0}, missing ${p?.missingOrders ?? 0}), price list filled ${c.priceList}, package totals = computed sum ${c.packageTotalsOk}, errors ${c.errors?.length ?? 0}`;
  },
  readSeed: (last) => {
    const r = parseJson(last);
    if (!r || r.seed !== 'r10-prices') return { ok: false, why: 'gave no r10-prices report' };
    const list = (v: unknown) => Object.entries(asRecord(v)).map(([k, x]) => `${/^[a-z0-9]{1,12}$/.test(k) ? k : 'other'} ${word(x, R10_ACTIONS)}`).join(', ') || 'none';
    const skipped = (Array.isArray(r.seedSkipped) ? r.seedSkipped : []).map((s) => asRecord(s).item).map((x) => (typeof x === 'string' && /^(controller|package):[a-z0-9]{1,12}$/.test(x) ? x : 'other'));
    return { ok: true, line: `price list ${word(r.priceList, ['filled', 'partial', 'kept'])} (filled ${count(r.filled)}, mirrored ${count(r.mirrored)}), controllers: ${list(r.controllers)}; packages: ${list(r.packages)}; skipped: ${skipped.join(', ') || 'none'}` };
  },
};

/**
 * R8 (owner 2026-11-30) and R10 (management 2026-12-07): a data step that may run after its own migration, switched on
 * with OTONOM_SEED_EXPECT. Each seed name is tied to exactly one migration; any other combination fails the build.
 */
export const SEED_STEPS = { 'r8-routines': R8_STEP, 'r10-prices': R10_STEP } as const;
export type SeedName = keyof typeof SEED_STEPS;
export const SEEDS = Object.fromEntries(Object.entries(SEED_STEPS).map(([name, step]) => [name, step.migration])) as Record<SeedName, string>;
/** The step of one seed, with its reports read as plain JSON (the runner parses the child scripts' files). */
export const seedStep = (name: SeedName): SeedStep<unknown> => SEED_STEPS[name] as unknown as SeedStep<unknown>;

export type Decision = { action: 'skip'; why: string } | { action: 'check'; expected: string; seed: SeedName | null } | { action: 'fail'; why: string };

export function migrateDecision(env: NodeJS.ProcessEnv): Decision {
  if (env.OTONOM_MIGRATE_ON_BUILD !== '1') return { action: 'skip', why: 'OTONOM_MIGRATE_ON_BUILD is not 1' };
  if (env.VERCEL_ENV !== 'production') return { action: 'skip', why: 'not a Vercel Production build' };
  const expected = env.OTONOM_MIGRATE_EXPECT?.trim() ?? '';
  if (!MIGRATION_NAME_RE.test(expected)) return { action: 'fail', why: 'OTONOM_MIGRATE_EXPECT is missing or not a migration name' };
  const seed = env.OTONOM_SEED_EXPECT?.trim() ?? '';
  if (!seed) return { action: 'check', expected, seed: null };
  if (!Object.hasOwn(SEEDS, seed)) return { action: 'fail', why: 'OTONOM_SEED_EXPECT is not a known seed' };
  if (SEEDS[seed as SeedName] !== expected) return { action: 'fail', why: 'OTONOM_SEED_EXPECT does not belong to OTONOM_MIGRATE_EXPECT' };
  return { action: 'check', expected, seed: seed as SeedName };
}

export type StatusRow = { name: string; ran: boolean };

/** Payload's `migrate:status` table → rows (only lines with a migration name and Yes/No). */
export function parseStatus(text: string): StatusRow[] {
  const rows: StatusRow[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '');
    const name = line.match(/\b(\d{8}_\d{6}_[a-z0-9_]+)\b/)?.[1];
    const ran = line.match(/\b(Yes|No)\b/)?.[1];
    if (name && ran) rows.push({ name, ran: ran === 'Yes' });
  }
  return rows;
}

/** Apply only when the expected migration is the ONLY pending one and the R5 migration is done. */
export function checkStatus(rows: StatusRow[], expected: string): Verdict {
  if (!rows.length) return { ok: false, why: 'could not read the migration status' };
  const pending = rows.filter((r) => !r.ran).map((r) => r.name);
  if (!rows.some((r) => r.name === MUST_BE_DONE && r.ran)) return { ok: false, why: `${MUST_BE_DONE} is not done` };
  if (pending.length === 0) return { ok: false, why: 'nothing is pending' };
  if (pending.length !== 1 || pending[0] !== expected) return { ok: false, why: `pending is not exactly ${expected}: ${pending.join(', ')}` };
  return { ok: true };
}
