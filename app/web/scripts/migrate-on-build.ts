/**
 * Runs before `next build` (package.json "build"). Does nothing unless the Vercel Production build has
 * OTONOM_MIGRATE_ON_BUILD=1 and OTONOM_MIGRATE_EXPECT=<one migration name> (owner decision 2026-11-29, R6).
 * Then: migrate:status → exactly that migration pending and the R5 one done → payload migrate → status again.
 * Any surprise or error exits non-zero, so the build fails and nothing is deployed. Prints migration names and
 * counts only, never an env value.
 *
 * R8 (owner 2026-11-30): with OTONOM_SEED_EXPECT=r8-routines as well (and the R8 migration expected), the build runs
 * read-only checks, the migration, scripts/r8-seed-routines.ts and the checks again with a compare. Any error, a lost
 * row, a changed approval flag or a routine without steps fails the build. Only names, counts and results are printed
 * (the child scripts' output is never echoed). Without OTONOM_SEED_EXPECT nothing of this runs.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkStatus, migrateDecision, parseStatus, verifyR8, type R8Checks } from '../src/lib/migrate-guard.ts';

const say = (m: string) => console.log(`[migrate-on-build] ${m}`);
const d = migrateDecision(process.env);
if (d.action === 'skip') process.exit(0);
if (d.action === 'fail') { say(`FAIL: ${d.why}`); process.exit(1); }
const expected = d.expected;
const seed = d.seed;

const payload = (...args: string[]) => {
  const r = spawnSync('npx', ['--no-install', 'payload', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status ?? 1, text: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
};

const tsx = (...args: string[]) => {
  const r = spawnSync('npx', ['--no-install', 'tsx', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status ?? 1, last: (r.stdout ?? '').trim().split('\n').pop() ?? '' };
};
const dir = mkdtempSync(path.join(tmpdir(), 'otonom-r8-'));
const checks = (name: string, compare?: string): R8Checks => {
  const file = path.join(dir, `${name}.json`);
  const r = tsx('scripts/r8-db-checks.ts', '--out', file, ...(compare ? ['--compare', compare] : []));
  if (r.code !== 0) { say(`FAIL: checks ${name} exit ${r.code}`); process.exit(1); }
  return JSON.parse(readFileSync(file, 'utf8')) as R8Checks;
};
let pre: R8Checks | null = null;
if (seed) {
  pre = checks('before');
  say(`checks before: R8 migration applied ${pre.migration}, step tables ${Object.values(pre.tables).filter(Boolean).length}/2, tables counted ${Object.keys(pre.counts).length}`);
}

const before = parseStatus(payload('migrate:status').text);
say(`status before: ${before.length} migrations, pending: ${before.filter((r) => !r.ran).map((r) => r.name).join(', ') || 'none'}`);
const ok = checkStatus(before, expected);
if (!ok.ok) { say(`FAIL: ${ok.why}`); process.exit(1); }

const run = payload('migrate');
for (const line of run.text.split('\n')) {
  const clean = line.replace(/\x1b\[[0-9;]*m/g, '');
  const m = clean.match(/(Migrating|Migrated):\s+(\d{8}_\d{6}_[a-z0-9_]+)/);
  if (m) say(`${m[1]} ${m[2]}`);
}
if (run.code !== 0) { say(`FAIL: payload migrate exit ${run.code}`); process.exit(1); }

const after = parseStatus(payload('migrate:status').text);
const done = after.find((r) => r.name === expected)?.ran === true && after.every((r) => r.ran);
say(`status after: ${after.length} migrations, all done: ${done}`);
if (!done) { say(`FAIL: ${expected} not done after migrate`); process.exit(1); }
say(`MIGRATED ${expected}`);

if (seed && pre) {
  const s = tsx('scripts/r8-seed-routines.ts');
  if (s.code !== 0) { say(`FAIL: seed ${seed} exit ${s.code}`); process.exit(1); }
  let report: { routines?: number; missing?: string[]; report?: Record<string, string[]> } = {};
  try { report = JSON.parse(s.last); } catch { say(`FAIL: seed ${seed} gave no report`); process.exit(1); }
  const rows = Object.values(report.report ?? {});
  const filled = rows.filter((r) => r.some((x) => x.startsWith('steps:'))).length;
  const steps = rows.flat().filter((x) => x.startsWith('steps:')).reduce((a, x) => a + Number(x.slice(6)), 0);
  const triggers = rows.flat().filter((x) => x === 'triggerAr' || x === 'triggerEn').length;
  const skipped = rows.filter((r) => r.some((x) => x.startsWith('SKIPPED'))).length;
  say(`seed ${seed}: routines ${report.routines ?? 0}, missing ${report.missing?.length ?? 0}, filled ${filled} (${steps} steps), trigger texts ${triggers}, kept ${rows.filter((r) => r[0] === 'kept').length}, skipped ${skipped}`);
  const post = checks('after', path.join(dir, 'before.json'));
  const v = verifyR8(pre, post);
  say(`checks after: migration ${post.migration}, nine routines with steps ${post.nineHaveSteps}, no rows lost ${post.compare?.noRowsLost}, other counts unchanged ${post.compare?.existingRowCountsUnchanged}, approvals unchanged ${JSON.stringify(pre.approvals) === JSON.stringify(post.approvals)}`);
  if (!v.ok) { say(`FAIL: ${v.why}`); process.exit(1); }
  say(`SEEDED ${seed}`);
}
