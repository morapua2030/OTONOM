import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cairoPeriodStarts, checkDiscount, confirmedSplit, CONTRACTOR_KINDS, decideDiscount, deliveryFee, lineUnit, nextDiscount, OrderRuleError,
  orderTotals, planOrderCreate, planOrderUpdate, priceLines, quoteBlocked, shipBlocked, TEAM_SOURCES, tierChanges, tierOf, topContractors,
  typeSwitchAllowed, unitTable, validateStaffOrder, type Compositions, type OrderPricing, type OrderState,
} from '../src/lib/order-pricing.ts';
import { SHEET_PRICES } from '../src/lib/pricing-sheet.ts';
import { SMART_HOME_PACKAGES } from '../src/lib/smart-home-packages.ts';
import { itemSummary, lineName } from '../src/lib/store.ts';
import { trackView } from '../src/lib/customer.ts';

/**
 * R10 (D, management 2026-12-07): orders from the team, contractor orders, the extra discount, the list, Home and the
 * site numbers, and tracking. The money rules are pure functions; the endpoint and hook wiring is checked in the source.
 */
const SRC = new URL('../src/', import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, SRC), 'utf8');
const packages: Compositions = Object.fromEntries(SMART_HOME_PACKAGES.map((p) => [p.id, p.items.map((i) => ({ key: i.key, quantity: i.quantity, model: i.model ?? null }))]));
const PRICING: OrderPricing = { table: SHEET_PRICES, packages };
const OWNER = { id: '1', owner: true };
const SALES = { id: '7', owner: false };
const NOW = '2026-12-07T10:00:00.000Z';
const METHODS = { cod: true, vodafone_cash: true, instapay: false };
const rule = (code: string) => (e: unknown) => e instanceof OrderRuleError && e.code === code;

/** A stored online order: 16R × 2 on the customer list (the spec's E2E 1 order), free delivery. */
const online16r: OrderState = {
  status: 'NEW', customerType: 'customer', priceTier: 'b2c', contractor: null, source: 'website',
  items: [{ kind: 'controller', model: '16r', qty: 2, unitEgp: 9000, lineEgp: 18_000, id: 'line-1' }],
  deliveryEgp: 0, extraDiscountEgp: 0, discountReason: null, discountStatus: 'none',
};

test('R10 D1: line prices come from the list of the order: controller = unit only, package = its computed total', () => {
  assert.equal(tierOf('customer'), 'b2c');
  assert.equal(tierOf('contractor'), 'b2b');
  assert.equal(tierOf(undefined), 'b2c');
  assert.equal(lineUnit({ kind: 'controller', model: '16r', qty: 1 }, PRICING, 'b2c'), 9000);
  assert.equal(lineUnit({ kind: 'controller', model: '16r', qty: 1 }, PRICING, 'b2b'), 7000);
  assert.equal(lineUnit({ kind: 'controller', model: '4r', qty: 1 }, PRICING, 'b2c'), 4500);
  assert.equal(lineUnit({ kind: 'package', packageId: 'plus', qty: 1 }, PRICING, 'b2b'), 30_400);
  assert.equal(lineUnit({ kind: 'package', packageId: 'premium', qty: 1 }, PRICING, 'b2c'), 46_900);
  assert.deepEqual(unitTable(PRICING), {
    b2c: { controllers: { '4r': 4500, '6r': 5000, '16r': 9000 }, packages: { premium: 46_900, plus: 34_400, essential: 25_400 } },
    b2b: { controllers: { '4r': 4000, '6r': 4350, '16r': 7000 }, packages: { premium: 42_900, plus: 30_400, essential: 23_400 } },
  });
  // fail closed: a package with no published composition, or a controller without a price
  assert.throws(() => lineUnit({ kind: 'package', packageId: 'plus', qty: 1 }, { ...PRICING, packages: {} }, 'b2c'), rule('LINE_UNPRICED'));
  assert.throws(() => lineUnit({ kind: 'controller', model: '6r', qty: 1 }, { ...PRICING, table: { ...SHEET_PRICES, r6: { unit: 0, install: 0, unitB2b: 0, installB2b: 0 } } }, 'b2b'), rule('LINE_UNPRICED'));
  assert.equal(unitTable({ ...PRICING, packages: {} }).b2c.packages.plus, null);
});

