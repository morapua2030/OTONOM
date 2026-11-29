import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkStatus, migrateDecision, MUST_BE_DONE, parseStatus } from '../src/lib/migrate-guard.ts';

// R6 guarded build-time migration: off unless switched on in a Vercel Production build; exactly one expected pending.
const R6 = '20261129_161700_r6_customer';
const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

test('flag off or not Production → skip; on without a valid expected name → fail; on → check', () => {
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'production' })).action, 'skip');
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'preview', OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: R6 })).action, 'skip');
  assert.equal(migrateDecision(env({ OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: R6 })).action, 'skip', 'local and CI builds never migrate');
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1' })).action, 'fail');
  assert.equal(migrateDecision(env({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: 'drop table x' })).action, 'fail');
  assert.deepEqual(migrateDecision(env({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: R6 })), { action: 'check', expected: R6 });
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
