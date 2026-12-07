// R10 (management 2026-12-07, Tests item 6): the guarded build step with the r10-prices seed. The decision, the status
// check, the table-driven seed steps, the R10 gate (verifyR10) and the pure parts of scripts/r10-db-checks.ts.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { checkStatus, migrateDecision, MUST_BE_DONE, parseStatus, SEED_STEPS, SEEDS, verifyR10, type R10Checks } from '../src/lib/migrate-guard.ts';
import { compareR10, KEY_TABLES, orderFingerprint, packageTotalsFrom, priceTableFromRow, R10_MIGRATION, R10_NEW_COLUMNS } from '../src/lib/r10-checks.ts';
import { SHEET_PRICES } from '../src/lib/pricing-sheet.ts';
import { PRICE_KEYS } from '../src/lib/pricing.ts';
import { testEnv } from './test-env.ts';

const R8 = '20261130_120000_r8_routine_steps';
const R10 = '20261207_120000_r10_b2b_prices';
const on = (o: Record<string, string> = {}) => testEnv({ VERCEL_ENV: 'production', OTONOM_MIGRATE_ON_BUILD: '1', ...o });
const table = (rows: Array<[string, boolean]>) =>
  ['┌──┐', '│ Name │ Batch │ Ran │', ...rows.map(([n, r]) => `│ \x1b[36m${n}\x1b[39m │ ${r ? '1' : ''} │ ${r ? 'Yes' : 'No'} │`), '└──┘'].join('\n');

test('decision: flag off → skip; wrong migration name → fail; no seed flag → migrate only; seed flag on → check with the seed', () => {
  assert.equal(R10_MIGRATION, R10);
  assert.equal(migrateDecision(testEnv({ VERCEL_ENV: 'production', OTONOM_MIGRATE_EXPECT: R10, OTONOM_SEED_EXPECT: 'r10-prices' })).action, 'skip', 'flag off');
  assert.equal(migrateDecision(testEnv({ OTONOM_MIGRATE_ON_BUILD: '1', OTONOM_MIGRATE_EXPECT: R10, OTONOM_SEED_EXPECT: 'r10-prices' })).action, 'skip', 'not a Production build');
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: 'r10_b2b_prices', OTONOM_SEED_EXPECT: 'r10-prices' })).action, 'fail', 'not a migration name');
  assert.equal(migrateDecision(on({ OTONOM_SEED_EXPECT: 'r10-prices' })).action, 'fail', 'no migration name');
  assert.deepEqual(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R10 })), { action: 'check', expected: R10, seed: null }, 'no seed flag: migrate only');
  assert.deepEqual(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R10, OTONOM_SEED_EXPECT: ' r10-prices ' })), { action: 'check', expected: R10, seed: 'r10-prices' });
});

test('decision: a seed that does not belong to the migration, or an unknown seed, fails the build', () => {
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R8, OTONOM_SEED_EXPECT: 'r10-prices' })).action, 'fail', 'r10 seed with the R8 migration');
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R10, OTONOM_SEED_EXPECT: 'r8-routines' })).action, 'fail', 'R8 seed with the R10 migration');
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R10, OTONOM_SEED_EXPECT: 'toString' })).action, 'fail', 'not an own seed name');
  assert.equal(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R10, OTONOM_SEED_EXPECT: 'r10' })).action, 'fail');
  // the R8 path keeps working
  assert.deepEqual(migrateDecision(on({ OTONOM_MIGRATE_EXPECT: R8, OTONOM_SEED_EXPECT: 'r8-routines' })), { action: 'check', expected: R8, seed: 'r8-routines' });
  assert.deepEqual(SEEDS, { 'r8-routines': R8, 'r10-prices': R10 });
});

test('status: only the R10 migration pending → ok; another expected name, an extra pending one or nothing pending → fail', () => {
  const rows = (extra: boolean, r10Ran = false) => parseStatus(table([[MUST_BE_DONE, true], [R8, true], [R10, r10Ran], ...(extra ? [['20261208_000000_extra', false] as [string, boolean]] : [])]));
  assert.deepEqual(checkStatus(rows(false), R10), { ok: true });
  assert.equal(checkStatus(rows(false), '20261207_120000_r10_other').ok, false, 'wrong migration name');
  assert.equal(checkStatus(rows(true), R10).ok, false, 'an extra pending migration');
  assert.equal(checkStatus(rows(false, true), R10).ok, false, 'nothing pending');
  assert.equal(checkStatus(parseStatus(table([[MUST_BE_DONE, true], [R8, false], [R10, false]])), R10).ok, false, 'R8 still pending too');
});

test('the seed steps are table-driven: each seed → its migration, its scripts (present) and its gate', () => {
  for (const [name, step] of Object.entries(SEED_STEPS)) {
    assert.equal(SEEDS[name as keyof typeof SEEDS], step.migration);
    for (const script of [step.seedScript, step.checksScript]) assert.ok(existsSync(new URL(`../${script}`, import.meta.url)), `${name}: ${script}`);
  }
  assert.equal(SEED_STEPS['r10-prices'].seedScript, 'scripts/r10-seed-prices.ts');
  assert.equal(SEED_STEPS['r10-prices'].checksScript, 'scripts/r10-db-checks.ts');
  assert.equal(SEED_STEPS['r10-prices'].verify, verifyR10);
});

