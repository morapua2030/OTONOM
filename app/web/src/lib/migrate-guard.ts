/**
 * Guarded build-time migration (owner decision 2026-11-29, R6): the Vercel Production build may apply exactly ONE
 * expected Payload migration, and only when it is switched on on purpose. Pure logic, unit-tested; the runner is
 * scripts/migrate-on-build.ts. Without the switch the build behaves exactly as before (nothing runs).
 */
export const MIGRATION_NAME_RE = /^\d{8}_\d{6}_[a-z0-9_]+$/;
/** The migration that must already be applied before R6 (the R5 store). */
export const MUST_BE_DONE = '20261129_103215_r5_store';

/**
 * R8 (owner 2026-11-30): a data step that may run after its own migration, switched on with OTONOM_SEED_EXPECT.
 * Each seed name is tied to exactly one migration; any other combination fails the build.
 */
export const SEEDS = { 'r8-routines': '20261130_120000_r8_routine_steps' } as const;
export type SeedName = keyof typeof SEEDS;

export type Decision = { action: 'skip'; why: string } | { action: 'check'; expected: string; seed: SeedName | null } | { action: 'fail'; why: string };

export function migrateDecision(env: NodeJS.ProcessEnv): Decision {
  if (env.OTONOM_MIGRATE_ON_BUILD !== '1') return { action: 'skip', why: 'OTONOM_MIGRATE_ON_BUILD is not 1' };
  if (env.VERCEL_ENV !== 'production') return { action: 'skip', why: 'not a Vercel Production build' };
  const expected = env.OTONOM_MIGRATE_EXPECT?.trim() ?? '';
  if (!MIGRATION_NAME_RE.test(expected)) return { action: 'fail', why: 'OTONOM_MIGRATE_EXPECT is missing or not a migration name' };
  const seed = env.OTONOM_SEED_EXPECT?.trim() ?? '';
  if (!seed) return { action: 'check', expected, seed: null };
  if (!(seed in SEEDS)) return { action: 'fail', why: 'OTONOM_SEED_EXPECT is not a known seed' };
  if (SEEDS[seed as SeedName] !== expected) return { action: 'fail', why: 'OTONOM_SEED_EXPECT does not belong to OTONOM_MIGRATE_EXPECT' };
  return { action: 'check', expected, seed: seed as SeedName };
}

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
export function verifyR8(before: R8Checks, after: R8Checks): { ok: true } | { ok: false; why: string } {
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
export function checkStatus(rows: StatusRow[], expected: string): { ok: true } | { ok: false; why: string } {
  if (!rows.length) return { ok: false, why: 'could not read the migration status' };
  const pending = rows.filter((r) => !r.ran).map((r) => r.name);
  if (!rows.some((r) => r.name === MUST_BE_DONE && r.ran)) return { ok: false, why: `${MUST_BE_DONE} is not done` };
  if (pending.length === 0) return { ok: false, why: 'nothing is pending' };
  if (pending.length !== 1 || pending[0] !== expected) return { ok: false, why: `pending is not exactly ${expected}: ${pending.join(', ')}` };
  return { ok: true };
}
