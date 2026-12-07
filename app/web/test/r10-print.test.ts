import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { days } from '../src/lib/count.ts';
import { priceTableFrom, type PriceList } from '../src/lib/pricing.ts';
import { SHEET_PACKAGE_TOTALS, SHEET_PRICES } from '../src/lib/pricing-sheet.ts';
import { isPrintPath, PRINT_HEADERS, priceSheetHref, quoteHref } from '../src/lib/print-paths.ts';
import {
  autoPrint, buildPriceSheet, buildQuote, builtInSheetPackages, lastUpdated, orderRef, printAccess, printLang, sheetPackagesFrom, sheetTier,
  type QuoteOrder,
} from '../src/lib/print.ts';

const SRC = new URL('../src/', import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, SRC), 'utf8');

// the published packages as the database holds them (catalog-packages: key, name pair, quantity, model)
const item = (key: string, quantity = 1, model?: string) => ({ key, nameAr: `${key} ع`, nameEn: `${key} en`, quantity, ...(model ? { model } : {}) });
const base = (r16: number) => [item('controller', r16, '16r'), item('alexa'), item('ir'), item('gas'), item('panel')];
const DOCS = [
  { packageId: 'essential', nameAr: 'Essential', nameEn: 'Essential', active: true, items: base(1) },
  { packageId: 'plus', nameAr: 'Plus', nameEn: 'Plus', active: true, items: base(2) },
  { packageId: 'premium', nameAr: 'Premium', nameEn: 'Premium', active: true, items: [...base(2), item('lock')] },
];
// the stored price-list global (one group per item, the four numbers)
const STORED = priceTableFrom(JSON.parse(JSON.stringify(SHEET_PRICES)));
const sheet = (tier: PriceList, lang: 'ar' | 'en' = 'en') => buildPriceSheet({ table: STORED, packages: sheetPackagesFrom(DOCS)!, tier, lang, updatedAt: '2026-12-07T10:00:00.000Z' });

const B2B_ONLY = [7000, 4350, 4000, 14000, 23400, 30400, 42900];
const B2C_ONLY = [9000, 5000, 18000, 25400, 34400, 46900];
const numbersIn = (v: unknown): number[] => JSON.stringify(v).match(/\d+/g)!.map(Number);

test('E1: the sheet builder gives exactly the official package totals on each list', () => {
  for (const tier of ['b2c', 'b2b'] as const) {
    const s = sheet(tier);
    assert.deepEqual(s.packages.map((p) => p.id), ['premium', 'plus', 'essential'], 'the order of the official sheets');
    for (const p of s.packages) assert.equal(p.total, SHEET_PACKAGE_TOTALS[p.id][tier], `${tier} ${p.id}`);
  }
  assert.deepEqual(sheet('b2c').packages.map((p) => p.total), [46_900, 34_400, 25_400]);
  assert.deepEqual(sheet('b2b').packages.map((p) => p.total), [42_900, 30_400, 23_400]);
  // the built-in compositions (the fallback when nothing is published) give the same totals
  assert.deepEqual(buildPriceSheet({ table: STORED, packages: builtInSheetPackages(), tier: 'b2b', lang: 'ar' }).packages.map((p) => p.total), [42_900, 30_400, 23_400]);
});

