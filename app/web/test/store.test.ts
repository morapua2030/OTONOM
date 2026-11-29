import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOVERNORATES, itemSummary, priceOrder, storeCatalogFrom, storeRulesFrom, storeVisible, validateOrder, type StoreCatalog } from '../src/lib/store.ts';
import { orderAlertPayload, sendOrderAlert, waRecipient, whatsappConfig } from '../src/lib/whatsapp.ts';

const ON = { methods: { cod: true, vodafone_cash: true, instapay: false } };
const good = {
  name: 'TEST order', phone: '010 1234 5678', email: '', governorate: 'giza', area: 'Dokki', address: '1 Test St', note: '',
  payment: 'cod', locale: 'ar', consent: true, idempotencyKey: 'test-order-key-0000000', lines: [{ model: '16r', qty: 2 }, { model: '4r', qty: 1 }],
};
const CATALOG: StoreCatalog = { '4r': { priceEgp: 4000, available: true }, '6r': { priceEgp: 5000, available: false }, '16r': { priceEgp: 8000, available: true } };

test('27 governorates, unique values', () => {
  assert.equal(GOVERNORATES.length, 27);
  assert.equal(new Set(GOVERNORATES.map((g) => g.value)).size, 27);
});

test('a valid order is normalised (Egyptian mobile as +20…, empty optional fields as null)', () => {
  const v = validateOrder(good, ON);
  assert.equal(v.ok, true);
  if (!v.ok) return;
  assert.equal(v.value.phone, '+201012345678');
  assert.equal(v.value.email, null);
  assert.equal(v.value.note, null);
  assert.deepEqual(v.value.lines, [{ model: '16r', qty: 2 }, { model: '4r', qty: 1 }]);
});

test('validation rejects bad input instead of truncating it', () => {
  const bad = (patch: Record<string, unknown>, field: string) => {
    const v = validateOrder({ ...good, ...patch }, ON);
    assert.equal(v.ok, false, field);
    if (!v.ok) assert.ok(field in v.errors, `${field}: ${JSON.stringify(v.errors)}`);
  };
  bad({ phone: '0123' }, 'phone');
  bad({ phone: '' }, 'phone');
  bad({ name: 'x'.repeat(61) }, 'name');
  bad({ email: 'not-an-email' }, 'email');
  bad({ governorate: 'atlantis' }, 'governorate');
  bad({ address: '' }, 'address');
  bad({ payment: 'instapay' }, 'payment'); // switched off in the admin
  bad({ payment: 'card' }, 'payment');
  bad({ consent: 'yes' }, 'consent');
  bad({ lines: [] }, 'lines');
  bad({ lines: [{ model: '99r', qty: 1 }] }, 'lines');
  bad({ lines: [{ model: '4r', qty: 0 }] }, 'lines');
  bad({ lines: [{ model: '4r', qty: 21 }] }, 'lines');
  bad({ lines: [{ model: '4r', qty: 1.5 }] }, 'lines');
  bad({ lines: [{ model: '4r', qty: 1 }, { model: '4r', qty: 1 }] }, 'lines');
  bad({ idempotencyKey: 'short' }, 'idempotencyKey');
});

test('the server price ignores anything the client sends: prices, fees and totals come from the database values', () => {
  const v = validateOrder({ ...good, totalEgp: 1, subtotalEgp: 1, lines: [{ model: '16r', qty: 2, unitEgp: 1, priceEgp: 1 }] }, ON);
  assert.equal(v.ok, true);
  if (!v.ok) return;
  const p = priceOrder(v.value.lines, 'giza', CATALOG, { freeDelivery: true, fees: { giza: 150 } });
  assert.deepEqual(p, { ok: true, value: { items: [{ model: '16r', qty: 2, unitEgp: 8000, lineEgp: 16000 }], subtotalEgp: 16000, deliveryEgp: 0, totalEgp: 16000 } });
});

test('delivery: free while the switch is on; otherwise the governorate fee (0 when none is set)', () => {
  const lines = [{ model: '4r' as const, qty: 1 }];
  const fee = (freeDelivery: boolean, gov: 'giza' | 'aswan') => {
    const p = priceOrder(lines, gov, CATALOG, { freeDelivery, fees: { giza: 150 } });
    return p.ok ? [p.value.deliveryEgp, p.value.totalEgp] : null;
  };
  assert.deepEqual(fee(true, 'giza'), [0, 4000]);
  assert.deepEqual(fee(false, 'giza'), [150, 4150]);
  assert.deepEqual(fee(false, 'aswan'), [0, 4000]);
});

test('an unavailable or unpriced board is refused, never priced', () => {
  assert.deepEqual(priceOrder([{ model: '6r', qty: 1 }], 'cairo', CATALOG, { freeDelivery: true, fees: {} }), { ok: false, code: 'UNAVAILABLE', models: ['6r'] });
  assert.deepEqual(priceOrder([{ model: '4r', qty: 1 }], 'cairo', { ...CATALOG, '4r': { priceEgp: null, available: true } }, { freeDelivery: true, fees: {} }), { ok: false, code: 'UNAVAILABLE', models: ['4r'] });
});

