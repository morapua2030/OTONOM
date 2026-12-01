// R8 (owner 2026-11-30): the site footer on every page. Top row (logo, phone, WhatsApp), three link columns
// (Store · Company · Help), bottom row (copy line, language). The column links come from footerColumns(), so their
// texts, paths and visibility rules are checked on the real data; the fixed links are checked on the SiteFooter source
// (next/link does not render outside Next, so the footer is not rendered to markup here).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { footerColumns } from '../src/components/site.tsx';
import { ADDRESS, bookVisitMessage, phoneDisplay, telHref, whatsappHref } from '../src/lib/contact.ts';
import { PUBLIC_STATIC_PATHS } from '../src/lib/public-routes.ts';
import { DEFAULT_SITE_CONTENT, type SiteContent } from '../src/lib/site-content.ts';
import { SITE_COPY } from '../src/lib/site-copy.ts';

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const site = read('components/site.tsx');
const footerSource = site.slice(site.indexOf('export function SiteFooter('), site.indexOf('export function Placeholder('));
const css = (() => { const v2 = read('app/(site)/v2.css').replace(/\r\n/g, '\n'); const a = v2.indexOf('/* ===== R8 footer '), b = v2.indexOf('/* ===== end R8 footer ===== */'); assert.ok(a > -1 && b > a, 'R8 footer block in v2.css'); return v2.slice(v2.indexOf('*/', a) + 2, b); })();

const content = (store: boolean, privacy: boolean): SiteContent => ({
  ...DEFAULT_SITE_CONTENT,
  store: { ...DEFAULT_SITE_CONTENT.store, visible: store },
  privacy: { ...DEFAULT_SITE_CONTENT.privacy, approved: privacy },
});
const ALL = content(true, true);
const count = (source: string, re: RegExp) => (source.match(re) ?? []).length;

test('three columns, in order, with the final AR and EN copy and paths', () => {
  const expected = {
    ar: [
      ['store', 'المتجر', [['الكنترولرات', '/products'], ['الباقات', '/smart-home/packages'], ['جرّب بيتك الذكي', '/try']]],
      // R9 (A4): «أعمالنا» only behind SHOW_PROJECTS_LINKS (off)
      ['company', 'الشركة', [['عن OTONOM', '/about'], ['الخدمات', '/services'], ['تواصل معنا', '/contact']]],
      ['help', 'المساعدة', [['تابع طلبك', '/track'], ['الاسترجاع والضمان', '/legal/returns'], ['الخصوصية', '/legal/privacy'], ['الدعم', '/support']]],
    ],
    en: [
      ['store', 'Store', [['Controllers', '/products'], ['Packages', '/smart-home/packages'], ['Try your smart home', '/try']]],
      ['company', 'Company', [['About OTONOM', '/about'], ['Services', '/services'], ['Contact', '/contact']]],
      ['help', 'Help', [['Track your order', '/track'], ['Returns & warranty', '/legal/returns'], ['Privacy', '/legal/privacy'], ['Support', '/support']]],
    ],
  } as const;
  for (const locale of ['ar', 'en'] as const) {
    const columns = footerColumns(locale, ALL);
    assert.deepEqual(
      columns.map((c) => [c.id, c.title, c.links.map(([text, href]) => [text, href])]),
      expected[locale],
      locale,
    );
    assert.equal(columns.flatMap((c) => c.links).length, 10, `${locale}: 10 column links when everything is visible`);
  }
  // the English labels are today's site labels
  const en = SITE_COPY.en;
  assert.deepEqual([en.nav.ctrl, en.nav.pk, en.nav.work, en.nav.svc, en.nav.contact, en.nav.support, en.foot.c3], ['Controllers', 'Packages', 'Our work', 'Services', 'Contact', 'Support', 'Company']);
});

