// R8 (owner 2026-11-30) in a real browser, Arabic and English, at 1440 and 390 (local production build, synthetic data):
// - /try apartment: no garage, curtain or pump in the routines, the Alexa commands or the house; room names in the
//   lines; the kitchen card shows the fixed gas chip; villa: the garage and curtain lines and the pump routine;
//   «+ أوضة» → جراج gives a card with lights and «باب جراج» only; «ضيفه لخطتي» toggles and shows in «خطتك»;
// - «حسابي» signed in: the empty state, then the orders list; the delete panel opens inline and can be cancelled;
// - the footer: 15 links, every site link answers 200; the packages table fits 390 px with the three prices visible;
// - the legal pages: every h2 is short and the pages have paragraphs; the 4R/6R photos use the new files.
// The store, privacy and returns approvals are switched on for the account, footer and legal checks and restored.
import { randomBytes, randomUUID } from 'node:crypto';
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
const tokenFrom = (html: string) => html.match(/\d{13}\.[A-Za-z0-9_-]{43}/)?.[0] ?? null;
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' };
setTimeout(() => { console.error('r8: suite time limit reached'); process.exit(3); }, 20 * 60_000).unref();
const LOCALES = ['ar', 'en'] as const;
const WIDTHS = [1440, 390] as const;
const settle = `(async () => { await document.fonts.ready; await new Promise((r) => setTimeout(r, 400)); })()`;
const T = {
  ar: { morningApt: 'نور أوضة نوم 1 يولّع', morningVilla: 'ستارة الريسبشن تتفتح', garage: 'باب الجراج يتقفل', banned: /جراج|ستارة|موتور/, gas: 'حساس غاز · في كل الباقات', q: 'نوع الأوضة إيه؟', types: ['ريسبشن', 'أوضة نوم', 'مطبخ', 'حمام', 'طرقة', 'سلم', 'جنينة', 'جراج'], garageDev: '+ باب جراج', add: '+ ضيفه لخطتي', inPlan: '✓ في خطتك', morning: 'صباح الخير', alexaGarage: 'Alexa، اقفل باب الجراج', alexaCurtain: 'Alexa، افتح ستارة الريسبشن' },
  en: { morningApt: 'Bedroom 1 light turns on', morningVilla: 'Reception curtain opens', garage: 'Garage door closes', banned: /garage|curtain|pump/i, gas: 'Gas sensor · in every package', q: 'What kind of room?', types: ['Reception', 'Bedroom', 'Kitchen', 'Bathroom', 'Corridor', 'Stairs', 'Garden', 'Garage'], garageDev: '+ Garage door', add: '+ Add to my plan', inPlan: '✓ In your plan', morning: 'Good morning', alexaGarage: 'Alexa, close the garage door', alexaCurtain: 'Alexa, open the reception curtain' },
};

async function ownerClient() {
  const last = Number((await su.query('SELECT last_totp_step FROM cms.users WHERE id = $1', [owner.id])).rows[0]?.last_totp_step ?? 0);
  while (Math.floor(Date.now() / 30000) <= last) await sleep(1000);
  const c = new Client(BASE, 'owner', true);
  if ((await c.post('/api/users/login', { email: owner.email, password: owner.password })).status !== 200) throw new Error('owner login');
  if ((await c.post('/api/mfa/verify', { code: await generate({ secret: owner.totp }) })).status !== 200) throw new Error('owner mfa');
  return c;
}

async function pickHome(p: Page, home: 'apt' | 'villa') {
  await p.waitHydrated(`.sim-home[data-home="${home}"]`);
  await p.click(`.sim-home[data-home="${home}"]`);
  await p.waitFor(`document.querySelectorAll('[data-testid="sim-room"]').length > 0 && document.querySelector('.sim-home[data-home="${home}"]')?.getAttribute('aria-pressed') === 'true'`, 10000, 'home picked');
}
const s3text = `(document.querySelector('#sim-s3')?.innerText ?? '')`;
const routineLines = (id: string) => `[...document.querySelectorAll('.sim-routine[data-routine="${id}"] .sim-act-text')].map((e) => e.textContent)`;

