import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const SRC = new URL('../src/', import.meta.url);
const GATED = /^app\/\(site\)\/\[locale\]\/(shop|cart|checkout|account|support\/warranty|preview)\//;
const PUBLIC_ROOTS = ['components', 'lib', 'app/(site)'];

function publicSources(): Array<[string, string]> {
  const files: Array<[string, string]> = [];
  for (const root of PUBLIC_ROOTS) {
    for (const entry of readdirSync(new URL(`${root}/`, SRC), { recursive: true }) as string[]) {
      const rel = `${root}/${entry.replaceAll('\\', '/')}`;
      // R5 (owner 2026-11-29): the store component is the one place that offers a cart (gated, checked below)
      if (!/\.(ts|tsx)$/.test(rel) || rel.startsWith('components/admin/') || rel === 'components/store.tsx' || GATED.test(rel)) continue;
      files.push([rel, readFileSync(new URL(rel, SRC), 'utf8')]);
    }
  }
  return files;
}

test('public components and copy never offer a cart or an immediate purchase', () => {
  const files = publicSources();
  assert.ok(files.length > 20, 'the scan must cover the public sources');
  for (const [rel, source] of files) {
    for (const phrase of [/add to cart/i, /buy now/i, /أضف إلى السلة/, /اشترِ الآن/]) {
      assert.doesNotMatch(source, phrase, `${rel} contains a purchase claim`);
    }
  }
});

test('R5: the cart is offered only while the store is open (pages pass store data only behind content.store.visible)', () => {
  for (const page of ['products/page.tsx', 'products/[model]/page.tsx', 'cart/page.tsx', 'checkout/page.tsx', 'legal/returns/page.tsx', 'track/page.tsx']) {
    const source = readFileSync(new URL(`app/(site)/[locale]/${page}`, SRC), 'utf8');
    assert.match(source, /content\.store\.visible/, page);
  }
  const layout = readFileSync(new URL('app/(site)/[locale]/layout.tsx', SRC), 'utf8');
  assert.match(layout, /<SiteHeader locale=\{locale\} cart=\{content\.store\.visible\} account=\{content\.store\.accounts\} \/>/);
  // R6: accounts need the store gate AND the approved privacy «الحسابات» part
  assert.match(readFileSync(new URL('app/(site)/[locale]/account/page.tsx', SRC), 'utf8'), /if \(!content\.store\.accounts\) notFound\(\);/);
});

test('gated commerce and portal pages stay out of the sitemap and always send noindex', () => {
  const sitemap = readFileSync(new URL('app/(site)/sitemap.xml/route.ts', SRC), 'utf8') + readFileSync(new URL('lib/public-routes.ts', SRC), 'utf8');
  const listed = sitemap.slice(sitemap.indexOf('const STATIC'), sitemap.indexOf('];'));
  for (const path of ['/shop', '/cart', '/checkout', '/account', '/support/warranty', '/preview']) {
    assert.equal(listed.includes(`'${path}'`), false, `${path} must not be in the sitemap`);
  }
  const gated = readFileSync(new URL('components/Gated.tsx', SRC), 'utf8');
  assert.match(gated, /description: d\.gated\.body, noindex: true \}\)/);
});
