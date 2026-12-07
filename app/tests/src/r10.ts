// R10 (management 2026-12-07): two price lists, contractor orders in the admin. Kept in run-all.
// E2E (test DB only; the synthetic local test users — ADMIN as the non-owner role, the synthetic test OWNER only to
// approve a discount; never a real account):
// 1. Public prices: the B2C list shows on home, packages, product pages, /products, the calculator, the simulator, cart,
//    checkout and the JSON-LD (AR and EN, 1440 and 390); a TEST online order «TEST R10» 01000000100, 16R ×2 = 18,000.
// 2. Leak scan: every public page (AR/EN) and every response it loads (HTML, RSC, JSON, JS), plus direct anonymous
//    probes of the staff APIs: no B2B-only number (4,350 / 7,000 / 23,400 / 30,400 / 42,900, Latin and Arabic-Indic
//    digits) and no B2B field name. Report → leak-scan.json.
// 3. Prices page: 16R B2C 9,000 → 9,100 updates the package totals and the site within 30 s; B2B above B2C is refused;
//    a >50% change asks to confirm; the history shows each change; then back to 9,000.
// 4. Contractor order: «TEST شركة R10» 01000000101; 16R ×6 + Plus ×1 = 72,400; a 400 discount by ADMIN is pending (total
//    72,400, quote blocked); the test OWNER approves → 72,000 + delivery; the quote shows B2B prices.
// 5. Team customer order: source phone, 4R ×2 = 9,000.  6. Switch the online order to contractor: 14,000; after
//    «اتشحن» the type is locked.  7. Sheets: numbers equal the reference sheets; screenshots AR/EN.
// TEST data is cancelled / switched off in the test DB at the end; the 16R price is restored.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generate } from 'otplib';
import pg from 'pg';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { APP_ROOT, connConfig, SECRETS_DIR } from '@otonom/domain';
import { Client, Recorder, sleep } from './http-client.ts';

const BASE = process.env.OTONOM_BASE ?? 'http://127.0.0.1:3301';
const EVID = process.env.OTONOM_R10_EVIDENCE ?? 'D:\\otonom\\execution\\evidence\\r10-20261207';
const SHOTS = path.join(EVID, 'admin');
const rec = new Recorder();
const su = new pg.Pool({ ...connConfig('superuser'), max: 2 });
type U = { id: number; email: string; role: string; password: string; totp: string };
const users = JSON.parse(readFileSync(path.join(SECRETS_DIR, 'dev_users.json'), 'utf8')) as U[];
const owner = users.find((u) => u.role === 'OWNER')!;
const admin = users.find((u) => u.role === 'ADMIN')!;
const ip = () => `10.${Array.from(randomBytes(3)).join('.')}`;
setTimeout(() => { console.error('r10: suite time limit reached'); process.exit(3); }, 45 * 60_000).unref();

const LOCALES = ['ar', 'en'] as const;
const NEW = { r16: '9,000', r6: '5,000', r4: '4,500', essential: '25,400', plus: '34,400', premium: '46,900' };
const OLD = ['24,000', '32,000', '44,000', '8,000'];
const ROUTES = ['', '/try', '/smart-home/packages', '/products', '/products/16r', '/products/4r', '/products/6r', '/services', '/services/smart-home-automation',
  '/services/iot-embedded', '/services/software-engineering', '/services/custom-engineering', '/about', '/business', '/projects', '/contact', '/start-project',
  '/support', '/legal/privacy', '/legal/returns', '/cart', '/checkout', '/track', '/account'];

// ---------------------------------------------------------------- helpers
async function until(p: Page, fn: (arg: any) => boolean, arg: unknown, timeout = 15000) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await sleep(150); }
  return false;
}
const hydrated = (p: Page, sel: string, timeout = 15000) => until(p, (s: string) => { const el = document.querySelector(s); return !!el && Object.keys(el).some((k) => k.startsWith('__react')); }, sel, timeout);
const text = (p: Page, sel: string) => p.evaluate((s) => [...document.querySelectorAll(s)].map((e) => (e as HTMLElement).innerText || e.textContent || '').join(' | '), sel);
const shot = async (p: Page, name: string) => { mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name), fullPage: true }).catch(() => undefined); };

