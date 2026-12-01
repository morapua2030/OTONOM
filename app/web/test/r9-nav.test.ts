// R9 (owner 2026-12-01) NAV: the mobile menu (A1), the cart on mobile (A2), fewer header items (A3), «أعمالنا» behind
// one flag (A4), the logo tap area, the language switch's accessible name and the sticky bar (H).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { footerColumns } from '../src/components/site.tsx';
import { lockPageScroll, MOBILE_MENU_ID } from '../src/components/MobileMenu.tsx';
import { langSwitchName } from '../src/components/LangSwitch.tsx';
import { STICKY_HERO_SELECTOR } from '../src/components/StickyBarWatch.tsx';
import { SHOW_PROJECTS_LINKS } from '../src/lib/nav-flags.ts';
import { SITE_COPY } from '../src/lib/site-copy.ts';
import { DEFAULT_SITE_CONTENT, type SiteContent } from '../src/lib/site-content.ts';

const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const site = read('components/site.tsx');
const menu = read('components/MobileMenu.tsx');
const css = read('app/(site)/v2.css');
const block = css.slice(css.indexOf('/* R9 nav */'), css.indexOf('/* /R9 nav */'));
const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const hrefs = (source: string) => [...source.matchAll(/href=\{L\('([^']*)'\)\}/g)].map((m) => m[1]);
const ALL: SiteContent = { ...DEFAULT_SITE_CONTENT, store: { ...DEFAULT_SITE_CONTENT.store, visible: true }, privacy: { ...DEFAULT_SITE_CONTENT.privacy, approved: true } };

test('A3: desktop header is Smart home · Controllers · Packages · Services ▾ · Contact; «احجز زيارة» goes to /contact', () => {
  const desktop = between(site, 'function DesktopLinks(', 'function MenuGroup(');
  assert.deepEqual(hrefs(desktop), ['/services/smart-home-automation', '/products', '/smart-home/packages', '/projects', '/contact']);
  assert.doesNotMatch(desktop, /n\.home\b/, '«الرئيسية» removed (the logo goes home)');
  const services = between(site, 'function serviceItems(', 'function DesktopLinks(');
  assert.doesNotMatch(services, /smartAuto|smart-home-automation/, 'the smart home is not repeated in the Services dropdown');
  const header = between(site, 'export function SiteHeader(', 'const SOCIAL_LABELS');
  assert.match(header, /<Link className="btn btn-sm header-book" href=\{`\/\$\{locale\}\/contact`\}>\{n\.book\}<\/Link>/);
  assert.doesNotMatch(header, /whatsappHref|BookVisitLink/, 'the header does not open WhatsApp');
});

test('A3: the mobile menu order, with small group labels (not links) and one primary button at the end', () => {
  const links = between(site, 'function MenuLinks(', 'function LanguageLink(');
  assert.deepEqual(hrefs(links), [
    '/services/smart-home-automation', '/products', '/smart-home/packages', '/try',
    '/services', '/about', '/business', '/start-project', '/projects',
    '/contact', '/track', '/support', '/account',
    '/cart', '/contact',
  ]);
  assert.deepEqual([...links.matchAll(/<MenuGroup id="(\w+)" title=\{n\.(\w+)\}>/g)].map((m) => [m[1], m[2]]), [['smart', 'gSmart'], ['company', 'gCompany'], ['help', 'gHelp']]);
  assert.match(between(site, 'function MenuGroup(', 'function MenuLinks('), /<span className="menu-group-label"/, 'labels are text, not links');
  assert.equal((links.match(/className="btn /g) ?? []).length, 1, 'one primary button');
  assert.match(links, /<Link className="btn drawer-book" href=\{L\('\/contact'\)\} data-testid="menu-book">\{n\.book\}<\/Link>/);
  assert.match(links, /label=\{<Bidi text=\{n\.aboutUs\} locale=\{locale\} \/>\}/, '«عن OTONOM» isolates its Latin run');
  // store-only links follow the store switch (as in the footer); the account follows the account switch
  assert.match(links, /\{cart \? <SiteNavLink href=\{L\('\/track'\)\}/);
  assert.match(links, /\{cart \? <SiteNavLink href=\{L\('\/cart'\)\} label=\{n\.cart\} className="menu-cart" testId="menu-cart" \/> : null\}/);
  assert.match(links, /\{account \? <SiteNavLink href=\{L\('\/account'\)\}/);
  assert.doesNotMatch(links, /ServiceNavMenu|business\/(developers|contractors)/, 'Services is a plain link; one business page');
});

test('nav copy: AR and EN twins', () => {
  const pick = (locale: 'ar' | 'en') => {
    const n = SITE_COPY[locale].nav;
    return [n.gSmart, n.gCompany, n.gHelp, n.biz, n.aboutUs, n.book, n.cart, n.track, n.menuOpen, n.menuClose];
  };
  assert.deepEqual(pick('ar'), ['البيت الذكي', 'الشركة', 'المساعدة', 'للشركات', 'عن OTONOM', 'احجز زيارة', 'السلة', 'تابع طلبك', 'افتح القائمة', 'اقفل القائمة']);
  assert.deepEqual(pick('en'), ['Smart home', 'Company', 'Help', 'For businesses', 'About OTONOM', 'Book a visit', 'Cart', 'Track your order', 'Open menu', 'Close menu']);
});

test('A2: the cart link renders in the header on every width while the store is visible', () => {
  const header = between(site, 'export function SiteHeader(', 'const SOCIAL_LABELS');
  assert.match(header, /\{cart \? <span className="header-cart-slot" data-testid="mobile-cart"><CartLink locale=\{locale\} \/><\/span> : null\}/);
  assert.match(block, /\.header \.header-actions \.header-cart \{ display: inline-flex;/, 'overrides the ≤760px rule that hid header buttons');
});

test('A4: every /projects link sits behind SHOW_PROJECTS_LINKS (off), and the footer has none', () => {
  assert.equal(SHOW_PROJECTS_LINKS, false);
  for (const file of ['components/site.tsx', 'components/corporate.tsx']) {
    for (const line of read(file).split('\n').filter((l) => l.includes("'/projects'") || l.includes('"/projects"'))) {
      assert.match(line, /SHOW_PROJECTS_LINKS \?/, `${file}: ${line.trim()}`);
    }
  }
  for (const locale of ['ar', 'en'] as const) {
    const paths = footerColumns(locale, ALL).flatMap((c) => c.links.map(([, href]) => href));
    assert.ok(!paths.includes('/projects'), locale);
    assert.ok(!paths.some((p) => p.startsWith('/business/')), `${locale}: business links go to /business`);
  }
});

test('A1: the menu button, its labels, and the closing rules', () => {
  assert.equal(MOBILE_MENU_ID, 'mobile-menu');
  assert.match(menu, /aria-label=\{open \? closeLabel : openLabel\} aria-expanded=\{open\} aria-controls=\{MOBILE_MENU_ID\}/);
  assert.match(menu, /data-testid="menu-toggle"/);
  assert.match(menu, /<nav id=\{MOBILE_MENU_ID\} className="nav nav-mobile"[^>]*data-testid="mobile-menu"/);
  assert.match(menu, /<details ref=\{details\} className=\{className\} open=\{open\}/, 'still a <details>: works without JavaScript');
  assert.match(menu, /addEventListener\('pointerdown', outside, true\)/, 'outside tap');
  assert.match(menu, /event\.key !== 'Escape'/, 'Escape');
  assert.match(menu, /closest\('a'\)\) close\(\)/, 'link tap');
  assert.match(menu, /usePathname\(\)/, 'route change');
  assert.match(site, /<MobileMenu className="menu-mobile" openLabel=\{n\.menuOpen\} closeLabel=\{n\.menuClose\} navLabel=\{navLabel\}>/);
});

test('A1: the page behind is pinned (iOS-safe) and the scroll offset comes back on close', () => {
  const style: Record<string, string> = { position: '', top: '', left: '', right: '', width: '' };
  const dataset: Record<string, string> = {};
  const scrolls: unknown[] = [];
  const g = globalThis as unknown as { document?: unknown; window?: unknown };
  const before = { document: g.document, window: g.window };
  g.document = { body: { style }, documentElement: { dataset } };
  g.window = { scrollY: 640, scrollTo: (o: unknown) => scrolls.push(o) };
  try {
    const unlock = lockPageScroll();
    assert.deepEqual(style, { position: 'fixed', top: '-640px', left: '0', right: '0', width: '100%' });
    assert.equal(dataset.menuOpen, 'true');
    unlock(true);
    assert.deepEqual(style, { position: '', top: '', left: '', right: '', width: '' });
    assert.equal(dataset.menuOpen, undefined);
    assert.deepEqual(scrolls, [{ top: 640, left: 0, behavior: 'instant' }]);
    lockPageScroll()(false);
    assert.equal(scrolls.length, 1, 'a route change does not scroll the new page back');
  } finally {
    g.document = before.document;
    g.window = before.window;
  }
});

test('A1 CSS: one full-width column under the header, its own scroll, no wrapping columns', () => {
  assert.ok(block.length > 0, 'the R9 nav block exists');
  assert.match(block, /\.header \.header-row \{ position: static; \}/);
  assert.match(block, /\.header \.nav-mobile \{[^}]*inset-inline: 0;[^}]*height: var\(--menu-height, calc\(100dvh - 77px\)\);[^}]*flex-direction: column;[^}]*flex-wrap: nowrap;[^}]*overflow-y: auto;[^}]*overscroll-behavior: contain;/);
  assert.doesNotMatch(block, /flex-wrap: wrap/);
  assert.match(block, /\.menu-mobile\[open\] > summary \.hamburger span:nth-child\(1\) \{ transform:/, '☰ turns into ✕');
  assert.doesNotMatch(block, /http:/);
});

test('H: logo tap area ≥ 44 px (the link, not the logo); the language switch name contains its visible text', () => {
  assert.match(block, /\.header \.brand \{ min-width: 44px; min-height: 44px;/);
  assert.equal(langSwitchName('EN', 'English'), 'EN — English');
  assert.equal(langSwitchName('عربي', 'العربية'), 'عربي — العربية');
  assert.equal(langSwitchName('English', 'English'), 'English');
  assert.equal(langSwitchName('EN'), undefined);
  for (const [text, name] of [['EN', 'English'], ['عربي', 'العربية'], ['English', 'English']]) assert.ok(langSwitchName(text, name)!.includes(text));
  assert.match(read('components/LangSwitch.tsx'), /aria-label=\{langSwitchName\(label, name\)\}/);
});

test('H: the sticky bar waits for the hero, hides under the open menu and on short screens', () => {
  assert.match(block, /html:not\(\[data-sticky-bar='show'\]\) \.home-try-bar, html\[data-menu-open\] \.home-try-bar \{ display: none; \}/);
  assert.match(block, /@media \(max-height: 499px\) \{\s*\.home-try-bar \{ display: none; \}/);
  const watch = read('components/StickyBarWatch.tsx');
  assert.match(watch, /new IntersectionObserver/);
  assert.equal(STICKY_HERO_SELECTOR, '.home-hero');
  assert.match(read('components/home-mix.tsx'), /className="v2-hero home-hero"/, 'the hero the watcher observes');
  assert.match(site, /<StickyBarWatch \/>/);
});
