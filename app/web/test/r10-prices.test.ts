import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PayloadRequest } from 'payload';
import { installAfterCommit } from '../src/lib/after-commit.ts';
import {
  bigChanges, discountPercent, itemTotal, packagePriceFor, packageTotal, parseMoney, priceDiff, priceIssues, priceLimitIssues, priceListEmpty,
  priceTableFrom, priceTableFromInput, PRICE_ITEMS, PRICE_KEYS, withControllerInstallZero, type PackageLine, type PriceTable,
} from '../src/lib/pricing.ts';
import { SHEET_PACKAGE_TOTALS, SHEET_PRICES } from '../src/lib/pricing-sheet.ts';
import { canEditPrices, packagePriceHook, syncCatalogFromPrices } from '../src/lib/pricing-sync.ts';
import { SMART_HOME_PACKAGES } from '../src/lib/smart-home-packages.ts';
import { PRICE_ISSUE_COPY, PRICES_V, PAGE } from '../src/admin-ui/copy.ts';
import { savePrices } from '../src/endpoints/prices.ts';
import { priceSheetHref } from '../src/lib/print-paths.ts';

/**
 * R10 (B, management 2026-12-07) «الأسعار»: the package arithmetic on both lists, the discount, every B3 check, the
 * >50% confirmation, the change history, the package price hook, the catalog sync and the guarded Save.
 * Nothing here touches a database: Payload is a stand-in and the audit row waits for a commit that never comes.
 */
const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const clone = (t: PriceTable): PriceTable => JSON.parse(JSON.stringify(t));
const lines = (id: string): PackageLine[] => SMART_HOME_PACKAGES.find((p) => p.id === id)!.items.map((i) => ({ key: i.key, quantity: i.quantity, model: i.model ?? null }));
const asDoc = (t: PriceTable) => Object.fromEntries(PRICE_KEYS.map((k) => [k, { ...t[k] }]));
const EMPTY = priceTableFrom(null);

// the audit row is queued for a commit (never reached here) instead of being written to the database
installAfterCommit({ db: { commitTransaction: async () => undefined, rollbackTransaction: async () => undefined } } as never);

test('B2: package totals from the default compositions equal both official sheets', () => {
  for (const id of ['essential', 'plus', 'premium'] as const) {
    assert.equal(packageTotal(lines(id), SHEET_PRICES, 'b2c'), SHEET_PACKAGE_TOTALS[id].b2c, `${id} b2c`);
    assert.equal(packageTotal(lines(id), SHEET_PRICES, 'b2b'), SHEET_PACKAGE_TOTALS[id].b2b, `${id} b2b`);
  }
  assert.deepEqual(
    Object.fromEntries((['essential', 'plus', 'premium'] as const).map((id) => [id, [packageTotal(lines(id), SHEET_PRICES, 'b2c'), packageTotal(lines(id), SHEET_PRICES, 'b2b')]])),
    { essential: [25_400, 23_400], plus: [34_400, 30_400], premium: [46_900, 42_900] },
  );
  // the stored package price is the B2C total; a controller line without a model cannot be priced
  assert.equal(packagePriceFor(lines('premium'), SHEET_PRICES), 46_900);
  assert.throws(() => packageTotal([{ key: 'controller', quantity: 1, model: null }], SHEET_PRICES, 'b2c'), /PACKAGE_ITEM_UNPRICED/);
});

test('B1/B2: the discount is the B2B saving in %, one decimal', () => {
  const pct = (k: keyof PriceTable) => discountPercent(itemTotal(SHEET_PRICES[k], 'b2c'), itemTotal(SHEET_PRICES[k], 'b2b'));
  assert.deepEqual(PRICE_KEYS.map(pct), [22.2, 13, 11.1, 0, 0, 0, 0, 0]);
  assert.equal(discountPercent(25_400, 23_400), 7.9);
  assert.equal(discountPercent(34_400, 30_400), 11.6);
  assert.equal(discountPercent(46_900, 42_900), 8.5);
  assert.equal(discountPercent(0, 0), 0);
  assert.deepEqual(PRICE_ITEMS.map((i) => i.key), ['r16', 'r6', 'r4', 'alexa', 'ir', 'gas', 'lock', 'panel']);
});

