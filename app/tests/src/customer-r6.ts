// R6 customer experience (owner 2026-11-29), end to end on a production build with synthetic data (local only):
// - guest checkout unchanged, «افتكر بياناتي» prefills the next checkout and «امسح بياناتي» clears it (browser, AR);
// - «تابع طلبك»: the thank-you button (signed link), code + mobile, the same neutral answer for a wrong mobile, the
//   masked view (no address, no full mobile), the stepper moving when the team confirms the order;
// - the thank-you card: e-mail code → the just-placed order is claimed → «حسابي» lists it;
// - separation: the customer cookie is refused by Payload and /admin; a staff session is refused by customer routes;
// - code attempts, sign out (every session ends), delete (orders stay, unlinked), the accounts gate, English pages.
// Everything is switched back at the end.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generate } from 'otplib';
import pg from 'pg';
import { APP_ROOT, connConfig, SECRETS_DIR } from '@otonom/domain';
import { Browser } from './browser.ts';
import { Client, Recorder, sleep } from './http-client.ts';

const BASE = process.env.OTONOM_BASE ?? 'http://127.0.0.1:3301';
const CODE = process.env.OTONOM_EMAIL_OTP_TEST_CODE ?? '483921';
const rec = new Recorder();
const su = new pg.Pool({ ...connConfig('superuser'), max: 2 });
type U = { id: number; email: string; role: string; password: string; totp: string };
const users: U[] = JSON.parse(readFileSync(path.join(SECRETS_DIR, 'dev_users.json'), 'utf8'));
const owner = users.find((u) => u.role === 'OWNER')!;
const ip = () => `10.${Array.from(randomBytes(3)).join('.')}`;
const tokenFrom = (html: string) => html.match(/\d{13}\.[A-Za-z0-9_-]{43}/)?.[0] ?? null;
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' };
const mail = () => `test-r6-${randomBytes(4).toString('hex')}@example.com`;
setTimeout(() => { console.error('customer-r6: suite time limit reached'); process.exit(3); }, 15 * 60_000).unref();

