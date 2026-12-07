/**
 * Runs before `next build` (package.json "build"). Does nothing unless the Vercel Production build has
 * OTONOM_MIGRATE_ON_BUILD=1 and OTONOM_MIGRATE_EXPECT=<one migration name> (owner decision 2026-11-29, R6).
 * Then: migrate:status → exactly that migration pending and the R5 one done → payload migrate → status again.
 * Any surprise or error exits non-zero, so the build fails and nothing is deployed. Prints migration names and
 * counts only, never an env value.
 *
 * With OTONOM_SEED_EXPECT=<seed> as well (the seed's own migration expected), the build runs that seed's read-only
 * checks, the migration, the seed script and the checks again with a compare, then the seed's gate. The seeds are
 * table-driven (src/lib/migrate-guard.ts SEED_STEPS: seed name → migration, seed script, checks script, gate):
 * - r8-routines (owner 2026-11-30): scripts/r8-seed-routines.ts + scripts/r8-db-checks.ts;
 * - r10-prices (management 2026-12-07): scripts/r10-seed-prices.ts + scripts/r10-db-checks.ts.
 * Any error, a lost row, a changed approval flag or a failed gate fails the build. Only names, counts and results are
 * printed (the child scripts' output is never echoed). Without OTONOM_SEED_EXPECT nothing of this runs.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkStatus, migrateDecision, parseStatus, seedStep } from '../src/lib/migrate-guard.ts';

const say = (m: string) => console.log(`[migrate-on-build] ${m}`);
const d = migrateDecision(process.env);
if (d.action === 'skip') process.exit(0);
if (d.action === 'fail') { say(`FAIL: ${d.why}`); process.exit(1); }
const expected = d.expected;
const seed = d.seed;
const step = seed ? seedStep(seed) : null;

const payload = (...args: string[]) => {
  const r = spawnSync('npx', ['--no-install', 'payload', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status ?? 1, text: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
};

const tsx = (...args: string[]) => {
  const r = spawnSync('npx', ['--no-install', 'tsx', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status ?? 1, last: (r.stdout ?? '').trim().split('\n').pop() ?? '' };
};
const dir = mkdtempSync(path.join(tmpdir(), 'otonom-seed-'));
const checks = (script: string, name: string, compare?: string): unknown => {
  const file = path.join(dir, `${name}.json`);
  const r = tsx(script, '--out', file, ...(compare ? ['--compare', compare] : []));
  if (r.code !== 0) { say(`FAIL: checks ${name} exit ${r.code}`); process.exit(1); }
  try { return JSON.parse(readFileSync(file, 'utf8')) as unknown; } catch { say(`FAIL: checks ${name} wrote no report`); process.exit(1); }
};
let pre: unknown = null;
if (seed && step) {
  pre = checks(step.checksScript, 'before');
  try { say(step.describeChecks('before', pre)); } catch { say(`FAIL: checks before could not be read`); process.exit(1); }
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

if (seed && step && pre) {
  const s = tsx(step.seedScript);
  if (s.code !== 0) { say(`FAIL: seed ${seed} exit ${s.code}`); process.exit(1); }
  const report = step.readSeed(s.last);
  if (!report.ok) { say(`FAIL: seed ${seed} ${report.why}`); process.exit(1); }
  say(`seed ${seed}: ${report.line}`);
  const post = checks(step.checksScript, 'after', path.join(dir, 'before.json'));
  let v: ReturnType<typeof step.verify>;
  try {
    say(step.describeChecks('after', post, pre));
    v = step.verify(pre, post);
  } catch {
    v = { ok: false, why: 'the check reports could not be read' };
  }
  if (!v.ok) { say(`FAIL: ${v.why}`); process.exit(1); }
  say(`SEEDED ${seed}`);
}