async function tryPage(browser: Browser, locale: 'ar' | 'en', width: number) {
  const L = T[locale], tag = `${locale}-${width}`;
  const p = await browser.newPage(width, width > 1000 ? 1000 : 844, { adminLang: null });
  await p.goto(`/${locale}/try`);
  await pickHome(p, 'apt');
  const apt = await p.eval<{ s3: string; s2banned: boolean; morning: string[]; cmds: string[]; pump: boolean; heart: number; gas: Array<string | null>; kitchenGas: boolean; corridorDevs: boolean; acRows: number }>(`(() => {
    const cards = [...document.querySelectorAll('[data-testid="sim-room"]')];
    const s2 = document.querySelector('#sim-s2')?.innerText ?? '';
    return { s3: ${s3text}, s2banned: /جراج|موتور|garage|pump/i.test(s2), morning: ${routineLines('morning')}, cmds: [...document.querySelectorAll('.sim-cmd')].map((e) => e.textContent),
      pump: !!document.querySelector('.sim-routine[data-routine="pump"]'), heart: document.querySelectorAll('.sim-heart').length,
      gas: [...document.querySelectorAll('[data-testid="sim-gas-chip"]')].map((e) => e.textContent), kitchenGas: !!cards[3]?.querySelector('[data-testid="sim-gas-chip"]'),
      corridorDevs: !!cards[5]?.querySelector('.sim-devs'), acRows: cards.filter((c) => c.querySelector('.sim-switch-row')).length };
  })()`);
  rec.add(`R8-TRY-APT-${tag}`, 'R8-try', 'apartment: no garage, curtain or pump in routines, Alexa or house; room names in the lines; kitchen gas chip; no AC switch outside reception/bedrooms; corridor has no devices block',
    !L.banned.test(apt.s3) && !apt.s2banned && !apt.pump && apt.morning[0] === L.morningApt && apt.morning.length === 2 && apt.cmds.length === 4 && apt.heart === 0
      && apt.gas.length === 1 && apt.gas[0] === L.gas && apt.kitchenGas && !apt.corridorDevs && apt.acRows === 3, { ...apt, s3: apt.s3.slice(0, 120) });

  // «ضيفه لخطتي» toggles and shows in «خطتك»
  const btn = '.sim-routine[data-routine="morning"] [data-testid="sim-plan-add"]';
  await p.waitHydrated(btn);
  const off = await p.eval<{ text?: string; pressed?: string | null; play: number; add: number }>(`(() => { const b = document.querySelector('${btn}'), play = document.querySelector('.sim-routine[data-routine="morning"] .sim-play'); return { text: b?.textContent, pressed: b?.getAttribute('aria-pressed'), play: Math.round(play.getBoundingClientRect().height), add: Math.round(b.getBoundingClientRect().height) }; })()`);
  await p.click(btn);
  await p.waitFor(`document.querySelector('${btn}')?.getAttribute('aria-pressed') === 'true'`, 5000, 'plan on');
  await sleep(700); // the button's background transition
  const on = await p.eval<{ text?: string; plan: string[]; bg: string }>(`({ text: document.querySelector('${btn}')?.textContent, plan: [...document.querySelectorAll('.sim-plan .sim-tag')].map((e) => e.textContent), bg: getComputedStyle(document.querySelector('${btn}')).backgroundColor })`);
  await p.click(btn);
  await p.waitFor(`document.querySelector('${btn}')?.getAttribute('aria-pressed') === 'false'`, 5000, 'plan off');
  const after = await p.eval<string[]>(`[...document.querySelectorAll('.sim-plan .sim-tag')].map((e) => e.textContent)`);
  rec.add(`R8-TRY-PLAN-${tag}`, 'R8-try', '«ضيفه لخطتي» (same height as «جرّبه») toggles to «في خطتك» with the light fill and adds the routine to «خطتك»',
    off.text === L.add && off.pressed === 'false' && off.play === off.add && on.text === L.inPlan && on.plan.includes(L.morning) && on.bg === 'rgb(232, 246, 253)' && !after.includes(L.morning), { off, on, after });

  // «+ أوضة» → جراج
  await p.click('[data-testid="sim-add-room"]');
  await p.waitFor(`!!document.querySelector('[data-testid="sim-add-panel"]')`, 5000, 'add panel');
  const panel = await p.eval<{ q?: string; types: string[]; expanded?: string | null }>(`({ q: document.querySelector('#sim-add-q')?.textContent, types: [...document.querySelectorAll('.sim-add-panel .sim-add-type')].map((e) => e.textContent), expanded: document.querySelector('[data-testid="sim-add-room"]')?.getAttribute('aria-expanded') })`);
  const n0 = await p.eval<number>(`document.querySelectorAll('[data-testid="sim-room"]').length`);
  await p.click('.sim-add-panel .sim-add-type[data-type="garage"]');
  await p.waitFor(`document.querySelectorAll('[data-testid="sim-room"]').length === ${n0 + 1}`, 5000, 'garage added');
  const garage = await p.eval<{ name?: string; ac: boolean; devs: string[]; gas: boolean; lines?: string; panel: boolean; focus: boolean }>(`(() => { const c = [...document.querySelectorAll('[data-testid="sim-room"]')].at(-1); return { name: c.querySelector('.sim-room-name')?.textContent, ac: !!c.querySelector('.sim-switch-row'), devs: [...c.querySelectorAll('.sim-dev-add, .sim-dev-on')].map((e) => e.textContent.trim()), gas: !!c.querySelector('[data-testid="sim-gas-chip"]'), lines: c.querySelector('[data-testid="sim-lines"]')?.textContent, panel: !!document.querySelector('[data-testid="sim-add-panel"]'), focus: document.activeElement === document.querySelector('[data-testid="sim-add-room"]') }; })()`);
  rec.add(`R8-TRY-ADD-GARAGE-${tag}`, 'R8-try', '«+ أوضة» asks «نوع الأوضة إيه؟» with the 8 types; جراج gives lights and «باب جراج» only; the panel closes and focus returns',
    panel.q === L.q && JSON.stringify(panel.types) === JSON.stringify(L.types) && panel.expanded === 'true' && garage.name === L.types[7] && !garage.ac && garage.devs.length === 1 && garage.devs[0] === L.garageDev && !garage.gas && garage.lines === '1' && !garage.panel && garage.focus, { panel, garage });
  // Escape closes the panel
  await p.click('[data-testid="sim-add-room"]');
  await p.waitFor(`!!document.querySelector('[data-testid="sim-add-panel"]')`, 5000, 'add panel 2');
  await p.eval(`document.querySelector('.sim-add-panel .sim-add-type').focus(), document.querySelector('.sim-add-panel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await p.waitFor(`!document.querySelector('[data-testid="sim-add-panel"]')`, 5000, 'escape closes');
  rec.add(`R8-TRY-ADD-ESC-${tag}`, 'R8-try', 'Escape closes the room-type panel', true);

  // villa
  await pickHome(p, 'villa');
  const villa = await p.eval<{ morning: string[]; leave: string[]; pump: boolean; cmds: string[] }>(`({ morning: ${routineLines('morning')}, leave: ${routineLines('leave')}, pump: !!document.querySelector('.sim-routine[data-routine="pump"]'), cmds: [...document.querySelectorAll('.sim-cmd')].map((e) => e.textContent) })`);
  rec.add(`R8-TRY-VILLA-${tag}`, 'R8-try', 'villa: «ستارة الريسبشن تتفتح», «باب الجراج يتقفل», the pump routine and five Alexa commands with the garage and the curtain',
    villa.morning[1] === L.morningVilla && villa.leave.at(-1) === L.garage && villa.pump && villa.cmds.length === 5 && villa.cmds[2] === L.alexaGarage && villa.cmds[3] === L.alexaCurtain, villa);
  const overflow = await p.eval<number>(`document.documentElement.scrollWidth - innerWidth`);
  rec.add(`R8-TRY-OVERFLOW-${tag}`, 'R8-try', 'no horizontal overflow', overflow <= 0, { overflow });
  rec.add(`R8-TRY-ISSUES-${tag}`, 'R8-try', 'no console errors or failed requests', p.issues.length === 0, p.issues.slice(0, 5));
  await p.screenshot(`r8-try-${tag}.png`);
  await p.close();
}

async function account(browser: Browser, locale: 'ar' | 'en', width: number) {
  const tag = `${locale}-${width}`;
  const email = `test-r8-${randomBytes(4).toString('hex')}@example.com`;
  const p = await browser.newPage(width, width > 1000 ? 1000 : 844, { adminLang: null });
  await p.setHeaders({ 'x-forwarded-for': ip() });
  await p.goto(`/${locale}/account`);
  await p.waitHydrated('[data-testid="login-email"]');
  await p.fill('[data-testid="login-email"]', email);
  await p.click('[data-testid="login-send"]');
  await p.waitFor(`!!document.querySelector('[data-testid="login-code"]')`, 15000, 'code field');
  await p.fill('[data-testid="login-code"]', CODE);
  await p.click('[data-testid="login-verify"]');
  await p.waitFor(`!!document.querySelector('[data-testid="account-panel"]')`, 20000, 'account panel');
  await p.waitHydrated('[data-testid="account-delete-open"]');
  await p.eval(settle);
  const empty = await p.eval<{ h1?: string; email?: string; dir?: string | null; empty?: string; cta?: string | null; orders: number; logout: boolean; overflow: number }>(`({ h1: document.querySelector('.acct h1, [data-testid="account-panel"] h1')?.textContent, email: document.querySelector('[data-testid="account-email"]')?.textContent, dir: document.querySelector('[data-testid="account-email"]')?.getAttribute('dir'), empty: document.querySelector('[data-testid="account-orders-empty"]')?.innerText, cta: document.querySelector('[data-testid="account-orders-empty"] a')?.getAttribute('href'), orders: document.querySelectorAll('[data-testid="account-order"]').length, logout: !!document.querySelector('[data-testid="account-logout"]'), overflow: document.documentElement.scrollWidth - innerWidth })`);
  rec.add(`R8-ACCOUNT-EMPTY-${tag}`, 'R8-account', 'signed in, no orders: «حسابي», the e-mail (ltr), the dashed empty card with «شوف الكنترولز» → products, «اخرج»',
    empty.h1 === (locale === 'ar' ? 'حسابي' : 'My account') && empty.email === email && empty.dir === 'ltr' && !!empty.empty?.includes(locale === 'ar' ? 'لسه مفيش طلبات على الحساب ده.' : 'No orders on this account yet.') && empty.cta === `/${locale}/products` && empty.orders === 0 && empty.logout && empty.overflow <= 0, empty);
  await p.screenshot(`r8-account-empty-${tag}.png`);

  // the delete panel opens inline and can be cancelled (the account stays)
  await p.click('[data-testid="account-delete-open"]');
  await p.waitFor(`!document.querySelector('[data-testid="account-delete-panel"]')?.hidden`, 5000, 'delete panel');
  const open = await p.eval<{ text?: string; expanded?: string | null; focusIn: boolean }>(`({ text: document.querySelector('[data-testid="account-delete-panel"]')?.innerText, expanded: document.querySelector('[data-testid="account-delete-open"]')?.getAttribute('aria-expanded'), focusIn: document.querySelector('[data-testid="account-delete-panel"]').contains(document.activeElement) })`);
  await p.click('[data-testid="account-delete-cancel"]');
  await p.waitFor(`!!document.querySelector('[data-testid="account-delete-panel"]')?.hidden`, 5000, 'panel closed');
  const back = await p.eval<boolean>(`document.activeElement === document.querySelector('[data-testid="account-delete-open"]')`);
  const stillIn = (await su.query(`SELECT count(*)::int AS n FROM cms.customers WHERE email = $1`, [email])).rows[0]?.n;
  rec.add(`R8-ACCOUNT-DELETE-CANCEL-${tag}`, 'R8-account', 'the delete confirm is an inline panel (not a browser dialog) and «لأ، رجوع» closes it, focus back, the account stays',
    !!open.text?.includes(locale === 'ar' ? 'متأكد إنك عايز تمسح حسابك؟ طلباتك بتفضل عندنا.' : 'Delete your account? Your orders stay with us.') && open.expanded === 'true' && open.focusIn && back && stillIn === 1, { open, back, stillIn });

  // an order for this customer → the orders list
  const c = new Client(BASE, 'customer', true);
  const h = { 'x-forwarded-for': ip() };
  await c.post('/api/customer/code', { email, locale }, h);
  await c.post('/api/customer/verify', { code: CODE }, h);
  const html = (await c.get(`/${locale}/checkout`, UA)).text;
  await sleep(3200);
  const placed = await c.post('/api/order', { name: 'TEST R8 order', phone: `0101${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, email: '', governorate: 'giza', area: 'Dokki', address: '1 Test St', note: '', payment: 'cod', locale, consent: true, website: '', t: tokenFrom(html) ?? '', idempotencyKey: randomUUID().replace(/-/g, ''), lines: [{ model: '16r', qty: 1 }] }, { ...UA, ...h });
  const code = placed.json?.code as string | undefined;
  await p.goto(`/${locale}/account`);
  await p.waitFor(`!!document.querySelector('[data-testid="account-orders"]')`, 15000, 'orders list');
  const list = await p.eval<{ n: number; code?: string; status?: string; track?: string | null; text?: string }>(`(() => { const o = document.querySelector('[data-testid="account-order"]'); return { n: document.querySelectorAll('[data-testid="account-order"]').length, code: o?.querySelector('[data-testid="account-order-code"]')?.textContent, status: o?.querySelector('[data-testid="account-order-status"]')?.textContent, track: o?.querySelector('[data-testid="account-order-track"]')?.getAttribute('href'), text: o?.innerText }; })()`);
  rec.add(`R8-ACCOUNT-ORDERS-${tag}`, 'R8-account', 'with an order: one card with the code, the date, the status chip, the total and «تابع الطلب» to the signed track link',
    [200, 201].includes(placed.status) && !!code && list.n === 1 && list.code === code && !!list.status && /\/track/.test(list.track ?? '') && !!list.text?.includes(locale === 'ar' ? 'تابع الطلب' : 'Track order'), { placed: placed.status, code, list });
  await p.screenshot(`r8-account-orders-${tag}.png`);
  rec.add(`R8-ACCOUNT-ISSUES-${tag}`, 'R8-account', 'no console errors or failed requests', p.issues.length === 0, p.issues.slice(0, 5));
  await p.close();
}

