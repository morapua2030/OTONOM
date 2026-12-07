// R5 store (owner 2026-11-29), end to end on a production build with synthetic data (local only):
// - store off (as shipped: texts not approved) → /cart, /checkout, /legal/returns 404, POST /api/order 404, no price;
// - the OWNER approves the privacy text (with its orders part) and the returns text in the admin API → the store opens;
// - real browser flow in Arabic and English: product → add to cart → cart (quantity) → checkout → thank-you with the code;
//   the stored order is priced by the server (9,000 per 16R, the R10 customer price), its alert is SENT (R5.1: the team e-mail via the local test provider; no Telegram or WhatsApp env here);
// - API: a tampered total/price is ignored, an unavailable board is refused (409), a switched-off payment method is
//   refused (422), honeypot answers 202 and stores nothing;
// - everything is switched back at the end.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generate } from 'otplib';
import pg from 'pg';
import { APP_ROOT, connConfig, SECRETS_DIR } from '@otonom/domain';
import { Browser } from './browser.ts';
import { Client, Recorder, sleep } from './http-client.ts';

const BASE = process.env.OTONOM_BASE ?? 'http://127.0.0.1:3301';
const rec = new Recorder();
const su = new pg.Pool({ ...connConfig('superuser'), max: 2 });
type U = { id: number; email: string; role: string; password: string; totp: string };
const users: U[] = JSON.parse(readFileSync(path.join(SECRETS_DIR, 'dev_users.json'), 'utf8'));
const owner = users.find((u) => u.role === 'OWNER')!;
const ip = () => `10.${Array.from(randomBytes(3)).join('.')}`;
const tokenFrom = (html: string) => html.match(/\d{13}\.[A-Za-z0-9_-]{43}/)?.[0] ?? null;
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' };
setTimeout(() => { console.error('store-r5: suite time limit reached'); process.exit(3); }, 15 * 60_000).unref();

