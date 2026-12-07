import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CHANNEL_DEFINITION, PACKAGE_FIT_NOTE, packageChannels, packageFit, packageFitLine, SMART_HOME_PACKAGES, type SmartHomePackage } from '../src/lib/smart-home-packages.ts';
import { TRUST_LINE, TrustLine, trustLineText } from '../src/components/trust-line.tsx';
import { PackageMiniCard } from '../src/components/SmartHomePackages.tsx';

/**
 * R9 (owner 2026-12-01), packages area: C1 (full details on /smart-home/packages only, small cards elsewhere),
 * C2 (four specialities on /services only), D1 (no internal note), D2 (fit lines from the controllers), E1 (promise
 * line), B1 (home hero buttons), H (no alt that repeats its caption).
 */
const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pkg = (id: string) => SMART_HOME_PACKAGES.find((entry) => entry.id === id) as SmartHomePackage;
const withControllers = (entry: SmartHomePackage, quantity: number): SmartHomePackage => ({ ...entry, items: entry.items.map((item) => (item.key === 'controller' ? { ...item, quantity } : item)) });

test('D2: fit lines from the registry, Arabic and English', () => {
  assert.equal(packageFitLine(pkg('essential'), 'ar'), 'لحد 16 قناة، زي شقة 6 أوض');
  assert.equal(packageFitLine(pkg('plus'), 'ar'), 'لحد 32 قناة، زي دوبلكس أو فيلا');
  assert.equal(packageFitLine(pkg('premium'), 'ar'), 'كل اللي في Plus + قفل ذكي');
  assert.equal(packageFitLine(pkg('essential'), 'en'), 'Up to 16 channels, like a 6-room apartment');
  assert.equal(packageFitLine(pkg('plus'), 'en'), 'Up to 32 channels, like a duplex or villa');
  assert.equal(packageFitLine(pkg('premium'), 'en'), 'Everything in Plus + a smart lock');
  assert.deepEqual(SMART_HOME_PACKAGES.map(packageChannels), [32, 32, 16]);
  assert.equal(PACKAGE_FIT_NOTE.ar, 'تقدير، والمهندس بيأكد في الزيارة');
  assert.equal(CHANNEL_DEFINITION.ar, 'القناة = خط نور أو جهاز واحد');
  assert.equal(CHANNEL_DEFINITION.en, '1 channel = 1 light line or device');
});

test('D2: the fit line follows an owner edit of the controllers (16R count × 16)', () => {
  const essential2 = withControllers(pkg('essential'), 2);
  assert.equal(packageFitLine(essential2, 'ar', [pkg('premium'), pkg('plus'), essential2]), 'لحد 32 قناة، زي دوبلكس أو فيلا');
  const plus3 = withControllers(pkg('plus'), 3);
  const edited = [pkg('premium'), plus3, pkg('essential')];
  assert.equal(packageFitLine(plus3, 'ar', edited), 'لحد 48 قناة', 'above 32 channels: no example home is invented');
  assert.equal(packageFitLine(plus3, 'en', edited), 'Up to 48 channels');
  // Premium no longer has Plus's channels, so it reads its own capacity
  assert.equal(packageFitLine(pkg('premium'), 'ar', edited), 'لحد 32 قناة، زي دوبلكس أو فيلا');
  assert.equal(packageFit({ ...pkg('essential'), items: pkg('essential').items.filter((item) => item.key !== 'controller') }), null, 'no 16R, no fit line');
  // the Arabic counting rule comes from lib/count.ts, never «N قنوات» by hand
  assert.doesNotMatch(read('lib/smart-home-packages.ts'), /\d+ قنوات|\$\{[^}]+\} قنوات/);
});