test('B3: every check that refuses a save, with the plain AR/EN words', () => {
  assert.deepEqual(priceIssues(SHEET_PRICES), []);
  assert.deepEqual(priceLimitIssues(SHEET_PRICES), []);
  const t = clone(SHEET_PRICES);
  t.r16.unit = 9100.5; // not whole
  t.alexa.installB2b = -1; // negative
  t.r4.unit = 0; // a controller's customer price 0
  t.r4.unitB2b = 0;
  t.gas.unitB2b = 1001; // contractor above customer (unit)
  t.lock.installB2b = 2501; // contractor above customer (installation)
  t.panel.unit = 1_000_001; // above the stored maximum
  t.panel.unitB2b = 6000;
  assert.deepEqual(priceIssues(t), [
    { code: 'NOT_WHOLE', key: 'r16', field: 'unit' },
    { code: 'CONTROLLER_ZERO', key: 'r4' },
    { code: 'NEGATIVE', key: 'alexa', field: 'installB2b' },
    { code: 'B2B_ABOVE_B2C', key: 'gas', field: 'unitB2b' },
    { code: 'B2B_ABOVE_B2C', key: 'lock', field: 'installB2b' },
  ]);
  assert.deepEqual(priceLimitIssues(t), [{ code: 'TOO_HIGH', key: 'panel', field: 'unit' }]);
  // anything that is not a number (text, empty, missing) is "not a whole number"
  const sent = priceTableFromInput({ ...asDoc(SHEET_PRICES), ir: { unit: '1600', install: null, unitB2b: 1600 } });
  assert.deepEqual(priceIssues(sent).filter((i) => i.key === 'ir').map((i) => i.code), ['NOT_WHOLE', 'NOT_WHOLE', 'NOT_WHOLE']);
  assert.deepEqual(priceIssues(priceTableFromInput('nonsense')).length > 0, true);
  // controllers never carry an installation price, whatever is sent
  const forced = withControllerInstallZero({ ...clone(SHEET_PRICES), r16: { unit: 9000, install: 500, unitB2b: 7000, installB2b: 300 } });
  assert.deepEqual([forced.r16.install, forced.r16.installB2b, forced.r6.install, forced.r4.installB2b, forced.alexa.install], [0, 0, 0, 0, 1150]);
  assert.equal(PRICE_ISSUE_COPY.B2B_ABOVE_B2C.ar, 'سعر المقاولين لازم يكون أقل من سعر العملاء أو قده.');
  assert.equal(PRICE_ISSUE_COPY.B2B_ABOVE_B2C.en, 'The contractor price must be at or below the customer price.');
  assert.equal(PRICES_V.confirmLine.ar, 'اتأكد من الرقم: التغيير أكتر من 50%.');
  assert.equal(PRICES_V.confirmLine.en, 'Check the number: the change is over 50%.');
  assert.equal(PAGE.prices.line.ar, 'سعر العملاء بيظهر على الموقع، وسعر المقاولين هنا بس.');
  assert.equal(PAGE.prices.line.en, 'Customer prices show on the site. Contractor prices stay here.');
  for (const code of ['NOT_WHOLE', 'NEGATIVE', 'CONTROLLER_ZERO', 'B2B_ABOVE_B2C', 'TOO_HIGH'] as const) assert.ok(PRICE_ISSUE_COPY[code].ar && PRICE_ISSUE_COPY[code].en, code);
});

test('typed prices: Arabic-Indic digits and thousands separators are read, anything else is refused', () => {
  assert.equal(parseMoney('9100'), 9100);
  assert.equal(parseMoney(' ٩١٠٠ '), 9100);
  assert.equal(parseMoney('۹۱۰۰'), 9100);
  assert.equal(parseMoney('9,100'), 9100);
  assert.equal(parseMoney('9100.5'), 9100.5);
  assert.equal(parseMoney('-5'), -5);
  for (const bad of ['', 'abc', '9 1 0 0x', '1.2.3', '+']) assert.ok(Number.isNaN(parseMoney(bad)), bad);
});

test('B3: a change of more than 50% needs a second confirmation (exactly 50% does not)', () => {
  const after = clone(SHEET_PRICES);
  after.r16.unit = 9100; // +1.1%
  after.r6.unit = 7501; // +50.02%
  after.r4.unit = 6750; // +50% exactly
  after.gas.install = 100; // −60%
  after.r16.installB2b = 0; // unchanged
  assert.deepEqual(bigChanges(SHEET_PRICES, after), [
    { key: 'r6', field: 'unit', from: 5000, to: 7501 },
    { key: 'gas', field: 'install', from: 250, to: 100 },
  ]);
  // from 0 any value is a big change
  assert.equal(bigChanges(EMPTY, SHEET_PRICES).length, 26);
  assert.deepEqual(bigChanges(SHEET_PRICES, SHEET_PRICES), []);
});