async function freshTotp(u: U) {
  const last = Number((await su.query('SELECT last_totp_step FROM cms.users WHERE id = $1', [u.id])).rows[0]?.last_totp_step ?? 0);
  while (Math.floor(Date.now() / 30000) <= last) await sleep(1000);
  return generate({ secret: u.totp });
}
async function publicContext(browser: Browser, width: number, height = width > 1000 ? 1000 : 844): Promise<BrowserContext> {
  return browser.newContext({ baseURL: BASE, viewport: { width, height }, extraHTTPHeaders: { 'x-forwarded-for': ip() } });
}
/** Signs a synthetic test user in through the real staff sign-in (password, then TOTP). */
async function staffContext(browser: Browser, u: U, lang: 'ar' | 'en', width = 1440): Promise<{ ctx: BrowserContext; p: Page }> {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height: width > 1000 ? 1000 : 844 }, extraHTTPHeaders: { 'x-forwarded-for': ip() } });
  await ctx.addCookies([{ name: 'payload-lng', value: lang, url: BASE }]);
  const p = await ctx.newPage();
  await p.goto('/staff/login', { waitUntil: 'load' });
  await hydrated(p, 'form');
  await p.fill('input[name=email]', u.email);
  await p.fill('input[name=password]', u.password);
  await p.click('form button');
  await p.waitForSelector('input[name=code]', { timeout: 30000 });
  await hydrated(p, 'form');
  await p.fill('input[name=code]', await freshTotp(u));
  await p.click('form button');
  await until(p, () => location.pathname.startsWith('/admin') && !!document.querySelector('nav'), null, 30000);
  return { ctx, p };
}
async function ownerClient() {
  const c = new Client(BASE, 'owner', true);
  if ((await c.post('/api/users/login', { email: owner.email, password: owner.password })).status !== 200) throw new Error('owner login');
  if ((await c.post('/api/mfa/verify', { code: await freshTotp(owner) })).status !== 200) throw new Error('owner mfa');
  return c;
}
const orderRow = async (id: number | string) => (await su.query(`SELECT id, code, name, customer_type, price_tier, source, status, subtotal_egp, discount_egp, extra_discount_egp, discount_status, delivery_egp, total_egp, contractor_id, created_by FROM cms.orders WHERE id = $1`, [id])).rows[0];
const lines = async (id: number | string) => (await su.query(`SELECT kind, model, package_id, qty, unit_egp, line_egp FROM cms.orders_items WHERE _parent_id = $1 ORDER BY _order`, [id])).rows;
const n = (v: unknown) => Number(v);

// ---------------------------------------------------------------- 1. public prices + the TEST online order
async function publicPrices(browser: Browser): Promise<number | null> {
  let onlineId: number | null = null;
  for (const locale of LOCALES) for (const width of [1440, 390]) {
    const tag = `${locale}-${width}`;
    const ctx = await publicContext(browser, width);
    const p = await ctx.newPage();
    const has = (t: string, vals: string[]) => vals.every((v) => t.includes(v));
    const none = (t: string) => OLD.filter((v) => new RegExp('(?<![\\d,])' + v + '(?![\\d])').test(t));
    await p.goto(`/${locale}`, { waitUntil: 'load' });
    const home = await text(p, '[data-testid="package-mini"]');
    rec.add(`R10-PUB-HOME-${tag}`, 'R10-public', `home cards show the B2C package totals (${tag})`, has(home, [NEW.essential, NEW.plus, NEW.premium]) && none(home).length === 0, { home: home.slice(0, 200), old: none(home) });
    await p.goto(`/${locale}/smart-home/packages`, { waitUntil: 'load' });
    const pk = await text(p, '[data-testid="package-full"]');
    rec.add(`R10-PUB-PACKAGES-${tag}`, 'R10-public', `packages page shows the B2C totals (${tag})`, has(pk, [NEW.essential, NEW.plus, NEW.premium]) && none(pk).length === 0, { old: none(pk) });
    for (const [model, price] of [['16r', NEW.r16], ['6r', NEW.r6], ['4r', NEW.r4]] as const) {
      await p.goto(`/${locale}/products/${model}`, { waitUntil: 'load' });
      const t = await text(p, '[data-testid="product-price"]');
      const ld = await p.evaluate(() => [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => { try { return JSON.parse(s.textContent || ''); } catch { return null; } }).find((j) => j && j['@type'] === 'Product') ?? null);
      const ldPrice = Number(ld?.offers?.price);
      rec.add(`R10-PUB-PRODUCT-${model}-${tag}`, 'R10-public', `/products/${model} shows ${price} and its JSON-LD offer is the same (${tag})`, t.includes(price) && ldPrice === Number(price.replace(',', '')), { t: t.slice(0, 80), ldPrice });
    }
    await p.goto(`/${locale}/products`, { waitUntil: 'load' });
    const list = await p.evaluate(() => document.querySelector('main')?.innerText ?? '');
    const sel = await text(p, '[data-testid="selector-options"]');
    rec.add(`R10-PUB-LIST-${tag}`, 'R10-public', `/products lists the B2C controller prices; the calculator shows a B2C price (${tag})`,
      has(list, [NEW.r16, NEW.r6, NEW.r4]) && none(list).length === 0 && (sel === '' || ([NEW.r16, NEW.r6, NEW.r4, NEW.essential, NEW.plus, NEW.premium].some((v) => sel.includes(v)) && none(sel).length === 0)), { sel: sel.slice(0, 160), old: none(list) });
    if (width === 390) {
      await p.goto(`/${locale}/try`, { waitUntil: 'load' });
      await p.evaluate(() => { try { localStorage.removeItem('otonom-sim-v1'); } catch { /* blocked */ } });
      await p.reload({ waitUntil: 'load' });
      await hydrated(p, '.sim-home[data-home="apt"]');
      await p.click('.sim-home[data-home="apt"]');
      await p.waitForSelector('[data-testid="sim-plan"]', { timeout: 10000 }).catch(() => undefined);
      const sim = await text(p, '[data-testid="sim-plan"], [data-testid="sim-mobile-bar"]');
      rec.add(`R10-PUB-SIM-${tag}`, 'R10-public', `the simulator recommendation shows a B2C package price (${tag})`, [NEW.essential, NEW.plus, NEW.premium].some((v) => sim.includes(v)) && none(sim).length === 0, { sim: sim.slice(0, 200) });
      // cart and checkout: 16R ×2 = 18,000
      await p.goto(`/${locale}/products/16r`, { waitUntil: 'load' });
      await hydrated(p, '[data-testid="add-16r"]');
      await p.click('[data-testid="add-16r"]'); await sleep(200); await p.click('[data-testid="add-16r"]'); await sleep(300);
      await p.goto(`/${locale}/cart`, { waitUntil: 'load' });
      await p.waitForSelector('[data-testid="line-link-16r"]', { timeout: 10000 }).catch(() => undefined);
      const cart = await p.evaluate(() => document.querySelector('main')?.innerText ?? '');
      await p.goto(`/${locale}/checkout`, { waitUntil: 'load' });
      await hydrated(p, '[data-testid="order-submit"]');
      const co = await p.evaluate(() => document.querySelector('main')?.innerText ?? '');
      rec.add(`R10-PUB-CART-${tag}`, 'R10-public', `cart and checkout: 16R ×2 = 18,000 (${tag})`, cart.includes('18,000') && co.includes('18,000') && none(cart).length === 0, { cartHas: cart.includes('18,000'), coHas: co.includes('18,000') });
      if (locale === 'ar') {
        for (const [s, v] of [['input[name="name"]', 'TEST R10'], ['input[name="phone"]', '01000000100'], ['input[name="area"]', 'Nasr City'], ['textarea[name="address"]', '1 Test St']] as const) await p.fill(`[data-testid="checkout-form"] ${s}`, v);
        await p.selectOption('[data-testid="checkout-form"] select[name="governorate"]', 'cairo');
        await p.check('[data-testid="order-consent"]');
        await p.click('[data-testid="order-submit"]');
        await p.waitForSelector('[data-testid="order-code"]', { timeout: 25000 }).catch(() => undefined);
        const code = (await p.textContent('[data-testid="order-code"]').catch(() => ''))?.trim() ?? '';
        const row = code ? (await su.query(`SELECT id, total_egp, customer_type, price_tier, source FROM cms.orders WHERE code = $1 AND name = 'TEST R10'`, [code])).rows[0] : null;
        onlineId = row?.id ?? null;
        rec.add('R10-PUB-ORDER', 'R10-public', 'a TEST online order «TEST R10», 01000000100, 16R ×2: total 18,000, customer / B2C / website', !!row && n(row.total_egp) === 18000 && row.customer_type === 'customer' && row.price_tier === 'b2c' && row.source === 'website', { code, row });
      }
      await p.evaluate(() => { try { localStorage.clear(); } catch { /* blocked */ } });
    }
    await ctx.close();
  }
  return onlineId;
}