test('E1: one TrustLine with three variants, each a link to /legal/returns', () => {
  assert.equal(trustLineText('packages', 'ar'), 'ضمان 5 سنين على الكنترولرات · استرجاع خلال 14 يوم · توصيل مجاني · التركيب مشمول في الباقة');
  assert.equal(trustLineText('packages', 'en'), '5-year warranty on controllers · 14-day returns · Free delivery · Installation included');
  assert.equal(trustLineText('controller', 'ar'), 'ضمان 5 سنين · استرجاع خلال 14 يوم · توصيل مجاني · الدفع عند الاستلام');
  assert.equal(trustLineText('short', 'ar'), 'ضمان 5 سنين · استرجاع 14 يوم · توصيل مجاني');
  assert.equal(trustLineText('short', 'en'), '5-year warranty · 14-day returns · Free delivery');
  for (const variant of Object.keys(TRUST_LINE) as Array<keyof typeof TRUST_LINE>) {
    for (const locale of ['ar', 'en'] as const) {
      const html = renderToStaticMarkup(createElement(TrustLine, { locale, variant }));
      assert.match(html, /data-testid="trust-line"/);
      assert.ok(html.includes(`href="/${locale}/legal/returns"`), `${variant} ${locale} links to the returns page`);
      if (locale === 'ar') assert.match(html, /<bdi dir="ltr"[^>]*>5<\/bdi>/, 'Latin runs are isolated (Bidi)');
    }
  }
});

test('C1: a small card has name, price, fit line and «شوف التفاصيل» to the packages page anchor', () => {
  const html = renderToStaticMarkup(createElement(PackageMiniCard, { entry: pkg('plus'), locale: 'ar' }));
  assert.match(html, /data-testid="package-mini"/);
  assert.match(html, /href="\/ar\/smart-home\/packages#plus"/);
  assert.match(html, /شوف التفاصيل/);
  assert.match(html, /34,400/);
  assert.match(html, /data-testid="package-fit"/);
  assert.doesNotMatch(html, /<ul|wa\.me|contact\?package/, 'no item list and no choose button on a small card');
  const en = renderToStaticMarkup(createElement(PackageMiniCard, { entry: pkg('premium'), locale: 'en' }));
  assert.match(en, /See details/);
  assert.match(en, /Everything in Plus \+ a smart lock/);
});