test('E1: page 2 rows, package cells, totals and the three controllers match the reference sheets', () => {
  const c = sheet('b2c');
  assert.deepEqual(c.rows.map((r) => r.key), ['r16', 'alexa', 'ir', 'gas', 'lock', 'panel']);
  const row = (k: string) => c.rows.find((r) => r.key === k)!;
  assert.deepEqual([row('r16').unit, row('r16').install], [9000, 0]);
  assert.deepEqual(row('r16').cells, [{ qty: 2, amount: 18_000 }, { qty: 2, amount: 18_000 }, { qty: 1, amount: 9000 }]);
  assert.deepEqual(row('alexa').cells.map((x) => x?.amount), [5650, 5650, 5650]);
  assert.deepEqual(row('lock').cells, [{ qty: 1, amount: 12_500 }, null, null]);
  assert.deepEqual(row('panel').cells.map((x) => x?.amount), [7500, 7500, 7500]);
  // page 1: every card lists every row; the lock is "not included" in Plus and Essential
  assert.deepEqual(c.packages[1]!.items.map((i) => [i.key, i.qty]), [['r16', 2], ['alexa', 1], ['ir', 1], ['gas', 1], ['lock', null], ['panel', 1]]);
  assert.deepEqual(c.controllers.map((x) => [x.key, x.unit]), [['r4', 4500], ['r6', 5000], ['r16', 9000]]);
  const b = sheet('b2b');
  assert.deepEqual(b.controllers.map((x) => [x.key, x.unit]), [['r4', 4000], ['r6', 4350], ['r16', 7000]]);
  assert.deepEqual(b.rows.find((r) => r.key === 'r16')!.cells.map((x) => x?.amount), [14_000, 14_000, 7000]);
  assert.deepEqual(c.packageModels, ['16r']);
  assert.deepEqual(c.missing, []);
  assert.equal(c.updatedAt, '2026-12-07T10:00:00.000Z');
  // names come from the published packages, in the sheet language
  assert.equal(sheet('b2c', 'ar').rows[0]!.name, 'controller ع');
});

test('E1: a customer sheet never contains a contractor-only number or field, and the other way round', () => {
  const c = sheet('b2c');
  const b = sheet('b2b');
  for (const n of B2B_ONLY) assert.ok(!numbersIn(c).includes(n), `B2C sheet must not contain ${n}`);
  for (const n of B2C_ONLY) assert.ok(!numbersIn(b).includes(n), `B2B sheet must not contain ${n}`);
  assert.doesNotMatch(JSON.stringify(c), /B2b|b2b/);
  // even with B2B numbers that exist nowhere else, the B2C model stays clean
  const odd = priceTableFrom({ ...SHEET_PRICES, r6: { ...SHEET_PRICES.r6, unitB2b: 4321 } });
  assert.ok(!numbersIn(buildPriceSheet({ table: odd, packages: builtInSheetPackages(), tier: 'b2c', lang: 'en' })).includes(4321));
});

test('E1: inputs, fallbacks and fail-closed cases', () => {
  assert.equal(sheetTier('b2b'), 'b2b');
  assert.equal(sheetTier('B2B'), 'b2c');
  assert.equal(sheetTier(undefined), 'b2c');
  assert.equal(printLang('en', 'ar'), 'en');
  assert.equal(printLang(undefined, 'en'), 'en');
  assert.equal(printLang('fr', undefined), 'ar');
  assert.equal(autoPrint(undefined), true);
  assert.equal(autoPrint('0'), false);
  // hidden or broken packages are skipped; nothing usable → null (the view then uses the built-in compositions)
  assert.deepEqual(sheetPackagesFrom([{ ...DOCS[0], active: false }, { packageId: 'nope', items: base(1) }]), null);
  // a controller item without a model cannot be priced: the sheet refuses (fail closed)
  const broken = sheetPackagesFrom([{ ...DOCS[0], items: [item('controller', 1), item('alexa')] }])!;
  assert.throws(() => buildPriceSheet({ table: STORED, packages: broken, tier: 'b2c', lang: 'en' }), /PACKAGE_ITEM_UNPRICED/);
  // an unpriced list (not seeded yet) is reported, so the page warns and does not print by itself
  assert.ok(buildPriceSheet({ table: priceTableFrom(null), packages: builtInSheetPackages(), tier: 'b2b', lang: 'en' }).missing.includes('r16'));
  assert.equal(lastUpdated('2026-12-01T00:00:00Z', null, '2026-12-07T09:00:00Z'), '2026-12-07T09:00:00.000Z');
  assert.equal(lastUpdated(null, undefined), null);
});

const ORDER: QuoteOrder = {
  code: 'ORD-2026-ABC123',
  customerType: 'contractor',
  name: 'TEST R10',
  phone: '+201000000101',
  items: [
    { kind: 'controller', model: '16r', qty: 6, unitEgp: 7000, lineEgp: 42_000 },
    { kind: 'package', packageId: 'plus', qty: 1, unitEgp: 30_400, lineEgp: 30_400 },
  ],
  subtotalEgp: 72_400,
  discountEgp: 400,
  deliveryEgp: 150,
  totalEgp: 72_150,
  discountStatus: 'approved',
  quoteValidDays: 14,
  payment: 'cod',
};
const STORE = { cod: true, vodafoneCash: true, instapay: false, vodafoneNumber: '01000000000', instapayHandle: 'otonom@instapay' };
const CONTRACTOR = { companyName: 'TEST شركة R10', contactName: 'TEST مسؤول', mobile: '+201000000101' };