test('B4: one history row per changed number, in table order', () => {
  const after = clone(SHEET_PRICES);
  after.r16.unit = 9100;
  after.r16.unitB2b = 7100;
  after.lock.install = 2600;
  assert.deepEqual(priceDiff(SHEET_PRICES, after), [
    { item: 'r16', list: 'b2c', part: 'unit', oldValue: 9000, newValue: 9100 },
    { item: 'r16', list: 'b2b', part: 'unit', oldValue: 7000, newValue: 7100 },
    { item: 'lock', list: 'b2c', part: 'install', oldValue: 2500, newValue: 2600 },
  ]);
  assert.deepEqual(priceDiff(SHEET_PRICES, SHEET_PRICES), []);
});

test('B2: the package hook keeps the stored price until the list is filled, and computes it afterwards', async () => {
  const req = (table: PriceTable) => ({ payload: { findGlobal: async () => asDoc(table) } }) as unknown as PayloadRequest;
  const run = (data: Record<string, unknown>, originalDoc: Record<string, unknown> | undefined, table: PriceTable) =>
    packagePriceHook({ data, originalDoc, req: req(table), operation: 'update', context: {}, collection: {} } as never) as Promise<Record<string, unknown>>;
  // before the seed: every price is 0 → never written (fail safe, never 0)
  assert.equal(priceListEmpty(EMPTY), true);
  assert.equal((await run({ priceEgp: 24_000, items: lines('essential') }, undefined, EMPTY)).priceEgp, 24_000);
  // filled: the B2C total of the items being saved, or of the stored items when the save does not send them
  assert.equal((await run({ priceEgp: 24_000, items: lines('essential') }, undefined, SHEET_PRICES)).priceEgp, 25_400);
  assert.equal((await run({ active: false }, { priceEgp: 44_000, items: lines('premium') }, SHEET_PRICES)).priceEgp, 46_900);
  // an item that cannot be priced, or a total outside the stored range: the stored value stays
  assert.equal((await run({ priceEgp: 24_000, items: [{ key: 'controller', quantity: 1, model: null }] }, undefined, SHEET_PRICES)).priceEgp, 24_000);
  const tiny = priceTableFrom({ ...asDoc(SHEET_PRICES), alexa: { unit: 1, install: 0, unitB2b: 1, installB2b: 0 } });
  assert.equal(packagePriceFor([{ key: 'alexa', quantity: 1 }], tiny), null);
});