test('R10 D2: contractor order 16R × 6 + Plus × 1 on B2B = 72,400', () => {
  const items = priceLines([{ kind: 'controller', model: '16r', qty: 6 }, { kind: 'package', packageId: 'plus', qty: 1 }], PRICING, 'b2b');
  assert.deepEqual(items.map((l) => [l.kind, l.model ?? l.packageId, l.unitEgp, l.lineEgp]), [['controller', '16r', 7000, 42_000], ['package', 'plus', 30_400, 30_400]]);
  const plan = planOrderCreate({ incoming: { customerType: 'contractor', contractor: 12, source: 'phone', items, deliveryEgp: 0 }, actor: SALES, now: NOW });
  assert.equal(plan.data.priceTier, 'b2b');
  assert.equal(plan.data.subtotalEgp, 72_400);
  assert.equal(plan.data.totalEgp, 72_400);
  assert.equal(plan.data.contractor, 12);
});

test('R10 D4: a pending 400 discount keeps the total at 72,400; approved it is 72,000 (+ delivery)', () => {
  const items = priceLines([{ kind: 'controller', model: '16r', qty: 6 }, { kind: 'package', packageId: 'plus', qty: 1 }], PRICING, 'b2b');
  const stored: OrderState = { status: 'NEW', customerType: 'contractor', priceTier: 'b2b', contractor: 12, source: 'phone', items, deliveryEgp: 150, extraDiscountEgp: 0, discountStatus: 'none' };
  // a non-owner sets 400 with a reason: pending, not in the total
  const pending = planOrderUpdate({ prev: stored, incoming: { extraDiscountEgp: 400, discountReason: 'TEST big order' }, actor: SALES, now: NOW });
  assert.equal(pending.data.discountStatus, 'pending');
  assert.equal(pending.data.discountEgp, 0);
  assert.equal(pending.data.totalEgp, 72_400 + 150);
  assert.equal(pending.data.discountDecidedBy, null);
  assert.equal(quoteBlocked(pending.data.discountStatus), true, 'the quote is blocked while pending');
  // the owner approves (POST /api/orders/:id/discount): 72,000 + delivery, decided by the owner, now
  const approved = planOrderUpdate({ prev: { ...stored, ...pending.data }, incoming: {}, actor: OWNER, now: NOW, decision: 'approve' });
  assert.equal(approved.data.discountStatus, 'approved');
  assert.equal(approved.data.discountEgp, 400);
  assert.equal(approved.data.totalEgp, 72_000 + 150);
  assert.equal(approved.data.discountDecidedBy, '1');
  assert.equal(approved.data.discountDecidedAt, NOW);
  assert.equal(quoteBlocked(approved.data.discountStatus), false);
  // a rejected one never counts
  const rejected = planOrderUpdate({ prev: { ...stored, ...pending.data }, incoming: {}, actor: OWNER, now: NOW, decision: 'reject' });
  assert.equal(rejected.data.discountStatus, 'rejected');
  assert.equal(rejected.data.totalEgp, 72_400 + 150);
  // only the owner decides, and only a pending discount
  assert.throws(() => planOrderUpdate({ prev: { ...stored, ...pending.data }, incoming: {}, actor: SALES, now: NOW, decision: 'approve' }), rule('DISCOUNT_NOT_PENDING'));
  assert.throws(() => planOrderUpdate({ prev: { ...stored, ...approved.data }, incoming: {}, actor: OWNER, now: NOW, decision: 'reject' }), rule('DISCOUNT_NOT_PENDING'));
});