// ---- the R10 gate ------------------------------------------------------------------------------------------------
const counts = (o: Record<string, number> = {}) => ({ ...Object.fromEntries(KEY_TABLES.map((t) => [t, 5])), 'cms.audit_log': 3, ...o });
const approvals = { privacy: { approved: true, ordersApproved: true, accountsApproved: true }, returns: { approved: true } };
const before: R10Checks = {
  migration: false, tables: { contractors: false, price_changes: false, price_list: false }, columns: { 'orders.price_tier': false }, approvals, counts: counts(),
  orders: 2, fingerprints: { 1: 'a', 2: 'b' }, priceList: false, packageTotals: null, packageTotalsOk: null, errors: [],
};
const afterBase = { ...before, migration: true, tables: { contractors: true, price_changes: true, price_list: true }, columns: { 'orders.price_tier': true }, counts: counts({ 'cms.orders': 6, 'cms._catalog_packages_v': 8 }), fingerprints: { 1: 'a', 2: 'b', 3: 'c' }, orders: 3, priceList: true, packageTotals: { essential: true, plus: true, premium: true }, packageTotalsOk: true };
const good: R10Checks = { ...afterBase, compare: compareR10(before, afterBase) };

test('R10 gate: a good after report passes (a new order and new versions during the step are fine)', () => {
  assert.deepEqual(good.compare, { noRowsLost: true, lost: [], keyTablesKept: true, keyLost: [], ordersUnchanged: true, changedOrders: 0, missingOrders: 0, approvalsUnchanged: true });
  assert.deepEqual(verifyR10(before, good), { ok: true });
});

test('R10 gate: an error, a missing table or column, a lost row, a changed approval, a changed older order, an empty list or a wrong package total fails', () => {
  const bad = (patch: Partial<R10Checks>, why: RegExp, from: R10Checks = before) => {
    const after = { ...afterBase, ...patch };
    const v = verifyR10(from, { ...after, compare: patch.compare ?? compareR10(from, after) });
    assert.equal(v.ok, false, why.source);
    if (!v.ok) assert.match(v.why, why);
  };
  bad({ errors: ['count cms.orders: timeout'] }, /check query failed/);
  bad({}, /check quer/, { ...before, errors: ['x'] });
  bad({ migration: false }, /migration row/);
  bad({ tables: { contractors: true, price_changes: false, price_list: true } }, /missing: price_changes/);
  bad({ columns: { 'orders.price_tier': false } }, /missing: orders\.price_tier/);
  bad({ counts: counts({ 'cms.leads': 4 }) }, /rows lost in: cms\.leads: 5 -> 4/);
  bad({ counts: counts({ 'cms._catalog_controllers_v': 4 }) }, /rows lost in: cms\._catalog_controllers_v/);
  bad({ counts: counts({ 'cms.audit_log': 2 }) }, /rows lost in 1 table/);
  bad({ approvals: { ...approvals, returns: { approved: false } } }, /approval flag/);
  bad({ fingerprints: { 1: 'a', 2: 'CHANGED', 3: 'c' } }, /older orders changed: 1 changed, 0 missing/);
  bad({ fingerprints: { 1: 'a' } }, /older orders changed: 0 changed, 1 missing/);
  bad({ priceList: false }, /price list is empty/);
  bad({ packageTotals: { essential: true, plus: false, premium: true }, packageTotalsOk: false }, /computed sum: plus/);
  bad({ packageTotals: {}, packageTotalsOk: true }, /computed sum: no package/);
  assert.equal(verifyR10(before, { ...afterBase, compare: undefined }).ok, false, 'no compare');
  // version-history children and short-lived tables may shrink (Payload prunes versions; sessions expire)
  const pruned = { ...afterBase, counts: counts({ 'cms._catalog_packages_v_version_items': 1, 'cms.customer_sessions': 0 }) };
  const prev = { ...before, counts: { ...before.counts, 'cms._catalog_packages_v_version_items': 9, 'cms.customer_sessions': 4 } };
  assert.deepEqual(verifyR10(prev, { ...pruned, compare: compareR10(prev, pruned) }), { ok: true });
});

