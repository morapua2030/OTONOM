// R10 (C, management 2026-12-07): contractors in the admin — mobile rules, the delete rule, this year's confirmed
// total, the owner's CSV, access and the menu. Pure functions and source checks only (no database).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STAFF_ROLES } from '@otonom/domain';
import {
  cairoYear,
  confirmedYearTotal,
  CONTRACTOR_CSV_HEAD,
  contractorChangedFields,
  contractorDeleteRefusal,
  contractorEmailValid,
  contractorMobileError,
  normaliseContractorEmail,
  normaliseContractorMobile,
} from '../src/lib/contractors.ts';
import { egyptianMobile } from '../src/lib/leads.ts';
import { validateOrder } from '../src/lib/store.ts';
import { CONTRACTOR_V, PAGE } from '../src/admin-ui/copy.ts';
import { menuFor } from '../src/admin-ui/nav-model.ts';
import { PUBLIC_HOST_ENDPOINTS } from '../src/lib/deployment.ts';
import {
  Contractors,
  contractorErrorMessages,
  refuseContractorDeleteWithOrders,
  stampContractorCreatedBy,
  validateContractorEmail,
  validateContractorMobile,
} from '../src/collections/Contractors.ts';
import { contractorsCsv } from '../src/endpoints/contractors.ts';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const staff = (role: string) => ({ id: 7, role, _sid: 's1', mfaVerifiedSids: ['s1'] });
const fakeReq = (lang: 'ar' | 'en', counts: number[] = [], seen: Any[] = []) =>
  ({
    i18n: { language: lang },
    user: staff('SALES'),
    payload: {
      count: async (args: Any) => {
        seen.push(args);
        return { totalDocs: counts.shift() ?? 0 };
      },
    },
  }) as Any;

// ---------------- C1: mobile and e-mail ----------------

test('C1 mobile: every form people type is stored as +20… (the same form as orders and bookings)', () => {
  for (const typed of ['01012345678', '010 1234 5678', '010-1234-5678', '+20 10 1234 5678', '00201012345678', '201012345678', '٠١٠١٢٣٤٥٦٧٨', ' 01012345678 ']) {
    assert.equal(normaliseContractorMobile(typed), '+201012345678', typed);
  }
  // the very same normaliser as the online order form
  const order = validateOrder({ name: 'TEST', phone: '010 1234 5678', governorate: 'giza', area: 'x', address: 'y', payment: 'cod', locale: 'ar', consent: true, idempotencyKey: 'test-r10-contractor-0001', lines: [{ model: '16r', qty: 1 }] }, { methods: { cod: true } } as Any);
  assert.ok(order.ok && order.value.phone === normaliseContractorMobile('010 1234 5678'));
  assert.equal(egyptianMobile('01512345678'), normaliseContractorMobile('015 1234 5678'));
  // not an Egyptian mobile: left as typed (trimmed) so the check below explains it
  assert.equal(normaliseContractorMobile(' 0221234567 '), '0221234567');
  assert.equal(normaliseContractorMobile(undefined), undefined);
});

test('C1 mobile: required, Egyptian only (010 / 011 / 012 / 015 + 8 digits)', () => {
  assert.equal(contractorMobileError(''), 'REQUIRED');
  assert.equal(contractorMobileError('   '), 'REQUIRED');
  assert.equal(contractorMobileError(null), 'REQUIRED');
  assert.equal(contractorMobileError(undefined), 'REQUIRED');
  for (const bad of ['0221234567', '01312345678', '0101234567', '010123456789', '+1 202 555 0100', 'abc']) assert.equal(contractorMobileError(bad), 'INVALID', bad);
  for (const ok of ['01012345678', '01112345678', '01212345678', '01512345678', '+201012345678']) assert.equal(contractorMobileError(ok), null, ok);
});