test('C1: the full block renders only on the packages page; Home and the smart-home page use small cards', () => {
  const packages = read('components/SmartHomePackages.tsx');
  const full = packages.slice(packages.indexOf('export function SmartHomePackages'), packages.indexOf('export function PackageMiniCard'));
  assert.match(full, /data-testid="package-full"/);
  assert.match(full, /id=\{entry\.id\}/, 'slug anchor for «شوف التفاصيل»');
  assert.match(full, /id=\{`package-\$\{entry\.id\}`\}/, 'the old #package-<slug> anchor keeps working');
  assert.match(full, /href=\{bookVisitHref\(locale, entry\.id\)\}[^>]*>\{choosePackageLabel\(locale\)\}/, '«اختار الباقة دي» → /contact?package=<slug>');
  assert.doesNotMatch(packages, /PackageTiles|v2-tiles/, 'the duplicate photo grid is gone');
  assert.doesNotMatch(packages, /Checkout|does not provide payment|لا تتضمن هذه الصفحة/, 'D1: the internal note is gone');
  // SmartHomePackages (the full block) is used by the packages page only
  assert.match(read('app/(site)/[locale]/smart-home/packages/page.tsx'), /<SmartHomePackages locale=\{locale\} comparison packages=\{content\.packages\} \/>/);
  for (const file of ['components/home-mix.tsx', 'components/v3-pages.tsx']) assert.doesNotMatch(read(file), /<SmartHomePackages\b|PackageTiles|wa\.me|bookVisitMessage\(locale, entry/, file);
  const home = read('components/home-mix.tsx');
  const homeBody = home.slice(home.indexOf('export function HomeMix'));
  assert.match(homeBody, /<HomePackagesSection locale=\{locale\} packages=\{packages\} trust \/>/);
  assert.doesNotMatch(homeBody, /<HomeItemsSection/, '«كل اللي في الباقة» lives on the smart-home page only');
  const landing = read('components/v3-pages.tsx');
  const smart = landing.slice(landing.indexOf('export function SmartHomeLanding'), landing.indexOf('const MODEL_KEY'));
  assert.equal(smart.match(/<HomeItemsSection /g)?.length, 1, '«كل اللي في الباقة» once on the smart-home page');
  assert.match(smart, /<HomePackagesSection locale=\{locale\} packages=\{packages\} channelNote \/>/);
});

test('C2: the four specialities in full on /services only; Home and company get one line and «شوف خدماتنا»', () => {
  const pages = read('components/v3-pages.tsx');
  const services = pages.slice(pages.indexOf('export function ServicesIndex'), pages.indexOf('export function SmartHomeLanding'));
  assert.match(services, /<DisciplineCards locale=\{locale\} \/>/);
  const company = pages.slice(pages.indexOf('export function CompanyV3'), pages.indexOf('export function WorkEmptyV3'));
  assert.doesNotMatch(company, /<DisciplineCards/);
  assert.match(company, /href=\{L\(locale, '\/services'\)\} data-testid="see-services">\{locale === 'ar' \? 'شوف خدماتنا' : 'See our services'\}/);
  const home = read('components/home-mix.tsx');
  assert.doesNotMatch(home, /DISCIPLINES|v2-grid-4/);
  assert.match(home, /href=\{L\('\/services'\)\} data-testid="see-services">\{tx\(locale, 'شوف خدماتنا', 'See our services'\)\}/);
  assert.match(home, /id="start"/, 'the hero «ابدأ مشروعك» link still has its target');
});

test('B1 and E1 on the home hero: «جرّب بيتك الذكي» primary at every width, the short promise line under it', () => {
  const home = read('components/home-mix.tsx');
  const hero = home.slice(home.indexOf('<section className="v2-hero home-hero"'), home.indexOf('<HomeTryDemo'));
  assert.doesNotMatch(hero, /home-hero-actions/, 'one set of hero buttons');
  assert.equal(hero.match(/className="btn(?! secondary)[ "]/g)?.length, 1, 'one primary button');
  assert.match(hero, /<a className="btn home-try-cta" href=\{L\('\/try'\)\}/);
  assert.match(hero, /<a className="btn secondary" href=\{L\('\/smart-home\/packages'\)\}>/);
  assert.match(hero, /<a className="home-try-link" href="#start">/);
  assert.match(hero, /<TrustLine locale=\{locale\} variant="short"/);
  assert.match(read('app/(site)/[locale]/smart-home/packages/page.tsx'), /<TrustLine locale=\{locale\} variant="packages" \/>/);
});

test('H: package photos next to a caption that names them are decorative', () => {
  const home = read('components/home-mix.tsx');
  const items = home.slice(home.indexOf('export function HomeItemsSection'), home.indexOf('export function HomePackagesSection'));
  assert.match(items, /<ItemVisual item=\{key\} locale=\{locale\} decorative /);
  assert.match(read('components/SmartHomePackages.tsx'), /<span className="pkg-item-thumb" aria-hidden="true"><ItemVisual item=\{packageItem\.key\} locale=\{locale\} decorative /);
});

test('the R9 packages CSS is one marked block with no new colour and no http: URL', () => {
  const css = read('app/(site)/v2.css');
  const start = css.indexOf('/* R9 packages */');
  const end = css.indexOf('/* /R9 packages */');
  assert.ok(start > 0 && end > start, 'one marked block');
  const block = css.slice(start, end);
  assert.doesNotMatch(block, /http:|!important|@import/);
  for (const hex of block.match(/#[0-9a-f]{3,8}\b/gi) ?? []) assert.equal(hex.toLowerCase(), '#fff', `no new colour ${hex}`);
  assert.match(block, /\.home-hero \.home-try-actions \{ display: flex;/, 'B1: the desktop buttons on phones too');
  assert.match(block, /\.package-card \{ position: relative; scroll-margin-top: 16px; \}/, 'anchors clear the sticky header');
});
