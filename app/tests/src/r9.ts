// R9 (owner 2026-12-01): UX fixes from the UX test. Kept in run-all so none of them can come back.
// Guards (spec "Tests"):
// 1. Menu: WebKit and Chromium, AR and EN, at 320×568, 360×640, 375×667, 390×844, 768×1024 and 740×360. Every visible menu
//    item lies inside [0, innerWidth]; the page doesn't scroll behind the open menu (after a scroll on the menu, then on
//    the page area); an outside tap and Escape close it and aria-expanded follows; the cart is in the mobile header.
// 2. No internal notes: none of the D1 phrases (AR or EN) on any public page.
// 3. Booking links: every visible «احجز زيارة» / «اختار الباقة دي» link points to /contact; every wa.me link says WhatsApp.
// 4. The full package block renders only on /smart-home/packages.
// 5. Redirects: the old URLs answer a permanent redirect to the right page.
// 6. Checkout: filled instantly → no «حصلت مشكلة», the order goes once the minimum time passes («TEST R9», 01000000090);
//    an empty submit shows the browser-side errors and focuses the first field. Then «تابع طلبك» finds it.
// 7. Simulator: a design survives a reload; «شيل» then «رجّعها» brings the room back.
// Also: a TEST booking from /contact (both options), screen lengths at 390×844, axe (0 serious/critical) on the main
// pages. Test data is cancelled in the test DB only. The R8.1 field guard (form-fields) still runs in run-all.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { generate } from 'otplib';
import pg from 'pg';
import { chromium, webkit, type Browser, type BrowserContext, type Page } from 'playwright';
import { APP_ROOT, connConfig, SECRETS_DIR } from '@otonom/domain';
import { Client, Recorder, sleep } from './http-client.ts';

const BASE = process.env.OTONOM_BASE ?? 'http://127.0.0.1:3301';
const OUT = path.join(APP_ROOT, 'tests', 'results', 'r9');
const rec = new Recorder();
const su = new pg.Pool({ ...connConfig('superuser'), max: 2 });
type U = { id: number; email: string; role: string; password: string; totp: string };
const owner = (JSON.parse(readFileSync(path.join(SECRETS_DIR, 'dev_users.json'), 'utf8')) as U[]).find((u) => u.role === 'OWNER')!;
const ip = () => `10.${Array.from(randomBytes(3)).join('.')}`;
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
setTimeout(() => { console.error('r9: suite time limit reached'); process.exit(3); }, 40 * 60_000).unref();

const LOCALES = ['ar', 'en'] as const;
type Locale = (typeof LOCALES)[number];
const ROUTES = ['', '/try', '/smart-home/packages', '/products', '/products/16r', '/products/4r', '/products/6r', '/services',
  '/services/smart-home-automation', '/services/iot-embedded', '/services/software-engineering', '/services/custom-engineering',
  '/about', '/business', '/projects', '/contact', '/start-project', '/support', '/legal/privacy', '/legal/returns', '/cart',
  '/checkout', '/track', '/account'];
const MENU_SIZES: Array<[number, number]> = [[320, 568], [360, 640], [375, 667], [390, 844], [768, 1024], [740, 360]];

/** D1: the internal notes that were shown to customers (AR and EN). */
const D1 = ['بانتظار اعتماد المالك', 'وليست منشورة على موقع المعلومات العام', 'لا تتضمن هذه الصفحة دفعًا أو حجزًا', 'طلبات الضمان والخدمة أونلاين معطّلة',
  'await owner approval and engineering validation', 'not published on the public information site', 'This page does not provide payment, booking or checkout',
  'Online warranty and service requests are disabled on the website',
  // the wording pass's wider net (production-visible phrasing only; preview-build banners are out of scope)
  'بانتظار اعتماد', 'ليست منشورة', 'معطّلة على الموقع', 'بانتظار الاعتماد', 'دون دفع إلكتروني', 'await owner approval', 'awaiting approval', 'disabled on the website', 'without online payment'];

const REDIRECTS: Array<[string, string]> = [['/smart-home', '/services/smart-home-automation'], ['/packages', '/smart-home/packages'], ['/work', '/projects'],
  ['/business/developers', '/business#developers'], ['/business/contractors', '/business#contractors']];

