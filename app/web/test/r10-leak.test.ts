// R10 (A2, management 2026-12-07, Tests item 5): nothing B2B reaches a visitor.
// - field-level access: every B2B field (and the price list, its history, the contractors) denies an anonymous request
//   and a customer, and allows a signed-in staff user (the access functions are called directly);
// - GraphQL is off for the price list, the price changes and the contractors;
// - the public loaders name their fields (lib/public-select.ts) and no select list holds a B2B field;
// - no public-site module (anything statically reachable from app/(site), the public components or lib/site-content.ts)
//   imports the price sheet, a collection config or the admin; no client-bundle module reaches the price arithmetic;
//   and the public sources never name the price list or a B2B field.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import type { Field, PayloadRequest } from 'payload';
import { PriceChanges, PriceList } from '../src/collections/Pricing.ts';
import { Contractors } from '../src/collections/Contractors.ts';
import { Orders } from '../src/collections/Orders.ts';
import { CatalogControllers, CatalogPackages } from '../src/collections/SiteContent.ts';
import { ORDER_PUBLIC_SELECT, PUBLIC_SELECTS } from '../src/lib/public-select.ts';

// ---- users -------------------------------------------------------------------------------------------------------
type U = { id: string; role: string; _sid?: string; mfaVerifiedSids?: string[] } | null;
const STAFF = ['OWNER', 'ADMIN', 'ENGINEER', 'STORE', 'EDITOR', 'SALES'];
const staff = (role: string): U => ({ id: `u-${role}`, role, _sid: 's1', mfaVerifiedSids: ['s1'] });
const pendingMfa = (role: string): U => ({ id: `p-${role}`, role, _sid: 's2', mfaVerifiedSids: [] });
const OUTSIDERS: Array<[string, U]> = [['anonymous', null], ['customer', { id: 'c1', role: 'CUSTOMER' }], ['staff before MFA', pendingMfa('OWNER')], ['unknown role', { id: 'x', role: 'CONTRACTOR' }]];
const req = (user: U) => ({ user, headers: new Headers(), method: 'GET' }) as unknown as PayloadRequest;
type AccessFn = (args: { req: PayloadRequest; data?: unknown; id?: unknown; doc?: unknown; siblingData?: unknown }) => unknown;
const allowed = async (fn: unknown, user: U) => (await (fn as AccessFn)({ req: req(user), data: {}, siblingData: {}, doc: {} })) === true;

/** Every named field of a config, through rows, collapsibles, groups, tabs and arrays (path → field). */
function namedFields(fields: Field[], prefix = ''): Map<string, Field & { name: string }> {
  const out = new Map<string, Field & { name: string }>();
  for (const f of fields as Array<Record<string, unknown>>) {
    const name = typeof f.name === 'string' ? f.name : null;
    const at = name ? `${prefix}${name}` : prefix.replace(/\.$/, '');
    if (name) out.set(at, f as Field & { name: string });
    const children = (f.fields as Field[] | undefined) ?? [];
    for (const [k, v] of namedFields(children, name ? `${at}.` : prefix)) out.set(k, v);
    for (const tab of (f.tabs as Array<{ fields: Field[]; name?: string }> | undefined) ?? []) for (const [k, v] of namedFields(tab.fields, tab.name ? `${at}${tab.name}.` : prefix)) out.set(k, v);
  }
  return out;
}

/** Field names that are B2B-only (never in a public read, a public source or a client bundle). */
const B2B_NAME = /b2b|pricetier|customertype|contractor|discountstatus|extradiscount|discountreason|discountdecided|quotevalid|createdby/i;

test('the price list: staff-only read, and every contractor (B2B) field has its own staff-only read', async () => {
  const fields = namedFields(PriceList.fields);
  const b2b = [...fields.entries()].filter(([, f]) => /B2b$/.test(f.name));
  assert.equal(b2b.length, 16, '8 items × (unitB2b, installB2b)');
  for (const [, user] of OUTSIDERS) assert.equal(await allowed(PriceList.access?.read, user), false, `global read: ${JSON.stringify(user)}`);
  for (const role of STAFF) assert.equal(await allowed(PriceList.access?.read, staff(role)), true, `global read: ${role}`);
  for (const [at, f] of b2b) {
    const read = (f as { access?: { read?: unknown } }).access?.read;
    assert.equal(typeof read, 'function', `${at}: own read access`);
    for (const [who, user] of OUTSIDERS) assert.equal(await allowed(read, user), false, `${at}: ${who}`);
    for (const role of STAFF) assert.equal(await allowed(read, staff(role)), true, `${at}: ${role}`);
  }
  assert.equal(await allowed(PriceList.access?.update, staff('OWNER')), false, 'written only by the Prices page endpoint');
});

