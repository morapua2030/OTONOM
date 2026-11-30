// R8.1 (owner 2026-11-30): no small input field anywhere on the public site. Kept in run-all so it can never come back.
// Arabic and English, at 1440 and 390, on every public page and form state:
// - every public route as it loads;
// - contact with both booking options and the note panel open; checkout with an item; account (the e-mail step, the
//   code step and signed in); track (the form); start-project.
// Pass rule: every visible input (except checkbox and radio), select and textarea is at least 44 px high and has a 1 px
// border on every side. The flows still work: a TEST checkout order («TEST R8.1», 01000000081, cancelled in the test DB
// only), the e-mail-code sign-in and the track form. The store, privacy, returns and booking switches are turned on for
// the test and restored at the end (local synthetic data only).
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generate } from 'otplib';
import pg from 'pg';
import { APP_ROOT, connConfig, SECRETS_DIR } from '@otonom/domain';
import { Browser, type Page } from './browser.ts';
import { Client, Recorder, sleep } from './http-client.ts';

const BASE = process.env.OTONOM_BASE ?? 'http://127.0.0.1:3301';
const CODE = process.env.OTONOM_EMAIL_OTP_TEST_CODE ?? '483921';
const rec = new Recorder();
const su = new pg.Pool({ ...connConfig('superuser'), max: 2 });
type U = { id: number; email: string; role: string; password: string; totp: string };
const owner = (JSON.parse(readFileSync(path.join(SECRETS_DIR, 'dev_users.json'), 'utf8')) as U[]).find((u) => u.role === 'OWNER')!;
const ip = () => `10.${Array.from(randomBytes(3)).join('.')}`;
setTimeout(() => { console.error('form-fields: suite time limit reached'); process.exit(3); }, 25 * 60_000).unref();

const ROUTES = ['', '/try', '/smart-home', '/smart-home/packages', '/products', '/products/16r', '/products/4r', '/products/6r', '/products/compare',
  '/services', '/services/smart-home-automation', '/services/iot-embedded', '/services/software-engineering', '/services/custom-engineering',
  '/about', '/projects', '/contact', '/start-project', '/support', '/support/warranty', '/business/developers', '/business/contractors',
  '/business/request-a-proposal', '/legal/privacy', '/legal/returns', '/shop', '/cart', '/checkout', '/track', '/account'];

type Field = { tag: string; name: string; h: number; borders: string[] };
/** Every visible form control except checkbox, radio, hidden, range and file (honeypots are aria-hidden). */
const FIELDS = `[...document.querySelectorAll('input, select, textarea')]
  .filter((e) => !['checkbox', 'radio', 'hidden', 'range', 'file'].includes(e.type) && !e.closest('[aria-hidden="true"], [hidden]') && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden')
  .map((e) => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { tag: e.tagName.toLowerCase() + (e.type ? ':' + e.type : ''), name: e.name || e.id, h: Math.round(r.height * 10) / 10, borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth] }; })`;
const small = (fields: Field[]) => fields.filter((f) => f.h < 44 || f.borders.some((b) => b !== '1px'));

async function measure(p: Page, id: string, title: string, expectFields = false) {
  const fields = await p.eval<Field[]>(FIELDS);
  const bad = small(fields);
  rec.add(id, 'R81-fields', title, bad.length === 0 && (!expectFields || fields.length > 0), { n: fields.length, bad: bad.slice(0, 6) });
  return fields;
}

async function ownerClient() {
  const last = Number((await su.query('SELECT last_totp_step FROM cms.users WHERE id = $1', [owner.id])).rows[0]?.last_totp_step ?? 0);
  while (Math.floor(Date.now() / 30000) <= last) await sleep(1000);
  const c = new Client(BASE, 'owner', true);
  if ((await c.post('/api/users/login', { email: owner.email, password: owner.password })).status !== 200) throw new Error('owner login');
  if ((await c.post('/api/mfa/verify', { code: await generate({ secret: owner.totp }) })).status !== 200) throw new Error('owner mfa');
  return c;
}