async function ownerClient() {
  const last = Number((await su.query('SELECT last_totp_step FROM cms.users WHERE id = $1', [owner.id])).rows[0]?.last_totp_step ?? 0);
  while (Math.floor(Date.now() / 30000) <= last) await sleep(1000);
  const c = new Client(BASE, 'owner', true);
  if ((await c.post('/api/users/login', { email: owner.email, password: owner.password })).status !== 200) throw new Error('owner login');
  if ((await c.post('/api/mfa/verify', { code: await generate({ secret: owner.totp }) })).status !== 200) throw new Error('owner mfa');
  return c;
}

const issues: Record<string, string[]> = {};
async function context(browser: Browser, width: number, height: number, touch = true): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height }, hasTouch: touch, // mobile WebKit has no wheel events in Playwright, so WebKit runs with touch but without isMobile (same viewport)
    isMobile: touch && browser.browserType().name() === 'chromium', extraHTTPHeaders: { 'x-forwarded-for': ip() } });
  ctx.on('page', (p) => {
    p.on('pageerror', (e) => (issues[p.url()] ??= []).push(String(e.message).slice(0, 200)));
  });
  return ctx;
}
/** Polls a predicate with page.evaluate: Playwright's waitForFunction evaluates a string, which the site's CSP blocks. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function until(p: Page, fn: (arg: any) => boolean, arg: unknown, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await p.evaluate(fn, arg).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`timed out after ${timeout} ms`);
}
const hydrated = (p: Page, sel: string, timeout = 15000) => until(p, (s: string) => { const el = document.querySelector(s); return !!el && Object.keys(el).some((k) => k.startsWith('__react')); }, sel, timeout);

/** Taps an element at its coordinates. Playwright's tap()/click() first scroll the element into view, and with the
 *  site's scroll-padding-top that moves the page under the sticky header, which is not what a finger does. */
async function press(p: Page, sel: string) {
  const box = await p.locator(sel).boundingBox();
  if (!box) throw new Error(`no box for ${sel}`);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  if (p.context().browser()?.browserType().name() === 'chromium') await p.touchscreen.tap(x, y); else await p.mouse.click(x, y);
}
/** A scroll at a point: a real touch drag in Chromium (DevTools scroll gesture), a wheel in WebKit. */
async function scrollAt(p: Page, x: number, y: number, dy: number) {
  if (p.context().browser()?.browserType().name() === 'chromium') {
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Input.synthesizeScrollGesture', { x: Math.round(x), y: Math.round(y), yDistance: -dy, gestureSourceType: 'touch', speed: 1200 });
    await cdp.detach();
  } else {
    await p.mouse.move(x, y);
    await p.mouse.wheel(0, dy);
  }
  await sleep(300);
}

