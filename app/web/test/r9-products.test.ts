import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHANNEL_NOTE, CONTROLLERS_PAGE_ORDER, controlChannels, productsInPageOrder } from '../src/lib/products.ts';
import { selectorOptionLines, selectorOptions, selectorPrice } from '../src/lib/product-selector.ts';
import { selectorMessage, selectorModel } from '../src/lib/selector-message.ts';
import { SMART_HOME_PACKAGES, type SmartHomePackage } from '../src/lib/smart-home-packages.ts';
import { WHO_WE_ARE } from '../src/lib/who-we-are.ts';
import { INNER } from '../src/lib/site-copy-inner.ts';

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('R9 H: /products lists the controllers 16R, then 6R, then 4R', () => {
  assert.deepEqual([...CONTROLLERS_PAGE_ORDER], ['16r', '6r', '4r']);
  assert.deepEqual(productsInPageOrder().map((product) => product.model), ['16r', '6r', '4r']);
  assert.match(read('components/products.tsx'), /\{productsInPageOrder\(\)\.map\(\(product, index\) =>/);
});

test('R9 D2/D3: channel pills are counted with the helper, and «قناة» is explained once', () => {
  assert.equal(controlChannels(16, 'ar'), '16 قناة تحكم');
  assert.equal(controlChannels(4, 'ar'), '4 قنوات تحكم');
  assert.equal(controlChannels(6, 'en'), '6 control channels');
  assert.equal(controlChannels(1, 'en'), '1 control channel');
  assert.deepEqual(CHANNEL_NOTE, { ar: 'القناة = خط نور أو جهاز واحد', en: '1 channel = 1 light line or device' });
  const products = read('components/products.tsx');
  assert.doesNotMatch(products, /قنوات تحكم`|control channels`|\{tx\(locale, 'قنوات', 'channels'\)\}/, 'no hand-written counting');
  assert.match(products, /<ChannelFact locale=\{locale\} channels=\{product\.channels\} explain=\{index === 0\} \/>/, 'note under the first channel pill on /products');
  assert.match(read('components/v3-pages.tsx'), /<ChannelFact locale=\{locale\} channels=\{product\.channels\} explain \/>/, 'note on each controller page');
});

test('R9 B1/E1: one primary button on controller pages, «احجز زيارة» outline to /contact, text links, promise line', () => {
  const products = read('components/products.tsx');
  const actions = products.slice(products.indexOf('export function ProductActions'), products.indexOf('/** One row card per controller'));
  assert.match(actions, /const canBuy = !!store && store\.available && !!store\.priceEgp;/);
  assert.match(actions, /<a className=\{canBuy \? 'btn secondary' : 'btn'\} href=\{bookVisitHref\(locale\)\} data-testid="product-book-visit">\{bookVisitLabel\(locale\)\}<\/a>/);
  assert.match(actions, /\{store\?\.priceEgp \? <TrustLine locale=\{locale\} variant="controller" \/> : null\}/);
  assert.ok(actions.includes("tx(locale, 'مش متأكد؟', 'Not sure?')"));
  assert.ok(actions.includes("tx(locale, 'شوف الباقات', 'See the packages')"));
  assert.doesNotMatch(actions, /whatsappHref|wa\.me/, '«احجز زيارة» no longer opens WhatsApp');
  const product = read('components/v3-pages.tsx');
  const v3 = product.slice(product.indexOf('export function ProductV3'), product.indexOf('/** Design v3.1 "07 Company"'));
  assert.match(v3, /<ProductActions locale=\{locale\} model=\{model\} store=\{store\} \/>/);
  assert.doesNotMatch(v3, /className="btn( secondary)?" href=\{whatsappHref\(talk\)\}/);
  assert.equal((v3.match(/className="btn"/g) ?? []).length, 0, 'the only primary button comes from ProductActions');
});

test('R9 D1: no internal review notes on the products pages', () => {
  for (const file of ['lib/products.ts', 'components/products.tsx', 'app/(site)/[locale]/products/page.tsx', 'app/(site)/[locale]/products/compare/page.tsx']) {
    assert.doesNotMatch(read(file), /بانتظار اعتماد|بانتظار الاعتماد|وليست منشورة|غير منشور|await owner approval|Awaiting approval|Not published/, file);
  }
});

test('R9 E2: one who-we-are kicker on packages, controllers, product pages, smart home and try', () => {
  assert.equal(WHO_WE_ARE.ar, 'OTONOM · شركة هندسية مصرية بتصمّم وتركّب المنزل الذكي');
  assert.equal(WHO_WE_ARE.en, 'OTONOM · An Egyptian engineering company that designs and installs smart homes');
  assert.equal(INNER.ar.smart.eyebrow, WHO_WE_ARE.ar);
  assert.equal(INNER.en.ctrlEyebrow, WHO_WE_ARE.en);
  for (const file of ['app/(site)/[locale]/products/page.tsx', 'app/(site)/[locale]/smart-home/packages/page.tsx']) {
    assert.match(read(file), /<span className="v2-eyebrow"><Bidi text=\{WHO_WE_ARE\[locale\]\} locale=\{locale\} \/><\/span>/, file);
  }
  assert.match(read('lib/simulator/copy.ts'), /eyebrow: WHO_WE_ARE\.ar/);
  for (const file of ['components/v3-pages.tsx', 'lib/site-copy-inner.ts', 'app/(site)/[locale]/smart-home/packages/page.tsx']) {
    assert.doesNotMatch(read(file), /Smart Home · 2026/, file);
  }
});

const PKGS: readonly SmartHomePackage[] = SMART_HOME_PACKAGES;

test('R9 H: the calculator names both ways to buy when one controller fits, from data only', () => {
  const essential = PKGS.find((pkg) => pkg.id === 'essential')!;
  const options = selectorOptions(4, PKGS, { '4r': 4500, '6r': 5000, '16r': 9000 })!;
  assert.equal(options.controller.product.model, '4r');
  assert.equal(options.pkg?.id, 'essential');
  const ar = selectorOptionLines(options, 'ar');
  assert.equal(ar.controller, 'لو هتشتري كنترولر لوحده: 4R (4,500 ج.م)');
  assert.equal(ar.pkg, `لو عايز باقة كاملة بالتركيب: Essential (${selectorPrice(essential.priceEgp, 'ar')})`);
  const en = selectorOptionLines(options, 'en');
  assert.equal(en.controller, 'Buying a controller alone: 4R (EGP 4,500)');
  assert.equal(en.pkg, `Want a full package with installation: Essential (EGP ${essential.priceEgp.toLocaleString('en-US')})`);
  // The numbers follow the data passed in (an admin price change shows up without a code change).
  const edited = PKGS.map((pkg) => (pkg.id === 'essential' ? { ...pkg, priceEgp: 25500 } : pkg));
  assert.equal(selectorOptionLines(selectorOptions(10, edited, { '16r': 7250 })!, 'ar').pkg, 'لو عايز باقة كاملة بالتركيب: Essential (25,500 ج.م)');
  assert.equal(selectorOptionLines(selectorOptions(10, edited, { '16r': 7250 })!, 'en').controller, 'Buying a controller alone: 16R (EGP 7,250)');
  // No store price (store hidden or not available): the controller-alone line is left out, never guessed.
  assert.equal(selectorOptionLines(selectorOptions(4, PKGS, null)!, 'ar').controller, null);
  assert.equal(selectorOptionLines(selectorOptions(4, PKGS, { '4r': null })!, 'en').controller, null);
  // More than one controller: no single-controller options (the package list takes over).
  assert.equal(selectorOptions(20, PKGS, { '16r': 9000 }), undefined);
  const selector = read('components/SmartProductSelector.tsx');
  assert.match(selector, /\{product \? <BuyOptions .* \/> : <PackageGuidance .* \/>\}/);
  assert.match(selector, /data-testid="selector-option-controller"/);
  assert.match(selector, /data-testid="selector-option-package"/);
  assert.match(read('app/(site)/[locale]/products/page.tsx'), /controllerPrices=\{store \?/);
});

test('R9 H/D3: the calculator WhatsApp message counts with the helper and its label says WhatsApp', () => {
  assert.equal(selectorMessage('ar', { channels: 3, rooms: 3, model: selectorModel('ar', 3) }), 'أهلًا OTONOM، محتاج حوالي 3 قنوات في 3 أوض، والمقترح 4R.');
  assert.equal(selectorMessage('ar', { channels: 2, rooms: 1, model: selectorModel('ar', 2) }), 'أهلًا OTONOM، محتاج حوالي 2 قناتين في 1 أوضة، والمقترح 4R.');
  assert.equal(selectorMessage('ar', { channels: 12, rooms: 11, model: selectorModel('ar', 12) }), 'أهلًا OTONOM، محتاج حوالي 12 قناة في 11 أوضة، والمقترح 16R.');
  assert.equal(selectorMessage('en', { channels: 1, rooms: 1, model: selectorModel('en', 1) }), 'Hi OTONOM, I need about 1 channel in 1 room, and the suggestion is 4R.');
  const selector = read('components/SmartProductSelector.tsx');
  assert.match(selector, /data-testid="selector-whatsapp">\{tx\(locale, 'ابعت على واتساب', 'Send on WhatsApp'\)\}<\/a>/);
  assert.doesNotMatch(selector, /قنوات تحكم`|' قناة'|' channels'\)/, 'no hand-written counting in the calculator');
});

test('R9 H: photos captioned by the visible name are decorative (alt="")', () => {
  const selector = read('components/SmartProductSelector.tsx');
  assert.match(selector, /<span className="selector-result-photo"><Image src=\{product\.image\} alt="" /);
  assert.match(read('components/v3-pages.tsx'), /<span className="v2-mini-img"><Image src=\{other\.image\} alt="" /);
  assert.match(read('components/products.tsx'), /comparisonImage\(product, locale, true\)/);
});
