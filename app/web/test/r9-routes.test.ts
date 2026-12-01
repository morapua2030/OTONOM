import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { legacyRouteRedirect } from '../src/lib/deployment.ts';
import { isKnownPublicPath, projectsIndexed, PUBLIC_STATIC_PATHS } from '../src/lib/public-routes.ts';
import { jsonLdText, organizationJsonLd, pageMetadata, productJsonLd, productShareImage } from '../src/lib/seo.ts';
import { PRODUCT_MODELS } from '../src/lib/products.ts';
import { INNER } from '../src/lib/site-copy-inner.ts';
import { testEnv } from './test-env.ts';
// the harness exception (OTONOM_TEST_PAGES) is checked as a harness build, like design-v3.test.ts
process.env.OTONOM_TEST_HARNESS_BUILD = '1';

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const harness = testEnv({ OTONOM_TEST_PAGES: '1' });
type Meta = { title?: unknown; alternates: { canonical?: string }; openGraph: { url?: string; images?: unknown }; twitter: { images?: unknown } };
const meta = (m: unknown) => m as Meta;

test('C3: the business pages are one page; old URLs 308 to its anchors, AR and EN (in every mode, the local harness included)', () => {
  for (const locale of ['ar', 'en']) {
    assert.equal(legacyRouteRedirect(`/${locale}/business/developers`, testEnv({})), `/${locale}/business#developers`);
    assert.equal(legacyRouteRedirect(`/${locale}/business/contractors/`, testEnv({})), `/${locale}/business#contractors`);
    assert.equal(legacyRouteRedirect(`/${locale}/business/partners`, testEnv({})), `/${locale}/business#contractors`);
    assert.equal(legacyRouteRedirect(`/${locale}/business`, testEnv({})), null);
    assert.equal(legacyRouteRedirect(`/${locale}/business/developers`, harness), `/${locale}/business#developers`, 'the harness serves the same redirect, so the E2E guard checks it');
  }
  assert.ok(existsSync(new URL('../src/app/(site)/[locale]/business/page.tsx', import.meta.url)));
  const page = read('components/v3-pages.tsx');
  const biz = page.slice(page.indexOf('export function BusinessV3('), page.indexOf('/**', page.indexOf('export function BusinessV3(')));
  assert.match(biz, /id: 'developers', biz: c\.biz\.dev, message: developerMessage\(locale\)/);
  assert.match(biz, /id: 'contractors', biz: c\.biz\.contr, message: contractorMessage\(locale\)/);
  assert.match(biz, /<section className="v2-section" id=\{id\}/);
  assert.match(biz, /<CtaBand locale=\{locale\} message=\{talkMessage\(locale, t\.biz\.talk\)\} kind="project" \/>/);
  // every WhatsApp link label on the page says WhatsApp
  assert.match(INNER.ar.biz.wa, /واتساب/);
  assert.match(INNER.en.biz.wa, /WhatsApp/);
  assert.doesNotMatch(read('app/(site)/[locale]/[...slug]/page.tsx'), /<BusinessV3/);
});

test('C3/A4 sitemap: /business is listed, the two old URLs are gone, /projects only once a case study is published', () => {
  const paths = PUBLIC_STATIC_PATHS as readonly string[];
  assert.ok(paths.includes('/business'));
  for (const gone of ['/business/developers', '/business/contractors', '/projects']) assert.ok(!paths.includes(gone), gone);
  assert.equal(isKnownPublicPath('/projects'), true, 'still counted by the metrics endpoint');
  assert.equal(projectsIndexed(0), false);
  assert.equal(projectsIndexed(1), true);
  const sitemap = read('app/(site)/sitemap.xml/route.ts');
  assert.match(sitemap, /const projects = projectsIndexed\(casePaths\.length\) \? \['\/projects'\] : \[\];/);
  assert.match(read('app/(site)/[locale]/projects/page.tsx'), /noindex: projectsIndexed\(published\) \? undefined : true/);
});

test('H: /smart-home, /packages and /work 308 with the locale kept, in every mode; /smart-home/packages is untouched', () => {
  for (const env of [testEnv({}), harness, testEnv({ VERCEL: '1', VERCEL_ENV: 'production' })]) {
    for (const locale of ['ar', 'en']) {
      assert.equal(legacyRouteRedirect(`/${locale}/smart-home`, env), `/${locale}/services/smart-home-automation`);
      assert.equal(legacyRouteRedirect(`/${locale}/smart-home/`, env), `/${locale}/services/smart-home-automation`);
      assert.equal(legacyRouteRedirect(`/${locale}/packages`, env), `/${locale}/smart-home/packages`);
      assert.equal(legacyRouteRedirect(`/${locale}/work`, env), `/${locale}/projects`);
      for (const kept of ['/smart-home/packages', '/smart-homes', '/packagesx', '/work/x', '/projects', '/services/smart-home-automation']) {
        assert.equal(legacyRouteRedirect(`/${locale}${kept}`, env), null, kept);
      }
    }
  }
  const proxy = read('proxy.ts');
  assert.match(proxy, /NextResponse\.redirect\(destination, 308\)/);
  assert.match(proxy, /destination\.hash = hashAt < 0 \? '' : legacyTarget\.slice\(hashAt\);/, 'the anchor is the URL hash, not part of the path');
});