// ---------------------------------------------------------------- 1. menu
async function menu(engine: 'webkit' | 'chromium', browser: Browser) {
  for (const locale of LOCALES) for (const [w, h] of MENU_SIZES) {
    const id = `R9-MENU-${engine}-${locale}-${w}x${h}`;
    const ctx = await context(browser, w, h);
    const p = await ctx.newPage();
    try {
      await p.goto(`/${locale}`, { waitUntil: 'load' });
      await hydrated(p, '[data-testid="menu-toggle"]');
      // the header's effects have run (StickyBarWatch marks <html>): a tap before that is undone by hydration
      await until(p, () => document.documentElement.hasAttribute('data-sticky-bar'), null, 15000);
      const cart = await p.evaluate(() => { const el = document.querySelector('[data-testid="mobile-cart"]'); const r = el?.getBoundingClientRect(); return r && r.width > 0 && r.left >= -0.5 && r.right <= innerWidth + 0.5 ? { l: r.left, r: r.right, w: r.width, h: r.height } : null; });
      rec.add(`${id}-CART`, 'R9-menu', 'the cart is visible in the mobile header', !!cart, cart);
      await p.evaluate(() => window.scrollTo({ top: 300, left: 0, behavior: 'instant' }));
      await sleep(400);
      const scrollBefore = await p.evaluate(() => window.scrollY);
      await press(p, '[data-testid="menu-toggle"]');
      await until(p, () => document.documentElement.hasAttribute('data-menu-open'), null, 5000).catch(() => undefined);
      const open = await p.evaluate(() => {
        const panel = document.querySelector('[data-testid="mobile-menu"]') as HTMLElement | null;
        const leaves = panel ? [...panel.querySelectorAll('a, button, strong, span, li, p')].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden') : [];
        const out = leaves.map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent ?? '').trim().slice(0, 24), l: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10 }; }).filter((x) => x.l < -0.5 || x.r > innerWidth + 0.5);
        const pr = panel?.getBoundingClientRect();
        const bar = document.querySelector('[data-testid="home-try-bar"]') as HTMLElement | null;
        const barVisible = !!bar && bar.getClientRects().length > 0 && getComputedStyle(bar).visibility !== 'hidden' && getComputedStyle(bar).display !== 'none' && Number(getComputedStyle(bar).opacity) > 0;
        return { expanded: document.querySelector('[data-testid="menu-toggle"]')?.getAttribute('aria-expanded'), items: leaves.length, out: out.slice(0, 6), panel: pr ? { l: pr.left, r: pr.right, t: pr.top, b: pr.bottom } : null, vw: innerWidth, vh: innerHeight, barVisible };
      });
      rec.add(`${id}-INSIDE`, 'R9-menu', 'the open menu is one column inside the screen: every visible item within [0, innerWidth]',
        open.expanded === 'true' && open.items >= 10 && open.out.length === 0 && !!open.panel && open.panel.l >= -0.5 && open.panel.r <= open.vw + 0.5, open);
      rec.add(`${id}-BAR`, 'R9-menu', 'the sticky «جرّب بيتك الذكي» bar is hidden while the menu is open', !open.barVisible, { barVisible: open.barVisible });
      // the page behind doesn't scroll: a scroll on the menu, then on the page area (the header strip above the panel)
      const mainTop = () => p.evaluate(() => Math.round(document.getElementById('main')!.getBoundingClientRect().top));
      const top0 = await mainTop();
      const panelBox = await p.locator('[data-testid="mobile-menu"]').boundingBox();
      if (panelBox) await scrollAt(p, panelBox.x + panelBox.width / 2, panelBox.y + Math.min(panelBox.height / 2, 120), 400);
      const top1 = await mainTop();
      const headerPoint = await p.evaluate(() => {
        const header = document.querySelector('header.header')!.getBoundingClientRect();
        const y = Math.round(header.top + header.height / 2);
        const hits = [...document.querySelectorAll('header.header a, header.header button, header.header summary')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
        let best: { x: number; y: number } | null = null, gap = -1;
        for (let x = 4; x < innerWidth - 4; x += 2) {
          const el = document.elementFromPoint(x, y);
          if (!el || el.closest('a, button, summary, [data-testid="mobile-menu"]')) continue;
          const d = Math.min(...hits.map((r) => (x < r.left ? r.left - x : x > r.right ? x - r.right : 0)));
          if (d > gap) { gap = d; best = { x, y }; }
        }
        return best;
      });
      if (headerPoint) await scrollAt(p, headerPoint.x, headerPoint.y, 400);
      const top2 = await mainTop();
      rec.add(`${id}-NOSCROLL`, 'R9-menu', 'the page behind the open menu does not scroll (scroll on the menu, then on the page area)', top0 === top1 && top1 === top2 && !!headerPoint, { top0, top1, top2, headerPoint });
      // Escape closes it
      await p.keyboard.press('Escape');
      await sleep(200);
      const esc = await p.evaluate(() => ({ expanded: document.querySelector('[data-testid="menu-toggle"]')?.getAttribute('aria-expanded'), open: document.documentElement.hasAttribute('data-menu-open'), y: window.scrollY }));
      rec.add(`${id}-ESC`, 'R9-menu', 'Escape closes the menu, aria-expanded follows, the scroll position is restored', esc.expanded === 'false' && !esc.open && Math.abs(esc.y - scrollBefore) <= 2, { ...esc, scrollBefore });
      // an outside tap closes it
      await press(p, '[data-testid="menu-toggle"]');
      await sleep(250);
      const reopened = await p.evaluate(() => document.querySelector('[data-testid="menu-toggle"]')?.getAttribute('aria-expanded'));
      if (headerPoint) await p.mouse.click(headerPoint.x, headerPoint.y);
      await sleep(250);
      const tapped = await p.evaluate(() => ({ expanded: document.querySelector('[data-testid="menu-toggle"]')?.getAttribute('aria-expanded'), open: document.documentElement.hasAttribute('data-menu-open'), label: document.querySelector('[data-testid="menu-toggle"]')?.getAttribute('aria-label') }));
      rec.add(`${id}-OUTSIDE`, 'R9-menu', 'an outside tap closes the menu and aria-expanded follows; the label says open menu', reopened === 'true' && tapped.expanded === 'false' && !tapped.open && tapped.label === (locale === 'ar' ? 'افتح القائمة' : 'Open menu'), { reopened, ...tapped });
      if (w === 390 && engine === 'webkit') await p.screenshot({ path: path.join(OUT, `menu-${engine}-${locale}-${w}.png`) });
    } catch (e) {
      rec.add(`${id}-RUN`, 'R9-menu', 'menu checks ran', false, String(e).slice(0, 300));
    } finally {
      await ctx.close();
    }
  }
}