test('R10 D4: owner vs another role; changing the amount resets; 0 → none', () => {
  assert.deepEqual(nextDiscount({ amount: 0, status: 'none' }, 400, true), { status: 'approved', decided: true });
  assert.deepEqual(nextDiscount({ amount: 0, status: 'none' }, 400, false), { status: 'pending', decided: false });
  assert.deepEqual(nextDiscount({ amount: 400, status: 'approved' }, 500, false), { status: 'pending', decided: false }, 'a changed amount waits again');
  assert.deepEqual(nextDiscount({ amount: 400, status: 'pending' }, 500, true), { status: 'approved', decided: true }, 'the owner changing it approves it');
  assert.deepEqual(nextDiscount({ amount: 400, status: 'approved' }, 400, false), { status: 'approved', decided: true }, 'the same amount keeps its state');
  assert.deepEqual(nextDiscount({ amount: 400, status: 'pending' }, 400, true), { status: 'pending', decided: false }, 'saving the form never approves');
  assert.deepEqual(nextDiscount({ amount: 400, status: 'approved' }, 0, false), { status: 'none', decided: false });
  assert.equal(decideDiscount('pending', 'approve'), 'approved');
  assert.equal(decideDiscount('pending', 'reject'), 'rejected');
  assert.equal(decideDiscount('approved', 'reject'), null);
  assert.equal(decideDiscount('pending', 'maybe'), null);
  // set by the owner on a new team order: approved at once and counted
  const owner = planOrderCreate({ incoming: { customerType: 'customer', source: 'phone', items: [{ kind: 'controller', model: '4r', qty: 2, unitEgp: 4500 }], deliveryEgp: 0, extraDiscountEgp: 500, discountReason: 'TEST' }, actor: OWNER, now: NOW });
  assert.deepEqual([owner.data.discountStatus, owner.data.discountEgp, owner.data.totalEgp, owner.data.discountDecidedBy], ['approved', 500, 8500, '1']);
  const sales = planOrderCreate({ incoming: { customerType: 'customer', source: 'phone', items: [{ kind: 'controller', model: '4r', qty: 2, unitEgp: 4500 }], deliveryEgp: 0, extraDiscountEgp: 500, discountReason: 'TEST' }, actor: SALES, now: NOW });
  assert.deepEqual([sales.data.discountStatus, sales.data.discountEgp, sales.data.totalEgp, sales.data.discountDecidedBy], ['pending', 0, 9000, null]);
  // the owner removing it: none, the total back
  const removed = planOrderUpdate({ prev: { ...online16r, extraDiscountEgp: 400, discountReason: 'x', discountStatus: 'approved' }, incoming: { extraDiscountEgp: 0 }, actor: OWNER, now: NOW });
  assert.deepEqual([removed.data.discountStatus, removed.data.discountEgp, removed.data.totalEgp], ['none', 0, 18_000]);
});

test('R10 D4: the discount itself: whole EGP, 0 … subtotal, a reason above 0', () => {
  assert.deepEqual(checkDiscount('', null, 1000), { ok: true, amount: 0, reason: null });
  assert.deepEqual(checkDiscount(400, '  big  order ', 1000), { ok: true, amount: 400, reason: 'big order' });
  assert.deepEqual(checkDiscount('1,000', 'x', 1000), { ok: true, amount: 1000, reason: 'x' });
  assert.equal((checkDiscount(10.5, 'x', 1000) as { code: string }).code, 'DISCOUNT_NOT_WHOLE');
  assert.equal((checkDiscount('abc', 'x', 1000) as { code: string }).code, 'DISCOUNT_NOT_WHOLE');
  assert.equal((checkDiscount(-1, 'x', 1000) as { code: string }).code, 'DISCOUNT_NEGATIVE');
  assert.equal((checkDiscount(1001, 'x', 1000) as { code: string }).code, 'DISCOUNT_ABOVE_SUBTOTAL');
  assert.deepEqual(checkDiscount(400, '   ', 1000), { ok: false, code: 'DISCOUNT_REASON_REQUIRED', path: 'discountReason' });
  assert.throws(() => planOrderUpdate({ prev: online16r, incoming: { extraDiscountEgp: 20_000, discountReason: 'x' }, actor: OWNER, now: NOW }), rule('DISCOUNT_ABOVE_SUBTOTAL'));
  assert.throws(() => planOrderUpdate({ prev: online16r, incoming: { extraDiscountEgp: 100 }, actor: OWNER, now: NOW }), rule('DISCOUNT_REASON_REQUIRED'));
});