test('the price history and the contractors: nothing for an anonymous request or a customer', async () => {
  for (const [who, user] of OUTSIDERS) {
    assert.equal(await allowed(PriceChanges.access?.read, user), false, `price-changes read: ${who}`);
    for (const op of ['read', 'create', 'update', 'delete'] as const) assert.equal(await allowed(Contractors.access?.[op], user), false, `contractors ${op}: ${who}`);
  }
  for (const role of STAFF) {
    assert.equal(await allowed(PriceChanges.access?.read, staff(role)), true, `price-changes read: ${role}`);
    assert.equal(await allowed(Contractors.access?.read, staff(role)), true, `contractors read: ${role}`);
  }
  for (const op of ['create', 'update', 'delete'] as const) assert.equal(await allowed(PriceChanges.access?.[op], staff('OWNER')), false, `price-changes ${op}: written by the Save only`);
});

test('orders: the R10 fields are never readable outside the staff (collection and field access)', async () => {
  const fields = namedFields(Orders.fields);
  const b2b = ['customerType', 'priceTier', 'source', 'contractor', 'createdBy', 'extraDiscountEgp', 'discountStatus', 'discountReason', 'discountDecidedBy', 'discountDecidedAt', 'quoteValidDays'];
  for (const name of b2b) assert.ok([...fields.values()].some((f) => f.name === name), `orders.${name} exists`);
  for (const [who, user] of OUTSIDERS) {
    assert.equal(await allowed(Orders.access?.read, user), false, `orders read: ${who}`);
    assert.equal(await allowed(Orders.access?.readVersions, user), false, `orders versions: ${who}`);
    for (const f of [...fields.values()].filter((x) => b2b.includes(x.name))) {
      const read = (f as { access?: { read?: unknown } }).access?.read;
      if (read) assert.equal(await allowed(read, user), false, `orders.${f.name} field read: ${who}`);
    }
  }
  for (const role of ['OWNER', 'ADMIN', 'SALES']) assert.equal(await allowed(Orders.access?.read, staff(role)), true, `orders read: ${role}`);
});

test('GraphQL is off for the price list, the price changes and the contractors', () => {
  assert.equal(PriceList.graphQL, false);
  assert.equal(PriceChanges.graphQL, false);
  assert.equal(Contractors.graphQL, false);
});

test('the public catalog holds no B2B field (the site reads its published prices only)', () => {
  for (const config of [CatalogControllers, CatalogPackages]) {
    const names = [...namedFields(config.fields).keys()];
    assert.ok(names.includes('priceEgp'));
    assert.deepEqual(names.filter((n) => B2B_NAME.test(n)), [], config.slug);
  }
});

