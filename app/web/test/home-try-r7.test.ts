// R7 (owner 2026-11-29): «جرّب بيتك الذكي» in the home hero. The demo data is derived from the /try simulator only
// (no second copy), the client keeps state in memory only and never starts on its own, and the layout split
// (desktop demo, mobile bar) lives in CSS so the mobile hero stays as it was.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { heroDemo, HERO_BAR, HERO_HINT } from '../src/lib/simulator/hero.ts';
import { SIMD } from '../src/lib/simulator/copy.ts';
import { MARKS, PRESETS, simAt, simDemoState } from '../src/lib/simulator/rules.ts';

const read = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the demo is the /try apartment preset with its own names, labels and starting state', () => {
  const ar = heroDemo('ar');
  assert.equal(ar.kicker, 'عرض توضيحي · شقة · 6 أوض');
  assert.equal(ar.rooms.length, PRESETS.apt.length);
  assert.deepEqual(ar.rooms.map((r) => r.name), ['ريسبشن', 'أوضة نوم 1', 'أوضة نوم 2', 'مطبخ', 'حمام', 'طرقة']);
  assert.deepEqual(ar.rooms.map((r) => r.lines), ['3 خطوط نور', 'خطين نور', 'خطين نور', 'خطين نور', 'خط نور', 'خط نور']);
  assert.deepEqual(ar.rooms.map((r) => r.controls.map((c) => c.label)), [
    ['نور ريسبشن', 'تكييف ريسبشن'], ['نور أوضة نوم 1', 'تكييف أوضة نوم 1'], ['نور أوضة نوم 2', 'تكييف أوضة نوم 2'],
    ['نور مطبخ', 'شفاط، مطبخ'], ['نور حمام', 'سخان، حمام'], ['نور طرقة'],
  ]);
  assert.deepEqual(ar.rooms.map((r) => r.layout), ['wide', 'one', 'one', 'one', 'one', 'full']);
  let n = 0;
  const preset = simDemoState('night', () => ++n)!;
  assert.deepEqual(ar.start, { on: preset.state.on, night: true }, 'starts as /try?demo=night');
  assert.equal(ar.status[0], 'كل الأنوار مطفية');
  assert.equal(ar.status[2], '2 أوضتين منوّرين');
  assert.equal(ar.status[3], '3 أوض منوّرين', 'R9 (D3): counted with lib/count.ts');
  assert.equal(ar.status.length, 7);
  assert.equal(Object.keys(ar.start.on).filter((k) => k.endsWith(':l') && ar.start.on[k]).length, 2, 'two rooms lit at the start');
  const en = heroDemo('en');
  assert.equal(en.kicker, 'Demo · Apartment · 6 rooms');
  assert.deepEqual([en.status[0], en.status[1], en.status[2]], ['All the lights are off', '1 room lit', '2 rooms lit']);
  assert.equal(en.rooms[0]!.controls[0]!.label, 'Reception lights');
  assert.equal(en.copy.play, 'Play a day in your home');
});

test('the day scenes are /try’s own: same times, names, Premium labels and states', () => {
  for (const locale of ['ar', 'en'] as const) {
    const d = heroDemo(locale);
    let n = 0;
    const rooms = simDemoState('night', () => ++n)!.state.rooms;
    assert.deepEqual(d.scenes.map((s) => s.id), MARKS.map((m) => m.r));
    assert.deepEqual(d.scenes.map((s) => s.time), ['7:00', '8:30', '18:00', '21:00', '23:30']);
    assert.deepEqual(d.scenes.map((s) => s.title), MARKS.map((m) => SIMD[locale].routines[m.r].t));
    assert.deepEqual(d.scenes.map((s) => s.premium), MARKS.map((m) => (m.r === 'leave' || m.r === 'arrive' ? SIMD[locale].inPremium : null)));
    d.scenes.forEach((s, i) => { const st = simAt(MARKS[i]!.t, rooms, false); assert.deepEqual({ on: s.on, night: s.night }, { on: st.on, night: st.night }); });
  }
  // the admin-managed routine titles and Premium flags win, as on /try
  const admin = heroDemo('ar', [{ id: 'guests', title: { ar: 'ضيوف', en: 'Guests' }, premium: true }]);
  assert.equal(admin.scenes[3]!.title, 'ضيوف');
  assert.equal(admin.scenes[3]!.premium, SIMD.ar.inPremium);
  assert.equal(admin.scenes[0]!.title, SIMD.ar.routines.morning.t);
});

