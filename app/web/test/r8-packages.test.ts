import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * R8 (owner 2026-11-30): on phones (640px and narrower) the packages comparison table fits the screen. Every rule
 * lives inside one max-width: 640px query in the R8 packages block of v2.css, so the desktop table cannot change.
 */
const v2css = readFileSync(new URL('../src/app/(site)/v2.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = v2css.slice(v2css.indexOf('*/', v2css.indexOf('/* ===== R8 packages ')) + 2, v2css.indexOf('/* ===== end R8 packages ===== */'));
const source = readFileSync(new URL('../src/components/SmartHomePackages.tsx', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../src/app/(site)/[locale]/layout.tsx', import.meta.url), 'utf8');

type Block = { prelude: string; body: string };

/** Top-level `prelude { body }` blocks of a stylesheet (comments removed), plus any text left between them. */
function topLevel(text: string) {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks: Block[] = [];
  let stray = '';
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let i = 0; i < clean.length; i++) {
    if (clean[i] === '{') {
      if (depth === 0) open = i;
      depth++;
    } else if (clean[i] === '}') {
      depth--;
      assert.ok(depth >= 0, 'unbalanced braces');
      if (depth === 0) {
        blocks.push({ prelude: clean.slice(start, open).trim(), body: clean.slice(open + 1, i) });
        start = i + 1;
      }
    }
  }
  assert.equal(depth, 0, 'unbalanced braces');
  stray += clean.slice(start);
  return { blocks, stray: stray.trim() };
}

/** selector -> declarations map of the rules inside a block body. */
function rules(body: string) {
  const map = new Map<string, Map<string, string>>();
  for (const rule of topLevel(body).blocks) {
    const declarations = new Map<string, string>();
    for (const part of rule.body.split(';')) {
      const colon = part.indexOf(':');
      if (colon > 0) declarations.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
    }
    for (const selector of rule.prelude.split(/,(?![^(]*\))/)) map.set(selector.trim().replace(/\s+/g, ' '), declarations);
  }
  return map;
}

const sheet = topLevel(css);
const media = sheet.blocks.find((block) => block.prelude === '@media (max-width: 640px)');
const mobile = rules(media?.body ?? '');
const decl = (selector: string, property: string) => mobile.get(selector)?.get(property);

test('the R8 packages block holds only one max-width: 640px query and nothing outside it', () => {
  assert.equal(sheet.blocks.length, 1, 'exactly one top-level block');
  assert.ok(media, 'the block is @media (max-width: 640px)');
  assert.equal(sheet.stray, '', 'no rule or declaration outside the media query');
  assert.doesNotMatch(css, /!important/);
  for (const hex of css.match(/#[0-9a-f]{3,8}\b/gi) ?? []) assert.equal(hex.toLowerCase(), '#fff', `no new colour ${hex}`);
  for (const selector of mobile.keys()) assert.match(selector, /^\.package-compare/, `${selector} stays scoped to the comparison table`);
});

test('the swipe hint is hidden on phones', () => {
  assert.equal(decl('.package-compare-title + .package-compare-hint', 'display'), 'none');
});

test('the table fits the screen: no min-width, fixed layout, 40% item column, equal package columns, no sticky', () => {
  const table = '.package-compare-scroll .package-compare';
  assert.equal(decl(table, 'min-width'), '0');
  assert.equal(decl(table, 'width'), '100%');
  assert.equal(decl(table, 'table-layout'), 'fixed');
  assert.equal(decl(`${table} :is(th, td)`, 'padding'), '9px 4px');
  assert.equal(decl(`${table} :is(th[scope='row'], thead th:first-child)`, 'position'), 'static');
  assert.equal(decl(`${table} thead th:first-child`, 'width'), '40%');
  assert.equal(decl(`${table} thead th + th`, 'width'), '20%');
});

test('package headers are 12.5px, centred and unwrapped; thumbnails are 30px; package cells are centred', () => {
  const table = '.package-compare-scroll .package-compare';
  assert.equal(decl(`${table} thead th`, 'font-size'), '12.5px');
  assert.equal(decl(`${table} thead th + th`, 'text-align'), 'center');
  assert.equal(decl(`${table} thead th + th`, 'white-space'), 'nowrap');
  assert.equal(decl(`${table} td`, 'text-align'), 'center');
  assert.equal(decl('.package-compare-scroll .package-compare-thumb', 'width'), '30px');
  assert.equal(decl('.package-compare-scroll .package-compare-thumb', 'height'), '30px');
});

test('price cells: 14px bold, the number on its own line and the currency under it', () => {
  assert.equal(decl('.package-compare-scroll .package-compare-price td', 'font-size'), '14px');
  assert.equal(decl('.package-compare-scroll .package-compare-price td', 'font-weight'), '700');
  assert.equal(decl('.package-compare-scroll .package-compare-price td > bdi', 'display'), 'block');
  // The line break relies on this markup: the amount in its own <bdi>, then the currency text (unchanged on desktop).
  assert.match(source, /<td key=\{entry\.id\} data-testid=\{`package-price-\$\{entry\.id\}`\}><bdi dir="ltr">\{formatPackageAmount\(entry\.priceEgp\)\}<\/bdi> \{packageCurrency\(locale\)\}<\/td>/);
  assert.match(source, /data-testid="package-comparison"/);
});

test('the hint copy is unchanged and the R8 packages block is the last part of v2.css after R7', () => {
  assert.ok(source.includes("'اسحب الجدول لعرض باقي الباقات', 'Swipe the table to see all packages'"));
  assert.ok(layout.includes("import '../v2.css';"));
  assert.ok(v2css.indexOf('/* ===== R8 packages ') > v2css.indexOf('/* ===== R7'), 'after the R7 block');
});