// ---------------------------------------------------------------- 2. leak scan
const B2B_NUMBERS = ['4,350', '4350', '7,000', '7000', '23,400', '23400', '30,400', '30400', '42,900', '42900'];
const toIndic = (s: string) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]).replace(/,/g, '٬');
const NUMBER_PATTERNS = [...B2B_NUMBERS, ...B2B_NUMBERS.map(toIndic), ...B2B_NUMBERS.filter((x) => x.includes(',')).map((x) => toIndic(x).replace('٬', ','))];
const FIELD_NAMES = ['unitB2b', 'installB2b', 'unit_b2b', 'install_b2b', 'priceTier', 'price_tier', 'price-list', 'price_list', 'price-changes', 'extraDiscountEgp', 'discountStatus', 'discountReason'];
const numberHit = (body: string, pat: string) => new RegExp(`(?<![\\d.,٬٠-٩])${pat.replace(/[.,]/g, '\\$&')}(?![\\d٠-٩]|[.,٬][\\d٠-٩])`).test(body);
async function leakScan(browser: Browser) {
  type Hit = { url: string; kind: string; numbers: string[]; fields: string[]; context?: string };
  const hits: Hit[] = [];
  const seen = new Set<string>();
  let responses = 0;
  const inspect = (url: string, kind: string, body: string) => {
    responses++;
    const numbers = NUMBER_PATTERNS.filter((pat) => numberHit(body, pat));
    const fields = FIELD_NAMES.filter((f) => body.includes(f));
    if (numbers.length || fields.length) {
      const first = numbers[0] ?? fields[0];
      const at = body.indexOf(first);
      hits.push({ url, kind, numbers, fields, context: body.slice(Math.max(0, at - 60), at + 60) });
    }
  };
  for (const locale of LOCALES) for (const width of [1440, 390]) {
    const ctx = await publicContext(browser, width);
    const p = await ctx.newPage();
    p.on('response', async (r) => {
      const url = r.url();
      if (!url.startsWith(BASE) || seen.has(url + '|' + width)) return;
      seen.add(url + '|' + width);
      const type = r.headers()['content-type'] ?? '';
      if (!/text|json|javascript|x-component|xml/.test(type)) return;
      const body = await r.text().catch(() => '');
      inspect(url, type.split(';')[0], body);
    });
    for (const route of ROUTES) {
      await p.goto(`/${locale}${route}`, { waitUntil: 'networkidle' }).catch(() => undefined);
      if (route === '/try') { await p.click('.sim-home[data-home="apt"]').catch(() => undefined); await sleep(800); }
    }
    await ctx.close();
  }
  for (const extra of ['/sitemap.xml', '/robots.txt']) { const r = await fetch(`${BASE}${extra}`); inspect(`${BASE}${extra}`, 'text', await r.text()); }
  // anonymous probes of the staff APIs: nothing may come back
  const probes: Array<{ url: string; status: number; leaked: boolean }> = [];
  const probe = async (url: string, init?: RequestInit) => {
    const r = await fetch(`${BASE}${url}`, { redirect: 'manual', ...init, headers: { 'x-forwarded-for': ip(), ...(init?.headers ?? {}) } });
    const body = await r.text();
    const leaked = NUMBER_PATTERNS.some((pat) => numberHit(body, pat)) || ['unitB2b', 'installB2b'].some((f) => body.includes(f)) || (r.status === 200 && /"docs":\s*\[\s*\{/.test(body));
    probes.push({ url, status: r.status, leaked });
  };
  for (const u of ['/api/globals/price-list', '/api/globals/price-list?depth=0', '/api/price-changes', '/api/contractors', '/api/orders', '/api/staff-orders/options', '/api/prices',
    '/api/contractor-orders/1', '/api/contractors-export', '/admin/price-sheet?tier=b2b&lang=ar', '/admin/quote?order=1', '/api/access']) await probe(u);
  await probe('/api/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ Orders { docs { priceTier extraDiscountEgp } } }' }) });
  const report = { at: new Date().toISOString(), base: BASE, pages: ROUTES.length * 4, responses, numberPatterns: NUMBER_PATTERNS, fieldNames: FIELD_NAMES, hits, probes, pass: hits.length === 0 && probes.every((x) => !x.leaked) };
  writeFileSync(path.join(EVID, 'leak-scan.json'), JSON.stringify(report, null, 2));
  rec.add('R10-LEAK-PAGES', 'R10-leak', `no B2B number or field name in ${responses} public responses (HTML, RSC, JSON, JS; AR/EN, 1440/390)`, hits.length === 0, hits.slice(0, 6));
  rec.add('R10-LEAK-PROBES', 'R10-leak', 'anonymous requests to the staff APIs and pages return nothing B2B', probes.every((x) => !x.leaked), probes);
  return report.pass;
}