test('R10 D4: a pending discount blocks «اتشحن» (and «اتسلّم»); approved or none does not', () => {
  const pending: OrderState = { ...online16r, status: 'CONFIRMED', extraDiscountEgp: 400, discountReason: 'x', discountStatus: 'pending' };
  assert.throws(() => planOrderUpdate({ prev: pending, incoming: { status: 'SHIPPED' }, actor: SALES, now: NOW }), rule('DISCOUNT_PENDING'));
  assert.throws(() => planOrderUpdate({ prev: pending, incoming: { status: 'DELIVERED' }, actor: OWNER, now: NOW }), rule('DISCOUNT_PENDING'));
  // a new pending discount in the same save as shipping is blocked too
  assert.throws(() => planOrderUpdate({ prev: { ...online16r, status: 'CONFIRMED' }, incoming: { status: 'SHIPPED', extraDiscountEgp: 400, discountReason: 'x' }, actor: SALES, now: NOW }), rule('DISCOUNT_PENDING'));
  assert.equal(planOrderUpdate({ prev: pending, incoming: { status: 'CANCELLED' }, actor: SALES, now: NOW }).data.discountStatus, 'pending');
  assert.doesNotThrow(() => planOrderUpdate({ prev: { ...pending, discountStatus: 'approved' }, incoming: { status: 'SHIPPED' }, actor: SALES, now: NOW }));
  assert.doesNotThrow(() => planOrderUpdate({ prev: { ...online16r, status: 'CONFIRMED' }, incoming: { status: 'SHIPPED' }, actor: SALES, now: NOW }));
  assert.equal(shipBlocked('pending', 'SHIPPED', 'SHIPPED'), false, 'an order already shipped is not moved');
});

test('R10 D2: a team customer order 4R × 2 = 9,000 on the customer list', () => {
  const items = priceLines([{ kind: 'controller', model: '4r', qty: 2 }], PRICING, tierOf('customer'));
  const plan = planOrderCreate({ incoming: { customerType: 'customer', source: 'phone', items, deliveryEgp: 0 }, actor: SALES, now: NOW });
  assert.deepEqual([plan.data.priceTier, plan.data.subtotalEgp, plan.data.totalEgp, plan.data.source, plan.data.contractor], ['b2c', 9000, 9000, 'phone', null]);
  // an online order (no staff user, no contractor) stays exactly as today: customer, b2c, website, no discount
  const web = planOrderCreate({ incoming: { items: [{ kind: 'controller', model: '16r', qty: 2, unitEgp: 9000, lineEgp: 18_000 }], deliveryEgp: 75 }, actor: null, now: NOW });
  assert.deepEqual([web.data.customerType, web.data.priceTier, web.data.source, web.data.discountStatus, web.data.subtotalEgp, web.data.totalEgp], ['customer', 'b2c', 'website', 'none', 18_000, 18_075]);
  // the form's totals are never read: the line total is unit × qty
  const forged = planOrderCreate({ incoming: { items: [{ kind: 'controller', model: '16r', qty: 2, unitEgp: 9000, lineEgp: 1 }], deliveryEgp: 0, totalEgp: 1 } as Partial<OrderState>, actor: null, now: NOW });
  assert.equal(forged.data.totalEgp, 18_000);
  assert.throws(() => planOrderCreate({ incoming: { customerType: 'contractor', items: [], deliveryEgp: 0 }, actor: SALES, now: NOW }), rule('CONTRACTOR_REQUIRED'));
});

test('R10 D3: switching the online 16R × 2 (18,000) to contractor reprices it at B2B = 14,000', () => {
  assert.equal(tierChanges(online16r, { customerType: 'contractor', contractor: 12 }), true);
  assert.equal(tierChanges(online16r, { status: 'CONFIRMED' }), false);
  assert.throws(() => planOrderUpdate({ prev: online16r, incoming: { customerType: 'contractor', contractor: 12 }, actor: SALES, now: NOW }), /ORDER_PRICING_REQUIRED/);
  const plan = planOrderUpdate({ prev: online16r, incoming: { customerType: 'contractor', contractor: 12 }, actor: SALES, now: NOW, pricing: PRICING });
  assert.equal(plan.repriced, true);
  assert.equal(plan.data.priceTier, 'b2b');
  assert.deepEqual(plan.data.items, [{ kind: 'controller', model: '16r', packageId: null, qty: 2, unitEgp: 7000, lineEgp: 14_000, id: 'line-1' }]);
  assert.equal(plan.data.subtotalEgp, 14_000);
  assert.equal(plan.data.totalEgp, 14_000);
  assert.equal(plan.data.source, 'website', 'still a website order');
  assert.throws(() => planOrderUpdate({ prev: online16r, incoming: { customerType: 'contractor' }, actor: SALES, now: NOW, pricing: PRICING }), rule('CONTRACTOR_REQUIRED'));
  // and back to customer: B2C prices again, the contractor cleared
  const back = planOrderUpdate({ prev: { ...online16r, ...plan.data, status: 'CONFIRMED' }, incoming: { customerType: 'customer' }, actor: SALES, now: NOW, pricing: PRICING });
  assert.deepEqual([back.data.priceTier, back.data.subtotalEgp, back.data.contractor], ['b2c', 18_000, null]);
});