test('sync: controllers and packages follow the list as published saves; a pending draft is never published', async () => {
  const pub = {
    'catalog-controllers': [
      { id: 1, model: '4r', priceEgp: 4000, nameAr: 'pub4', channels: 4, _status: 'published', reviewState: 'PUBLISHED', createdAt: 'c', updatedAt: 'u' },
      { id: 2, model: '6r', priceEgp: 5000, nameAr: 'pub6', channels: 6, _status: 'published', reviewState: 'PUBLISHED', createdAt: 'c', updatedAt: 'u' },
      { id: 3, model: '16r', priceEgp: 8000, nameAr: 'pub16', channels: 16, _status: 'published', reviewState: 'PUBLISHED', createdAt: 'c', updatedAt: 'u' },
    ],
    'catalog-packages': [
      { id: 11, packageId: 'essential', priceEgp: 24_000, items: lines('essential'), _status: 'published', createdAt: 'c', updatedAt: 'u' },
      { id: 12, packageId: 'plus', priceEgp: 34_400, items: lines('plus'), _status: 'published', createdAt: 'c', updatedAt: 'u' },
      { id: 13, packageId: 'premium', priceEgp: 44_000, items: [{ key: 'controller', quantity: 2, model: null }], _status: 'published', createdAt: 'c', updatedAt: 'u' },
    ],
  } as const;
  const drafts: Record<string, Record<number, Record<string, unknown>>> = { 'catalog-controllers': { 3: { ...pub['catalog-controllers'][2], nameAr: 'draft16', _status: 'draft', reviewState: 'IN_REVIEW' } } };
  const updates: Array<{ collection: string; id: number; draft: boolean; data: Record<string, unknown> }> = [];
  const payload = {
    find: async (a: { collection: keyof typeof pub; draft: boolean; where: unknown; req: unknown }) => {
      assert.equal(a.draft, false);
      assert.deepEqual(a.where, { _status: { equals: 'published' } });
      assert.ok(a.req, 'reads inside the caller transaction');
      return { docs: pub[a.collection] };
    },
    findByID: async (a: { collection: keyof typeof pub; id: number; draft: boolean }) => {
      assert.equal(a.draft, true);
      return drafts[a.collection]?.[a.id] ?? pub[a.collection].find((d) => d.id === a.id);
    },
    update: async (a: { collection: string; id: number; draft: boolean; data: Record<string, unknown>; overrideAccess: boolean; req: unknown }) => {
      assert.equal(a.overrideAccess, true);
      assert.ok(a.req, 'writes use the caller transaction');
      updates.push({ collection: a.collection, id: a.id, draft: a.draft, data: a.data });
      return {};
    },
  };
  const req = { payload, context: {} } as unknown as PayloadRequest;
  const out = await syncCatalogFromPrices(payload as never, req, SHEET_PRICES);
  assert.deepEqual(out, { controllers: ['4r', '16r'], packages: ['essential'], skipped: ['package:premium'] });
  assert.deepEqual(updates.map((u) => [u.collection, u.id, u.draft, u.data._status, u.data.priceEgp, u.data.nameAr ?? u.data.packageId]), [
    ['catalog-controllers', 1, false, 'published', 4500, 'pub4'],
    // the published content gets the new price; the editor's pending draft is saved again on top, with the price
    ['catalog-controllers', 3, false, 'published', 9000, 'pub16'],
    ['catalog-controllers', 3, true, 'draft', 9000, 'draft16'],
    // the package is republished from its published items; the package hook sets the new total
    ['catalog-packages', 11, false, 'published', 24_000, 'essential'],
  ]);
  for (const u of updates) for (const k of ['id', 'createdAt', 'updatedAt']) assert.equal(k in u.data, false, k);
  assert.equal(updates[2].data.reviewState, 'IN_REVIEW');
});

// ---- the Save endpoint -------------------------------------------------------------------------------------------------
type Call = [string, ...unknown[]];
function saveReq(opts: { user?: Record<string, unknown> | null; body?: unknown; stored?: PriceTable; updatedAt?: string }) {
  const calls: Call[] = [];
  let n = 100;
  const payload = {
    findGlobal: async (a: { slug: string; req: unknown }) => {
      assert.equal(a.slug, 'price-list');
      assert.ok(a.req, 'read inside the request transaction');
      return { ...asDoc(opts.stored ?? SHEET_PRICES), updatedAt: opts.updatedAt ?? '2026-12-07T10:00:00.000Z' };
    },
    updateGlobal: async (a: { slug: string; data: Record<string, unknown>; req: unknown }) => {
      assert.ok(a.req, 'write inside the request transaction');
      calls.push(['updateGlobal', a.slug, a.data]);
      return { ...a.data, updatedAt: '2026-12-07T11:00:00.000Z' };
    },
    create: async (a: { collection: string; data: Record<string, unknown>; req: unknown }) => {
      assert.ok(a.req, 'write inside the request transaction');
      calls.push(['create', a.collection, a.data]);
      return { id: ++n };
    },
    find: async (a: { collection: string }) => {
      calls.push(['find', a.collection]);
      return { docs: [] };
    },
    findByID: async () => null,
    update: async () => ({}),
  };
  const req = {
    user: opts.user === undefined ? { id: 7, role: 'OWNER', _sid: 's1', mfaVerifiedSids: ['s1'] } : opts.user,
    method: 'POST',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => opts.body ?? {},
    payload,
    context: {},
    // a transaction the test never commits: the audit row stays queued (no database)
    transactionID: 'tx-test',
  } as unknown as PayloadRequest;
  return { req, calls };
}
const changed = (edit: (t: PriceTable) => void) => {
  const t = clone(SHEET_PRICES);
  edit(t);
  return asDoc(t);
};