async function ownerClient() {
  const last = Number((await su.query('SELECT last_totp_step FROM cms.users WHERE id = $1', [owner.id])).rows[0]?.last_totp_step ?? 0);
  while (Math.floor(Date.now() / 30000) <= last) await sleep(1000);
  const c = new Client(BASE, 'owner', true);
  if ((await c.post('/api/users/login', { email: owner.email, password: owner.password })).status !== 200) throw new Error('owner login');
  if ((await c.post('/api/mfa/verify', { code: await generate({ secret: owner.totp }) })).status !== 200) throw new Error('owner mfa');
  return c;
}
const order = (t: string, over: Record<string, unknown> = {}) => ({
  name: 'TEST R5 order', phone: `0101${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, email: '', governorate: 'giza', area: 'Dokki', address: '1 Test St',
  note: '', payment: 'cod', locale: 'ar', consent: true, website: '', t, idempotencyKey: randomUUID().replace(/-/g, ''), lines: [{ model: '16r', qty: 1 }], ...over,
});
const orderRow = async (code: string) => (await su.query(`SELECT total_egp, subtotal_egp, delivery_egp, alert_status, status, payment_status FROM cms.orders WHERE code = $1`, [code])).rows[0];
const orderCount = async () => Number((await su.query('SELECT count(*) FROM cms.orders')).rows[0].count);

async function main() {
  const anon = new Client(BASE, 'anon', true);
  // ---- closed (the shipped state: neither text approved)
  const closed = await Promise.all(['/ar/cart', '/en/checkout', '/ar/legal/returns'].map((p) => anon.get(p, UA).then((r) => r.status)));
  const closedApi = await anon.post('/api/order', order('x'), { 'x-forwarded-for': ip() });
  const closedProduct = (await anon.get('/ar/products/16r', UA)).text;
  rec.add('R5-CLOSED', 'STORE', 'while the store is closed: /cart, /checkout, /legal/returns 404, POST /api/order 404, no price or order button on a product page',
    closed.every((s) => s === 404) && closedApi.status === 404 && closedApi.json?.code === 'STORE_CLOSED' && !closedProduct.includes('data-testid="product-store"'), { closed, api: closedApi.status });

  // ---- the OWNER opens the store (approvals through the admin API: audited, and the public cache is expired)
  const o = await ownerClient();
  const before = { privacy: (await o.get('/api/globals/privacy-policy')).json, store: (await o.get('/api/globals/store-settings')).json };
  const on = [
    await o.post('/api/globals/privacy-policy', { approved: true, ordersApproved: true }),
    await o.post('/api/globals/returns-policy', { approved: true }),
    await o.post('/api/globals/store-settings', { open: true, freeDelivery: true, cod: true, vodafoneCash: true, instapay: false, vodafoneNumber: '01000000099' }),
  ].map((r) => r.status);
  rec.add('R5-OPEN', 'STORE', 'the OWNER approves both texts and opens the store in the admin', on.every((s) => s === 200), { on });
  await sleep(1500);

  // ---- real browser flow, Arabic and English
  const browser = await Browser.launch(BASE, path.join(APP_ROOT, 'tests', '.edge-profile-store-r5'), path.join(APP_ROOT, '..', 'execution', 'evidence', 'screenshots', 'r5-store'), 9351);
  try {
    for (const locale of ['ar', 'en'] as const) {
      const p = await browser.newPage(390, 844, { adminLang: null });
      await p.goto(`/${locale}/products/16r`);
      await p.waitHydrated('[data-testid="add-16r"]');
      const price = await p.text('[data-testid="product-price"]');
      await p.click('[data-testid="add-16r"]');
      await p.click('[data-testid="add-16r"]');
      await p.goto(`/${locale}/cart`);
      await p.waitHydrated('[data-testid="line-16r"]');
      const qty = await p.text('[data-testid="qty-16r"]');
      const sub = await p.text('[data-testid="cart-subtotal"]');
      await p.goto(`/${locale}/checkout`);
      await p.waitHydrated('[data-testid="checkout-form"]');
      await p.fill('[data-testid="checkout-form"] input[name="name"]', `TEST R5 ${locale}`);
      await p.fill('[data-testid="checkout-form"] input[name="phone"]', locale === 'ar' ? '01011112222' : '01133334444');
      await p.fill('[data-testid="checkout-form"] select[name="governorate"]', 'cairo');
      await p.fill('[data-testid="checkout-form"] input[name="area"]', 'Nasr City');
      await p.fill('[data-testid="checkout-form"] textarea[name="address"]', '1 Test St');
      await p.fill('[data-testid="order-consent"]', true);
      const total = await p.text('[data-testid="checkout-total"]');
      const methods = await p.eval<number>(`document.querySelectorAll('[data-testid="pay-methods"] input[name="payment"]').length`);
      await sleep(3200); // the form token's minimum age
      await p.click('[data-testid="order-submit"]');
      await p.waitFor(`!!document.querySelector('[data-testid="order-thanks"]')`, 20000, 'thank-you').catch(() => undefined);
      const code = await p.text('[data-testid="order-code"]');
      await p.screenshot(`${locale}-390-thanks.png`);
      const row = code ? await orderRow(code) : null;
      rec.add(`R5-FLOW-${locale}`, 'STORE', `${locale}: product price → add to cart ×2 → cart → checkout (2 of 3 methods offered) → thank-you with an ORD- code; the order is priced by the server, alert SENT by the team e-mail`,
        /9,000/.test(price) && qty === '2' && /18,000/.test(sub) && /18,000/.test(total) && methods === 2 && /^ORD-\d{4}-[A-Z0-9]{6}$/.test(code)
          && Number(row?.total_egp) === 18000 && Number(row?.delivery_egp) === 0 && row?.alert_status === 'SENT' && row?.status === 'NEW' && row?.payment_status === 'PENDING' && p.issues.length === 0,
        { price, qty, sub, total, methods, code, row, issues: p.issues.slice(0, 3) });
      await p.close();
    }
  } finally {
    browser.close();
  }

  // ---- API rules (fresh token from the checkout page)
  const html = (await anon.get('/ar/checkout', UA)).text;
  const t = tokenFrom(html) ?? '';
  await sleep(3200);
  const tampered = await anon.post('/api/order', order(t, { totalEgp: 1, subtotalEgp: 1, lines: [{ model: '16r', qty: 1, unitEgp: 1, priceEgp: 1 }] }), { 'x-forwarded-for': ip() });
  const tRow = tampered.json?.code ? await orderRow(tampered.json.code) : null;
  rec.add('R5-TAMPER', 'STORE', 'a tampered client price or total is ignored: the server stores and answers 9,000 for one 16R', tampered.status === 201 && tampered.json?.totalEgp === 9000 && Number(tRow?.total_egp) === 9000, { status: tampered.status, body: tampered.json, row: tRow });
  await su.query(`UPDATE cms.catalog_controllers SET available = false WHERE model = '4r'`);
  const unavailable = await anon.post('/api/order', order(t, { lines: [{ model: '4r', qty: 1 }] }), { 'x-forwarded-for': ip() });
  await su.query(`UPDATE cms.catalog_controllers SET available = true WHERE model = '4r'`);
  rec.add('R5-UNAVAILABLE', 'STORE', 'an unavailable board is refused (409 UNAVAILABLE) and nothing is stored', unavailable.status === 409 && unavailable.json?.code === 'UNAVAILABLE', { status: unavailable.status, body: unavailable.json });
  const offMethod = await anon.post('/api/order', order(t, { payment: 'instapay' }), { 'x-forwarded-for': ip() });
  rec.add('R5-METHOD-OFF', 'STORE', 'a payment method switched off in the admin is refused (422)', offMethod.status === 422 && offMethod.json?.fieldErrors?.payment === 'UNAVAILABLE', { status: offMethod.status });
  const n0 = await orderCount();
  const honeypot = await anon.post('/api/order', order(t, { website: 'http://spam' }), { 'x-forwarded-for': ip() });
  const foreign = await new Client(BASE, 'evil', false).post('/api/order', order(t), { origin: 'https://evil.example', 'x-forwarded-for': ip() });
  rec.add('R5-ABUSE', 'STORE', 'honeypot answers 202 and stores nothing; a foreign Origin is refused (403)', honeypot.status === 202 && (await orderCount()) === n0 && foreign.status === 403, { honeypot: honeypot.status, foreign: foreign.status });
  const vodafone = await anon.post('/api/order', order(t, { payment: 'vodafone_cash' }), { 'x-forwarded-for': ip() });
  rec.add('R5-WALLET', 'STORE', 'Vodafone Cash: the thank-you answer carries the wallet number from the admin', vodafone.status === 201 && vodafone.json?.vodafoneNumber === '01000000099', { status: vodafone.status });

  // ---- back to the shipped state
  const off = [
    await o.post('/api/globals/privacy-policy', { approved: !!before.privacy?.approved, ordersApproved: false }),
    await o.post('/api/globals/returns-policy', { approved: false }),
    await o.post('/api/globals/store-settings', { open: before.store?.open ?? true, instapay: true, vodafoneNumber: '' }),
  ].map((r) => r.status);
  await sleep(1500);
  const closedAgain = (await anon.get('/ar/cart', UA)).status;
  rec.add('R5-CLOSED-AGAIN', 'STORE', 'withdrawing the returns approval closes the store again (/cart 404)', off.every((s) => s === 200) && closedAgain === 404, { off, closedAgain });
  await su.end();
  const out = path.join(APP_ROOT, 'tests', 'results');
  mkdirSync(out, { recursive: true });
  const report = { base: BASE, at: new Date().toISOString(), summary: rec.summary(), total: rec.checks.length, failed: rec.checks.filter((x) => !x.pass).length, checks: rec.checks };
  writeFileSync(path.join(out, 'store-r5-latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary), `total=${report.total} failed=${report.failed}`);
  process.exit(report.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