test('R10 D3: the type is locked after «اتشحن» (and delivered / cancelled)', () => {
  assert.deepEqual(['NEW', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'].map(typeSwitchAllowed), [true, true, false, false, false]);
  for (const status of ['SHIPPED', 'DELIVERED', 'CANCELLED']) {
    assert.throws(() => planOrderUpdate({ prev: { ...online16r, status }, incoming: { customerType: 'contractor', contractor: 12 }, actor: OWNER, now: NOW, pricing: PRICING }), rule('TYPE_LOCKED'), status);
  }
  const shippedContractor: OrderState = { ...online16r, status: 'SHIPPED', customerType: 'contractor', priceTier: 'b2b', contractor: 12 };
  assert.throws(() => planOrderUpdate({ prev: shippedContractor, incoming: { contractor: 13 }, actor: OWNER, now: NOW }), rule('TYPE_LOCKED'), 'nor another contractor');
  // saving a shipped order without touching the type (a note, the payment) still works; the contractor id may come as text
  assert.doesNotThrow(() => planOrderUpdate({ prev: shippedContractor, incoming: { customerType: 'contractor', contractor: '12', status: 'DELIVERED' }, actor: SALES, now: NOW }));
  // the source of a website order stays «الموقع», a team order never becomes one
  assert.throws(() => planOrderUpdate({ prev: online16r, incoming: { source: 'phone' }, actor: OWNER, now: NOW }), rule('SOURCE_LOCKED'));
  assert.throws(() => planOrderUpdate({ prev: { ...online16r, source: 'phone' }, incoming: { source: 'website' }, actor: OWNER, now: NOW }), rule('SOURCE_LOCKED'));
  assert.equal(planOrderUpdate({ prev: { ...online16r, source: 'phone' }, incoming: { source: 'visit' }, actor: SALES, now: NOW }).data.source, 'visit');
});

test('R10: totals and the delivery fee as on the online order', () => {
  assert.deepEqual(orderTotals([{ lineEgp: 42_000 }, { lineEgp: 30_400 }], 100, { amount: 400, status: 'pending' }), { subtotalEgp: 72_400, discountEgp: 0, deliveryEgp: 100, totalEgp: 72_500 });
  assert.deepEqual(orderTotals([{ lineEgp: 42_000 }, { lineEgp: 30_400 }], 100, { amount: 400, status: 'approved' }), { subtotalEgp: 72_400, discountEgp: 400, deliveryEgp: 100, totalEgp: 72_100 });
  assert.equal(orderTotals([{ lineEgp: 1000 }], 0, { amount: 400, status: 'rejected' }).totalEgp, 1000);
  assert.equal(deliveryFee('giza', { freeDelivery: true, fees: { giza: 80 } }), 0);
  assert.equal(deliveryFee('giza', { freeDelivery: false, fees: { giza: 80 } }), 80);
  assert.equal(deliveryFee('aswan', { freeDelivery: false, fees: { giza: 80 } }), 0);
});

test('R10 D2: the team form is checked like the online order (minus consent) plus its own rules', () => {
  const base = { customerType: 'customer', source: 'phone', payment: 'cod', name: 'TEST R10', phone: '01000000102', governorate: 'cairo', area: 'Nasr City', address: '1 Test St', lines: [{ kind: 'controller', model: '4r', qty: 2 }] };
  const ok = validateStaffOrder(base, { methods: METHODS });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.value.lines, [{ kind: 'controller', model: '4r', qty: 2 }]);
    assert.equal(ok.value.phone, '+201000000102');
    assert.equal(ok.value.locale, 'ar');
  }
  const bad = (patch: Record<string, unknown>, defaults?: { name?: string; phone?: string }) => {
    const r = validateStaffOrder({ ...base, ...patch }, { methods: METHODS }, defaults);
    return r.ok ? {} : r.errors;
  };
  assert.equal(bad({ source: 'website' }).source, 'REQUIRED', '«الموقع» is not a team source');
  assert.deepEqual(TEAM_SOURCES.map((s) => s.value), ['whatsapp', 'phone', 'visit', 'other']);
  assert.equal(bad({ payment: 'instapay' }).payment, 'UNAVAILABLE', 'only the methods enabled in store settings');
  assert.equal(bad({ phone: '123' }).phone, 'EGYPTIAN_MOBILE');
  assert.equal(bad({ lines: [] }).lines, 'REQUIRED');
  assert.equal(bad({ lines: [{ kind: 'controller', model: '4r', qty: 0 }] }).lines, 'QTY');
  assert.equal(bad({ lines: [{ kind: 'controller', model: '4r', qty: 501 }] }).lines, 'QTY');
  assert.equal(bad({ lines: [{ kind: 'package', packageId: 'gold', qty: 1 }] }).lines, 'INVALID');
  assert.equal(bad({ lines: [{ kind: 'package', packageId: 'plus', qty: 1 }, { kind: 'package', packageId: 'plus', qty: 2 }] }).lines, 'DUPLICATE');
  assert.equal(bad({ quoteValidDays: 0 }).quoteValidDays, 'INVALID');
  assert.equal(bad({ extraDiscountEgp: 10.5, discountReason: 'x' }).extraDiscountEgp, 'DISCOUNT_NOT_WHOLE');
  assert.equal(bad({ extraDiscountEgp: 100 }).discountReason, 'DISCOUNT_REASON_REQUIRED');
  assert.equal('consent' in bad({}), false, 'no consent for a team order');
  // a contractor: picked from the list, or added inline; name and mobile default to the contractor's
  assert.equal(bad({ customerType: 'contractor' }).contractor, 'REQUIRED');
  const picked = validateStaffOrder({ ...base, customerType: 'contractor', contractor: '12', name: '', phone: '' }, { methods: METHODS }, { name: 'TEST شركة R10', phone: '+201000000101' });
  assert.equal(picked.ok && `${picked.value.contractorId}|${picked.value.name}|${picked.value.phone}`, '12|TEST شركة R10|+201000000101');
  const added = validateStaffOrder({ ...base, customerType: 'contractor', newContractor: { companyName: 'TEST شركة R10', mobile: '01000000101', type: 'trader' } }, { methods: METHODS });
  assert.deepEqual(added.ok && added.value.newContractor, { companyName: 'TEST شركة R10', contactName: null, mobile: '+201000000101', type: 'trader' });
  assert.equal(bad({ customerType: 'contractor', newContractor: { companyName: '', mobile: '0100' } }).companyName, 'REQUIRED');
  assert.equal(bad({ customerType: 'contractor', newContractor: { companyName: 'x', mobile: '0100' } }).contractorMobile, 'EGYPTIAN_MOBILE');
  assert.deepEqual([...CONTRACTOR_KINDS], [...read('collections/Contractors.ts').matchAll(/\{ value: '([a-z]+)', ar: '[^']+', en: '[^']+' \}/g)].map((m) => m[1]));
});

