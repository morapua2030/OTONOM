// R9 (D1, D3): no notes meant for the team on public pages, and one vocabulary in the public copy.
// Source checks over every file that renders on the production public site. Excluded on purpose: the legal texts
// (legal/**, privacy-draft), the admin and staff UI, the preview-only pages (/preview, /shop, /support/warranty, the
// placeholder banner from lib/i18n.ts, which renders only when publicMarketingOnly() is false), and the legacy templates
// that production answers with a 308 (the [...slug] fallbacks: lib/services.ts, lib/wave1.ts, lib/content.ts,
// corporate/services/ServiceExplorer/RfqForm/ProjectBuilder/Gated, /consultation, /business/request-a-proposal).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { choosePackageLabel } from '../src/lib/contact.ts';
import { heroDemo } from '../src/lib/simulator/hero.ts';
import { INNER } from '../src/lib/site-copy-inner.ts';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));

const PUBLIC_LIB = [
  'lib/site-copy.ts', 'lib/site-copy-inner.ts', 'lib/products.ts', 'lib/contact.ts', 'lib/seo.ts', 'lib/simulator/copy.ts',
  'lib/simulator/hero.ts', 'lib/smart-home-packages.ts', 'lib/selector-message.ts', 'lib/product-selector.ts', 'lib/start-message.ts',
  'lib/checkout-form.ts', 'lib/who-we-are.ts', 'lib/not-found.ts', 'lib/count.ts',
];
const LEGACY_OR_PRIVATE_COMPONENTS = new Set(['Gated.tsx', 'RfqForm.tsx', 'ProjectBuilder.tsx', 'ServiceExplorer.tsx', 'services.tsx', 'corporate.tsx', 'blocks.tsx']);
const EXCLUDED_ROUTE_DIRS = ['legal', 'preview', 'shop', '[...slug]', 'consultation', join('business', 'request-a-proposal'), join('support', 'warranty')];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function publicSources(): string[] {
  const components = walk(join(SRC, 'components'))
    .filter((p) => /\.tsx?$/.test(p))
    .filter((p) => !relative(join(SRC, 'components'), p).startsWith('admin'))
    .filter((p) => !/Staff|Metrics/.test(p) && !LEGACY_OR_PRIVATE_COMPONENTS.has(relative(join(SRC, 'components'), p)));
  const routesRoot = join(SRC, 'app', '(site)', '[locale]');
  const routes = walk(routesRoot)
    .filter((p) => p.endsWith('.tsx'))
    .filter((p) => !EXCLUDED_ROUTE_DIRS.some((d) => relative(routesRoot, p).startsWith(d)));
  return [...PUBLIC_LIB.map((p) => join(SRC, p)), ...components, ...routes];
}

/** The source without comments (block, JSX and line comments), so code notes for the team are allowed. */
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\w])\/\/.*$/gm, '$1');

const SOURCES = publicSources().map((path) => ({ path: relative(SRC, path), code: withoutComments(readFileSync(path, 'utf8')) }));

/** D1: the internal notes R9 removed, and the kind of wording a team note uses (AR and EN). */
const D1_PHRASES: readonly string[] = [
  'بانتظار اعتماد', 'اعتماد المالك', 'وليست منشورة', 'ليست منشورة على موقع', 'لا تتضمن هذه الصفحة', 'دفعًا أو حجزًا أو Checkout', 'معطّلة على الموقع',
  'أونلاين معطّلة', 'بانتظار الاعتماد', 'قيد الاعتماد', 'غير منشور', 'نص مؤقت', 'بانتظار المحتوى',
  'await owner approval', 'awaiting approval', 'not published on the public', 'does not provide payment, booking or checkout',
  'disabled on the website', 'Placeholder copy', 'awaiting approved content', 'TODO',
];

test('D1: no internal note for the team in any public source (AR and EN)', () => {
  assert.ok(SOURCES.length > 40, `expected the public sources, found ${SOURCES.length}`);
  for (const { path, code } of SOURCES) {
    for (const phrase of D1_PHRASES) assert.ok(!code.includes(phrase), `${path} still shows «${phrase}»`);
  }
});

/** D3: the variants replaced by one word each. */
const D3_FORBIDDEN: ReadonlyArray<readonly [RegExp, string]> = [
  [/وحدة تحكم|وحدات تحكم|وحدات التحكم|وحدة التحكم/, 'كنترولر / كنترولرات'],
  [/الكنترولرز/, 'الكنترولرات'],
  [/أضف للسلة|أضف إلى السلة|أضف /, 'ضيف'],
  [/اختر باقة|اختر هذه الباقة|اختار باقتك|اختر الباقة/, 'اختار الباقة دي'],
  [/ثلاث باقات|لكل باقة مكوناتها/, '3 باقات، وكل باقة بسعرها'],
  [/اعرف أكتر|اعرف أكثر|استكشف الكنترولرات|تعرّف على 16R|'شوف الباقة'/, 'شوف التفاصيل'],
  [/'Learn more'|Explore controllers|Meet the 16R|See the package'/, 'See details'],
  [/(?:^|[^\d])(?:1|2|1[1-9]|[2-9]\d) قنوات/, 'channels(n, locale) from lib/count.ts'],
  [/(?:^|[^\d])(?:1|2|1[1-9]|[2-9]\d) أوض(?![ةت])/, 'rooms(n, locale) from lib/count.ts'],
  [/\$\{[^}]+\} (?:قنوات|أوض )/, 'a counted noun written by hand: use lib/count.ts'],
];

test('D3: one vocabulary in the public copy (product name, cart, package, details link, counting)', () => {
  for (const { path, code } of SOURCES) {
    for (const [pattern, use] of D3_FORBIDDEN) {
      const hit = pattern.exec(code);
      assert.equal(hit, null, `${path}: «${hit?.[0]}» — use «${use}»`);
    }
  }
});

test('D3: the agreed words are the ones on the page', () => {
  const all = SOURCES.map((s) => s.code).join('\n');
  assert.equal(choosePackageLabel('ar'), 'اختار الباقة دي');
  assert.equal(choosePackageLabel('en'), 'Choose this package');
  for (const word of ["'ضيف للسلة', 'Add to cart'", "'شوف التفاصيل', 'See details'", "'3 باقات، وكل باقة بسعرها.'"]) assert.ok(all.includes(word), `missing ${word}`);
  assert.equal(INNER.ar.learnMore, 'شوف التفاصيل');
  assert.equal(INNER.en.learnMore, 'See details');
  assert.equal(INNER.ar.smart.explore, 'شوف الكنترولرات');
});

test('D3: the home demo counts lit rooms with the helper (1 أوضة · 2 أوضتين · 3–10 أوض)', () => {
  const ar = heroDemo('ar');
  assert.equal(ar.status[1], 'أوضة واحدة منوّرة');
  assert.equal(ar.status[2], '2 أوضتين منوّرين');
  assert.equal(ar.status[6], '6 أوض منوّرين');
  assert.equal(heroDemo('en').status[2], '2 rooms lit');
});