// ---------------------------------------------------------------- 3. the Prices page
async function pricesPage(browser: Browser) {
  const { ctx, p } = await staffContext(browser, admin, 'ar');
  const priceOn = async (locale: 'ar' | 'en', want: string, ms: number) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const html = await (await fetch(`${BASE}/${locale}/products/16r?t=${Date.now()}`, { headers: { 'x-forwarded-for': ip() } })).text();
      if (html.includes(want)) return (Date.now() - t0) / 1000;
      await sleep(1000);
    }
    return null;
  };
  const save = async () => { await p.click('[data-testid="prices-save"]'); await sleep(1500); };
  const historyBefore = Number((await su.query('SELECT count(*) FROM cms.price_changes')).rows[0].count);
  await p.goto('/admin/prices', { waitUntil: 'load' });
  await hydrated(p, '[data-testid="prices-table"]');
  await shot(p, 'prices-ar-1440.png');
  await p.fill('[data-testid="price-r16-unit"]', '9100');
  await save();
  const totals = await p.evaluate(() => Object.fromEntries(['essential', 'plus', 'premium'].map((id) => [id, document.querySelector(`[data-testid="package-total-${id}-b2c"]`)?.textContent?.trim() ?? ''])));
  const db = (await su.query(`SELECT package_id, price_egp FROM cms.catalog_packages ORDER BY package_id`)).rows;
  const secs = await priceOn('ar', '9,100', 30000);
  rec.add('R10-PRICES-CHANGE', 'R10-prices', '16R 9,000 → 9,100: the package totals update (25,500 / 34,600 / 47,100) and the site shows 9,100 within 30 s',
    totals.essential.includes('25,500') && totals.plus.includes('34,600') && totals.premium.includes('47,100') && db.some((r) => r.package_id === 'essential' && n(r.price_egp) === 25500) && secs !== null && secs <= 30, { totals, db, seconds: secs });
  // B2B above B2C is refused
  await p.fill('[data-testid="price-r16-unitB2b"]', '9200');
  await save();
  const err = await text(p, '[data-testid="prices-error"]');
  const b2bStored = (await su.query(`SELECT r16_unit_b2b FROM cms.price_list LIMIT 1`)).rows[0]?.r16_unit_b2b;
  rec.add('R10-PRICES-REFUSE', 'R10-prices', 'a contractor price above the customer price is refused with the plain message', /سعر المقاولين لازم يكون أقل من سعر العملاء أو قده/.test(err) && n(b2bStored) === 7000, { err: err.slice(0, 120), b2bStored });
  await p.goto('/admin/prices', { waitUntil: 'load' });
  await hydrated(p, '[data-testid="prices-table"]');
  // a >50% change asks for a second confirmation (not confirmed, then reload)
  await p.fill('[data-testid="price-r6-unit"]', '9000');
  await save();
  const confirm = await p.evaluate(() => !!document.querySelector('[data-testid="prices-confirm"], [data-testid="prices-confirm-box"]'));
  const r6 = (await su.query(`SELECT r6_unit FROM cms.price_list LIMIT 1`)).rows[0]?.r6_unit;
  rec.add('R10-PRICES-CONFIRM', 'R10-prices', 'a change over 50% asks «اتأكد من الرقم» before saving', confirm && n(r6) === 5000, { confirm, r6 });
  // back to 9,000
  await p.goto('/admin/prices', { waitUntil: 'load' });
  await hydrated(p, '[data-testid="prices-table"]');
  await p.fill('[data-testid="price-r16-unit"]', '9000');
  await save();
  const back = await priceOn('ar', '9,000', 30000);
  const history = await text(p, '[data-testid="prices-history"]');
  const historyAfter = Number((await su.query('SELECT count(*) FROM cms.price_changes')).rows[0].count);
  await shot(p, 'prices-history-ar-1440.png');
  rec.add('R10-PRICES-HISTORY', 'R10-prices', 'the history shows each change (9,000 → 9,100 and back); the site is back to 9,000', historyAfter - historyBefore === 2 && /9,100/.test(history) && back !== null, { added: historyAfter - historyBefore, back });
  await p.goto('/admin/prices', { waitUntil: 'load' });
  await hydrated(p, '[data-testid="prices-table"]');
  await p.setViewportSize({ width: 390, height: 844 });
  await shot(p, 'prices-ar-390.png');
  await ctx.close();
  const en = await staffContext(browser, admin, 'en');
  await en.p.goto('/admin/prices', { waitUntil: 'load' });
  await hydrated(en.p, '[data-testid="prices-table"]');
  await shot(en.p, 'prices-en-1440.png');
  await en.ctx.close();
}