test('new copy (owner prompt, AR + EN)', () => {
  assert.equal(heroDemo('ar').copy.play, 'شغّل يوم في بيتك');
  assert.equal(HERO_HINT.ar, 'دوس على أي أوضة في الرسمة، أو شغّل يوم كامل في بيتك.');
  assert.deepEqual(HERO_BAR.ar, { title: 'جرّب بيتك الذكي', line: 'صمّم بيتك ولعّب في النور والتكييف' });
  assert.deepEqual(HERO_BAR.en, { title: 'Try your smart home', line: 'Design your home and play with the lights and AC' });
});

test('the client demo keeps state in memory only and starts only on a click', () => {
  const demo = read('components/home-try-demo.tsx');
  assert.match(demo, /^'use client';/);
  assert.doesNotMatch(demo, /localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|sendBeacon|XMLHttpRequest|dispatchEvent/);
  assert.doesNotMatch(demo, /^import \{[^}]*\} from '@\/lib\/simulator\//m, 'no simulator logic or copy shipped to the browser (type imports only)');
  assert.match(demo, /useEffect\(\(\) => \(\) => clearInterval\(timer\.current\), \[\]\)/, 'the only effect is the timer cleanup');
  assert.equal((demo.match(/setInterval\(/g) ?? []).length, 1, 'one timer, started by «شغّل يوم في بيتك»');
  assert.match(demo, /<button type="button" key=\{c\.key\} className="home-try-ctl" aria-pressed=\{!!on\[c\.key\]\} aria-label=\{c\.label\}/);
  const home = read('components/home-mix.tsx');
  assert.match(home, /<HomeTryDemo locale=\{locale\} data=\{heroDemo\(locale, routines\)\} \/>/);
  assert.doesNotMatch(home, /simulator\/Simulator/, 'the /try page component is not pulled into the home page');
  assert.match(read('app/(site)/[locale]/page.tsx'), /<HomeMix locale=\{locale as Locale\} packages=\{content\.packages\} routines=\{content\.routines\} \/>/);
});

test('layout split: demo and new buttons from 1024 px, the old hero and the sticky bar below', () => {
  const css = read('app/(site)/v2.css');
  const block = css.slice(css.indexOf('/* ===== R7'), css.indexOf('/* ===== R8'));
  assert.match(block, /^\.home-try, \.home-try-actions, \.home-try-hint, \.home-try-bar \{ display: none; \}/m);
  assert.match(block, /@media \(min-width: 1024px\) \{\s*\.home-hero > \.v2-hero-card, \.home-hero-actions \{ display: none; \}/);
  // scoped to the home hero: the smart-home page shares .v2-home and .v2-hero-card and must not change
  assert.match(read('components/home-mix.tsx'), /<section className="v2-hero home-hero" aria-labelledby="home-title">/);
  assert.doesNotMatch(read('components/v3-pages.tsx'), /home-hero/);
  assert.doesNotMatch(block, /\.v2-home\b/);
  assert.match(block, /@media \(max-width: 1023\.98px\) \{\s*\.home-try-bar \{[^}]*position: fixed;[^}]*inset-inline: 12px;[^}]*inset-block-end: calc\(16px \+ env\(safe-area-inset-bottom\)\);/);
  assert.match(block, /body:has\(\.home-try-bar\) \.footer \{ padding-block-end:/, 'the bar never covers the end of the footer');
  assert.match(block, /html:has\(\.home-try-bar\) \{ scroll-padding-bottom: calc\(120px \+ env\(safe-area-inset-bottom\)\); \}/, 'keyboard focus never lands behind the bar');
  assert.match(block, /\.home-try \.home-try-room\[data-lit='true'\] :focus-visible \{ outline-color: var\(--v2-navy\); \}/, 'visible focus ring on a lit (sky) room');
  assert.doesNotMatch(block, /opacity:/, 'no faded text (contrast)');
  assert.doesNotMatch(block, /#(?!fff\b)[0-9a-f]{3,6}\b/i, 'tokens only (plus the site’s plain #fff), no new hex colours');
  const site = read('components/site.tsx');
  assert.doesNotMatch(site, /home-try|header-try/, 'header unchanged (the optional pill did not fit at 360 px)');
});