async function states(browser: Browser, locale: 'ar' | 'en', width: number, flows: boolean) {
  const tag = `${locale}-${width}`;
  const p = await browser.newPage(width, width > 1000 ? 1000 : 844, { adminLang: null });
  await p.setHeaders({ 'x-forwarded-for': ip() });
  for (const route of ROUTES) {
    await p.goto(`/${locale}${route}`);
    await p.eval(`document.fonts.ready`);
    await measure(p, `R81-PAGE-${tag}${route || '/'}`, `/${locale}${route || ''} at ${width}: every field ≥ 44 px with a 1 px border`);
  }

  // contact: both booking options shown, the note panel open
  await p.goto(`/${locale}/contact`);
  await p.waitHydrated('.booking-more');
  await p.click('.booking-more');
  await p.waitFor(`!!document.querySelector('.booking-form textarea') && document.querySelector('.booking-form textarea').getClientRects().length > 0`, 5000, 'note panel');
  const options = await p.eval<number>(`document.querySelectorAll('[data-testid="option-whatsapp"], [data-testid="option-form"]').length`);
  const contact = await measure(p, `R81-CONTACT-${tag}`, `contact (both booking options, note open) at ${width}`, true);
  rec.add(`R81-CONTACT-OPTIONS-${tag}`, 'R81-fields', 'contact shows both booking options', options === 2 && contact.length >= 3, { options, n: contact.length });

  // checkout with an item
  await p.goto(`/${locale}/products/16r`);
  await p.waitHydrated('[data-testid="add-16r"]');
  await p.click('[data-testid="add-16r"]');
  await sleep(300);
  await p.goto(`/${locale}/checkout`);
  await p.waitHydrated('[data-testid="checkout-form"]');
  const checkout = await measure(p, `R81-CHECKOUT-${tag}`, `checkout with an item at ${width}`, true);
  const select = await p.eval<{ appearance: string; pos: string; padEnd: string }>(`(() => { const s = document.querySelector('[data-testid="checkout-form"] select'); const cs = getComputedStyle(s); return { appearance: cs.appearance, pos: cs.backgroundPositionX, padEnd: cs.paddingInlineEnd }; })()`);
  const dirs = await p.eval<Record<string, string | null>>(`Object.fromEntries(['phone', 'email'].map((n) => [n, document.querySelector('[data-testid="checkout-form"] [name="' + n + '"]')?.getAttribute('dir') ?? null]))`);
  rec.add(`R81-SELECT-${tag}`, 'R81-fields', 'select: no native arrow, own chevron at the end of the text (left in Arabic, right in English); mobile and e-mail stay ltr',
    checkout.some((f) => f.tag.startsWith('select')) && select.appearance === 'none' && (locale === 'ar' ? select.pos === '14px' : select.pos === 'calc(100% - 14px)') && select.padEnd === '42px' && dirs.phone === 'ltr' && dirs.email === 'ltr', { select, dirs });

  let code = '';
  if (flows) {
    for (const [sel, v] of [['input[name="name"]', 'TEST R8.1'], ['input[name="phone"]', '01000000081'], ['select[name="governorate"]', 'cairo'], ['input[name="area"]', 'Nasr City'], ['textarea[name="address"]', '1 Test St']] as const) await p.fill(`[data-testid="checkout-form"] ${sel}`, v);
    await p.fill('[data-testid="order-consent"]', true);
    await sleep(3200);
    await p.click('[data-testid="order-submit"]');
    await p.waitFor(`!!document.querySelector('[data-testid="order-thanks"]')`, 20000, 'thank-you').catch(() => undefined);
    code = (await p.text('[data-testid="order-code"]')).trim();
    rec.add(`R81-FLOW-CHECKOUT-${tag}`, 'R81-flows', 'a TEST checkout order still goes through («TEST R8.1», 01000000081)', /^ORD-/.test(code), { code });
  }

  // track: the form, then (flows) a real lookup
  await p.goto(`/${locale}/track`);
  await p.waitHydrated('[data-testid="track-form"]');
  await measure(p, `R81-TRACK-${tag}`, `track form at ${width}`, true);
  const trackDirs = await p.eval<Array<string | null>>(`[...document.querySelectorAll('[data-testid="track-form"] input')].map((e) => e.getAttribute('dir'))`);
  rec.add(`R81-TRACK-DIR-${tag}`, 'R81-fields', 'track: code and mobile stay ltr', trackDirs.length === 2 && trackDirs.every((d) => d === 'ltr'), trackDirs);
  if (flows && code) {
    await p.fill('[data-testid="track-form"] input[name="code"]', code);
    await p.fill('[data-testid="track-form"] input[name="phone"]', '01000000081');
    await p.click('[data-testid="track-submit"]');
    await p.waitFor(`!!document.querySelector('[data-testid="track-result"]')`, 15000, 'track result').catch(() => undefined);
    const shown = (await p.text('[data-testid="track-code"]')).trim();
    rec.add(`R81-FLOW-TRACK-${tag}`, 'R81-flows', 'the track form finds the order', shown === code, { shown });
    await su.query(`UPDATE cms.orders SET status = 'CANCELLED', cancelled_at = now() WHERE code = $1 AND name = 'TEST R8.1'`, [code]);
    const row = (await su.query(`SELECT status FROM cms.orders WHERE code = $1`, [code])).rows[0];
    rec.add(`R81-FLOW-CANCEL-${tag}`, 'R81-flows', 'the TEST order is cancelled in the test DB', row?.status === 'CANCELLED', row);
  }

  // account: the e-mail step, the code step, signed in
  await p.goto(`/${locale}/account`);
  await p.waitHydrated('[data-testid="login-email"]');
  await measure(p, `R81-ACCOUNT-EMAIL-${tag}`, `account, the e-mail step at ${width}`, true);
  await p.fill('[data-testid="login-email"]', `test-r81-${randomBytes(4).toString('hex')}@example.com`);
  await p.click('[data-testid="login-send"]');
  await p.waitFor(`!!document.querySelector('[data-testid="login-code"]')`, 15000, 'code field');
  await measure(p, `R81-ACCOUNT-CODE-${tag}`, `account, the code step at ${width}`, true);
  const codeDir = await p.eval<string | null>(`document.querySelector('[data-testid="login-code"]').getAttribute('dir')`);
  await p.fill('[data-testid="login-code"]', CODE);
  await p.click('[data-testid="login-verify"]');
  await p.waitFor(`!!document.querySelector('[data-testid="account-panel"]')`, 20000, 'signed in').catch(() => undefined);
  const signedIn = await p.exists('[data-testid="account-panel"]');
  const acct = await measure(p, `R81-ACCOUNT-IN-${tag}`, `account signed in (delivery details) at ${width}`, true);
  rec.add(`R81-FLOW-SIGNIN-${tag}`, 'R81-flows', 'the e-mail-code sign-in works; the code field stays ltr; the 5 delivery fields use the shared rule',
    signedIn && codeDir === 'ltr' && acct.length === 5, { signedIn, codeDir, n: acct.length });
  await p.screenshot(`r81-account-${tag}.png`);
  rec.add(`R81-ISSUES-${tag}`, 'R81-fields', 'no console errors or failed requests', p.issues.length === 0, p.issues.slice(0, 5));
  await p.close();
}