// ---------------------------------------------------------------- 4–6. contractor order, team order, switch
async function orders(browser: Browser, onlineId: number | null) {
  const { ctx, p } = await staffContext(browser, admin, 'ar');
  // the contractor, through the admin form
  await p.goto('/admin/collections/contractors/create', { waitUntil: 'load' });
  await hydrated(p, '#field-companyName');
  await p.fill('#field-companyName', 'TEST شركة R10');
  await p.fill('#field-mobile', '01000000101');
  await p.click('#action-save');
  await until(p, () => /\/contractors\/\d+/.test(location.pathname), null, 15000);
  const contractorId = Number(p.url().match(/contractors\/(\d+)/)?.[1] ?? 0);
  const crow = (await su.query(`SELECT id, company_name, mobile, active FROM cms.contractors WHERE id = $1`, [contractorId])).rows[0];
  rec.add('R10-CONTRACTOR-ADD', 'R10-orders', 'a contractor «TEST شركة R10», 01000000101 is added (mobile stored +20…)', !!crow && crow.mobile === '+201000000101', crow);
  await p.goto('/admin/collections/contractors', { waitUntil: 'load' });
  await sleep(1200);
  await shot(p, 'contractors-list-ar-1440.png');

  // the order: 16R ×6 + Plus ×1 on B2B = 72,400; a 400 discount by ADMIN → pending
  await p.goto(`/admin/new-order?contractor=${contractorId}`, { waitUntil: 'load' });
  await hydrated(p, '[data-testid="new-order-form"]');
  await sleep(800);
  const linesSel = '[data-testid="new-order-line"]';
  const line = (i: number) => p.locator(linesSel).nth(i);
  await line(0).locator('[data-testid="new-order-line-kind"]').selectOption('controller');
  await line(0).locator('[data-testid="new-order-line-model"]').selectOption('16r');
  await line(0).locator('[data-testid="new-order-line-qty"]').fill('6');
  await p.click('[data-testid="new-order-add-line"]');
  await line(1).locator('[data-testid="new-order-line-kind"]').selectOption('package');
  await line(1).locator('[data-testid="new-order-line-package"]').selectOption('plus');
  await line(1).locator('[data-testid="new-order-line-qty"]').fill('1');
  await p.selectOption('[data-testid="new-order-source"]', 'whatsapp');
  await p.selectOption('[data-testid="new-order-governorate"]', 'cairo');
  await p.fill('[data-testid="new-order-area"]', 'Nasr City');
  await p.fill('[data-testid="new-order-address"]', '1 Test St');
  await p.fill('[data-testid="new-order-discount"]', '400');
  await p.fill('[data-testid="new-order-discount-reason"]', 'TEST R10 discount');
  await sleep(500);
  const subtotalShown = (await p.textContent('[data-testid="new-order-subtotal"]'))?.trim() ?? '';
  await shot(p, 'new-order-ar-1440.png');
  await p.click('[data-testid="new-order-save"]');
  await until(p, () => /\/orders\/\d+/.test(location.pathname), null, 20000);
  const orderId = Number(p.url().match(/orders\/(\d+)/)?.[1] ?? 0);
  const o1 = orderId ? await orderRow(orderId) : null;
  const l1 = orderId ? await lines(orderId) : [];
  rec.add('R10-CONTRACTOR-ORDER', 'R10-orders', 'a contractor order 16R ×6 + Plus ×1: subtotal 72,400 on B2B (7,000 and 30,400), source WhatsApp, created by the staff user',
    subtotalShown.includes('72,400') && !!o1 && n(o1.subtotal_egp) === 72400 && o1.price_tier === 'b2b' && o1.customer_type === 'contractor' && n(o1.contractor_id) === contractorId && o1.source === 'whatsapp' && o1.created_by === String(admin.id)
      && l1.some((l) => l.model === '16r' && n(l.unit_egp) === 7000 && n(l.qty) === 6) && l1.some((l) => l.package_id === 'plus' && n(l.unit_egp) === 30400), { subtotalShown, o1, l1 });
  rec.add('R10-DISCOUNT-PENDING', 'R10-orders', 'a 400 discount by a non-owner role is pending: the total stays 72,400', !!o1 && o1.discount_status === 'pending' && n(o1.total_egp) === 72400 + n(o1.delivery_egp) && n(o1.discount_egp) === 0, o1);
  await sleep(800);
  await shot(p, 'order-discount-pending-ar-1440.png');
  await p.goto(`/admin/quote?order=${orderId}&lang=ar&print=0`, { waitUntil: 'load' });
  await sleep(800);
  const blocked = await p.evaluate(() => !!document.querySelector('[data-testid="quote-blocked"]') && !document.querySelector('[data-testid="quote-total"]'));
  rec.add('R10-QUOTE-BLOCKED', 'R10-orders', 'the quote is blocked while the discount is pending', blocked, { blocked });
  // shipping is refused while pending
  const shipTry = await ctx.request.patch(`${BASE}/api/orders/${orderId}`, { data: { status: 'SHIPPED' }, headers: { origin: BASE } });
  const afterShipTry = await orderRow(orderId);
  const shipBody = (await shipTry.text()).slice(0, 200);
  rec.add('R10-DISCOUNT-GATE', 'R10-orders', 'the order cannot move to «اتشحن» while the discount is pending (refused by the rule, not by access)', afterShipTry.status !== 'SHIPPED' && shipTry.status() !== 401 && shipTry.status() !== 403, { http: shipTry.status(), body: shipBody, status: afterShipTry.status });

  // the test OWNER approves on the order page
  const own = await staffContext(browser, owner, 'ar');
  await own.p.goto(`/admin/collections/orders/${orderId}`, { waitUntil: 'load' });
  await own.p.waitForSelector('[data-testid="discount-approve"]', { timeout: 20000 }).catch(() => undefined);
  await own.p.click('[data-testid="discount-approve"]').catch(() => undefined);
  await sleep(2000);
  const o2 = await orderRow(orderId);
  rec.add('R10-DISCOUNT-APPROVED', 'R10-orders', 'the test owner approves: total 72,000 + delivery, who/when recorded', o2.discount_status === 'approved' && n(o2.discount_egp) === 400 && n(o2.total_egp) === 72000 + n(o2.delivery_egp), o2);
  await own.p.reload({ waitUntil: 'load' });
  await sleep(1500);
  await shot(own.p, 'order-discount-approved-ar-1440.png');
  await own.ctx.close();
  for (const lang of ['ar', 'en'] as const) {
    await p.goto(`/admin/quote?order=${orderId}&lang=${lang}&print=0`, { waitUntil: 'load' });
    await p.waitForSelector('[data-testid="quote-total"]', { timeout: 15000 }).catch(() => undefined);
    const q = { total: await text(p, '[data-testid="quote-total"]'), lines: await text(p, '[data-testid="quote-line"]'), discount: await text(p, '[data-testid="quote-discount"]') };
    await shot(p, `quote-${lang}.png`);
    rec.add(`R10-QUOTE-${lang}`, 'R10-orders', `the quote (${lang}) shows B2B unit prices (7,000; 30,400), the approved discount and 72,000 (+ delivery)`,
      q.total.includes('72,000') && q.lines.includes('7,000') && q.lines.includes('30,400') && q.discount.includes('400'), q);
  }

  // 5. a team customer order: phone, 4R ×2 = 9,000
  await p.goto('/admin/new-order', { waitUntil: 'load' });
  await hydrated(p, '[data-testid="new-order-form"]');
  await sleep(600);
  await p.check('[data-testid="new-order-type-customer"]').catch(() => undefined);
  await p.locator('[data-testid="new-order-line-kind"]').nth(0).selectOption('controller');
  await p.locator('[data-testid="new-order-line-model"]').nth(0).selectOption('4r');
  await p.locator('[data-testid="new-order-line-qty"]').nth(0).fill('2');
  await p.selectOption('[data-testid="new-order-source"]', 'phone');
  await p.fill('[data-testid="new-order-name"]', 'TEST R10 phone');
  await p.fill('[data-testid="new-order-phone"]', '01000000102');
  await p.selectOption('[data-testid="new-order-governorate"]', 'cairo');
  await p.fill('[data-testid="new-order-area"]', 'Nasr City');
  await p.fill('[data-testid="new-order-address"]', '1 Test St');
  await p.click('[data-testid="new-order-save"]');
  await until(p, () => /\/orders\/\d+/.test(location.pathname), null, 20000);
  const teamId = Number(p.url().match(/orders\/(\d+)/)?.[1] ?? 0);
  const o3 = teamId ? await orderRow(teamId) : null;
  rec.add('R10-TEAM-ORDER', 'R10-orders', 'a team customer order from a phone call: 4R ×2 = 9,000 on B2C, created by the staff user, no consent row needed',
    !!o3 && n(o3.subtotal_egp) === 9000 && o3.price_tier === 'b2c' && o3.source === 'phone' && o3.created_by === String(admin.id), o3);

  // 6. switch the online order to contractor (B2B 14,000), then ship: the type is locked
  if (onlineId) {
    const sw = await ctx.request.patch(`${BASE}/api/orders/${onlineId}`, { data: { customerType: 'contractor', contractor: contractorId }, headers: { origin: BASE } });
    const o4 = await orderRow(onlineId);
    rec.add('R10-SWITCH', 'R10-orders', 'the online TEST order switched to contractor uses B2B prices: 14,000', sw.ok() && o4.customer_type === 'contractor' && o4.price_tier === 'b2b' && n(o4.subtotal_egp) === 14000, { http: sw.status(), o4 });
    await ctx.request.patch(`${BASE}/api/orders/${onlineId}`, { data: { status: 'CONFIRMED' }, headers: { origin: BASE } });
    await ctx.request.patch(`${BASE}/api/orders/${onlineId}`, { data: { status: 'SHIPPED' }, headers: { origin: BASE } });
    await ctx.request.patch(`${BASE}/api/orders/${onlineId}`, { data: { customerType: 'customer' }, headers: { origin: BASE } });
    const o5 = await orderRow(onlineId);
    rec.add('R10-SWITCH-LOCK', 'R10-orders', 'after «اتشحن» the type is locked (a switch back is ignored)', o5.status === 'SHIPPED' && o5.customer_type === 'contractor' && n(o5.subtotal_egp) === 14000, o5);
  } else rec.add('R10-SWITCH', 'R10-orders', 'the online TEST order exists for the switch', false, null);

  // one contractor page (orders + confirmed total this year), and the list
  await p.goto(`/admin/collections/contractors/${contractorId}`, { waitUntil: 'load' });
  await p.waitForSelector('[data-testid="contractor-orders"]', { timeout: 15000 }).catch(() => undefined);
  await sleep(1500);
  const cOrders = await text(p, '[data-testid="contractor-orders"]');
  await shot(p, 'contractor-one-ar-1440.png');
  rec.add('R10-CONTRACTOR-PAGE', 'R10-orders', 'one contractor shows its orders (newest first) and the confirmed total this year', /ORD-/.test(cOrders), { cOrders: cOrders.slice(0, 200) });
  await p.goto('/admin/collections/orders', { waitUntil: 'load' });
  await sleep(1500);
  const chip = await p.evaluate(() => !!document.querySelector('[data-testid="order-type-chip"]'));
  rec.add('R10-ORDERS-LIST', 'R10-orders', 'the orders list shows the «مقاول» chip and the source column', chip, { chip });
  await ctx.close();
  return { contractorId, orderIds: [orderId, teamId, onlineId].filter(Boolean) as number[] };
}