test('R10 D6: «أرقام الموقع»: confirmed money split customers / contractors, and the top 5 contractors', () => {
  const rows = [
    { status: 'CONFIRMED', customerType: 'customer', totalEgp: 18_000 },
    { status: 'DELIVERED', customerType: 'customer', totalEgp: 9000 },
    { status: 'NEW', customerType: 'customer', totalEgp: 4500 },
    { status: 'CANCELLED', customerType: 'contractor', totalEgp: 99_000, contractor: 3 },
    { status: 'SHIPPED', customerType: 'contractor', totalEgp: 72_000, contractor: 1 },
    { status: 'CONFIRMED', customerType: 'contractor', totalEgp: 14_000, contractor: { id: 2 } },
    { status: 'CONFIRMED', customerType: 'contractor', totalEgp: 1000, contractor: 1 },
  ];
  assert.deepEqual(confirmedSplit(rows), { customers: { total: 27_000, count: 2 }, contractors: { total: 87_000, count: 3 } });
  assert.deepEqual(topContractors(rows), [{ id: '1', total: 73_000, count: 2 }, { id: '2', total: 14_000, count: 1 }]);
  const many = Array.from({ length: 7 }, (_, i) => ({ status: 'CONFIRMED', customerType: 'contractor', totalEgp: (i + 1) * 100, contractor: i + 1 }));
  assert.deepEqual(topContractors(many).map((x) => x.id), ['7', '6', '5', '4', '3']);
  // Cairo periods: 1 Dec 2026 00:00 Cairo = 30 Nov 22:00 UTC (winter, +2)
  assert.deepEqual(cairoPeriodStarts(new Date('2026-12-07T10:00:00Z')), { month: '2026-11-30T22:00:00.000Z', year: '2025-12-31T22:00:00.000Z' });
  assert.equal(cairoPeriodStarts(new Date('2026-11-30T23:30:00Z')).month, '2026-11-30T22:00:00.000Z', 'already December in Cairo');
});