// ---------------------------------------------------------------- 2, 4, 5: server HTML and redirects
async function html() {
  for (const locale of LOCALES) for (const route of ROUTES) {
    const r = await fetch(`${BASE}/${locale}${route}`, { headers: { 'x-forwarded-for': ip() } });
    const body = await r.text();
    const notes = D1.filter((s) => body.includes(s));
    const full = (body.match(/data-testid="package-full"/g) ?? []).length;
    rec.add(`R9-NOTES-${locale}${route || '/'}`, 'R9-notes', `/${locale}${route}: no internal note for the team (D1)`, r.status === 200 && notes.length === 0, { status: r.status, notes });
    const fullOk = route === '/smart-home/packages' ? full >= 3 : full === 0;
    rec.add(`R9-PKGBLOCK-${locale}${route || '/'}`, 'R9-packages', `/${locale}${route}: the full package block only on /smart-home/packages`, fullOk, { full });
  }
  for (const locale of LOCALES) for (const [from, to] of REDIRECTS) {
    const r = await fetch(`${BASE}/${locale}${from}`, { redirect: 'manual', headers: { 'x-forwarded-for': ip() } });
    const loc = r.headers.get('location') ?? '';
    const u = loc ? new URL(loc, BASE) : null;
    const got = u ? u.pathname + u.hash : '';
    rec.add(`R9-REDIRECT-${locale}${from}`, 'R9-redirects', `/${locale}${from} → 308 /${locale}${to}`, r.status === 308 && got === `/${locale}${to}`, { status: r.status, location: got });
  }
}

// ---------------------------------------------------------------- 3. booking links
const LINKS = () => [...document.querySelectorAll('a[href]')].filter((a) => a.getClientRects().length > 0 && getComputedStyle(a).visibility !== 'hidden').map((a) => {
  const u = new URL((a as HTMLAnchorElement).href);
  return { text: ((a as HTMLElement).innerText || a.textContent || '').replace(/\s+/g, ' ').trim(), host: u.host, path: u.pathname };
});
async function bookingLinks(browser: Browser) {
  for (const width of [1440, 390]) {
    const ctx = await context(browser, width, width > 1000 ? 1000 : 844, width < 1000);
    const p = await ctx.newPage();
    for (const locale of LOCALES) for (const route of ROUTES) {
      await p.goto(`/${locale}${route}`, { waitUntil: 'load' });
      const links = await p.evaluate(LINKS);
      const book = links.filter((l) => /احجز زيارة|Book a visit|اختار الباقة دي|Choose this package/i.test(l.text) && !/واتساب|WhatsApp/i.test(l.text));
      const badBook = book.filter((l) => l.host !== new URL(BASE).host || l.path !== `/${locale}/contact`);
      const wa = links.filter((l) => l.host === 'wa.me');
      const badWa = wa.filter((l) => !/واتساب|WhatsApp/i.test(l.text));
      rec.add(`R9-LINKS-${width}-${locale}${route || '/'}`, 'R9-links', `/${locale}${route} at ${width}: booking links → /contact; every WhatsApp link says WhatsApp`, badBook.length === 0 && badWa.length === 0, { book: book.length, wa: wa.length, badBook: badBook.slice(0, 4), badWa: badWa.slice(0, 4) });
    }
    // the mobile menu's own links (only visible when open)
    if (width === 390) for (const locale of LOCALES) {
      await p.goto(`/${locale}`, { waitUntil: 'load' });
      await hydrated(p, '[data-testid="menu-toggle"]');
      await press(p, '[data-testid="menu-toggle"]');
      await sleep(250);
      const links = (await p.evaluate(LINKS));
      const book = links.filter((l) => /احجز زيارة|Book a visit/i.test(l.text));
      const cartLink = links.some((l) => l.path === `/${locale}/cart`);
      const biz = links.some((l) => l.path === `/${locale}/business`);
      const work = links.some((l) => l.path === `/${locale}/projects`);
      rec.add(`R9-MENU-LINKS-${locale}`, 'R9-links', 'menu: «احجز زيارة» → /contact, «السلة» and «للشركات» present, «أعمالنا» hidden', book.length >= 1 && book.every((l) => l.path === `/${locale}/contact`) && cartLink && biz && !work, { book, cartLink, biz, work });
    }
    await ctx.close();
  }
}