async function footerPackagesLegal(browser: Browser, locale: 'ar' | 'en', width: number) {
  const tag = `${locale}-${width}`;
  const p = await browser.newPage(width, width > 1000 ? 1000 : 844, { adminLang: null });
  await p.goto(`/${locale}/about`);
  await p.eval(settle);
  const foot = await p.eval<{ links: Array<{ href: string | null; text: string }>; height: number; cols: number }>(`(() => { const f = document.querySelector('footer.footer'); const cs = [...f.querySelectorAll('[data-testid^="footer-col-"]')]; return { links: [...f.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href'), text: a.textContent.trim() })), height: Math.round(f.getBoundingClientRect().height), cols: new Set(cs.map((c) => Math.round(c.getBoundingClientRect().top))).size }; })()`);
  const internal = foot.links.filter((l) => l.href?.startsWith('/'));
  const codes: Record<string, number> = {};
  for (const l of internal) codes[l.href!] = (await fetch(BASE + l.href!, { redirect: 'manual', headers: UA })).status;
  const tel = foot.links.find((l) => l.href?.startsWith('tel:')), wa = foot.links.find((l) => /^https:\/\/wa\.me\//.test(l.href ?? ''));
  rec.add(`R8-FOOTER-${tag}`, 'R8-footer', 'footer: 14 links (R9 A4: «أعمالنا» hidden behind SHOW_PROJECTS_LINKS); every site link answers 200; tel: and wa.me (prefilled) links; 2 rows of columns on phones, 1 row on desktop',
    foot.links.length === 14 && internal.length === 12 && Object.values(codes).every((s) => s === 200) && !!tel && /^https:\/\/wa\.me\/\d+\?text=/.test(wa?.href ?? '') && foot.cols === (width < 640 ? 2 : 1), { n: foot.links.length, codes, tel: tel?.href, wa: wa?.href?.slice(0, 40), height: foot.height, cols: foot.cols });

  await p.goto(`/${locale}/smart-home/packages`);
  await p.eval(settle);
  const pk = await p.eval<{ sw: number; cw: number; prices: Array<{ text: string; inView: boolean }>; hint: boolean; sticky: string }>(`(() => { const w = document.querySelector('[data-testid="package-comparison"]'); const r = w.getBoundingClientRect(); const hint = document.querySelector('.package-compare-hint'); return { sw: w.scrollWidth, cw: w.clientWidth, prices: ['premium', 'plus', 'essential'].map((k) => { const e = document.querySelector('[data-testid="package-price-' + k + '"]'); const b = e.getBoundingClientRect(); return { text: e.innerText.replace(/\\s+/g, ' ').trim(), inView: b.left >= r.left - 1 && b.right <= r.right + 1 && b.width > 0 }; }), hint: !!hint && hint.getClientRects().length > 0, sticky: getComputedStyle(document.querySelector('[data-testid="package-comparison"] tbody th') || document.body).position }; })()`);
  rec.add(`R8-PACKAGES-${tag}`, 'R8-packages', width < 641 ? '390: the table fits (scrollWidth ≤ clientWidth), the three prices are visible, the swipe hint is hidden, no sticky column' : '1440: table unchanged (hint hidden as before)',
    width < 641 ? pk.sw <= pk.cw && pk.prices.every((x) => x.inView && /\d/.test(x.text)) && !pk.hint && pk.sticky !== 'sticky' : pk.prices.every((x) => x.inView), pk);

  for (const page of ['returns', 'privacy']) {
    await p.goto(`/${locale}/legal/${page}`);
    await p.eval(settle);
    const legal = await p.eval<{ h2: string[]; p: number; url: string }>(`({ h2: [...document.querySelectorAll('article h2')].map((e) => e.textContent.trim()), p: document.querySelectorAll('article p').length, url: location.pathname })`);
    rec.add(`R8-LEGAL-${page}-${tag}`, 'R8-legal', `/${locale}/legal/${page}: every h2 under 40 characters, and the page has paragraphs`,
      legal.url === `/${locale}/legal/${page}` && legal.h2.length > 0 && legal.h2.every((x) => x.length < 40) && legal.p >= legal.h2.length, legal);
  }

  // 4R / 6R photos use the new files everywhere
  const photos: Record<string, { v2: number; old: number }> = {};
  for (const route of ['', '/products', '/products/4r', '/products/6r', '/services/smart-home-automation']) {
    await p.goto(`/${locale}${route}`);
    photos[route || '/'] = await p.eval<{ v2: number; old: number }>(`(() => { const s = [...document.querySelectorAll('img')].map((i) => decodeURIComponent(i.currentSrc || i.src) + ' ' + decodeURIComponent(i.getAttribute('srcset') || '')).join(' '); return { v2: (s.match(/otonom-(4|6)r-v2\\.png/g) || []).length, old: (s.match(/otonom-(4|6)r\\.png/g) || []).length }; })()`);
  }
  rec.add(`R8-PHOTOS-${tag}`, 'R8-photos', 'the 4R/6R images use otonom-4r-v2.png / otonom-6r-v2.png on home, products, 4R, 6R and smart-home automation; the old files never',
    Object.values(photos).every((x) => x.v2 > 0 && x.old === 0), photos);
  rec.add(`R8-PAGES-ISSUES-${tag}`, 'R8-footer', 'no console errors or failed requests', p.issues.length === 0, p.issues.slice(0, 5));
  await p.close();
}

async function main() {
  const shots = path.join(APP_ROOT, 'tests', 'results', 'r8');
  const o = await ownerClient();
  const before = { privacy: (await o.get('/api/globals/privacy-policy')).json, returns: (await o.get('/api/globals/returns-policy')).json, store: (await o.get('/api/globals/store-settings')).json };
  const open = [
    (await o.post('/api/globals/privacy-policy', { approved: true, ordersApproved: true, accountsApproved: true })).status,
    (await o.post('/api/globals/returns-policy', { approved: true })).status,
    (await o.post('/api/globals/store-settings', { open: true, freeDelivery: true, cod: true })).status,
  ];
  rec.add('R8-GATES-OPEN', 'R8-setup', 'store, privacy (with orders and accounts) and returns switched on for the test', open.every((s) => s === 200), open);
  await sleep(1500);
  const browser = await Browser.launch(BASE, path.join(APP_ROOT, 'tests', '.edge-r8'), shots, 9351);
  try {
    for (const locale of LOCALES) for (const width of WIDTHS) {
      await tryPage(browser, locale, width);
      await account(browser, locale, width);
      await footerPackagesLegal(browser, locale, width);
    }
  } finally {
    browser.close();
    const restore = [
      (await o.post('/api/globals/privacy-policy', { approved: !!before.privacy?.approved, ordersApproved: !!before.privacy?.ordersApproved, accountsApproved: !!before.privacy?.accountsApproved })).status,
      (await o.post('/api/globals/returns-policy', { approved: !!before.returns?.approved })).status,
      (await o.post('/api/globals/store-settings', { open: before.store?.open ?? false })).status,
    ];
    rec.add('R8-GATES-RESTORED', 'R8-setup', 'approvals and the store switched back', restore.every((s) => s === 200), restore);
    await su.end();
  }
  const out = path.join(APP_ROOT, 'tests', 'results');
  mkdirSync(out, { recursive: true });
  const report = { base: BASE, at: new Date().toISOString(), summary: rec.summary(), total: rec.checks.length, failed: rec.checks.filter((x) => !x.pass).length, checks: rec.checks };
  writeFileSync(path.join(out, 'r8-latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary), `total=${report.total} failed=${report.failed}`);
  process.exit(report.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