async function main() {
  const o = await ownerClient();
  const before = {
    privacy: (await o.get('/api/globals/privacy-policy')).json, returns: (await o.get('/api/globals/returns-policy')).json,
    store: (await o.get('/api/globals/store-settings')).json, intake: (await o.get('/api/globals/intake-settings')).json,
  };
  const open = [
    (await o.post('/api/globals/privacy-policy', { approved: true, ordersApproved: true, accountsApproved: true })).status,
    (await o.post('/api/globals/returns-policy', { approved: true })).status,
    (await o.post('/api/globals/store-settings', { open: true, freeDelivery: true, cod: true })).status,
    (await o.post('/api/globals/intake-settings', { enabled: true, retentionMonths: 12 })).status,
  ];
  rec.add('R81-GATES-OPEN', 'R81-setup', 'store, privacy, returns and booking requests switched on for the test', open.every((s) => s === 200), open);
  await sleep(1500);
  const browser = await Browser.launch(BASE, path.join(APP_ROOT, 'tests', '.edge-form-fields'), path.join(APP_ROOT, 'tests', 'results', 'form-fields'), 9361);
  try {
    for (const locale of ['ar', 'en'] as const) for (const width of [1440, 390]) await states(browser, locale, width, width === 390);
  } finally {
    browser.close();
    const restore = [
      (await o.post('/api/globals/privacy-policy', { approved: !!before.privacy?.approved, ordersApproved: !!before.privacy?.ordersApproved, accountsApproved: !!before.privacy?.accountsApproved })).status,
      (await o.post('/api/globals/returns-policy', { approved: !!before.returns?.approved })).status,
      (await o.post('/api/globals/store-settings', { open: before.store?.open ?? false })).status,
      (await o.post('/api/globals/intake-settings', { enabled: !!before.intake?.enabled })).status,
    ];
    rec.add('R81-GATES-RESTORED', 'R81-setup', 'switches restored', restore.every((s) => s === 200), restore);
    await su.end();
  }
  const out = path.join(APP_ROOT, 'tests', 'results');
  mkdirSync(out, { recursive: true });
  const report = { base: BASE, at: new Date().toISOString(), summary: rec.summary(), total: rec.checks.length, failed: rec.checks.filter((x) => !x.pass).length, checks: rec.checks };
  writeFileSync(path.join(out, 'form-fields-latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary), `total=${report.total} failed=${report.failed}`);
  process.exit(report.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