// ---------------------------------------------------------------- 6. checkout, track; booking from /contact
async function flows(browser: Browser) {
  const ctx = await context(browser, 390, 844);
  const p = await ctx.newPage();
  const locale: Locale = 'ar';
  await p.goto(`/${locale}/products/16r`, { waitUntil: 'load' });
  await hydrated(p, '[data-testid="add-16r"]');
  await p.click('[data-testid="add-16r"]');
  await sleep(300);
  // empty submit: browser-side errors with the new wording, the first field focused
  await p.goto(`/${locale}/checkout`, { waitUntil: 'load' });
  await hydrated(p, '[data-testid="order-submit"]');
  await p.click('[data-testid="order-submit"]');
  await sleep(500);
  const empty = await p.evaluate(() => ({
    name: document.querySelector('[data-testid="field-error-name"]')?.textContent?.trim() ?? null,
    phone: document.querySelector('[data-testid="field-error-phone"]')?.textContent?.trim() ?? null,
    focused: (document.activeElement as HTMLInputElement | null)?.name ?? null,
    invalid: document.querySelector('[data-testid="checkout-form"] [name="name"]')?.getAttribute('aria-invalid'),
    generic: document.body.innerText.includes('حصلت مشكلة'),
  }));
  rec.add('R9-CHECKOUT-EMPTY', 'R9-checkout', 'an empty submit shows the browser-side errors with the new wording and focuses the first field',
    !!empty.name?.includes('اكتب اسمك.') && !!empty.phone?.includes('اكتب رقم موبايل مصري صحيح') && empty.focused === 'name' && empty.invalid === 'true' && !empty.generic, empty);
  // F1: fill instantly after load and tap «اطلب»: «لحظة…», then the order goes by itself, never «حصلت مشكلة»
  await p.goto(`/${locale}/checkout`, { waitUntil: 'load' });
  await hydrated(p, '[data-testid="order-submit"]');
  const t0 = Date.now();
  for (const [sel, v] of [['input[name="name"]', 'TEST R9'], ['input[name="phone"]', '01000000090'], ['input[name="area"]', 'Nasr City'], ['textarea[name="address"]', '1 Test St']] as const) await p.fill(`[data-testid="checkout-form"] ${sel}`, v);
  await p.selectOption('[data-testid="checkout-form"] select[name="governorate"]', 'cairo');
  await p.check('[data-testid="order-consent"]');
  await p.click('[data-testid="order-submit"]');
  const tapAt = Date.now() - t0;
  await sleep(150);
  const waiting = await p.evaluate(() => { const b = document.querySelector('[data-testid="order-submit"]'); return { state: b?.getAttribute('data-state'), text: b?.textContent?.trim() }; });
  let sawError = false, code = '';
  const until = Date.now() + 25000;
  while (Date.now() < until) {
    const s = await p.evaluate(() => ({ err: document.body.innerText.includes('حصلت مشكلة'), code: document.querySelector('[data-testid="order-code"]')?.textContent?.trim() ?? '' }));
    if (s.err) sawError = true;
    if (s.code) { code = s.code; break; }
    await sleep(250);
  }
  rec.add('R9-CHECKOUT-FAST', 'R9-checkout', 'a fast «اطلب» shows «لحظة…», never «حصلت مشكلة», and the order goes once the minimum time passes («TEST R9», 01000000090)',
    tapAt < 3000 && waiting.state === 'waiting' && /لحظة/.test(waiting.text ?? '') && !sawError && /^ORD-/.test(code), { tapAt, waiting, sawError, code });
  if (code) {
    await p.goto(`/${locale}/track`, { waitUntil: 'load' });
    await hydrated(p, '[data-testid="track-form"]');
    await p.fill('[data-testid="track-form"] input[name="code"]', code);
    await p.fill('[data-testid="track-form"] input[name="phone"]', '01000000090');
    await p.click('[data-testid="track-submit"]');
    await p.waitForSelector('[data-testid="track-result"]', { timeout: 15000 }).catch(() => undefined);
    const shown = (await p.textContent('[data-testid="track-code"]').catch(() => ''))?.trim();
    rec.add('R9-TRACK', 'R9-checkout', '«تابع طلبك» finds the TEST order with its code', shown === code, { shown });
    await su.query(`UPDATE cms.orders SET status = 'CANCELLED', cancelled_at = now() WHERE code = $1 AND name = 'TEST R9'`, [code]);
    const row = (await su.query('SELECT status FROM cms.orders WHERE code = $1', [code])).rows[0];
    rec.add('R9-ORDER-CANCELLED', 'R9-checkout', 'the TEST order is cancelled in the test DB', row?.status === 'CANCELLED', row);
  }
  // cart: photo, product link, «كمّل تسوّق»; checkout: «عدّل السلة»; reassurance line above «اطلب»
  await p.goto(`/${locale}/products/16r`, { waitUntil: 'load' });
  await hydrated(p, '[data-testid="add-16r"]');
  await p.click('[data-testid="add-16r"]');
  await sleep(300);
  await p.goto(`/${locale}/cart`, { waitUntil: 'load' });
  await p.waitForSelector('[data-testid="line-link-16r"]', { timeout: 10000 }).catch(() => undefined);
  const cart = await p.evaluate((l) => ({ photo: !!document.querySelector('[data-testid="line-photo-16r"]'), link: new URL((document.querySelector('[data-testid="line-link-16r"]') as HTMLAnchorElement | null)?.href ?? 'http://x/').pathname === `/${l}/products/16r`, more: new URL((document.querySelector('[data-testid="continue-shopping"]') as HTMLAnchorElement | null)?.href ?? 'http://x/').pathname === `/${l}/products` }), locale);
  await p.goto(`/${locale}/checkout`, { waitUntil: 'load' });
  await p.waitForSelector('[data-testid="edit-cart"]', { timeout: 10000 }).catch(() => undefined);
  const co = await p.evaluate(() => ({ edit: !!document.querySelector('[data-testid="edit-cart"]'), reassurance: document.querySelector('[data-testid="checkout-reassurance"]')?.textContent?.trim() ?? '' }));
  rec.add('R9-CART', 'R9-checkout', 'cart lines have a photo and a product link; «كمّل تسوّق»; checkout has «عدّل السلة» and the reassurance line',
    cart.photo && cart.link && cart.more && co.edit && co.reassurance.includes('هنكلمك نأكد الطلب والعنوان قبل الشحن') && co.reassurance.includes('الدفع عند الاستلام') && co.reassurance.includes('التوصيل مجاني'), { cart, co });

  // a TEST booking from /contact: the package chosen once, then both options
  await p.goto(`/${locale}/contact?package=essential`, { waitUntil: 'load' });
  await hydrated(p, '[data-testid="contact-package-essential"]');
  const pre = await p.evaluate(() => ({ pressed: document.querySelector('[data-testid="contact-package-essential"]')?.getAttribute('aria-pressed'), formPackages: document.querySelectorAll('[data-testid="booking-form-contact"] input[name="package"]').length }));
  const waText = await p.evaluate(() => { const a = [...document.querySelectorAll('[data-testid="option-whatsapp"] a[href*="wa.me"], a[data-testid="contact-whatsapp"]')][0] as HTMLAnchorElement | undefined; return a ? new URL(a.href).searchParams.get('text') ?? '' : ''; });
  rec.add('R9-CONTACT-ONCE', 'R9-booking', 'contact: the package is chosen once at the top (preselected from ?package=), the form has no package question, the WhatsApp message names it',
    pre.pressed === 'true' && pre.formPackages === 0 && /Essential/i.test(waText), { ...pre, waText: waText.slice(0, 160) });
  const form = '[data-testid="booking-form-contact"]';
  await p.fill(`${form} input[name="name"]`, 'TEST R9');
  await p.fill(`${form} input[name="phone"]`, '01000000090');
  await p.check(`${form} input[name="consent"]`);
  await sleep(3600);
  await p.click(`${form} [data-testid="booking-submit"], [data-testid="booking-submit"]`);
  await p.waitForSelector('[data-testid="booking-ref"]', { timeout: 20000 }).catch(() => undefined);
  const ref = (await p.textContent('[data-testid="booking-ref"]').catch(() => ''))?.trim() ?? '';
  const lead = ref ? (await su.query(`SELECT name, phone, package FROM cms.leads WHERE ref = $1`, [ref])).rows[0] : null;
  rec.add('R9-BOOKING', 'R9-booking', 'a TEST booking from /contact («سيب رقمك ونكلمك») is stored with the package from step 1', !!lead && lead.name === 'TEST R9' && lead.package === 'essential', { ref, lead: lead ? { name: lead.name, package: lead.package } : null });
  if (ref) await su.query(`UPDATE cms.leads SET status = 'NOT_INTERESTED' WHERE ref = $1 AND name = 'TEST R9'`, [ref]);
  await ctx.close();
}