test('R10 D7: tracking shows only the order own lines (packages too), an approved discount and the total', () => {
  const v = trackView({
    code: 'ORD-2026-ABC234', status: 'CONFIRMED', createdAt: 'a', confirmedAt: 'b', phone: '+201000000101', payment: 'cod', governorate: 'cairo',
    items: [{ kind: 'controller', model: '16r', qty: 6, lineEgp: 42_000 }, { kind: 'package', model: null, packageId: 'plus', qty: 1, lineEgp: 30_400 }],
    deliveryEgp: 0, discountEgp: 400, totalEgp: 72_000,
    // fields a track view must never carry, even when the caller passes them
    unitEgp: 7000, priceTier: 'b2b', customerType: 'contractor', extraDiscountEgp: 400, discountReason: 'secret reason',
  } as Parameters<typeof trackView>[0]);
  assert.deepEqual(v.items, [{ model: '16r', qty: 6, lineEgp: 42_000 }, { kind: 'package', packageId: 'plus', qty: 1, lineEgp: 30_400 }]);
  assert.equal(v.discountEgp, 400);
  assert.equal(v.items.reduce((s, i) => s + i.lineEgp, 0) - (v.discountEgp ?? 0) + v.deliveryEgp, v.totalEgp, 'the lines add up to the total');
  assert.doesNotMatch(JSON.stringify(v), /b2b|priceTier|customerType|unitEgp|secret|7000/i);
  const none = trackView({ code: 'ORD-2026-ABC235', status: 'NEW', items: [{ model: '16r', qty: 2, lineEgp: 18_000 }], deliveryEgp: 0, discountEgp: 0, totalEgp: 18_000, payment: 'cod', governorate: 'giza', phone: '+201000000100' });
  assert.equal('discountEgp' in none, false);
  // the track page and «تابع طلبك» render package lines and the discount row
  const track = read('components/track.tsx');
  assert.match(track, /i\.kind === 'package' \? <span>\{packageWords\(i\.packageId, locale\)\} × \{i\.qty\}<\/span>/);
  assert.match(track, /data-testid="track-discount"/);
  // the alert / e-mail / CSV summary names a package line
  assert.equal(itemSummary([{ kind: 'controller', model: '16r', qty: 6 }, { kind: 'package', model: null, packageId: 'plus', qty: 1 }]), '6× 16R، 1× Plus');
  assert.equal(itemSummary([{ model: '16r', qty: 2 }], 'en'), '2× 16R');
  assert.equal(lineName({ kind: 'package', packageId: 'essential' }), 'Essential');
});

