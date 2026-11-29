/**
 * Runs before `next build` (package.json "build"). Does nothing unless the Vercel Production build has
 * OTONOM_MIGRATE_ON_BUILD=1 and OTONOM_MIGRATE_EXPECT=<one migration name> (owner decision 2026-11-29, R6).
 * Then: migrate:status → exactly that migration pending and the R5 one done → payload migrate → status again.
 * Any surprise or error exits non-zero, so the build fails and nothing is deployed. Prints migration names and
 * counts only, never an env value.
 */
import { spawnSync } from 'node:child_process';
import { checkStatus, migrateDecision, parseStatus } from '../src/lib/migrate-guard.ts';

const say = (m: string) => console.log(`[migrate-on-build] ${m}`);
const d = migrateDecision(process.env);
if (d.action === 'skip') process.exit(0);
if (d.action === 'fail') { say(`FAIL: ${d.why}`); process.exit(1); }
const expected = d.expected;

const payload = (...args: string[]) => {
  const r = spawnSync('npx', ['--no-install', 'payload', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', maxBuffer: 16 * 1024 * 1024 });
  return { code: r.status ?? 1, text: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
};

const before = parseStatus(payload('migrate:status').text);
say(`status before: ${before.length} migrations, pending: ${before.filter((r) => !r.ran).map((r) => r.name).join(', ') || 'none'}`);
const ok = checkStatus(before, expected);
if (!ok.ok) { say(`FAIL: ${ok.why}`); process.exit(1); }

const run = payload('migrate');
for (const line of run.text.split('\n')) {
  // eslint-disable-next-line no-control-regex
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