// ---------------------------------------------------------------- 7. simulator; screen lengths
async function simulator(browser: Browser) {
  const ctx = await context(browser, 390, 844);
  const p = await ctx.newPage();
  const screens: Record<string, number> = {};
  for (const [key, route] of [['home', '/ar'], ['smartHome', '/ar/services/smart-home-automation']] as const) {
    await p.goto(route, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await sleep(1500);
    screens[key] = Math.round((await p.evaluate(() => document.documentElement.scrollHeight)) / 844 * 10) / 10;
  }
  await p.goto('/ar/try', { waitUntil: 'load' });
  await p.evaluate(() => { try { localStorage.removeItem('otonom-sim-v1'); } catch { /* blocked storage */ } });
  await p.reload({ waitUntil: 'load' });
  await hydrated(p, '.sim-home[data-home="apt"]');
  await p.click('.sim-home[data-home="apt"]');
  await p.waitForSelector('[data-testid="sim-room"]', { timeout: 10000 });
  await sleep(1500);
  screens.tryAfterPick = Math.round((await p.evaluate(() => document.documentElement.scrollHeight)) / 844 * 10) / 10;
  rec.add('R9-SCREENS', 'R9-length', 'at 390×844: home ≤ 6 screens, smart home ≤ 6, try after «شقة» ≤ 8', screens.home <= 6 && screens.smartHome <= 6 && screens.tryAfterPick <= 8, screens);
  // the room's own name (its first line), not the internal id, which is renumbered when a design is restored
  const rooms = () => p.evaluate(() => [...document.querySelectorAll('[data-testid="sim-room"]')].map((e) => ((e as HTMLElement).innerText || '').split(String.fromCharCode(10))[0].trim()));
  const before = await rooms();
  await p.locator('[data-testid="sim-remove-room"]').first().click();
  await p.waitForSelector('[data-testid="sim-undo-remove"]', { timeout: 3000 }).catch(() => undefined);
  const undoText = (await p.textContent('[data-testid="sim-undo"]').catch(() => ''))?.trim() ?? '';
  await p.click('[data-testid="sim-undo-remove"]').catch(() => undefined);
  await sleep(300);
  const after = await rooms();
  rec.add('R9-SIM-UNDO', 'R9-sim', '«شيل» shows «اتشالت · رجّعها»; «رجّعها» puts the room back in its place', JSON.stringify(before) === JSON.stringify(after) && /اتشالت/.test(undoText) && /رجّعها/.test(undoText), { before, after, undoText });
  await p.locator('[data-testid="sim-remove-room"]').first().click();
  await sleep(500);
  const removed = await rooms();
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('[data-testid="sim-resume"]', { timeout: 10000 }).catch(() => undefined);
  const offered = await p.evaluate(() => ({ resume: !!document.querySelector('[data-testid="sim-resume"]'), restart: !!document.querySelector('[data-testid="sim-restart"]') }));
  await p.click('[data-testid="sim-resume"]').catch(() => undefined);
  await p.waitForSelector('[data-testid="sim-room"]', { timeout: 10000 }).catch(() => undefined);
  await sleep(300);
  const restored = await rooms();
  rec.add('R9-SIM-RESTORE', 'R9-sim', 'a design survives a reload: «كمّل تصميمك» / «ابدأ من الأول», then the same rooms', offered.resume && offered.restart && removed.length === before.length - 1 && JSON.stringify(restored) === JSON.stringify(removed), { offered, removed, restored });
  await p.evaluate(() => { try { localStorage.removeItem('otonom-sim-v1'); } catch { /* blocked storage */ } });
  await ctx.close();
  return screens;
}

// ---------------------------------------------------------------- axe
async function axe(browser: Browser) {
  const pages = ['', '/smart-home/packages', '/products', '/products/16r', '/contact', '/checkout', '/try'];
  for (const width of [1440, 390]) {
    const ctx = await context(browser, width, width > 1000 ? 1000 : 844, width < 1000);
    const p = await ctx.newPage();
    for (const locale of LOCALES) {
      await p.goto(`/${locale}/products/16r`, { waitUntil: 'load' });
      await hydrated(p, '[data-testid="add-16r"]');
      await p.click('[data-testid="add-16r"]');
      for (const route of pages) {
        await p.goto(`/${locale}${route}`, { waitUntil: 'load' });
        await sleep(500);
        await p.evaluate(AXE);
        const v = await p.evaluate(() => (window as unknown as { axe: { run: (d: Document, o: object) => Promise<{ violations: Array<{ id: string; impact: string; nodes: Array<{ target: string[] }> }> }> } }).axe
          .run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] })
          .then((r) => r.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical').map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, targets: x.nodes.slice(0, 3).map((n) => n.target.join(' ')) }))));
        rec.add(`R9-AXE-${width}-${locale}${route || '/'}`, 'R9-axe', `/${locale}${route} at ${width}: axe reports 0 serious or critical issues`, v.length === 0, v);
      }
    }
    await ctx.close();
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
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
  rec.add('R9-GATES-OPEN', 'R9-setup', 'store, privacy, returns and booking requests switched on for the test', open.every((s) => s === 200), open);
  await sleep(1500);
  let screens: Record<string, number> = {};
  const wk = await webkit.launch();
  const cr = await chromium.launch({ channel: 'msedge' });
  try {
    await html();
    await menu('chromium', cr);
    await menu('webkit', wk);
    await bookingLinks(cr);
    await flows(cr);
    screens = await simulator(cr);
    await axe(cr);
    const errs = Object.entries(issues).slice(0, 6);
    rec.add('R9-PAGE-ERRORS', 'R9-setup', 'no uncaught page errors in the browser', errs.length === 0, errs);
  } finally {
    await wk.close();
    await cr.close();
    const restore = [
      (await o.post('/api/globals/privacy-policy', { approved: !!before.privacy?.approved, ordersApproved: !!before.privacy?.ordersApproved, accountsApproved: !!before.privacy?.accountsApproved })).status,
      (await o.post('/api/globals/returns-policy', { approved: !!before.returns?.approved })).status,
      (await o.post('/api/globals/store-settings', { open: before.store?.open ?? false })).status,
      (await o.post('/api/globals/intake-settings', { enabled: !!before.intake?.enabled })).status,
    ];
    rec.add('R9-GATES-RESTORED', 'R9-setup', 'switches restored', restore.every((s) => s === 200), restore);
    await su.end();
  }
  const out = path.join(APP_ROOT, 'tests', 'results');
  const report = { base: BASE, at: new Date().toISOString(), screens, summary: rec.summary(), total: rec.checks.length, failed: rec.checks.filter((x) => !x.pass).length, checks: rec.checks };
  writeFileSync(path.join(out, 'r9-latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary), `screens=${JSON.stringify(screens)}`, `total=${report.total} failed=${report.failed}`);
  process.exit(report.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