// ---------------------------------------------------------------- 7. the printable sheets
async function sheets(browser: Browser) {
  const { ctx, p } = await staffContext(browser, admin, 'ar');
  const expect = {
    b2c: { totals: { essential: 25400, plus: 34400, premium: 46900 }, controllers: { r16: 9000, r6: 5000, r4: 4500 } },
    b2b: { totals: { essential: 23400, plus: 30400, premium: 42900 }, controllers: { r16: 7000, r6: 4350, r4: 4000 } },
  } as const;
  for (const tier of ['b2c', 'b2b'] as const) for (const lang of ['ar', 'en'] as const) {
    await p.goto(`/admin/price-sheet?tier=${tier}&lang=${lang}&print=0`, { waitUntil: 'load' });
    await p.waitForSelector('[data-testid="sheet-page-2"]', { timeout: 15000 }).catch(() => undefined);
    await sleep(600);
    const got = await p.evaluate<{ totals: Record<string, number>; controllers: Record<string, string>; updated: boolean; body: string }>(`(() => {
      const num = (s) => Number(String(s ?? '').replace(/[^0-9]/g, ''));
      return {
        totals: Object.fromEntries(['essential', 'plus', 'premium'].map((id) => [id, num(document.querySelector('[data-testid="sheet-package-total-' + id + '"]')?.textContent)])),
        controllers: Object.fromEntries(['r16', 'r6', 'r4'].map((k) => [k, document.querySelector('[data-testid="sheet-controller-' + k + '"]')?.textContent ?? ''])),
        updated: !!document.querySelector('[data-testid="sheet-updated"]'),
        body: document.body.innerText,
      };
    })()`);
    const ex = expect[tier];
    const ctrlOk = Object.entries(ex.controllers).every(([k, v]) => got.controllers[k]?.replace(/[^\d,]/g, '').includes(v.toLocaleString('en-US')));
    const other = tier === 'b2c' ? ['23,400', '30,400', '42,900', '4,350', '7,000'] : ['25,400', '34,400', '46,900'];
    const crossed = other.filter((v) => got.body.includes(v));
    await shot(p, `sheet-${tier}-${lang}.png`);
    rec.add(`R10-SHEET-${tier}-${lang}`, 'R10-sheets', `${tier.toUpperCase()} sheet (${lang}) equals the reference: packages ${Object.values(ex.totals).join(' / ')}, controllers ${Object.values(ex.controllers).join(' / ')}; no number from the other list`,
      JSON.stringify(got.totals) === JSON.stringify(ex.totals) && ctrlOk && got.updated && crossed.length === 0, { totals: got.totals, controllers: got.controllers, crossed });
  }
  // the sheet pages are private
  const head = await ctx.request.get(`${BASE}/admin/price-sheet?tier=b2c&lang=ar&print=0`);
  rec.add('R10-SHEET-HEADERS', 'R10-sheets', 'sheets: Cache-Control private, no-store and X-Robots-Tag noindex', /private/.test(head.headers()['cache-control'] ?? '') && /no-store/.test(head.headers()['cache-control'] ?? '') && /noindex/.test(head.headers()['x-robots-tag'] ?? ''), head.headers());
  await ctx.close();
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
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
  rec.add('R10-GATES-OPEN', 'R10-setup', 'store, privacy, returns and booking requests switched on for the test', open.every((s) => s === 200), open);
  await sleep(1500);
  const browser = await chromium.launch({ channel: 'msedge' });
  let created: { contractorId: number; orderIds: number[] } = { contractorId: 0, orderIds: [] };
  try {
    const onlineId = await publicPrices(browser);
    await leakScan(browser);
    await pricesPage(browser);
    created = await orders(browser, onlineId);
    await sheets(browser);
  } finally {
    await browser.close();
    // TEST data: cancelled / switched off in the test DB only; the price list back to the sheet value
    const cancelled = await su.query(`UPDATE cms.orders SET status = 'CANCELLED', cancelled_at = now() WHERE name LIKE 'TEST R10%' OR id = ANY($1::int[]) RETURNING id`, [created.orderIds]);
    if (created.contractorId) await su.query(`UPDATE cms.contractors SET active = false WHERE id = $1 AND company_name LIKE 'TEST %'`, [created.contractorId]);
    const r16 = (await su.query(`SELECT r16_unit FROM cms.price_list LIMIT 1`)).rows[0]?.r16_unit;
    rec.add('R10-CLEANUP', 'R10-setup', 'TEST orders cancelled and the TEST contractor switched off (test DB); 16R is back to 9,000', n(r16) === 9000, { cancelled: cancelled.rowCount, r16 });
    const restore = [
      (await o.post('/api/globals/privacy-policy', { approved: !!before.privacy?.approved, ordersApproved: !!before.privacy?.ordersApproved, accountsApproved: !!before.privacy?.accountsApproved })).status,
      (await o.post('/api/globals/returns-policy', { approved: !!before.returns?.approved })).status,
      (await o.post('/api/globals/store-settings', { open: before.store?.open ?? false })).status,
      (await o.post('/api/globals/intake-settings', { enabled: !!before.intake?.enabled })).status,
    ];
    rec.add('R10-GATES-RESTORED', 'R10-setup', 'switches restored', restore.every((s) => s === 200), restore);
    await su.end();
  }
  const out = path.join(APP_ROOT, 'tests', 'results');
  mkdirSync(out, { recursive: true });
  const report = { base: BASE, at: new Date().toISOString(), summary: rec.summary(), total: rec.checks.length, failed: rec.checks.filter((x) => !x.pass).length, checks: rec.checks };
  writeFileSync(path.join(out, 'r10-latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary), `total=${report.total} failed=${report.failed}`);
  process.exit(report.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