test('R10 log lines: names, counts and booleans only; the seed report is read through an allow-list', () => {
  const step = SEED_STEPS['r10-prices'];
  assert.match(step.describeChecks('before', before), /^checks before: R10 migration applied false, new tables 0\/3, older orders fingerprinted 2, tables counted \d+, errors 0$/);
  const line = step.describeChecks('after', good, before);
  assert.match(line, /key tables kept true, no rows lost true, approvals unchanged true, older orders unchanged true \(changed 0, missing 0\), price list filled true, package totals = computed sum true, errors 0$/);
  assert.doesNotMatch(line, /\b[ab]\b|fingerprint/, 'no hash in the log');
  const report = { seed: 'r10-prices', dryRun: false, priceList: 'filled', filled: PRICE_KEYS, mirrored: [], controllers: { '4r': 'updated', '6r': 'kept', '16r': 'updated' }, packages: { premium: 'updated', plus: 'updated', essential: 'skipped' }, seedSkipped: [{ item: 'package:essential', why: 'not-todays-price', stored: 26000 }] };
  assert.deepEqual(step.readSeed(JSON.stringify(report)), { ok: true, line: 'price list filled (filled 8, mirrored 0), controllers: 4r updated, 6r kept, 16r updated; packages: premium updated, plus updated, essential skipped; skipped: package:essential' });
  const odd = step.readSeed(JSON.stringify({ ...report, controllers: { '4r': 'set to 4350' }, seedSkipped: [{ item: 'controller:4r 4350' }] }));
  assert.ok(odd.ok && !/4350/.test(odd.line), 'a child value is never echoed');
  assert.equal(step.readSeed(JSON.stringify({ ...report, seed: 'r8-routines' })).ok, false);
  assert.equal(step.readSeed('').ok, false);
});

// ---- the pure parts of scripts/r10-db-checks.ts --------------------------------------------------------------------
test('older-order fingerprint: the R10 columns and their defaults do not count; any older field does', () => {
  const order = { id: 1, code: 'ORD-2026-AAAAAA', total_egp: '9000', created_at: new Date('2026-12-01T10:00:00Z'), consent_at: new Date('2026-12-01T10:00:00Z') };
  const items = [{ _order: 1, _parent_id: 1, id: 'x', model: '16r', qty: '1', unit_egp: '9000', line_egp: '9000' }];
  const notes = [{ _order: 1, _parent_id: 1, id: 'n', text: 'call back', by: '1', at: null }];
  const fp = orderFingerprint(order, items, notes);
  assert.match(fp, /^[0-9a-f]{32}$/);
  const withDefaults = { ...order, customer_type: 'customer', price_tier: 'b2c', source: 'website', discount_egp: '0', discount_status: 'none', extra_discount_egp: '0', contractor_id: null };
  assert.equal(orderFingerprint(withDefaults, items.map((i) => ({ ...i, kind: 'controller', package_id: null })), notes), fp, 'the new columns are left out');
  assert.equal(orderFingerprint({ ...order }, [...items].reverse(), notes), fp, 'row order does not matter');
  assert.notEqual(orderFingerprint({ ...order, total_egp: '8000' }, items, notes), fp, 'a changed total');
  assert.notEqual(orderFingerprint(order, [{ ...items[0]!, qty: '2' }], notes), fp, 'a changed line');
  assert.notEqual(orderFingerprint(order, items, []), fp, 'a lost note');
  assert.ok(R10_NEW_COLUMNS.orders.includes('price_tier') && R10_NEW_COLUMNS.orders_items.includes('kind'));
});

test('package totals from raw rows: stored total = Σ (unit + install) × qty on the customer list', () => {
  const row: Record<string, unknown> = {};
  for (const k of PRICE_KEYS) Object.assign(row, { [`${k}_unit`]: String(SHEET_PRICES[k].unit), [`${k}_install`]: String(SHEET_PRICES[k].install), [`${k}_unit_b2b`]: String(SHEET_PRICES[k].unitB2b), [`${k}_install_b2b`]: String(SHEET_PRICES[k].installB2b) });
  const t = priceTableFromRow(row);
  assert.deepEqual(t, SHEET_PRICES);
  const lines = (parentId: number, n16: number, lock: boolean) => [
    { parentId, key: 'controller', quantity: String(n16), model: '16r' }, { parentId, key: 'alexa', quantity: '1', model: null }, { parentId, key: 'ir', quantity: '1', model: null },
    { parentId, key: 'gas', quantity: '1', model: null }, { parentId, key: 'panel', quantity: '1', model: null }, ...(lock ? [{ parentId, key: 'lock', quantity: '1', model: null }] : []),
  ];
  const pkgs = [{ id: 1, packageId: 'essential', priceEgp: '25400' }, { id: 2, packageId: 'plus', priceEgp: '34400' }, { id: 3, packageId: 'premium', priceEgp: '44000' }, { id: 4, packageId: 'empty', priceEgp: '1000' }];
  const items = [...lines(1, 1, false), ...lines(2, 2, false), ...lines(3, 2, true), { parentId: 9, key: 'controller', quantity: '1', model: null }];
  assert.deepEqual(packageTotalsFrom(t, pkgs, items), { essential: true, plus: true, premium: false, empty: false }, 'premium still at 44,000; a package without items never passes');
  assert.deepEqual(packageTotalsFrom(t, [{ id: 9, packageId: 'x', priceEgp: '9000' }], items), { x: false }, 'a controller item without a model cannot be priced');
  assert.deepEqual(priceTableFromRow(null).r16, { unit: 0, install: 0, unitB2b: 0, installB2b: 0 });
});