test('R10 D2/D4: the staff endpoints are guarded, price on the server and send no alert', () => {
  const src = read('endpoints/staff-orders.ts');
  const create = src.slice(src.indexOf("path: '/staff-orders',"), src.indexOf('export const orderDiscountEndpoint'));
  assert.match(create, /const g = guard\(req, 'leads\.write'\);\s+if \(g\) return g;/);
  assert.match(src, /path: '\/staff-orders\/options',\s+method: 'get',\s+handler: async \(req\) => \{\s+const g = guard\(req, 'leads\.write'\);/);
  assert.match(src.slice(src.indexOf('export const orderDiscountEndpoint')), /path: '\/:id\/discount',\s+method: 'post',\s+handler: async \(req\) => \{\s+const g = guard\(req, 'leads\.export'\);/);
  // no Telegram, WhatsApp or e-mail alert from a team order (online orders keep theirs)
  assert.doesNotMatch(src, /sendTelegram|orderTelegramText|sendOrderAlert|sendTeamMail|sendMail|notify-email|telegram|whatsapp\.ts/);
  assert.match(read('endpoints/store.ts'), /sendTelegram\(orderTelegramText\(/, 'the online order keeps its Telegram alert');
  // the server prices: the line prices come from priceLines on the loaded list, never from the body
  assert.match(create, /items = priceLines\(i\.lines, await loadOrderPricing\(req\), tierOf\(i\.customerType\)\)/);
  assert.doesNotMatch(create, /b\.(unitEgp|lineEgp|subtotalEgp|totalEgp|priceTier|discountStatus)/);
  // a normal order: same code, NEW, PENDING, created by the staff user, no consent; contractor + order in one transaction
  assert.match(create, /code: orderCode\(\)/);
  assert.match(create, /status: 'NEW', paymentStatus: 'PENDING'/);
  assert.match(create, /createdBy: userId/);
  assert.doesNotMatch(create, /consentAt/);
  assert.match(create, /const ownTransaction = await initTransaction\(req\);[\s\S]+collection: 'contractors'[\s\S]+collection: 'orders'[\s\S]+commitTransaction\(req\)/);
  // the Orders collection: hooks first, the decision endpoint, the list extras
  const orders = read('collections/Orders.ts');
  assert.match(orders, /beforeChange: \[\s+pricingBeforeChange,/);
  assert.match(orders, /endpoints: \[orderDiscountEndpoint\]/);
  assert.match(orders, /'\/admin-ui\/orders\/NewOrderButton#NewOrderButton'/);
  assert.match(orders, /auditRow\(req, 'order\.type'/);
  assert.match(orders, /auditRow\(req, 'order\.discount'/);
  assert.match(read('payload.config.ts'), /newOrder: \{ Component: '\/admin-ui\/orders\/NewOrderView#NewOrderView', path: '\/new-order', exact: true \}/);
  for (const c of ['NewOrderButton#NewOrderButton', 'cells#OrderTypeCell', 'DiscountDecision#DiscountDecision', 'NewOrderView#NewOrderView']) assert.ok(read('app/(payload)/admin/importMap.js').includes(`"/admin-ui/orders/${c}"`), c);
  // the owner-only CSV export carries the new columns
  assert.match(read('endpoints/store.ts'), /'customerType', 'priceTier', 'source', 'contractorCompany'[\s\S]+'discountEgp', 'discountStatus'/);
});

test('R10: the admin screens carry the agreed test ids', () => {
  const form = read('admin-ui/orders/NewOrderForm.tsx');
  for (const id of ['new-order-form', 'new-order-contractor', 'new-order-add-contractor', 'new-order-line-kind', 'new-order-line-model', 'new-order-line-package', 'new-order-line-qty', 'new-order-add-line', 'new-order-unit', 'new-order-subtotal', 'new-order-source', 'new-order-payment', 'new-order-save']) {
    assert.ok(form.includes(`data-testid="${id}"`), id);
  }
  assert.ok(form.includes('data-testid={`new-order-type-${v}`}'));
  assert.ok(read('admin-ui/orders/NewOrderButton.tsx').includes('data-testid="new-order-button"'));
  assert.ok(read('admin-ui/orders/cells.tsx').includes('data-testid="order-type-chip"'));
  const decision = read('admin-ui/orders/DiscountDecision.tsx');
  for (const id of ['discount-approve', 'discount-reject', 'discount-pending']) assert.ok(decision.includes(`data-testid="${id}"`), id);
  const home = read('admin-ui/HomeView.tsx');
  for (const id of ['home-contractor-orders', 'home-pending-discounts']) assert.ok(home.includes(`testId: '${id}'`), id);
  const numbers = read('components/admin/SalesView.tsx');
  for (const id of ['numbers-split', 'numbers-top-contractors']) assert.ok(numbers.includes(`data-testid="${id}"`), id);
});