test('every column link is a page this site serves (the /services index included)', () => {
  const hrefs = footerColumns('ar', ALL).flatMap((c) => c.links.map(([, href]) => href));
  const gated = ['/track', '/legal/returns', '/legal/privacy'];
  for (const href of hrefs) {
    if (gated.includes(href)) assert.ok(existsSync(new URL(`../src/app/(site)/[locale]${href}/page.tsx`, import.meta.url)), href);
    else assert.ok((PUBLIC_STATIC_PATHS as readonly string[]).includes(href), href);
  }
  assert.match(read('app/(site)/[locale]/[...slug]/page.tsx'), /if \(path === 'services'\) return/);
});

test('visibility: track and returns only while the store is open; privacy only once approved', () => {
  const help = (store: boolean, privacy: boolean) => footerColumns('ar', content(store, privacy)).find((c) => c.id === 'help')!.links.map(([, href, id]) => [href, id ?? null]);
  assert.deepEqual(help(false, false), [['/support', null]], 'built-in content: store closed, privacy not approved');
  assert.deepEqual(help(false, true), [['/legal/privacy', 'footer-privacy'], ['/support', null]]);
  assert.deepEqual(help(true, false), [['/track', 'footer-track'], ['/legal/returns', 'footer-returns'], ['/support', null]]);
  assert.deepEqual(help(true, true), [['/track', 'footer-track'], ['/legal/returns', 'footer-returns'], ['/legal/privacy', 'footer-privacy'], ['/support', null]]);
  // the other columns never change
  for (const [store, privacy] of [[false, false], [true, true]]) {
    const columns = footerColumns('en', content(store, privacy));
    assert.equal(columns[0].links.length + columns[1].links.length, 6);
  }
  assert.equal(DEFAULT_SITE_CONTENT.store.visible, false);
  assert.equal(DEFAULT_SITE_CONTENT.privacy.approved, false);
  assert.equal(footerColumns('ar', DEFAULT_SITE_CONTENT).flatMap((c) => c.links).length, 7);
});