async function ownerClient() {
  const last = Number((await su.query('SELECT last_totp_step FROM cms.users WHERE id = $1', [owner.id])).rows[0]?.last_totp_step ?? 0);
  while (Math.floor(Date.now() / 30000) <= last) await sleep(1000);
  const c = new Client(BASE, 'owner', true);
  if ((await c.post('/api/users/login', { email: owner.email, password: owner.password })).status !== 200) throw new Error('owner login');
  if ((await c.post('/api/mfa/verify', { code: await generate({ secret: owner.totp }) })).status !== 200) throw new Error('owner mfa');
  return c;
}
const orderBody = (t: string, over: Record<string, unknown> = {}) => ({
  name: 'TEST R6 order', phone: `0101${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, email: '', governorate: 'giza', area: 'Dokki', address: '1 Test St',
  note: '', payment: 'cod', locale: 'ar', consent: true, website: '', t, idempotencyKey: randomUUID().replace(/-/g, ''), lines: [{ model: '16r', qty: 1 }], ...over,
});
const orderRow = async (code: string) => (await su.query(`SELECT id, customer_id, status, confirmed_at, address FROM cms.orders WHERE code = $1`, [code])).rows[0];
async function signedInClient(email: string) {
  const c = new Client(BASE, 'customer', true);
  const h = { 'x-forwarded-for': ip() };
  const a = await c.post('/api/customer/code', { email, locale: 'ar' }, h);
  const b = await c.post('/api/customer/verify', { code: CODE }, h);
  return { c, ok: a.status === 200 && b.status === 200 && c.cookies.has('otn_c') };
}

async function main() {
  const anon = new Client(BASE, 'anon', true);
  const o = await ownerClient();
  const before = { privacy: (await o.get('/api/globals/privacy-policy')).json, store: (await o.get('/api/globals/store-settings')).json };
  const on = [
    await o.post('/api/globals/privacy-policy', { approved: true, ordersApproved: true, accountsApproved: true }),
    await o.post('/api/globals/returns-policy', { approved: true }),
    await o.post('/api/globals/store-settings', { open: true, freeDelivery: true, cod: true }),
  ].map((r) => r.status);
  rec.add('R6-OPEN', 'R6', 'the OWNER approves the privacy text (orders + accounts parts) and the returns text; the store is open', on.every((s) => s === 200), { on });
  await sleep(1500);

  // ---- browser: guest order with remember-me, track button, claim from the thank-you card, «حسابي»
  const browser = await Browser.launch(BASE, path.join(APP_ROOT, 'tests', '.edge-profile-customer-r6'), path.join(APP_ROOT, '..', 'execution', 'evidence', 'screenshots', 'r6-customer'), 9361);
  let guestCode = '';
  try {
    const p = await browser.newPage(390, 844, { adminLang: null });
    await p.goto('/ar/products/16r');
    await p.waitHydrated('[data-testid="add-16r"]');
    await p.eval(`(() => { try { localStorage.removeItem('otonom-me-v1'); } catch {} return true; })()`);
    await p.click('[data-testid="add-16r"]');
    await p.goto('/ar/checkout');
    await p.waitHydrated('[data-testid="checkout-form"]');
    const headerAccount = await p.exists('[data-testid="header-account"]');
    const rememberDefault = await p.eval<boolean>(`document.querySelector('[data-testid="remember-me"]').checked`);
    const email = mail();
    for (const [sel, v] of [['input[name="name"]', 'TEST R6 guest'], ['input[name="phone"]', '01055556666'], ['input[name="email"]', email], ['select[name="governorate"]', 'cairo'], ['input[name="area"]', 'Nasr City'], ['textarea[name="address"]', '9 Hidden Address St']] as const) await p.fill(`[data-testid="checkout-form"] ${sel}`, v);
    await p.fill('[data-testid="checkout-form"] textarea[name="note"]', 'TEST note never remembered');
    await p.fill('[data-testid="order-consent"]', true);
    await sleep(3200);
    await p.click('[data-testid="order-submit"]');
    await p.waitFor(`!!document.querySelector('[data-testid="order-thanks"]')`, 20000, 'thank-you').catch(() => undefined);
    guestCode = await p.text('[data-testid="order-code"]');
    const row = guestCode ? await orderRow(guestCode) : null;
    const remembered = await p.eval<string>(`(() => { try { return localStorage.getItem('otonom-me-v1') ?? ''; } catch { return ''; } })()`);
    await p.screenshot('ar-390-thanks.png');
    rec.add('R6-GUEST', 'R6', 'guest checkout unchanged (no account needed); «افتكر بياناتي» is on by default and keeps the delivery details but never the note',
      /^ORD-/.test(guestCode) && row && row.customer_id === null && headerAccount && rememberDefault && remembered.includes('9 Hidden Address St') && remembered.includes(email) && !remembered.includes('TEST note') && p.issues.length === 0,
      { guestCode, headerAccount, rememberDefault, issues: p.issues.slice(0, 3) });

    // the thank-you card: e-mail code → the order is claimed
    const card = await p.exists('[data-testid="account-card"]');
    await p.fill('[data-testid="login-email"]', email);
    await p.click('[data-testid="login-send"]');
    await p.waitFor(`!!document.querySelector('[data-testid="login-code"]')`, 15000, 'code field');
    await p.fill('[data-testid="login-code"]', CODE);
    await p.click('[data-testid="login-verify"]');
    await p.waitFor(`!!document.querySelector('[data-testid="account-card-done"]')`, 15000, 'claimed').catch(() => undefined);
    const claimed = await orderRow(guestCode);
    rec.add('R6-CLAIM', 'R6', 'the thank-you card «احفظ طلبك»: e-mail code → account made, and the order just placed is linked to it', card && !!claimed?.customer_id, { card, customer: claimed?.customer_id });

    // track button (signed link) → the stepper
    const trackHref = await p.eval<string>(`document.querySelector('[data-testid="order-track"]')?.getAttribute('href') ?? ''`);
    await p.goto(trackHref);
    await p.waitHydrated('[data-testid="track-result"]');
    const steps = await p.eval<string>(`[...document.querySelectorAll('[data-testid="track-steps"] li')].map((li) => li.dataset.state).join(',')`);
    const trackText = await p.text('[data-testid="track-result"]');
    await p.screenshot('ar-390-track.png');
    rec.add('R6-TRACK-LINK', 'R6', 'the thank-you «تابع طلبك» opens the signed link: stepper اتسجّل current, the rest to do; no address and a masked mobile',
      /^\/ar\/track\?c=ORD-.+&t=/.test(trackHref) && steps === 'current,todo,todo,todo' && !trackText.includes('Hidden Address') && !trackText.includes('55556666') && trackText.includes('•'), { trackHref, steps });

    // «حسابي» lists the claimed order; remember-me prefill and clear
    await p.goto('/ar/account');
    await p.waitHydrated('[data-testid="account-panel"]');
    const accountHas = (await p.text('[data-testid="account-orders"]').catch(() => '')).includes(guestCode);
    await p.screenshot('ar-390-account.png');
    await p.goto('/ar/products/16r');
    await p.waitHydrated('[data-testid="add-16r"]');
    await p.click('[data-testid="add-16r"]');
    await p.goto('/ar/checkout');
    await p.waitHydrated('[data-testid="checkout-form"]');
    await sleep(500);
    const pre = await p.eval<string>(`[...['name','phone','area','address','note']].map((n) => document.querySelector('[data-testid="checkout-form"] [name="' + n + '"]').value).join('|') + '|' + document.querySelector('[data-testid="checkout-form"] select[name="governorate"]').value`);
    await p.click('[data-testid="forget-me"]');
    await sleep(300);
    const cleared = await p.eval<string>(`(() => { let s = ''; try { s = localStorage.getItem('otonom-me-v1') ?? ''; } catch {} return s + '|' + document.querySelector('[data-testid="checkout-form"] [name="name"]').value; })()`);
    rec.add('R6-REMEMBER', 'R6', '«حسابي» lists the claimed order; the next checkout is prefilled (not the note) and «امسح بياناتي» clears this device',
      accountHas && pre === 'TEST R6 guest|01055556666|Nasr City|9 Hidden Address St||cairo' && cleared === '|', { accountHas, pre, cleared });
    await p.close();

    // English pages
    const e = await browser.newPage(1440, 900, { adminLang: null });
    await e.goto('/en/track');
    await e.waitHydrated('[data-testid="track-form"]');
    const enTrack = await e.text('[data-testid="track-page"] h1');
    await e.goto('/en/account');
    const enAccount = await e.text('[data-testid="account-page"] h1');
    await e.screenshot('en-1440-account.png');
    rec.add('R6-EN', 'R6', 'English: «Track your order» and «My account» pages', enTrack === 'Track your order' && /My account|Sign in/.test(enAccount) && e.issues.length === 0, { enTrack, enAccount });
    await e.close();
  } finally {
    browser.close();
  }

  // ---- tracking by code + mobile: one neutral answer for a wrong mobile and an unknown code; the stepper moves
  const h = () => ({ 'x-forwarded-for': ip() });
  const right = await anon.post('/api/track', { code: guestCode, phone: '01055556666' }, h());
  const wrongPhone = await anon.post('/api/track', { code: guestCode, phone: '01099999999' }, h());
  const unknown = await anon.post('/api/track', { code: 'ORD-2026-ZZZZZZ', phone: '01055556666' }, h());
  rec.add('R6-TRACK-PHONE', 'R6', 'code + mobile shows the order; a wrong mobile and an unknown code get the same neutral answer',
    right.status === 200 && right.json?.code === guestCode && !JSON.stringify(right.json).includes('Hidden') && wrongPhone.status === 404 && unknown.status === 404 && wrongPhone.text === unknown.text,
    { right: right.status, wrongPhone: wrongPhone.status, unknown: unknown.status });
  const row = await orderRow(guestCode);
  const patch = await o.patch(`/api/orders/${row.id}`, { status: 'CONFIRMED' });
  const after = await orderRow(guestCode);
  const moved = await anon.post('/api/track', { code: guestCode, phone: '01055556666' }, h());
  rec.add('R6-STAMPS', 'R6', 'the team confirms in the admin → confirmedAt is stamped server-side and the stepper shows اتسجّل done, اتأكد current',
    patch.status === 200 && !!after.confirmed_at && moved.json?.steps?.map((s: { state: string }) => s.state).join(',') === 'done,current,todo,todo', { patch: patch.status, steps: moved.json?.steps });

  // ---- separation both ways
  const { c, ok } = await signedInClient(mail());
  const me = await c.get('/api/users/me');
  const admin = await c.get('/admin');
  const ordersApi = await c.get('/api/orders');
  const staffOnCustomer = await o.post('/api/customer/profile', { name: 'x' });
  rec.add('R6-SEPARATION', 'R6', 'the customer cookie is not a staff session (Payload /api/users/me empty, /admin redirects to sign-in, /api/orders refused); a staff session is refused by customer routes (401)',
    ok && me.status === 200 && !me.json?.user && [302, 303, 307].includes(admin.status) && /login/.test(admin.headers.get('location') ?? '') && [401, 403].includes(ordersApi.status) && staffOnCustomer.status === 401,
    { ok, me: me.json?.user ?? null, admin: admin.status, location: admin.headers.get('location'), ordersApi: ordersApi.status, staffOnCustomer: staffOnCustomer.status });

  // ---- code attempts: 5 wrong tries end the code, even the right one afterwards
  const t5 = new Client(BASE, 'tries', true);
  const hh = h();
  await t5.post('/api/customer/code', { email: mail() }, hh);
  const wrong = [];
  for (let i = 0; i < 5; i++) wrong.push((await t5.post('/api/customer/verify', { code: '000000' }, hh)).json?.code);
  const late = await t5.post('/api/customer/verify', { code: CODE }, hh);
  const neutral = await new Client(BASE, 'n', true).post('/api/customer/code', { email: 'nobody-r6@example.com' }, h());
  rec.add('R6-ATTEMPTS', 'R6', 'at most 5 tries per code (the right code after that is refused); any e-mail gets the same answer',
    wrong.every((x) => x === 'WRONG_CODE') && late.status === 422 && late.json?.code === 'CODE_EXPIRED' && neutral.status === 200 && neutral.json?.ok === true, { wrong, late: late.json });

  // ---- an order placed while signed in is linked; sign out ends every session; delete keeps the order, unlinked
  const html = (await c.get('/ar/checkout', UA)).text;
  await sleep(3200);
  const placed = await c.post('/api/order', orderBody(tokenFrom(html) ?? ''), h());
  const placedRow = placed.json?.code ? await orderRow(placed.json.code) : null;
  const stolen = c.cookies.get('otn_c')!;
  const logout = await c.post('/api/customer/logout', {});
  const replay = new Client(BASE, 'replay', true);
  replay.cookies.set('otn_c', stolen);
  const afterLogout = await replay.post('/api/customer/profile', { name: 'x' });
  rec.add('R6-LOGOUT', 'R6', 'an order placed while signed in is linked to the account; «اخرج» ends every session (the old cookie is refused)',
    placed.status === 201 && !!placedRow?.customer_id && logout.status === 200 && afterLogout.status === 401, { placed: placed.status, logout: logout.status, afterLogout: afterLogout.status });
  const { c: d } = await signedInClient(mail());
  const dHtml = (await d.get('/ar/checkout', UA)).text;
  await sleep(3200);
  const dOrder = await d.post('/api/order', orderBody(tokenFrom(dHtml) ?? ''), h());
  const dId = (await orderRow(dOrder.json.code)).customer_id;
  const del = await d.post('/api/customer/delete', {});
  const gone = Number((await su.query('SELECT count(*) FROM cms.customers WHERE id = $1', [dId])).rows[0].count);
  const kept = await orderRow(dOrder.json.code);
  rec.add('R6-DELETE', 'R6', '«امسح حسابي» deletes the customer; the order stays for the business, unlinked', del.status === 200 && gone === 0 && !!kept && kept.customer_id === null, { del: del.status, gone, kept: !!kept });

  // ---- the accounts gate: withdrawing the privacy accounts part hides accounts; tracking still works
  const gateOff = (await o.post('/api/globals/privacy-policy', { accountsApproved: false })).status;
  await sleep(1500);
  const accountPage = (await anon.get('/ar/account', UA)).status;
  const codeApi = (await anon.post('/api/customer/code', { email: mail() }, h())).status;
  const trackPage = (await anon.get('/ar/track', UA)).status;
  rec.add('R6-GATE', 'R6', 'without the approved «الحسابات» part: /account 404 and the code API 404; «تابع طلبك» still works with the store open',
    gateOff === 200 && accountPage === 404 && codeApi === 404 && trackPage === 200, { gateOff, accountPage, codeApi, trackPage });

  // ---- back to the shipped state
  const off = [
    await o.post('/api/globals/privacy-policy', { approved: !!before.privacy?.approved, ordersApproved: !!before.privacy?.ordersApproved, accountsApproved: false }),
    await o.post('/api/globals/returns-policy', { approved: false }),
    await o.post('/api/globals/store-settings', { open: before.store?.open ?? true }),
  ].map((r) => r.status);
  await sleep(1500);
  const closed = await Promise.all(['/ar/track', '/ar/account'].map((p) => anon.get(p, UA).then((r) => r.status)));
  rec.add('R6-CLOSED', 'R6', 'store closed again: /track and /account 404', off.every((s) => s === 200) && closed.every((s) => s === 404), { off, closed });
  await su.end();
  const out = path.join(APP_ROOT, 'tests', 'results');
  mkdirSync(out, { recursive: true });
  const report = { base: BASE, at: new Date().toISOString(), summary: rec.summary(), total: rec.checks.length, failed: rec.checks.filter((x) => !x.pass).length, checks: rec.checks };
  writeFileSync(path.join(out, 'customer-r6-latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary), `total=${report.total} failed=${report.failed}`);
  process.exit(report.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
