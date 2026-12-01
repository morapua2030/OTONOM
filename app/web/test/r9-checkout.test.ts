import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHECKOUT_FIELDS, fieldMessage, firstInvalid, ORDER_MIN_WAIT_MS, orderWaitMs, visibleErrors } from '../src/lib/checkout-form.ts';
import { LEAD_MIN_FILL_MS } from '../src/lib/leads.ts';
import { validateOrder } from '../src/lib/store.ts';

const SRC = new URL('../src/', import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, SRC), 'utf8');
const METHODS = { cod: true, vodafone_cash: false, instapay: false };
const VALID = { name: 'Test', phone: '01012345678', email: '', governorate: 'cairo', area: 'Nasr City', address: '1 Test St', note: '', payment: 'cod', consent: true, locale: 'ar', lines: [{ model: '16r', qty: 1 }], idempotencyKey: 'abcdefabcdefabcdef12' };

test('R9 F1: the client never sends before the server minimum fill time, plus a safety margin (3500 ms)', () => {
  assert.equal(LEAD_MIN_FILL_MS, 3000);
  assert.equal(ORDER_MIN_WAIT_MS, 3500);
  assert.ok(ORDER_MIN_WAIT_MS > LEAD_MIN_FILL_MS);
  assert.equal(orderWaitMs(1000, 1000), 3500); // tapped right after the form appeared (e.g. remembered details)
  assert.equal(orderWaitMs(1000, 2200), 2300);
  assert.equal(orderWaitMs(1000, 4500), 0);
  assert.equal(orderWaitMs(1000, 60_000), 0);
});