test('B3 Save: signed out, no MFA, a role without content.edit and an editor who cannot publish are refused', async () => {
  const body = { prices: asDoc(SHEET_PRICES) };
  assert.equal((await savePrices(saveReq({ user: null, body }).req)).status, 401);
  const noMfa = await savePrices(saveReq({ user: { id: 7, role: 'OWNER', _sid: 's1', mfaVerifiedSids: [] }, body }).req);
  assert.equal(noMfa.status, 401);
  assert.equal((await noMfa.json()).code, 'MFA_REQUIRED');
  assert.equal((await savePrices(saveReq({ user: { id: 8, role: 'SALES', _sid: 's', mfaVerifiedSids: ['s'] }, body }).req)).status, 403);
  const editor = await savePrices(saveReq({ user: { id: 9, role: 'EDITOR', _sid: 's', mfaVerifiedSids: ['s'] }, body }).req);
  assert.equal(editor.status, 403);
  assert.equal(editor.headers.get('cache-control'), 'no-store');
  // the editor the OWNER allowed to publish may edit prices, like ADMIN and OWNER
  assert.equal(canEditPrices({ id: 9, role: 'EDITOR', canPublishContent: true, _sid: 's', mfaVerifiedSids: ['s'] } as never), true);
  assert.equal(canEditPrices({ id: 1, role: 'ADMIN', _sid: 's', mfaVerifiedSids: ['s'] } as never), true);
  assert.equal(canEditPrices({ id: 1, role: 'STORE', _sid: 's', mfaVerifiedSids: ['s'] } as never), false);
  assert.equal(canEditPrices(null), false);
});

test('B3 Save: refusals carry the plain AR/EN message and change nothing', async () => {
  const above = saveReq({ body: { prices: changed((t) => (t.r6.unitB2b = 5001)) } });
  const r = await savePrices(above.req);
  assert.equal(r.status, 422);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const j = await r.json();
  assert.equal(j.code, 'PRICE_INVALID');
  assert.deepEqual(j.issues[0], { code: 'B2B_ABOVE_B2C', key: 'r6', field: 'unitB2b', message: PRICE_ISSUE_COPY.B2B_ABOVE_B2C });
  assert.deepEqual(above.calls, []);
  const text = await savePrices(saveReq({ body: { prices: { ...changed(() => undefined), gas: { unit: '1000', install: 250, unitB2b: 1000, installB2b: 250 } } } }).req);
  assert.equal(text.status, 422);
  assert.equal((await text.json()).issues[0].code, 'NOT_WHOLE');
  const zero = await savePrices(saveReq({ body: { prices: changed((t) => { t.r16.unit = 0; t.r16.unitB2b = 0; }) } }).req);
  assert.equal((await zero.json()).issues[0].code, 'CONTROLLER_ZERO');
  // a page loaded before someone else's save must reload instead of undoing it
  const stale = await savePrices(saveReq({ body: { prices: changed((t) => (t.r16.unit = 9100)), basis: '2026-12-01T00:00:00.000Z' } }).req);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, 'STALE');
});

test('B3 Save: over 50% asks for a confirmation first; nothing changed is a no-op', async () => {
  const big = saveReq({ body: { prices: changed((t) => (t.lock.unit = 20_000)) } });
  const r = await savePrices(big.req);
  assert.equal(r.status, 409);
  const j = await r.json();
  assert.equal(j.code, 'CONFIRM_BIG_CHANGE');
  assert.deepEqual(j.message, PRICES_V.confirmLine);
  assert.deepEqual(j.changes, [{ key: 'lock', field: 'unit', from: 10_000, to: 20_000 }]);
  assert.deepEqual(big.calls, []);
  const confirmed = saveReq({ body: { prices: changed((t) => (t.lock.unit = 20_000)), confirm: true } });
  assert.equal((await savePrices(confirmed.req)).status, 200);
  assert.equal(confirmed.calls.filter((c) => c[0] === 'create').length, 1);
  const same = saveReq({ body: { prices: asDoc(SHEET_PRICES) } });
  const none = await savePrices(same.req);
  assert.equal(none.status, 200);
  assert.equal((await none.json()).code, 'NO_CHANGE');
  assert.deepEqual(same.calls, []);
});