test('E2: the quote uses the order snapshot: lines, subtotal, approved discount, delivery, total', () => {
  const q = buildQuote({ order: ORDER, contractor: CONTRACTOR, store: STORE, lang: 'en' });
  assert.equal(q.blocked, false);
  if (q.blocked) return;
  assert.deepEqual(q.lines.map((l) => [l.kind, l.name, l.qty, l.unit, l.total]), [['controller', '16R controller', 6, 7000, 42_000], ['package', 'Plus package', 1, 30_400, 30_400]]);
  assert.equal(q.lines[0]!.note, null);
  assert.equal(q.lines[1]!.note, 'Includes supply and integration');
  assert.deepEqual([q.subtotal, q.discount, q.delivery, q.total], [72_400, 400, 150, 72_150]);
  assert.deepEqual(q.party, { kind: 'contractor', company: 'TEST شركة R10', contact: 'TEST مسؤول', mobile: '+201000000101' });
  assert.equal(q.validity, 'Valid for 14 days');
  assert.deepEqual(q.methods, [{ value: 'cod', label: 'Cash on delivery', detail: null }, { value: 'vodafone_cash', label: 'Vodafone Cash', detail: '01000000000' }]);
  const ar = buildQuote({ order: ORDER, contractor: CONTRACTOR, store: STORE, packageNames: { plus: { ar: 'بلس', en: 'Plus' } }, lang: 'ar' });
  assert.ok(!ar.blocked);
  if (ar.blocked) return;
  assert.equal(ar.lines[1]!.name, 'باقة بلس');
  assert.equal(ar.lines[1]!.note, 'شامل التوريد والتركيب');
  assert.equal(ar.lines[0]!.name, 'كنترولر 16R');
  assert.equal(ar.validity, 'العرض ساري لمدة 14 يوم');
  // never the live list: the snapshot prices stay whatever the price list says today
  assert.ok(!numbersIn(q.lines).includes(9000));
});

test('E2: the discount line only when approved, the validity line only when set, blocked while pending', () => {
  const pending = buildQuote({ order: { ...ORDER, discountStatus: 'pending', discountEgp: 0, totalEgp: 72_550 }, lang: 'ar' });
  assert.deepEqual(pending, { blocked: true, code: 'ORD-2026-ABC123' });
  for (const discountStatus of ['none', 'rejected']) {
    const q = buildQuote({ order: { ...ORDER, discountStatus, discountEgp: 0, totalEgp: 72_550 }, lang: 'en' });
    assert.ok(!q.blocked && q.discount === null && q.total === 72_550, discountStatus);
  }
  const approvedZero = buildQuote({ order: { ...ORDER, discountEgp: 0 }, lang: 'en' });
  assert.ok(!approvedZero.blocked && approvedZero.discount === null);
  const noValidity = buildQuote({ order: { ...ORDER, quoteValidDays: null }, lang: 'ar' });
  assert.ok(!noValidity.blocked && noValidity.validity === null);
  // Arabic counting for the days (lib/count.ts): 1 يوم · 2 يومين · 3–10 أيام · 11+ يوم
  assert.deepEqual([1, 2, 7, 10, 30].map((n) => days(n, 'ar')), ['1 يوم', '2 يومين', '7 أيام', '10 أيام', '30 يوم']);
  assert.equal(days(1, 'en'), '1 day');
  const seven = buildQuote({ order: { ...ORDER, quoteValidDays: 7 }, lang: 'ar' });
  assert.ok(!seven.blocked && seven.validity === 'العرض ساري لمدة 7 أيام');
});