test('C1 mobile check on save: plain AR/EN messages, and a duplicate mobile (other contractor) is refused', async () => {
  assert.equal(await validateContractorMobile('', { req: fakeReq('ar') } as Any), CONTRACTOR_V.mobileRequired.ar);
  assert.equal(await validateContractorMobile('0221234567', { req: fakeReq('en') } as Any), CONTRACTOR_V.mobileInvalid.en);
  // free mobile on create
  const seen: Any[] = [];
  assert.equal(await validateContractorMobile('010 1234 5678', { req: fakeReq('ar', [0], seen) } as Any), true);
  assert.deepEqual(seen[0].where, { mobile: { equals: '+201012345678' } }, 'looked up in the stored form');
  assert.equal(seen[0].collection, 'contractors');
  // taken by another contractor
  assert.equal(await validateContractorMobile('01012345678', { req: fakeReq('ar', [1]) } as Any), CONTRACTOR_V.mobileTaken.ar);
  assert.equal(await validateContractorMobile('01012345678', { req: fakeReq('en', [1]) } as Any), CONTRACTOR_V.mobileTaken.en);
  // editing a contractor: its own row does not count
  const own: Any[] = [];
  assert.equal(await validateContractorMobile('+201012345678', { id: 5, req: fakeReq('en', [0], own) } as Any), true);
  assert.deepEqual(own[0].where, { and: [{ mobile: { equals: '+201012345678' } }, { id: { not_equals: 5 } }] });
});

test('C1 e-mail: optional, trimmed and lower-cased, and checked when given', () => {
  assert.equal(normaliseContractorEmail('  Sales@Example.COM '), 'sales@example.com');
  assert.equal(normaliseContractorEmail('   '), null);
  for (const ok of [null, undefined, '', 'a@b.co', 'sales@otonom-test.com']) assert.equal(contractorEmailValid(ok), true, String(ok));
  for (const bad of ['a@b', 'no-at.com', 'a b@c.com', 'a@b.c']) assert.equal(contractorEmailValid(bad), false, bad);
  const req = { i18n: { language: 'ar' }, payload: { config: {} }, t: (k: string) => k } as Any;
  assert.equal(validateContractorEmail('a@b', { req, maxLength: 120 } as Any), CONTRACTOR_V.emailInvalid.ar);
  assert.equal(validateContractorEmail('a@b.co', { req, maxLength: 120 } as Any), true);
  assert.notEqual(validateContractorEmail(`${'a'.repeat(64)}@${'b'.repeat(60)}.com`, { req, maxLength: 120 } as Any), true, 'over 120 characters');
});

test('C1 type labels: مقاول / تاجر / شركة تطوير / تاني (stored values unchanged)', () => {
  const type = Contractors.fields.find((f: Any) => f.name === 'type') as Any;
  assert.deepEqual(type.options.map((o: Any) => [o.value, o.label.ar, o.label.en]), [
    ['contractor', 'مقاول', 'Contractor'],
    ['trader', 'تاجر', 'Trader'],
    ['developer', 'شركة تطوير', 'Developer'],
    ['other', 'تاني', 'Other'],
  ]);
});

test('C1 createdBy: stamped with the staff user id on create only', () => {
  const created = stampContractorCreatedBy({ data: { companyName: 'TEST' }, req: { user: { id: 42 } }, operation: 'create' } as Any) as Any;
  assert.equal(created.createdBy, '42');
  const updated = stampContractorCreatedBy({ data: { companyName: 'TEST' }, req: { user: { id: 43 } }, operation: 'update' } as Any) as Any;
  assert.equal(updated.createdBy, undefined);
});

test('the stored fields are exactly the migration\'s (names, types, required, unique, defaults)', () => {
  const flat: Any[] = [];
  const walk = (fields: Any[]) => fields.forEach((f) => (f.type === 'row' || f.type === 'collapsible' ? walk(f.fields) : f.type !== 'ui' && flat.push(f)));
  walk(Contractors.fields as Any[]);
  assert.deepEqual(
    flat.map((f) => [f.name, f.type, !!f.required, !!f.unique, f.defaultValue ?? null]),
    [
      ['companyName', 'text', true, false, null],
      ['contactName', 'text', false, false, null],
      ['mobile', 'text', true, true, null],
      ['email', 'text', false, false, null],
      ['type', 'select', true, false, 'contractor'],
      ['governorate', 'select', false, false, null],
      ['area', 'text', false, false, null],
      ['address', 'textarea', false, false, null],
      ['notes', 'textarea', false, false, null],
      ['active', 'checkbox', false, false, true],
      ['ordersCount', 'number', false, false, 0],
      ['lastOrderAt', 'date', false, false, null],
      ['createdBy', 'text', false, false, null],
    ],
  );
});