test('H: home tab title is absolute; og:url is the canonical URL on every page using pageMetadata', () => {
  const home = read('app/(site)/[locale]/page.tsx');
  assert.match(home, /title: `OTONOM — \$\{HOME_MIX\.title\[locale\]\}`, absoluteTitle: true/);
  const ar = meta(pageMetadata({ locale: 'ar', path: '/', title: 'OTONOM — بيتك ومشروعك، شغّالين بذكاء.', absoluteTitle: true }));
  assert.deepEqual(ar.title, { absolute: 'OTONOM — بيتك ومشروعك، شغّالين بذكاء.' });
  assert.equal(ar.openGraph.url, '/ar');
  const en = meta(pageMetadata({ locale: 'en', path: '/business', title: 'For businesses' }));
  assert.equal(en.title, 'For businesses', 'other pages keep the layout template');
  assert.equal(en.openGraph.url, '/en/business');
  assert.equal(en.openGraph.url, en.alternates.canonical);
});

test('H: controller pages have their own 1200x630 share image and a Product JSON-LD', () => {
  for (const model of PRODUCT_MODELS) {
    const file = new URL(`../public${productShareImage(model)}`, import.meta.url);
    assert.ok(existsSync(file), model);
    const png = readFileSync(file);
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
  }
  const m16 = meta(pageMetadata({ locale: 'en', path: '/products/16r', title: 'x', image: { url: productShareImage('16r'), alt: 'OTONOM Smart Controller 16R' } }));
  assert.deepEqual(m16.openGraph.images, [{ url: '/products/share/otonom-16r-1200x630.png', width: 1200, height: 630, alt: 'OTONOM Smart Controller 16R' }]);
  assert.deepEqual(m16.twitter.images, ['/products/share/otonom-16r-1200x630.png']);

  const ld = productJsonLd({ siteUrl: 'https://example.test', locale: 'ar', model: '16r', name: 'OTONOM Smart Controller 16R', description: 'وصف', image: '/products/otonom-16r.png', priceEgp: 12000, available: true });
  assert.equal(ld['@type'], 'Product');
  assert.equal(ld.image, 'https://example.test/products/otonom-16r.png');
  assert.deepEqual(ld.brand, { '@type': 'Brand', name: 'OTONOM' });
  assert.deepEqual(ld.offers, { '@type': 'Offer', priceCurrency: 'EGP', price: '12000', availability: 'https://schema.org/InStock', url: 'https://example.test/ar/products/16r' });
  const noPrice = productJsonLd({ siteUrl: 'https://example.test', locale: 'en', model: '4r', name: 'n', description: 'd', image: '/p.png', priceEgp: null, available: true });
  assert.equal(noPrice.offers, undefined, 'no offer without a price shown on the page');
  const page = read('app/(site)/[locale]/products/[model]/page.tsx');
  assert.match(page, /<JsonLd data=\{ld\} \/>/);
  assert.match(page, /priceEgp: content\.store\.visible \? \(c\?\.priceEgp \?\? null\) : null/);
});

test('H: Organization JSON-LD on home uses the official logo and the site contact data; JSON-LD carries the nonce', () => {
  const org = organizationJsonLd({ siteUrl: 'https://example.test', locale: 'en', telephone: '+201000000000', address: 'Somewhere' });
  assert.equal(org.logo, 'https://example.test/brand/otonom/assets/png/primary_light.png');
  assert.equal(org.url, 'https://example.test/en');
  const home = read('app/(site)/[locale]/page.tsx');
  assert.match(home, /telephone: content\.contact\.phoneE164, address: content\.contact\.address\[locale\]/);
  assert.doesNotMatch(home, /\+20\d|Creativa|كريتيفا/, 'no hard-coded contact facts');
  assert.ok(existsSync(new URL('../public/brand/otonom/assets/png/primary_light.png', import.meta.url)));
  assert.equal(jsonLdText({ a: '</script><script>x' }), '{"a":"\\u003c/script>\\u003cscript>x"}');
  const component = read('components/json-ld.tsx');
  assert.match(component, /\(await headers\(\)\)\.get\('x-nonce'\)/);
  assert.match(component, /<script type="application\/ld\+json" nonce=\{nonce\}/);
});