test('B3/B4 Save: controllers installation forced to 0, one history row per change by the person, then the sync', async () => {
  const s = saveReq({ body: { prices: changed((t) => { t.r16.unit = 9100; t.r16.install = 750; t.r16.installB2b = 500; t.ir.installB2b = 300; }), basis: '2026-12-07T10:00:00.000Z' } });
  const r = await savePrices(s.req);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const j = await r.json();
  assert.equal(j.code, 'SAVED');
  assert.equal(j.changes, 2);
  const [op, slug, data] = s.calls[0] as [string, string, PriceTable];
  assert.deepEqual([op, slug], ['updateGlobal', 'price-list']);
  assert.deepEqual(data.r16, { unit: 9100, install: 0, unitB2b: 7000, installB2b: 0 });
  assert.deepEqual(s.calls.filter((c) => c[0] === 'create'), [
    ['create', 'price-changes', { item: 'r16', list: 'b2c', part: 'unit', oldValue: 9000, newValue: 9100, by: 7 }],
    ['create', 'price-changes', { item: 'ir', list: 'b2b', part: 'install', oldValue: 400, newValue: 300, by: 7 }],
  ]);
  // then the controllers' and packages' published prices follow (same request)
  assert.deepEqual(s.calls.filter((c) => c[0] === 'find').map((c) => c[1]), ['catalog-controllers', 'catalog-packages']);
});

test('source: the Save is guarded and transactional, the packages hook and read-only prices are in place, the page is wired', () => {
  const ep = read('endpoints/prices.ts');
  assert.match(ep, /const g = guard\(req, 'content\.edit'\);\n {2}if \(g\) return g;\n {2}if \(!canEditPrices\(/);
  assert.match(ep, /const after = withControllerInstallZero\(priceTableFromInput\(b\.prices\)\);/);
  assert.match(ep, /initTransaction\(req\)/);
  assert.match(ep, /if \(own\) await commitTransaction\(req\);/);
  assert.match(ep, /if \(own\) await killTransaction\(req\);/);
  assert.doesNotMatch(ep, /pricing-sheet/);
  const site = read('collections/SiteContent.ts');
  assert.match(site, /hooks: \{ \.\.\.hooks\('catalog_package'\), beforeChange: \[packagePriceHook, siteContentBeforeChange\] \}/);
  assert.match(site, /\{ name: 'priceEgp', label: PACKAGE_F\.price\.label, type: 'number', required: true, validate: intIn\(1000, 1_000_000, 'Price \(EGP\)'\), access: \{ update: \(\) => false \}, admin: \{ readOnly: true, description: PACKAGE_F\.price\.help \} \}/);
  assert.match(site, /\{ name: 'priceEgp', label: CONTROLLER_STORE_F\.price\.label, [^\n]*access: \{ update: \(\) => false \}, admin: \{ width: '50%', readOnly: true, description: CONTROLLER_STORE_F\.price\.help \} \}/);
  const config = read('payload.config.ts');
  assert.match(config, /prices: \{ Component: '\/components\/admin\/PricesView#PricesView', path: '\/prices', exact: true \}/);
  assert.match(config, /\.\.\.priceEndpoints/);
  assert.match(read('app/(payload)/admin/importMap.js'), /"\/components\/admin\/PricesView#PricesView": PricesView_/);
  const ui = read('components/admin/PricesEditor.tsx') + read('components/admin/PricesView.tsx');
  for (const id of ['prices-table', 'prices-save', 'prices-confirm', 'prices-error', 'prices-packages', 'prices-history', 'price-sheet-b2c', 'price-sheet-b2b']) assert.ok(ui.includes(`"${id}"`) || ui.includes(`'${id}'`), id);
  assert.match(ui, /data-testid=\{`price-\$\{k\}-\$\{f\}`\}|const id = `price-\$\{k\}-\$\{f\}`;/);
  assert.match(ui, /data-testid=\{`package-total-\$\{pkg\.id\}-b2c`\}/);
  assert.match(ui, /const sheet = \(tier: 'b2c' \| 'b2b'\) => priceSheetHref\(tier, lang\);/);
  assert.equal(priceSheetHref('b2b', 'en'), '/admin/price-sheet?tier=b2b&lang=en');
  // B2B numbers live in the admin only: the page, its Save and the sync never import the sheet module
  for (const f of ['components/admin/PricesEditor.tsx', 'components/admin/PricesView.tsx', 'lib/pricing-sync.ts', 'lib/pricing.ts']) assert.doesNotMatch(read(f), /pricing-sheet/, f);
});