// ---------------- C2: list ----------------

test('C2 list: columns, search by company / name / mobile, call + WhatsApp only for a valid number (as on bookings)', () => {
  assert.deepEqual(Contractors.admin?.defaultColumns, ['companyName', 'contactName', 'mobile', 'type', 'ordersCount', 'lastOrderAt']);
  assert.deepEqual(Contractors.admin?.listSearchableFields, ['companyName', 'contactName', 'mobile']);
  const src = read('collections/Contractors.ts');
  assert.match(src, /Cell: '\/admin-ui\/leads\/cells#PhoneCell'/, 'the bookings phone cell (buttons only for a valid stored mobile)');
  assert.match(src, /'\/admin-ui\/leads\/LeadSummary#ContactButtons', clientProps: \{ phoneField: 'mobile'/, 'the bookings call / WhatsApp buttons on one contractor');
  assert.match(read('admin-ui/leads/LeadSummary.tsx'), /fields\?\.\[phoneField\]\?\.value/);
  assert.equal(Contractors.admin?.description, PAGE.contractors.line);
  assert.deepEqual(PAGE.contractors.line, { ar: 'المقاولين والتجار وطلبياتهم.', en: 'Contractors, traders and their orders.' });
});

// ---------------- C3: one contractor ----------------

test('C3 confirmed total this year: confirmed + shipped + delivered of this Cairo year only', () => {
  const now = new Date('2026-12-07T10:00:00Z');
  const orders = [
    { status: 'CONFIRMED', totalEgp: 72000, createdAt: '2026-03-01T10:00:00Z' },
    { status: 'SHIPPED', totalEgp: 14000, createdAt: '2026-11-30T10:00:00Z' },
    { status: 'DELIVERED', totalEgp: 9000, createdAt: '2026-01-01T00:30:00+02:00' }, // 00:30 Cairo on 1 Jan → this year
    { status: 'NEW', totalEgp: 5000, createdAt: '2026-12-01T10:00:00Z' },
    { status: 'CANCELLED', totalEgp: 4000, createdAt: '2026-12-01T10:00:00Z' },
    { status: 'DELIVERED', totalEgp: 30000, createdAt: '2025-12-31T21:30:00Z' }, // 23:30 Cairo on 31 Dec 2025 → last year
    { status: 'CONFIRMED', totalEgp: null, createdAt: '2026-05-01T10:00:00Z' },
  ];
  assert.equal(cairoYear('2025-12-31T22:30:00Z'), 2026);
  assert.equal(confirmedYearTotal(orders, now), 72000 + 14000 + 9000);
  assert.equal(confirmedYearTotal([], now), 0);
});

test('C3 orders block: guarded endpoint (orders readers only), newest first, «مش متاح لدورك» for other roles, new-order link', () => {
  const ep = read('endpoints/contractors.ts');
  assert.match(ep, /path: '\/contractor-orders\/:id',\n\s+method: 'get',\n\s+handler: async \(req\) => \{\n\s+const g = guard\(req, 'leads\.read'\);\n\s+if \(g\) return g;/);
  assert.match(ep, /sort: '-createdAt'/);
  assert.match(ep, /overrideAccess: false,\n\s+user: req\.user,/, 'orders read with the person\'s own access');
  const ui = read('admin-ui/contractors/ContractorOrders.tsx');
  for (const id of ['contractor-orders', 'contractor-year-total', 'contractor-new-order']) assert.ok(ui.includes(`data-testid="${id}"`), id);
  assert.match(ui, /r\.status === 403\) return setState\(\{ kind: 'denied' \}\)/);
  assert.match(ui, /pick\(V\.notAllowed, lang\)/);
  assert.match(ui, /href=\{`\/admin\/new-order\?contractor=\$\{encodeURIComponent\(String\(id\)\)\}`\}/);
  assert.match(ui, /href=\{`\/admin\/collections\/orders\/\$\{encodeURIComponent\(String\(o\.id\)\)\}`\}/);
  assert.deepEqual(CONTRACTOR_V.notAllowed, { ar: 'مش متاح لدورك', en: 'Not available for your role' });
  assert.deepEqual(CONTRACTOR_V.yearTotal, { ar: 'إجمالي المؤكد السنة دي', en: 'Confirmed total this year' });
  assert.deepEqual(CONTRACTOR_V.newOrder, { ar: 'طلبية جديدة', en: 'New order' });
});

// ---------------- C4: access, delete rule, export ----------------

test('C4 delete rule (pure): only a contractor with exactly 0 orders can be deleted; anything else refuses', () => {
  assert.equal(contractorDeleteRefusal(0), null);
  assert.equal(contractorDeleteRefusal(1), 'HAS_ORDERS');
  assert.equal(contractorDeleteRefusal(25), 'HAS_ORDERS');
  assert.equal(contractorDeleteRefusal(Number.NaN), 'HAS_ORDERS', 'fails closed');
});

test('C4 delete hook: counts this contractor\'s orders and refuses with the plain AR/EN message', async () => {
  const seen: Any[] = [];
  await assert.doesNotReject(() => refuseContractorDeleteWithOrders({ id: 9, req: fakeReq('ar', [0], seen) } as Any) as Promise<void>);
  assert.deepEqual([seen[0].collection, seen[0].where], ['orders', { contractor: { equals: 9 } }]);
  await assert.rejects(() => refuseContractorDeleteWithOrders({ id: 9, req: fakeReq('ar', [3]) } as Any) as Promise<void>, (e: Any) => e.message === 'المقاول ده عليه طلبيات؛ اقفل "شغّال" بدل ما تمسحه.' && e.status === 409);
  await assert.rejects(() => refuseContractorDeleteWithOrders({ id: 9, req: fakeReq('en', [1]) } as Any) as Promise<void>, (e: Any) => e.message === 'This contractor has orders; switch off «Active» instead of deleting.');
  // the message survives the production error formatter
  assert.deepEqual(contractorErrorMessages({ error: { message: CONTRACTOR_V.hasOrders.en } } as Any), { response: { errors: [{ message: CONTRACTOR_V.hasOrders.en }] }, status: 409 });
  assert.equal(contractorErrorMessages({ error: { message: 'something else' } } as Any), undefined);
  assert.match(read('collections/Contractors.ts'), /beforeDelete: \[refuseContractorDeleteWithOrders\]/);
});

test('C4 access: read / add / edit for every staff role (MFA), delete for the owner only', () => {
  const src = read('collections/Contractors.ts');
  assert.match(src, /access: \{ read: staffOnly, create: staffOnly, update: staffOnly, delete: ownerOnly \}/);
  assert.match(src, /const ownerOnly = [^\n]*mfaOk\([^\n]*can\([^\n]*'leads\.export'\)/);
  const a = Contractors.access as Any;
  for (const role of STAFF_ROLES) {
    for (const op of ['read', 'create', 'update']) assert.equal(a[op]({ req: { user: staff(role) } }), true, `${role} ${op}`);
    assert.equal(a.delete({ req: { user: staff(role) } }), role === 'OWNER', `${role} delete`);
  }
  const noMfa = { id: 1, role: 'OWNER', _sid: 's1', mfaVerifiedSids: [] };
  for (const op of ['read', 'create', 'update', 'delete']) {
    assert.equal(a[op]({ req: { user: null } }), false, `anonymous ${op}`);
    assert.equal(a[op]({ req: { user: { id: 2, role: 'CUSTOMER' } } }), false, `customer ${op}`);
    assert.equal(!!a[op]({ req: { user: noMfa } }), false, `no MFA ${op}`);
  }
  assert.equal(Contractors.graphQL, false);
  // the computed fields are never written by a person
  for (const name of ['ordersCount', 'lastOrderAt', 'createdBy']) {
    const f = Contractors.fields.find((x: Any) => x.name === name) as Any;
    assert.equal(f.access.create(), false, name);
    assert.equal(f.access.update(), false, name);
  }
});

test('C4 CSV export: owner only (guard leads.export), audited, C1 fields + ordersCount + lastOrderAt, safe cells', () => {
  assert.deepEqual([...CONTRACTOR_CSV_HEAD], ['companyName', 'contactName', 'mobile', 'email', 'type', 'governorate', 'area', 'address', 'notes', 'active', 'ordersCount', 'lastOrderAt']);
  const csv = contractorsCsv([
    { companyName: 'TEST شركة R10', contactName: '=HYPERLINK("x")', mobile: '+201000000101', email: null, type: 'contractor', governorate: 'giza', area: 'Dokki', address: '1 St', notes: '@note', active: true, ordersCount: 2, lastOrderAt: '2026-12-07T10:00:00.000Z' },
    { companyName: 'TEST off', mobile: '+201000000102', type: 'trader', active: false },
  ]);
  assert.ok(csv.startsWith('﻿'), 'UTF-8 BOM for Excel');
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], CONTRACTOR_CSV_HEAD.map((h) => `"${h}"`).join(','));
  assert.equal(lines[1], `"TEST شركة R10","'=HYPERLINK(""x"")","'+201000000101","","contractor","giza","Dokki","1 St","'@note","yes","2","2026-12-07T10:00:00.000Z"`);
  assert.equal(lines[2], `"TEST off","","'+201000000102","","trader","","","","","no","0",""`);
  const ep = read('endpoints/contractors.ts');
  assert.match(ep, /path: '\/contractors-export',\n\s+method: 'get',\n\s+handler: async \(req\) => \{\n\s+const g = guard\(req, 'leads\.export'\);\n\s+if \(g\) return g;/);
  assert.match(ep, /auditRow\(req, 'contractor\.export'/);
  assert.match(ep, /import \{ csvCell \} from '\.\/final-release\.ts'/, 'the same safe-cell helper as the orders export');
  const tools = read('admin-ui/contractors/ContractorsListTools.tsx');
  assert.match(tools, /if \(!can\(role, 'leads\.export'\)\) return null;/);
  assert.match(tools, /href="\/api\/contractors-export"[^>]*data-testid="contractors-export"/);
});

test('contractor endpoints: admin host only (never public), registered, never cached', () => {
  for (const e of PUBLIC_HOST_ENDPOINTS) assert.doesNotMatch(e.path, /contractor/);
  assert.match(read('payload.config.ts'), /endpoints: \[[^\]\n]*\.\.\.contractorEndpoints[,\]]/);
  assert.match(read('endpoints/contractors.ts'), /'cache-control': 'no-store'/);
  const map = read('app/(payload)/admin/importMap.js');
  for (const key of ['/admin-ui/contractors/ContractorOrders#ContractorTop', '/admin-ui/contractors/ContractorOrders#ContractorOrders', '/admin-ui/contractors/ContractorsListTools#ContractorsListTools']) assert.ok(map.includes(`"${key}":`), key);
});

test('audit: add and edit are recorded; only the edited field names, never the order counters alone', () => {
  assert.deepEqual(contractorChangedFields({ companyName: 'A', mobile: '+201000000101', active: true, ordersCount: 1 }, { companyName: 'A', mobile: '+201000000101', active: true, ordersCount: 2, lastOrderAt: '2026-12-07' }), []);
  assert.deepEqual(contractorChangedFields({ companyName: 'A', active: true, email: null }, { companyName: 'B', active: false }), ['companyName', 'active']);
  const src = read('collections/Contractors.ts');
  assert.match(src, /auditRow\(req, 'contractor\.create'/);
  assert.match(src, /auditRow\(req, 'contractor\.update'/);
  assert.match(src, /afterChange: \[auditContractorChange\]/);
});

// ---------------- menu ----------------

test('menu: «المقاولين» right after «الطلبات» for every staff role, never for a customer', () => {
  for (const role of STAFF_ROLES) {
    const keys = menuFor(role).flatMap((g) => g.pages.map((p) => p.key));
    assert.ok(keys.includes('contractors'), role);
    if (keys.includes('orders')) assert.equal(keys.indexOf('contractors'), keys.indexOf('orders') + 1, role);
  }
  assert.ok(!menuFor('CUSTOMER').some((g) => g.pages.some((p) => p.key === 'contractors')));
  const page = menuFor('OWNER').flatMap((g) => g.pages).find((p) => p.key === 'contractors');
  assert.equal(page?.href, '/admin/collections/contractors');
  assert.deepEqual(page?.label, { ar: 'المقاولين', en: 'Contractors' });
});