test('E2: a customer order, an older order (controller lines only) and the payment-method fallback', () => {
  const old = buildQuote({
    order: { code: 'ORD-2026-OLD001', name: 'TEST R10', phone: '+201000000100', items: [{ model: '4r', qty: 2, unitEgp: 4500, lineEgp: 9000 }], subtotalEgp: 9000, deliveryEgp: 0, totalEgp: 9000, payment: 'instapay' },
    store: { cod: false, vodafoneCash: false, instapay: false },
    lang: 'en',
  });
  assert.ok(!old.blocked);
  if (old.blocked) return;
  assert.deepEqual(old.party, { kind: 'customer', company: null, contact: 'TEST R10', mobile: '+201000000100' });
  assert.deepEqual(old.lines.map((l) => [l.kind, l.name, l.total]), [['controller', '4R controller', 9000]]);
  assert.equal(old.discount, null);
  assert.equal(old.validity, null);
  assert.deepEqual(old.methods.map((m) => m.value), ['instapay'], 'nothing enabled: the order’s own method');
  // the contractor is shown only for a contractor order
  const customer = buildQuote({ order: { ...ORDER, customerType: 'customer' }, contractor: CONTRACTOR, lang: 'en' });
  assert.ok(!customer.blocked && customer.party.company === null && customer.party.contact === 'TEST R10');
});

test('E: access — signed-in staff with MFA only; the quote also needs the orders permission', () => {
  const mfa = (role: string) => ({ id: 1, role, _sid: 's1', mfaVerifiedSids: ['s1'] });
  assert.equal(printAccess(null, 'sheet'), 'login');
  assert.equal(printAccess({ id: 1, role: 'OWNER', _sid: 's1', mfaVerifiedSids: [] }, 'sheet'), 'login', 'MFA not verified for this session');
  assert.equal(printAccess(mfa('CUSTOMER'), 'sheet'), 'forbidden');
  for (const role of ['OWNER', 'ADMIN', 'ENGINEER', 'STORE', 'EDITOR', 'SALES']) assert.equal(printAccess(mfa(role), 'sheet'), 'ok', role);
  for (const role of ['OWNER', 'ADMIN', 'SALES']) assert.equal(printAccess(mfa(role), 'quote'), 'ok', role);
  for (const role of ['ENGINEER', 'STORE', 'EDITOR']) assert.equal(printAccess(mfa(role), 'quote'), 'forbidden', role);
  assert.deepEqual(orderRef('42'), { id: 42 });
  assert.deepEqual(orderRef('ORD-2026-ABC123'), { code: 'ORD-2026-ABC123' });
  for (const bad of ['', '1;drop', '../1', 'ORD-2026-abc', undefined]) assert.equal(orderRef(bad), null);
});

