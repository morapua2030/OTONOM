import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkStatus, migrateDecision, MUST_BE_DONE, parseStatus, SEED_STEPS, verifyR8, type R8Checks } from '../src/lib/migrate-guard.ts';

// R6 guarded build-time migration: off unless switched on in a Vercel Production build; exactly one expected pending.
const R6 = '20261129_161700_r6_customer';
const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

test('flag off or not Production → skip; on without a valid expected name → fail; on → check', () => {
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'production' })).action, 'skip');
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'preview', OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: R6 })).action, 'skip');
  assert.equal(migrateDecision(env({ OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: R6 })).action, 'skip', 'local and CI builds never migrate');
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1' })).action, 'fail');
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: 'drop table x' })).action, 'fail');
  assert.deepEqual(migrateDecision(env({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: R6 })), { action: 'check', expected: R6, seed: null });
});

const table = (rows: Array<[string, boolean]>) =>
  ['┌──┐', '│ Name │ Batch │ Ran │', ...rows.map(([n, r]) => `│ \x1b[36m${n}\x1b[39m │ ${r ? '1' : ''} │ ${r ? 'Yes' : 'No'} │`), '└──┘'].join('\n');

test('status: parses Payload’s table; exactly the expected one pending and R5 done → ok; anything else → fail', () => {
  const rows = parseStatus(table([['20261115_114957_media_blob_storage', true], [MUST_BE_DONE, true], [R6, false]]));
  assert.deepEqual(rows.map((r) => `${r.name}:${r.ran}`), ['20261115_114957_media_blob_storage:true', `${MUST_BE_DONE}:true`, `${R6}:false`]);
  assert.deepEqual(checkStatus(rows, R6), { ok: true });
  assert.equal(checkStatus(rows, '20261201_000000_other').ok, false, 'wrong expected name');
  assert.equal(checkStatus(parseStatus(table([[MUST_BE_DONE, true], [R6, false], ['20261201_000000_extra', false]])), R6).ok, false, 'extra pending');
  assert.equal(checkStatus(parseStatus(table([[MUST_BE_DONE, false], [R6, false]])), R6).ok, false, 'R5 not done');
  assert.equal(checkStatus(parseStatus(table([[MUST_BE_DONE, true], [R6, true]])), R6).ok, false, 'nothing pending');
  assert.equal(checkStatus([], R6).ok, false, 'unreadable status');
});

test('the build runs the guard before next build', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts.build, 'tsx scripts/migrate-on-build.ts && next build');
});

// R8 (owner 2026-11-30): the routine seed runs in the same guarded build step, only with OTONOM_SEED_EXPECT.
const R8 = '20261130_120000_r8_routine_steps';
const on = (o: Record<string, string>) => env({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1', ...o });

test('R8 seed flag: off → today’s behaviour; wrong name or wrong migration → fail; r8-routines with the R8 migration → seed', () => {
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'production', OTONOM_SEED_EXPECT: 'r8-routines' })).action, 'skip', 'seed flag without the build switch does nothing');
  assert.deepEqual(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R8 })), { action: 'check', expected: R8, seed: null }, 'no seed flag: migrate only');
  assert.deepEqual(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R8, OTONOM_SEED_EXPECT: 'r8-routines' })), { action: 'check', expected: R8, seed: 'r8-routines' });
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R8, OTONOM_SEED_EXPECT: 'drop-all' })).action, 'fail', 'unknown seed');
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R6, OTONOM_SEED_EXPECT: 'r8-routines' })).action, 'fail', 'seed of another migration');
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: 'bad name', OTONOM_SEED_EXPECT: 'r8-routines' })).action, 'fail', 'wrong migration name');
  const rows = (extra: boolean) => parseStatus(table([[MUST_BE_DONE, true], [R6, true], [R8, false], ...(extra ? [['20261201_000000_extra', false] as [string, boolean]] : [])]));
  assert.deepEqual(checkStatus(rows(false), R8), { ok: true });
  assert.equal(checkStatus(rows(true), R8).ok, false, 'an extra pending migration stops the build');
});

test('R8 gate: everything present, 9 routines with steps, no row lost, routines and approvals unchanged', () => {
  const base: R8Checks = { migration: false, tables: { a: false }, columns: { c: false }, nineHaveSteps: false, approvals: { privacy: { approved: true } }, counts: { 'cms.sim_routines': 9, 'cms.orders': 7 } };
  const good: R8Checks = { migration: true, tables: { a: true }, columns: { c: true }, nineHaveSteps: true, approvals: { privacy: { approved: true } }, counts: { 'cms.sim_routines': 9, 'cms.orders': 8 }, compare: { noRowsLost: true, lost: [], existingRowCountsUnchanged: false } };
  assert.deepEqual(verifyR8(base, good), { ok: true }, 'a new order during the build is fine');
  assert.equal(verifyR8(base, { ...good, migration: false }).ok, false);
  assert.equal(verifyR8(base, { ...good, columns: { c: false } }).ok, false);
  assert.equal(verifyR8(base, { ...good, nineHaveSteps: false }).ok, false, 'a routine without steps');
  assert.equal(verifyR8(base, { ...good, compare: { noRowsLost: false, lost: ['cms.orders: 7 -> 6'], existingRowCountsUnchanged: false } }).ok, false, 'a lost row');
  assert.equal(verifyR8(base, { ...good, approvals: { privacy: { approved: false } } }).ok, false, 'a changed approval');
  assert.equal(verifyR8(base, { ...good, counts: { 'cms.sim_routines': 10 } }).ok, false);
  assert.equal(verifyR8(base, { ...good, compare: undefined }).ok, false);
});

test('the build runner seeds only behind the decision and never echoes the child scripts', () => {
  const src = readFileSync(new URL('../scripts/migrate-on-build.ts', import.meta.url), 'utf8');
  // R10: the seed steps are table-driven (SEED_STEPS); the runner still checks, migrates and seeds only behind the decision
  assert.match(src, /const step = seed \? seedStep\(seed\) : null;/);
  assert.match(src, /if \(seed && step\) \{\n  pre = checks\(step\.checksScript, 'before'\);/);
  assert.match(src, /if \(seed && step && pre\) \{\n  const s = tsx\(step\.seedScript\);/);
  assert.equal(SEED_STEPS['r8-routines'].seedScript, 'scripts/r8-seed-routines.ts');
  assert.equal(SEED_STEPS['r8-routines'].checksScript, 'scripts/r8-db-checks.ts');
  assert.equal(SEED_STEPS['r8-routines'].verify, verifyR8);
  assert.doesNotMatch(src, /process\.env\.[A-Z_]+\}/, 'no env value in a log line');
  assert.doesNotMatch(src, /say\([^)]*\.last\b/, 'the child output is never printed');
});

test('R8 seed report → one log line of counts (the child’s own words are never echoed)', () => {
  const step = SEED_STEPS['r8-routines'];
  const report = { routines: 9, missing: [], report: { morning: ['steps:3', 'requires:none'], guests: ['kept'], travel: ['triggerAr', 'triggerEn'], pump: ['SKIPPED: has an unpublished draft'] } };
  assert.deepEqual(step.readSeed(JSON.stringify(report)), { ok: true, line: 'routines 9, missing 0, filled 1 (3 steps), trigger texts 2, kept 1, skipped 1' });
  assert.equal(step.readSeed('not json').ok, false);
});