test('14 links when everything is visible: logo, phone, WhatsApp, 10 column links, language', () => {
  // the only link elements in SiteFooter: the logo and the column links (<Link>), phone, WhatsApp and the admin social
  // links (<a>), the language link
  assert.equal(count(footerSource, /<Link\b/g), 2);
  assert.equal(count(footerSource, /<a\b/g), 3);
  assert.equal(count(footerSource, /<LanguageLink\b/g), 1);
  assert.match(footerSource, /\{column\.links\.map\(\(\[text, href, testId\]\) => <Link href=\{L\(href\)\} key=\{href\} data-testid=\{testId\}><Bidi text=\{text\} locale=\{locale\} \/><\/Link>\)\}/, 'labels go through <Bidi> (Latin runs such as OTONOM are isolated in Arabic)');
  // social links render only when the admin fills them: none by default
  assert.match(footerSource, /\{contact\.socials\.map\(\(social\) => \(\s*<a className="footer-social" href=\{social\.url\} \{\.\.\.EXTERNAL_LINK\}/);
  assert.deepEqual(DEFAULT_SITE_CONTENT.contact.socials, []);
  const fixed = 4; // logo, phone, WhatsApp, language
  assert.equal(fixed + footerColumns('ar', ALL).flatMap((c) => c.links).length, 14);
});

test('top row: the primary-dark logo links home; phone (outline on navy) and WhatsApp (sky) buttons', () => {
  assert.match(footerSource, /<div className="footer-top" data-testid="footer-top">\s*<Link className="brand" href=\{L\(''\)\} aria-label=\{label\(locale, 'OTONOM — الصفحة الرئيسية', 'OTONOM — home'\)\}>\s*<BrandLogo className="brand-logo brand-logo-footer" variant="primary-dark" decorative \/>/);
  assert.match(footerSource, /<a className="btn btn-on-dark footer-phone" href=\{telHref\(contact\.phoneE164\)\} data-testid="footer-phone"><bdi dir="ltr">\{phoneDisplay\(contact\.phoneE164\)\}<\/bdi><\/a>/);
  assert.match(footerSource, /<a className="btn footer-whatsapp" href=\{whatsappHref\(bookVisitMessage\(locale\), contact\.whatsappE164\)\} \{\.\.\.EXTERNAL_LINK\} data-testid="footer-whatsapp">\{c\.foot\.wa\}<\/a>/);
  assert.equal(SITE_COPY.ar.foot.wa, 'واتساب');
  assert.equal(SITE_COPY.en.foot.wa, 'WhatsApp');
  // the phone text and links are the ones the site uses today
  assert.equal(phoneDisplay('+201034526275'), '+20 103 452 6275');
  assert.equal(telHref('+201034526275'), 'tel:+201034526275');
  assert.match(whatsappHref(bookVisitMessage('ar'), DEFAULT_SITE_CONTENT.contact.whatsappE164), /^https:\/\/wa\.me\/\d+\?text=/);
});

test('bottom row: the copy line with the admin address, and the language link at the end', () => {
  assert.match(footerSource, /<div className="footer-bottom" data-testid="footer-bottom">\s*<p className="footer-copy"><bdi dir="ltr">© 2026 OTONOM<\/bdi> · <Bidi text=\{contact\.address\[locale\]\} locale=\{locale\} \/><\/p>/);
  // the built-in address is exactly the approved copy line text
  assert.equal(`© 2026 OTONOM · ${ADDRESS.ar}`, '© 2026 OTONOM · كريتيفا دمنهور، مجمع الكليات');
  assert.equal(`© 2026 OTONOM · ${ADDRESS.en}`, '© 2026 OTONOM · Creativa Damanhour, Colleges Complex');
  assert.deepEqual(DEFAULT_SITE_CONTENT.contact.address, { ar: ADDRESS.ar, en: ADDRESS.en });
  assert.match(footerSource, /<LanguageLink locale=\{locale\} place="footer" \/>\s*<\/div>\s*<\/div>\s*<\/div>/);
});

test('the footer element, its class, the hooks and the metrics loader stay', () => {
  assert.match(footerSource, /^ {4}<footer className="footer">$/m);
  assert.match(footerSource, /<DeferredMetrics \/>\n {4}<\/footer>/);
  for (const id of ['footer-top', 'footer-phone', 'footer-whatsapp', 'footer-bottom']) assert.ok(footerSource.includes(`data-testid="${id}"`), id);
  assert.ok(footerSource.includes('data-testid={`footer-col-${column.id}`}'));
  assert.deepEqual(footerColumns('ar', ALL).map((c) => `footer-col-${c.id}`), ['footer-col-store', 'footer-col-company', 'footer-col-help']);
  // the R7 home bar keeps its footer padding (v2.css, on .footer)
  assert.match(read('app/(site)/v2.css'), /body:has\(\.home-try-bar\) \.footer \{ padding-block-end:/);
});

test('links the footer no longer lists stay in the header menu', () => {
  const header = site.slice(site.indexOf('function serviceItems('), site.indexOf('export function SiteHeader('));
  // R9 (C3): one business page, /business
  for (const path of ['/services/smart-home-automation', '/services/iot-embedded', '/services/software-engineering', '/services/custom-engineering', '/business', '/start-project', '/products']) {
    assert.ok(header.includes(`'${path}'`), path);
  }
  const footerHrefs = footerColumns('ar', ALL).flatMap((c) => c.links.map(([, href]) => href));
  for (const gone of ['/services/smart-home-automation', '/business/developers', '/business/contractors', '/start-project', '/products/16r', '/products/4r', '/products/6r']) {
    assert.ok(!footerHrefs.includes(gone), gone);
  }
});

test('R8 footer CSS (v2.css block): scoped to .footer, v2 tokens only (no new hex but #fff), 2 columns on phones and 3 from 640 px', () => {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...rules.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@media'));
  assert.ok(selectors.length > 0);
  for (const group of selectors) for (const selector of group.split(',')) assert.match(selector.trim(), /^\.footer /, selector);
  assert.deepEqual([...new Set(rules.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [])], ['#fff']);
  assert.match(rules, /\.footer \.footer-cols \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(rules, /@media \(min-width: 640px\) \{\s*\.footer \.footer-cols \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/);
  assert.doesNotMatch(rules, /\b(left|right)\s*:|margin-(left|right)|padding-(left|right)|text-align:\s*(left|right)/, 'logical properties only');
});