test('store settings and catalog fail closed', () => {
  assert.equal(storeRulesFrom(null).open, false);
  assert.deepEqual(storeRulesFrom(null).methods, { cod: false, vodafone_cash: false, instapay: false });
  assert.deepEqual(storeRulesFrom({ fees: [{ governorate: 'giza', feeEgp: 50 }, { governorate: 'x', feeEgp: 9 }, { governorate: 'cairo', feeEgp: -1 }] }).fees, { giza: 50 });
  assert.deepEqual(storeCatalogFrom([]), { '4r': { priceEgp: null, available: false }, '6r': { priceEgp: null, available: false }, '16r': { priceEgp: null, available: false } });
  assert.deepEqual(storeCatalogFrom([{ model: '4r', priceEgp: 4000, available: true }, { model: '16r', priceEgp: 0.5, available: true }])['16r'], { priceEgp: null, available: true });
});

test('the checkout shows only when the store is on and the privacy text, its orders part and the returns text are approved', () => {
  const all = { open: true, privacyApproved: true, ordersPrivacyApproved: true, returnsApproved: true };
  assert.equal(storeVisible(all), true);
  for (const k of Object.keys(all) as Array<keyof typeof all>) assert.equal(storeVisible({ ...all, [k]: false }), false, k);
});

test('item summary', () => {
  assert.equal(itemSummary([{ model: '16r', qty: 2 }, { model: '4r', qty: 1 }]), '2× 16R، 1× 4R');
  assert.equal(itemSummary([{ model: '16r', qty: 2 }, { model: '4r', qty: 1 }], 'en'), '2× 16R, 1× 4R');
});

// ---- WhatsApp alert (mocked fetch only; no real call)
const ENV = { OTONOM_WHATSAPP_TOKEN: 'x'.repeat(40), OTONOM_WHATSAPP_PHONE_NUMBER_ID: '123456789012345' } as unknown as NodeJS.ProcessEnv;
const ALERT = { code: 'ORD-2026-ABCDEF', items: [{ model: '16r', qty: 2 }], totalEgp: 16000, phone: '+201012345678', governorate: 'الجيزة', adminUrl: 'https://admin.example/admin/collections/orders/1' };

test('WhatsApp: the template payload carries the 6 parameters in order', () => {
  const p = orderAlertPayload('201000000000', 'new_order_alert', 'ar', ALERT);
  assert.equal(p.to, '201000000000');
  assert.equal(p.template.name, 'new_order_alert');
  assert.equal(p.template.language.code, 'ar');
  assert.deepEqual(p.template.components[0].parameters.map((x) => x.text), ['ORD-2026-ABCDEF', '2× 16R', '16,000 ج.م', '+201012345678', 'الجيزة', ALERT.adminUrl]);
});

test('WhatsApp: not configured (no token, bad id, no or bad recipient) → NOT_CONFIGURED, nothing sent', async () => {
  let calls = 0;
  const f = (async () => { calls++; return new Response('{}'); }) as unknown as typeof fetch;
  assert.equal(await sendOrderAlert('+201000000000', ALERT, {} as NodeJS.ProcessEnv, f), 'NOT_CONFIGURED');
  assert.equal(await sendOrderAlert('+201000000000', ALERT, { ...ENV, OTONOM_WHATSAPP_PHONE_NUMBER_ID: 'abc' }, f), 'NOT_CONFIGURED');
  assert.equal(await sendOrderAlert('', ALERT, ENV, f), 'NOT_CONFIGURED');
  assert.equal(await sendOrderAlert('01000000000', ALERT, ENV, f), 'NOT_CONFIGURED');
  assert.equal(calls, 0);
  assert.equal(whatsappConfig({ ...ENV, OTONOM_WHATSAPP_TEMPLATE: 'Bad Name' }), null);
  assert.equal(waRecipient('+201000000000'), '201000000000');
});

test('WhatsApp: success, HTTP failure, bad answer and network error never throw', async () => {
  let seen: { url?: string; auth?: string; body?: { to?: string } } = {};
  const ok = (async (url: string, init: RequestInit) => { seen = { url, auth: (init.headers as Record<string, string>).authorization, body: JSON.parse(String(init.body)) }; return new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }); }) as unknown as typeof fetch;
  assert.equal(await sendOrderAlert('+201000000000', ALERT, ENV, ok), 'SENT');
  assert.match(seen.url!, /^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/123456789012345\/messages$/);
  assert.equal(seen.auth, `Bearer ${'x'.repeat(40)}`);
  assert.equal(seen.body?.to, '201000000000');
  assert.equal(await sendOrderAlert('+201000000000', ALERT, ENV, (async () => new Response('{"error":{}}', { status: 401 })) as unknown as typeof fetch), 'FAILED');
  assert.equal(await sendOrderAlert('+201000000000', ALERT, ENV, (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch), 'FAILED');
  assert.equal(await sendOrderAlert('+201000000000', ALERT, ENV, (async () => { throw new Error('offline'); }) as unknown as typeof fetch), 'FAILED');
});