test('public select lists: every list names its fields and none is a B2B field', () => {
  const keys = (o: Record<string, unknown>, at = ''): string[] => Object.entries(o).flatMap(([k, v]) => [`${at}${k}`, ...(v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${at}${k}.`) : [])]);
  for (const [name, select] of Object.entries(PUBLIC_SELECTS)) {
    const all = keys(select);
    assert.ok(all.length > 0, name);
    assert.deepEqual(all.filter((k) => B2B_NAME.test(k)), [], name);
    assert.ok(Object.values(select).every((v) => v === true || (v && typeof v === 'object')), `${name}: include-mode only`);
  }
  for (const k of ['priceTier', 'customerType', 'contractor', 'discountStatus', 'extraDiscountEgp', 'discountReason']) assert.equal(k in ORDER_PUBLIC_SELECT, false, `order select: ${k}`);
});

// ---- sources and the import graph --------------------------------------------------------------------------------
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const rel = (file: string) => path.relative(SRC, file).split(path.sep).join('/');
const read = (file: string) => readFileSync(file, 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = path.join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
});
const PUBLIC_ROOTS = [
  ...walk(path.join(SRC, 'app', '(site)')),
  ...walk(path.join(SRC, 'components')).filter((f) => !rel(f).startsWith('components/admin/')),
  path.join(SRC, 'lib', 'site-content.ts'),
];

function resolve(from: string, spec: string): string | null {
  // packages and '@payload-config' (the CMS boundary, reached only through Payload with its access rules) are not followed
  const base = spec.startsWith('@/') ? path.join(SRC, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** The runtime imports of a module (type-only imports are erased and are not followed). */
function importsOf(file: string): string[] {
  const src = read(file);
  const out: string[] = [];
  for (const m of src.matchAll(/(?:^|\n)\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
    if (m[2]) continue;
    const names = m[3] ?? '';
    const named = names.match(/^\{([\s\S]*)\}$/);
    if (named && named[1]!.split(',').map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith('type '))) continue;
    out.push(m[4]!);
  }
  for (const m of src.matchAll(/(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g)) out.push(m[1]!);
  for (const m of src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!);
  return out.map((s) => resolve(file, s)).filter((x): x is string => !!x);
}

function closure(roots: string[]): Map<string, string> {
  const seen = new Map<string, string>(); // file → the module that first imported it
  const queue = roots.map((r) => [r, '(root)'] as [string, string]);
  while (queue.length) {
    const [file, by] = queue.shift()!;
    if (seen.has(file)) continue;
    seen.set(file, by);
    for (const next of importsOf(file)) if (!seen.has(next)) queue.push([next, rel(file)]);
  }
  return seen;
}

const PUBLIC = closure(PUBLIC_ROOTS);
const isClient = (file: string) => /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*['"]use client['"]/.test(read(file));
const CLIENT = closure([...PUBLIC.keys()].filter(isClient));

test('the import graph was read (sanity)', () => {
  assert.ok(PUBLIC.size > 50, `public modules: ${PUBLIC.size}`);
  assert.ok(CLIENT.size > 5, `client modules: ${CLIENT.size}`);
  assert.ok(PUBLIC.has(path.join(SRC, 'lib', 'public-select.ts')), 'site-content reads through the select lists');
  assert.ok(CLIENT.has(path.join(SRC, 'components', 'store.tsx')), 'the cart is a client module');
});

test('no public-site module imports the price sheet, a collection config, the admin views or the seed/check helpers', () => {
  // (the staff sign-in pages under app/(site)/staff share the admin's copy and header; no admin view or collection)
  const banned = (r: string) => r === 'lib/pricing-sheet.ts' || r.startsWith('collections/') || r.startsWith('components/admin/') || r === 'payload.config.ts'
    || /^admin-ui\/(?!copy\.ts$|staff-lang\.ts$|staff\.css$|StaffHeader\.tsx$)/.test(r)
    || ['lib/pricing-sync.ts', 'lib/price-seed.ts', 'lib/r10-checks.ts', 'lib/migrate-guard.ts'].includes(r);
  const hits = [...PUBLIC.entries()].filter(([f]) => banned(rel(f))).map(([f, by]) => `${rel(f)} (imported by ${by})`);
  assert.deepEqual(hits, []);
});

test('no client-bundle module reaches the price arithmetic (B2B field names would ship to the browser)', () => {
  const hits = [...CLIENT.entries()].filter(([f]) => ['lib/pricing.ts', 'lib/pricing-sheet.ts', 'lib/pricing-sync.ts', 'lib/price-seed.ts'].includes(rel(f))).map(([f, by]) => `${rel(f)} (imported by ${by})`);
  assert.deepEqual(hits, []);
});

test('public sources never name the price list or a B2B price field', () => {
  // the prompt's list, plus the sheet module and its constants; checked in every module a visitor's page can load
  const WORDS = /price-list|price_list|price-changes|unitB2b|installB2b|unit_b2b|install_b2b|priceTier|price_tier|pricing-sheet|SHEET_PRICES|SHEET_PACKAGE_TOTALS/;
  const hits = [...PUBLIC.keys()].filter((f) => WORDS.test(read(f))).map((f) => `${rel(f)}: ${read(f).match(WORDS)![0]}`);
  assert.deepEqual(hits, []);
});

test('the public loaders pass their select lists (site content, store state, track and account)', () => {
  const site = read(path.join(SRC, 'lib', 'site-content.ts'));
  const calls = [...site.matchAll(/\b(list|global)\('([a-z-]+)'(?:, ([A-Z_]+))?/g)];
  assert.equal(calls.length, 11, 'the 4 collections and 7 globals of readPublished');
  for (const c of calls) assert.match(c[3] ?? '', /^[A-Z_]+_SELECT$/, `${c[2]} reads a select list`);
  assert.match(site, /\.find\(\{ collection: collection as any, select,/);
  assert.match(site, /\.findGlobal\(\{ slug: slug as any, select,/);
  const store = read(path.join(SRC, 'endpoints', 'store.ts'));
  for (const s of ['STORE_SERVER_SELECT', 'PRIVACY_FLAGS_SELECT', 'RETURNS_FLAGS_SELECT', 'STORE_CATALOG_SELECT']) assert.match(store, new RegExp(`select: ${s}`));
  const server = read(path.join(SRC, 'lib', 'customer-server.ts'));
  assert.equal((server.match(/collection: 'orders'[^)]*select: ORDER_PUBLIC_SELECT/g) ?? []).length, 2, 'account and signed track link');
  const customer = read(path.join(SRC, 'endpoints', 'customer.ts'));
  assert.match(customer, /collection: 'orders', where: \{ code: \{ equals: code \} \}, select: ORDER_PUBLIC_SELECT/, '/api/track');
});
