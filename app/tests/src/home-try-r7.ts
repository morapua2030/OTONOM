// R7 «جرّب بيتك الذكي» in the home hero (owner 2026-11-29), in a real browser (local production build, read-only):
// - desktop 1440 (AR + EN): the primary button opens /try; a room's light flips aria-pressed and the status line; the
//   ليل/نهار switch; «شغّل يوم في بيتك» reaches the last scene; nothing plays on its own; no storage, no requests;
//   44 px buttons with aria-pressed + aria-label; the headline, eyebrow, lead and logo unchanged; reduced motion;
// - mobile 390 (AR + EN): the sticky bar shows on the home page and links to /try, never covers the end of the
//   footer, and is absent on every other page; the hero photo and today's buttons still show; no overflow at 360;
// - CLS: no layout shift from the demo (desktop) and none from the bar (mobile).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { APP_ROOT } from '@otonom/domain';
import { Browser, type Page } from './browser.ts';
import { Recorder, sleep } from './http-client.ts';

const BASE = process.env.OTONOM_BASE ?? 'http://127.0.0.1:3301';
const rec = new Recorder();
setTimeout(() => { console.error('home-try-r7: suite time limit reached'); process.exit(3); }, 10 * 60_000).unref();
const LOCALES = ['ar', 'en'] as const;
const TEXT = {
  ar: { h1: 'بيتك ومشروعك، شغّالين بذكاء.', swash: 'بذكاء.', status2: '2 أوضتين منوّرين', status3: '3 أوض منوّرين', light: 'نور أوضة نوم 1', cta: 'جرّب بيتك الذكي', line: 'صمّم بيتك ولعّب في النور والتكييف', kicker: 'عرض توضيحي · شقة · 6 أوض' },
  en: { h1: 'Your home and your project, running smart.', swash: 'smart.', status2: '2 rooms lit', status3: '3 rooms lit', light: 'Bedroom 1 lights', cta: 'Try your smart home', line: 'Design your home and play with the lights and AC', kicker: 'Demo · Apartment · 6 rooms' },
};
const settle = `(async () => { await document.fonts.ready; await new Promise((r) => setTimeout(r, 600)); })()`;
/** Layout shifts since navigation; `demo` = shifts whose source nodes are inside the demo or the bar. */
const CLS_PROBE = `new Promise((resolve) => { let all = 0, mine = 0; const nodes = []; const po = new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue; all += e.value; if ((e.sources || []).some((s) => s.node && s.node.closest && s.node.closest('.home-try, .home-try-bar'))) { mine += e.value; nodes.push(...(e.sources || []).map((s) => s.node && s.node.className ? String(s.node.className).slice(0, 40) : '?')); } } }); po.observe({ type: 'layout-shift', buffered: true }); setTimeout(() => { po.disconnect(); resolve({ all: Math.round(all * 10000) / 10000, demo: Math.round(mine * 10000) / 10000, nodes }); }, 800); })`;
const shown = (sel: string) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; })()`;
const pressed = (p: Page, sel: string) => p.eval<string | null>(`document.querySelector(${JSON.stringify(sel)})?.getAttribute('aria-pressed') ?? null`);
const status = (p: Page) => p.eval<string>(`document.querySelector('[data-testid="home-try-status"]')?.textContent ?? ''`);

async function desktop(browser: Browser, locale: 'ar' | 'en') {
  const T = TEXT[locale];
  const p = await browser.newPage(1440, 1000, { adminLang: null });
  await p.goto(`/${locale}`);
  await p.eval(settle);
  const cls = await p.eval<{ all: number; demo: number; nodes: string[] }>(CLS_PROBE);
  const layout = await p.eval<{ demo: boolean; photo: boolean; oldActions: boolean; newActions: boolean; hint: boolean; bar: boolean; kicker?: string }>(`({ demo: ${shown('.home-try')}, photo: ${shown('.home-hero > .v2-hero-card')}, oldActions: ${shown('.home-hero-actions')}, newActions: ${shown('.home-try-actions')}, hint: ${shown('.home-try-hint')}, bar: ${shown('.home-try-bar')}, kicker: document.querySelector('.home-try-kicker')?.textContent })`);
  rec.add(`R7-D-LAYOUT-${locale}`, 'R7-desktop', '1440: the demo replaces the photo card, the new buttons and hint show, the mobile bar is hidden',
    layout.demo && !layout.photo && !layout.oldActions && layout.newActions && layout.hint && !layout.bar && layout.kicker === T.kicker, layout);
  const hero = await p.eval<{ h1?: string; swash?: string; eyebrow?: string; lead: boolean; logo?: string }>(`({ h1: document.querySelector('#home-title')?.textContent, swash: document.querySelector('#home-title .v2-swash')?.textContent, eyebrow: document.querySelector('.v2-hero .v2-eyebrow')?.textContent, lead: !!document.querySelector('.v2-hero .v2-lead')?.textContent, logo: document.querySelector('.brand-logo-header')?.getAttribute('src') })`);
  rec.add(`R7-D-HERO-${locale}`, 'R7-desktop', 'headline (with the highlight), eyebrow, lead and the real logo unchanged',
    hero.h1 === T.h1 && hero.swash?.trim() === T.swash && hero.eyebrow === 'OTONOM · IoT Solutions' && hero.lead && /\/brand\/otonom\/assets\/svg\/wordmark_only_light\.svg/.test(hero.logo ?? ''), hero);
  const btns = await p.eval<Array<{ cls: string; href: string | null; text: string; fs: string; h: number; icon: boolean }>>(`(() => { const a = [...document.querySelectorAll('.home-try-actions > a')]; return a.map((e) => ({ cls: e.className, href: e.getAttribute('href'), text: e.textContent, fs: getComputedStyle(e).fontSize, h: Math.round(e.getBoundingClientRect().height), icon: !!e.querySelector('svg') })); })()`);
  rec.add(`R7-D-BUTTONS-${locale}`, 'R7-desktop', '«جرّب بيتك الذكي» filled primary with a play icon and one size larger → /try; packages outline; start project a text link',
    btns.length === 3 && btns[0].cls === 'btn home-try-cta' && btns[0].href === `/${locale}/try` && btns[0].text === T.cta && btns[0].icon && btns[0].fs === '18px' && btns[0].h >= 56
      && btns[1].cls === 'btn secondary' && btns[1].href === `/${locale}/smart-home/packages` && btns[2].cls === 'home-try-link' && btns[2].href === '#start', btns);
  rec.add(`R7-D-CLS-${locale}`, 'R7-cls', 'no layout shift from the demo (desktop load)', cls.demo === 0, cls);

  // nothing plays on its own; then the controls (hydrated client component)
  await p.waitHydrated('[data-testid="home-try-play"]');
  const s0 = await status(p);
  const storage0 = await p.eval<string>(`JSON.stringify([Object.keys(localStorage).sort(), Object.keys(sessionStorage).sort(), document.cookie])`);
  await sleep(2500);
  const idle = { status: await status(p), scene: await p.eval<number>(`document.querySelectorAll('.home-try-scene[aria-pressed="true"]').length`), play: await pressed(p, '[data-testid="home-try-play"]') };
  rec.add(`R7-D-NOAUTO-${locale}`, 'R7-desktop', 'nothing plays on its own (night preset, two rooms lit, no scene)', s0 === T.status2 && idle.status === s0 && idle.scene === 0 && idle.play === 'false', { s0, idle });
  const req0 = p.requests.length;

  const a11y = await p.eval<{ n: number; real: boolean; pressed: boolean; small: string[]; ctlLabels: Array<string | null> }>(`(() => { const b = [...document.querySelectorAll('.home-try button')]; return { n: b.length, real: b.every((e) => e.tagName === 'BUTTON' && e.type === 'button'), pressed: b.every((e) => e.hasAttribute('aria-pressed')), small: b.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).map((e) => e.getAttribute('aria-label') || e.textContent), ctlLabels: [...document.querySelectorAll('.home-try-ctl')].map((e) => e.getAttribute('aria-label')) }; })()`);
  rec.add(`R7-D-A11Y-${locale}`, 'R7-desktop', 'real <button>s with aria-pressed, room controls with an aria-label (e.g. «نور ريسبشن»), 44 px targets',
    a11y.real && a11y.pressed && a11y.small.length === 0 && a11y.ctlLabels.length === 11 && a11y.ctlLabels.every(Boolean) && a11y.ctlLabels.includes(T.light), a11y);

  const lightSel = `.home-try-ctl[aria-label="${T.light}"]`;
  const l0 = await pressed(p, lightSel);
  await p.click(lightSel);
  await sleep(200);
  const l1 = { pressed: await pressed(p, lightSel), status: await status(p), lit: await p.eval<string>(`document.querySelector('${lightSel}').closest('.home-try-room').dataset.lit`) };
  await p.click(lightSel);
  await sleep(200);
  const l2 = { pressed: await pressed(p, lightSel), status: await status(p) };
  // keyboard focus on a control in a lit room shows a navy ring (the site's sky ring would vanish on a sky room)
  await p.eval(`document.querySelector('.home-try-room[data-lit="true"] .home-try-ctl').focus({ focusVisible: true })`);
  const ring = await p.eval<{ color: string; width: string; visible: boolean }>(`(() => { const e = document.activeElement; const c = getComputedStyle(e); return { color: c.outlineColor, width: c.outlineWidth, visible: e.matches(':focus-visible') }; })()`);
  rec.add(`R7-D-FOCUS-${locale}`, 'R7-desktop', 'focus ring on a lit room control is navy (visible on sky)', !ring.visible || (ring.color === 'rgb(15, 34, 56)' && ring.width === '3px'), ring);
  await p.eval(`document.activeElement.blur()`);
  rec.add(`R7-D-LIGHT-${locale}`, 'R7-desktop', 'a room light flips aria-pressed, the room and the status line (and back)',
    l0 === 'false' && l1.pressed === 'true' && l1.status === T.status3 && l1.lit === 'true' && l2.pressed === 'false' && l2.status === T.status2, { l0, l1, l2 });

  await p.click('[data-testid="home-try-day"]');
  await sleep(150);
  const day = { night: await p.eval<string>(`document.querySelector('[data-testid="home-try"]').dataset.night`), day: await pressed(p, '[data-testid="home-try-day"]') };
  await p.click('[data-testid="home-try-night"]');
  await sleep(600); // after the 0.3 s colour transition
  const night = { night: await p.eval<string>(`document.querySelector('[data-testid="home-try"]').dataset.night`), pressed: await pressed(p, '[data-testid="home-try-night"]'), plan: await p.eval<string>(`getComputedStyle(document.querySelector('.home-try-plan')).backgroundColor`) };
  rec.add(`R7-D-NIGHT-${locale}`, 'R7-desktop', 'the نهار/ليل switch works', day.night === 'false' && day.day === 'true' && night.night === 'true' && night.pressed === 'true' && night.plan === 'rgb(15, 34, 56)', { day, night });

  await p.click('[data-testid="home-try-play"]');
  await sleep(150);
  const first = { scene: await p.eval<string>(`document.querySelector('.home-try-scene[aria-pressed="true"]')?.dataset.scene ?? ''`), playing: await pressed(p, '[data-testid="home-try-play"]') };
  const last = await p.waitFor(`document.querySelector('.home-try-scene[data-scene="night"]')?.getAttribute('aria-pressed') === 'true' && document.querySelector('[data-testid="home-try-play"]').getAttribute('aria-pressed') === 'false'`, 12000).then(() => true).catch(() => false);
  const end = { status: await status(p), night: await p.eval<string>(`document.querySelector('[data-testid="home-try"]').dataset.night`), premium: await p.eval<number>(`document.querySelectorAll('.home-try-badge').length`) };
  rec.add(`R7-D-DAY-${locale}`, 'R7-desktop', '«شغّل يوم في بيتك» steps through /try’s scenes from 7:00 to the last one (23:30) and stops',
    first.scene === 'morning' && first.playing === 'true' && last && end.night === 'true' && end.premium === 2, { first, last, end });

  const storage1 = await p.eval<string>(`JSON.stringify([Object.keys(localStorage).sort(), Object.keys(sessionStorage).sort(), document.cookie])`);
  const newRequests = p.requests.slice(req0).map((r) => `${r.method} ${r.url.replace(BASE, '')}`);
  rec.add(`R7-D-MEMORY-${locale}`, 'R7-desktop', 'the demo state lives in memory only: no storage change and no request while using it', storage1 === storage0 && newRequests.length === 0, { storage0, storage1, newRequests });
  rec.add(`R7-D-ISSUES-${locale}`, 'R7-desktop', 'no console error, exception, failed request or third-party request', p.issues.length === 0, p.issues);

  // the primary button opens /try
  await p.click('.home-try-cta');
  const opened = await p.waitFor(`location.pathname === '/${locale}/try' && !!document.querySelector('[data-testid="simulator"]')`, 15000).then(() => true).catch(() => false);
  rec.add(`R7-D-CTA-${locale}`, 'R7-desktop', 'the primary button opens /try', opened, await p.eval('location.pathname'));
  await p.close();

  // the smart-home page shares the hero classes: its photo card must stay (desktop)
  const other = await browser.newPage(1440, 1000, { adminLang: null });
  await other.goto(`/${locale}/services/smart-home-automation`);
  const o = await other.eval<{ card: boolean; demo: boolean }>(`({ card: ${shown('.v2-hero > .v2-hero-card')}, demo: !!document.querySelector('.home-try') })`);
  rec.add(`R7-D-OTHER-${locale}`, 'R7-desktop', 'the smart-home page hero keeps its photo card (no demo there)', o.card && !o.demo, o);
  await other.close();

  // reduced motion: no transitions in the demo
  const rm = await browser.newPage(1440, 1000, { adminLang: null });
  await rm.reducedMotion();
  await rm.goto(`/${locale}`);
  const dur = await rm.eval<string[]>(`['.home-try-room', '.home-try-plan', '.home-try-ctl'].map((s) => getComputedStyle(document.querySelector(s)).transitionDuration)`);
  rec.add(`R7-D-RM-${locale}`, 'R7-desktop', 'prefers-reduced-motion: no transitions in the demo', dur.every((d) => d.split(',').every((x) => parseFloat(x) === 0)), dur);
  await rm.close();
}

async function mobile(browser: Browser, locale: 'ar' | 'en') {
  const T = TEXT[locale];
  const p = await browser.newPage(390, 844, { adminLang: null });
  await p.touch();
  await p.goto(`/${locale}`);
  await p.eval(settle);
  const cls = await p.eval<{ all: number; demo: number; nodes: string[] }>(CLS_PROBE);
  const M = `(() => { const b = document.querySelector('.home-try-bar'); const r = b?.getBoundingClientRect(); const img = document.querySelector('.home-hero > .v2-hero-card img'); return { bar: ${shown('.home-try-bar')}, pos: r ? [Math.round(r.left), Math.round(innerWidth - r.right), Math.round(innerHeight - r.bottom)] : null, fixed: b && getComputedStyle(b).position, href: b?.getAttribute('href'), title: b?.querySelector('.home-try-bar-title')?.textContent, line: b?.querySelector('.home-try-bar-line')?.textContent, demo: ${shown('.home-try')}, photo: ${shown('.home-hero > .v2-hero-card')}, img: !!img && img.complete && img.naturalWidth > 0, oldActions: [...document.querySelectorAll('.home-hero-actions > a')].filter((e) => e.getClientRects().length).map((e) => e.getAttribute('href')), newActions: ${shown('.home-try-actions')}, overflow: document.documentElement.scrollWidth > innerWidth }; })()`;
  const m = await p.eval<{ bar: boolean; pos: number[] | null; fixed: string | null; href?: string | null; title?: string; line?: string; demo: boolean; photo: boolean; img: boolean; oldActions: Array<string | null>; newActions: boolean; overflow: boolean }>(M);
  // R9 (B1): the bar waits until the visitor has scrolled past the hero
  await p.eval(`window.scrollTo({ top: document.querySelector('.home-hero').getBoundingClientRect().bottom + scrollY + 20, left: 0, behavior: 'instant' })`);
  await sleep(500);
  const m2 = await p.eval<{ bar: boolean; pos: number[] | null; fixed: string | null; href?: string | null; title?: string; line?: string; demo: boolean; photo: boolean; img: boolean; oldActions: Array<string | null>; newActions: boolean; overflow: boolean }>(M);
  rec.add(`R7-M-BAR-${locale}`, 'R7-mobile', '390: the navy bar shows on the home page once the hero is scrolled past (R9 B1; hidden on load), 12 px sides, 16 px bottom, links to /try, with the owner’s text',
    !m.bar && m2.bar && m2.fixed === 'fixed' && JSON.stringify(m2.pos) === '[12,12,16]' && m2.href === `/${locale}/try` && m2.title === T.cta && m2.line === T.line, { load: m.bar, scrolled: m2 });
  rec.add(`R7-M-HERO-${locale}`, 'R7-mobile', '390: the hero keeps its photo and shows the desktop buttons (R9 B1: «جرّب بيتك الذكي» primary, packages secondary, a text link); no demo; no horizontal overflow',
    !m.demo && m.photo && m.img && m.oldActions.length === 0 && m.newActions && !m.overflow, m);
  rec.add(`R7-M-CLS-${locale}`, 'R7-cls', 'no layout shift from the bar (mobile load)', cls.demo === 0, cls);
  await p.eval(`window.scrollTo(0, document.documentElement.scrollHeight)`);
  await sleep(300);
  const foot = await p.eval<{ footerEnd: number; barTop: number }>(`(() => { const f = document.querySelector('.footer-bottom').getBoundingClientRect(); const b = document.querySelector('.home-try-bar').getBoundingClientRect(); return { footerEnd: Math.round(f.bottom), barTop: Math.round(b.top) }; })()`);
  const sp = await p.eval<string>(`getComputedStyle(document.documentElement).scrollPaddingBottom`);
  rec.add(`R7-M-FOCUS-${locale}`, 'R7-mobile', 'keyboard focus never lands behind the bar (scroll-padding-bottom on the home page)', sp === '120px', sp);
  rec.add(`R7-M-FOOTER-${locale}`, 'R7-mobile', 'scrolled to the end, the bar does not cover the end of the footer', foot.footerEnd <= foot.barTop, foot);
  rec.add(`R7-M-ISSUES-${locale}`, 'R7-mobile', 'no console error, exception, failed request or third-party request', p.issues.length === 0, p.issues);
  await p.close();

  const absent: Record<string, boolean> = {};
  for (const route of ['/try', '/checkout', '/track', '/account', '/cart', '/shop', '/contact', '/smart-home/packages', '/smart-home', '/products', '/products/16r', '/projects', '/about', '/start-project']) {
    const q = await browser.newPage(390, 844, { adminLang: null });
    await q.goto(`/${locale}${route}`);
    absent[route] = !(await q.exists('.home-try-bar')) && !(await q.exists('.home-try'));
    await q.close();
  }
  rec.add(`R7-M-ABSENT-${locale}`, 'R7-mobile', 'the bar (and the demo) are on the home page only', Object.values(absent).every(Boolean), absent);

  const n = await browser.newPage(360, 780, { adminLang: null });
  await n.touch();
  await n.goto(`/${locale}`);
  await n.eval(settle);
  await n.eval(`window.scrollTo({ top: document.querySelector('.home-hero').getBoundingClientRect().bottom + scrollY + 20, left: 0, behavior: 'instant' })`);
  await sleep(500);
  const narrow = await n.eval<{ overflow: number; pill: boolean; bar: boolean }>(`({ overflow: document.documentElement.scrollWidth - innerWidth, pill: !!document.querySelector('.header-try-pill'), bar: ${shown('.home-try-bar')} })`);
  rec.add(`R7-M-360-${locale}`, 'R7-mobile', '360: no overflow, header unchanged (no pill: it did not fit), the bar shows past the hero', narrow.overflow === 0 && !narrow.pill && narrow.bar, narrow);
  await n.close();
}

async function main() {
  const shots = path.join(APP_ROOT, 'tests', 'results', 'home-try-r7');
  const browser = await Browser.launch(BASE, path.join(APP_ROOT, 'tests', '.edge-home-try-r7'), shots, 9341);
  try {
    for (const locale of LOCALES) { await desktop(browser, locale); await mobile(browser, locale); }
  } finally { browser.close(); }
  const out = path.join(APP_ROOT, 'tests', 'results');
  mkdirSync(out, { recursive: true });
  const report = { base: BASE, at: new Date().toISOString(), summary: rec.summary(), total: rec.checks.length, failed: rec.checks.filter((x) => !x.pass).length, checks: rec.checks };
  writeFileSync(path.join(out, 'home-try-r7-latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary), `total=${report.total} failed=${report.failed}`);
  process.exit(report.failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