test('E: source checks — private + noindex headers, the access guard, bare pages, A4 print CSS, no public link', () => {
  assert.deepEqual(PRINT_HEADERS, { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
  for (const p of ['/admin/price-sheet', '/admin/quote']) assert.ok(isPrintPath(p), p);
  for (const p of ['/admin', '/admin/prices', '/admin/quotes', '/ar/price-sheet']) assert.ok(!isPrintPath(p), p);
  assert.equal(priceSheetHref('b2b', 'en'), '/admin/price-sheet?tier=b2b&lang=en');
  assert.equal(quoteHref(7, 'ar'), '/admin/quote?order=7&lang=ar');

  const proxy = read('proxy.ts');
  assert.match(proxy, /import \{ isPrintPath, PRINT_HEADERS \} from '\.\/lib\/print-paths\.ts'/);
  assert.match(proxy, /if \(isPrintPath\(request\.nextUrl\.pathname\)\) for \(const \[name, value\] of Object\.entries\(PRINT_HEADERS\)\) response\.headers\.set\(name, value\);/);
  // no session cookie → the proxy sends /admin/* (these pages included) to the staff sign-in
  assert.match(proxy, /adminPathRequiresSessionCookie\(request\.nextUrl\.pathname/);

  const config = read('payload.config.ts');
  assert.match(config, /priceSheet: \{ Component: '\/admin-ui\/print\/PriceSheetView#PriceSheetView', path: '\/price-sheet', exact: true \}/);
  assert.match(config, /orderQuote: \{ Component: '\/admin-ui\/print\/QuoteView#QuoteView', path: '\/quote', exact: true \}/);
  const importMap = read('app/(payload)/admin/importMap.js');
  assert.match(importMap, /"\/admin-ui\/print\/PriceSheetView#PriceSheetView": PriceSheetView_/);
  assert.match(importMap, /"\/admin-ui\/print\/QuoteView#QuoteView": QuoteView_/);

  const sheetView = read('admin-ui/print/PriceSheetView.tsx');
  const quoteView = read('admin-ui/print/QuoteView.tsx');
  assert.match(sheetView, /printAccess\(req\.user as Parameters<typeof printAccess>\[0\], 'sheet'\);\s+if \(access === 'login'\) redirect\(STAFF_SIGN_IN\);\s+if \(access !== 'ok'\) return/);
  assert.match(quoteView, /printAccess\(req\.user as Parameters<typeof printAccess>\[0\], 'quote'\);\s+if \(access === 'login'\) redirect\(STAFF_SIGN_IN\);\s+if \(access !== 'ok'\) return/);
  for (const view of [sheetView, quoteView]) {
    assert.doesNotMatch(view, /DefaultTemplate|StaffShell|AdminPage/, 'a bare page: no admin menu or top bar');
    assert.match(view, /overrideAccess: false/, 'reads as the signed-in user');
  }
  // the sheet reads the database (never the seed constants); the quote reads the order, never the live list
  assert.match(sheetView, /findGlobal\(\{ slug: 'price-list'/);
  assert.match(sheetView, /collection: 'price-changes', sort: '-createdAt'/);
  assert.match(sheetView, /collection: 'catalog-packages', where: \{ _status: \{ equals: 'published' \} \}/);
  assert.doesNotMatch(sheetView + read('lib/print.ts'), /pricing-sheet|SHEET_PRICES|SHEET_PACKAGE_TOTALS/);
  assert.doesNotMatch(quoteView, /price-list|priceTableFrom/);
  assert.match(quoteView, /if \(order\.discountStatus === 'pending'\)/);

  const frame = read('admin-ui/print/PrintFrame.tsx');
  assert.match(frame, /@page \{ size: A4 portrait; margin: 0; \}/);
  assert.match(frame, /src="\/brand\/otonom\/assets\/svg\/wordmark_only_dark\.svg"/);
  assert.match(frame, /src="\/brand\/otonom\/assets\/svg\/primary_light\.svg"/);
  const css = read('admin-ui/print/print.css');
  assert.match(css, /@media print \{/);
  assert.match(css, /\.otp-page \{ width: 210mm; margin: 0; box-shadow: none; break-after: page; \}/);
  assert.match(css, /\.otp-print-bar, \.otp-print-alert \{ display: none !important; \}/);
  // the stylesheet loads with the whole admin: every rule is scoped to the print root, and every class has its own
  // `otp-` prefix (the admin already uses .otn-page, .otn-card, .otn-eyebrow, ...); the page box lives in the views only
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media print \{/, '');
  assert.doesNotMatch(rules, /@page/);
  const selectors = rules.match(/(?<=^|\})\s*[^{}@]+(?=\{)/g)!.flatMap((s) => s.replace(/\([^()]*\)/g, (m) => m.replaceAll(',', ';')).split(','));
  for (const selector of selectors.map((s) => s.trim()).filter(Boolean)) {
    assert.match(selector, /^(html|body):has\(\.otp-print\)$|^\.otp-/, selector);
    assert.doesNotMatch(selector, /\.otn-(?!btn)/, selector);
  }
  const bar = read('admin-ui/print/PrintBar.tsx');
  assert.match(bar, /if \(w\.__otnPrinted\) return;/);
  assert.match(bar, /window\.print\(\)/);

  // nothing on the public site links to (or imports) the printable pages
  const slash = (f: string) => f.split('\\').join('/');
  const publicFiles = [
    ...readdirSync(new URL('app/(site)/', SRC), { recursive: true }).map((f) => `app/(site)/${slash(String(f))}`),
    ...readdirSync(new URL('components/', SRC), { recursive: true }).map((f) => `components/${slash(String(f))}`).filter((f) => !f.startsWith('components/admin/')),
  ].filter((f) => /\.(tsx?|css)$/.test(f));
  assert.ok(publicFiles.length > 20);
  for (const rel of publicFiles) assert.doesNotMatch(read(rel), /price-sheet|\/admin\/quote|print-paths|admin-ui\/print/, rel);
});