test('R9 F1: the server keeps the guard (signed minimum time + honeypot) and the form waits with «لحظة…» instead of the error', () => {
  const endpoint = read('endpoints/store.ts');
  assert.match(endpoint, /typeof b\.website === 'string' && b\.website\.length > 0\) return jsonRes\(202/);
  assert.match(endpoint, /const timing = checkBookingToken\(b\.t\);\s+if \(timing === 'TOO_FAST'\) return jsonRes\(202/);
  const store = read('components/store.tsx');
  assert.match(store, /orderWaitMs\(mountedAt\.current \?\? performance\.now\(\), performance\.now\(\)\)/);
  assert.match(store, /state === 'waiting' \? tx\(locale, 'لحظة…', 'One moment…'\)/);
  assert.match(store, /aria-busy=\{state === 'waiting' \|\| state === 'sending'\}/);
  assert.match(store, /data-testid="order-submit"/);
  // a 202 (too fast) is retried once after the full wait, with the same idempotency key, never shown as an error
  assert.match(store, /res\?\.status === 202 && !retried/);
});

test('R9 F2: friendly per-field messages (booking wording), Arabic and English', () => {
  assert.equal(fieldMessage('name', 'REQUIRED', 'ar'), 'اكتب اسمك.');
  assert.equal(fieldMessage('phone', 'EGYPTIAN_MOBILE', 'ar'), 'اكتب رقم موبايل مصري صحيح، مثلًا 01012345678.');
  assert.equal(fieldMessage('phone', 'REQUIRED', 'en'), 'Enter a valid Egyptian mobile number, e.g. 01012345678.');
  assert.equal(fieldMessage('governorate', 'REQUIRED', 'ar'), 'اختار المحافظة.');
  assert.equal(fieldMessage('area', 'REQUIRED', 'ar'), 'اكتب المنطقة.');
  assert.equal(fieldMessage('address', 'REQUIRED', 'ar'), 'اكتب العنوان.');
  assert.equal(fieldMessage('consent', 'REQUIRED', 'ar'), 'لازم توافق علشان نكمّل.');
  assert.equal(fieldMessage('consent', 'REQUIRED', 'en'), 'You need to agree to continue.');
  for (const f of CHECKOUT_FIELDS) for (const locale of ['ar', 'en'] as const) assert.notEqual(fieldMessage(f, 'SOMETHING_NEW', locale), '');
  assert.doesNotMatch(read('components/store.tsx'), /'مطلوب'/);
});

test('R9 F2: the browser uses the server rules (same mobile rule), and the first invalid field is in page order', () => {
  assert.equal(validateOrder(VALID, { methods: METHODS }).ok, true);
  const bad = validateOrder({ ...VALID, name: '', phone: '0101234', governorate: '', area: ' ', address: '', consent: false }, { methods: METHODS });
  assert.equal(bad.ok, false);
  const found = visibleErrors(bad.ok ? {} : bad.errors);
  assert.deepEqual(found, { name: 'REQUIRED', phone: 'EGYPTIAN_MOBILE', governorate: 'REQUIRED', area: 'REQUIRED', address: 'REQUIRED', consent: 'REQUIRED' });
  assert.equal(firstInvalid(found), 'name');
  assert.equal(firstInvalid(visibleErrors({ consent: 'REQUIRED', address: 'REQUIRED', lines: 'INVALID' })), 'address');
  assert.deepEqual(visibleErrors({ lines: 'INVALID', idempotencyKey: 'INVALID' }), {});
  // the forms people type: Arabic-Indic digits, +20, spaces
  for (const phone of ['٠١٠١٢٣٤٥٦٧٨', '+20 101 234 5678', '0111-234-5678']) assert.equal(validateOrder({ ...VALID, phone }, { methods: METHODS }).ok, true, phone);
});

test('R9 F2: errors are linked (aria-invalid + aria-describedby), focused and scrolled to, with field-error-<name> ids', () => {
  const store = read('components/store.tsx');
  assert.match(store, /validateOrder\(payload, \{ methods: props\.methods \}\)/);
  assert.match(store, /data-testid=\{`field-error-\$\{name\}`\}/);
  assert.match(store, /'aria-describedby': described\(name\)/);
  assert.match(store, /el\.scrollIntoView\(\{ block: 'center' \}\);\s+el\.focus\(\{ preventScroll: true \}\);/);
  assert.match(store, /className="booking-field"/); // R8.1 field style kept
  assert.match(store, /noValidate/);
});

test('R9 F3: the reassurance line sits above «اطلب» and only says what the store settings make true', () => {
  const store = read('components/store.tsx');
  assert.match(store, /'هنكلمك نأكد الطلب والعنوان قبل الشحن', 'We’ll call to confirm the order and address before shipping'/);
  assert.match(store, /props\.methods\.cod \? tx\(locale, 'الدفع عند الاستلام', 'Cash on delivery'\)/);
  assert.match(store, /props\.freeDelivery \? tx\(locale, 'التوصيل مجاني', 'Free delivery'\)/);
  assert.ok(store.indexOf('data-testid="checkout-reassurance"') < store.indexOf('data-testid="order-submit"'));
});

test('R9 F4: cart lines show the product photo and link to the product; continue shopping and edit cart', () => {
  const store = read('components/store.tsx');
  assert.match(store, /href=\{`\/\$\{locale\}\/products\/\$\{m\}`\} data-testid=\{`line-link-\$\{m\}`\}/);
  assert.match(store, /<Image className="store-line-photo" src=\{PHOTO\[m\]\} alt="" width=\{1254\} height=\{1254\} sizes="56px" data-testid=\{`line-photo-\$\{m\}`\} \/>/);
  assert.match(store, /PRODUCTS\.map\(\(p\) => \[p\.model, p\.image\]\)/);
  assert.match(store, /href=\{`\/\$\{locale\}\/products`\} data-testid="continue-shopping">\{tx\(locale, 'كمّل تسوّق', 'Continue shopping'\)\}/);
  assert.match(store, /href=\{`\/\$\{locale\}\/cart`\} data-testid="edit-cart">\{tx\(locale, 'عدّل السلة', 'Edit cart'\)\}/);
  const css = read('app/(site)/v2.css');
  const block = css.slice(css.indexOf('/* R9 checkout */'), css.indexOf('/* /R9 checkout */'));
  assert.match(block, /\.store-line-photo \{ inline-size: 56px; block-size: 56px;/);
  assert.doesNotMatch(block, /http:/);
});
