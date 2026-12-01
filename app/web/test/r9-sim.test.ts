import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIMD } from '../src/lib/simulator/copy.ts';
import { buildPlan } from '../src/lib/simulator/plan.ts';
import { simMk } from '../src/lib/simulator/rules.ts';
import { clearDesign, loadDesign, parseDesign, restoreRooms, saveDesign, serializeDesign, SIM_SAVE_KEY, SIM_SAVE_VERSION } from '../src/lib/simulator/save.ts';

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const sim = () => read('components/simulator/Simulator.tsx');

function memoryStore() {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}
const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('blocked'); } };

test('R9 G3: the design round-trips under otonom-sim-v1 with a version field, and rooms keep their place and devices', () => {
  let n = 0;
  const rooms = simMk(() => ++n, 'apt');
  rooms[3]!.dev = { fan: 2, heater: 1 };
  rooms[0]!.lines = 5;
  const store = memoryStore();
  assert.equal(saveDesign({ home: 'apt', rooms, lock: true, liked: ['morning', 'gas'] }, store), true);
  assert.equal(SIM_SAVE_KEY, 'otonom-sim-v1');
  const raw = store.m.get('otonom-sim-v1')!;
  assert.equal(JSON.parse(raw).v, SIM_SAVE_VERSION);
  assert.doesNotMatch(raw, /"id"/, 'room ids are not stored');
  const back = loadDesign(store)!;
  assert.deepEqual([back.home, back.lock, back.liked], ['apt', true, ['morning', 'gas']]);
  let m = 100;
  const restored = restoreRooms(back, () => ++m);
  const strip = (r: { type: string; lines: number; ac: boolean; dev: object }) => ({ type: r.type, lines: r.lines, ac: r.ac, dev: r.dev });
  assert.deepEqual(restored.map(strip), rooms.map(strip));
  assert.deepEqual(restored.map((r) => r.id), [101, 102, 103, 104, 105, 106], 'fresh ids');
  clearDesign(store);
  assert.equal(loadDesign(store), null);
});

test('R9 G3: blocked storage and malformed data are ignored, never thrown', () => {
  assert.equal(loadDesign(throwing), null);
  assert.equal(saveDesign({ home: 'apt', rooms: [], lock: false, liked: [] }, throwing), false);
  assert.doesNotThrow(() => clearDesign(throwing));
  assert.equal(loadDesign(null), null);
  const ok = JSON.parse(serializeDesign({ home: 'villa', rooms: simMk(null, 'villa'), lock: false, liked: [] }));
  assert.ok(parseDesign(JSON.stringify(ok)));
  const bad: unknown[] = [
    null, '', 'not json', '[]', '{}', '"x"',
    { ...ok, v: 2 }, { ...ok, v: '1' }, { ...ok, home: 'castle' }, { ...ok, lock: 'yes' }, { ...ok, liked: ['dance'] },
    { ...ok, rooms: 'x' }, { ...ok, rooms: Array(13).fill(ok.rooms[0]) },
    { ...ok, rooms: [{ ...ok.rooms[0], type: 'pool' }] }, { ...ok, rooms: [{ ...ok.rooms[0], lines: 17 }] }, { ...ok, rooms: [{ ...ok.rooms[0], lines: 1.5 }] },
    { ...ok, rooms: [{ ...ok.rooms[0], dev: { fan: 5 } }] }, { ...ok, rooms: [{ ...ok.rooms[0], dev: { tv: 1 } }] }, { ...ok, rooms: [{ ...ok.rooms[0], dev: [] }] }, { ...ok, rooms: [null] },
  ];
  for (const b of bad) assert.equal(parseDesign(typeof b === 'string' || b === null ? (b as string | null) : JSON.stringify(b)), null, JSON.stringify(b));
  assert.equal(parseDesign('x'.repeat(30_000)), null, 'oversized');
});

test('R9 G3: the simulator saves only after the visitor starts, offers «كمّل تصميمك» / «ابدأ من الأول», and only save.ts touches storage', () => {
  const ui = sim();
  assert.match(ui, /if \(!demo\) setSaved\(loadDesign\(\)\)/, 'a ?demo= link never reads the saved design');
  assert.match(ui, /if \(!started\.current \|\| !s\.home\) return;\s*saveDesign\(/);
  assert.match(ui, /data-testid="sim-resume"/);
  assert.match(ui, /data-testid="sim-restart"/);
  assert.doesNotMatch(ui, /localStorage|sessionStorage/);
  const save = read('lib/simulator/save.ts');
  const uses = save.match(/window\.localStorage/g) ?? [];
  assert.equal(uses.length, 2, 'one guarded accessor');
  for (const fn of ['loadDesign', 'saveDesign', 'clearDesign', 'function store']) assert.match(save.slice(save.indexOf(fn)), /^[^\n]*\n?\s*try \{/, `${fn} is wrapped in try/catch`);
  assert.deepEqual([SIMD.ar.ui.resume, SIMD.ar.ui.restart, SIMD.en.ui.resume, SIMD.en.ui.restart], ['كمّل تصميمك', 'ابدأ من الأول', 'Continue your design', 'Start over']);
  assert.equal(SIMD.ar.ui.saved('شقة', 6), 'تصميمك المحفوظ: شقة · 6 أوض');
  assert.equal(SIMD.en.ui.saved('Apartment', 1), 'Your saved design: Apartment · 1 room');
});

test('R9 G1: three routines, then «شوف الباقي (n)» with the number computed; the stage buttons share one row on phones', () => {
  assert.equal(SIMD.ar.ui.moreRoutines(5), 'شوف الباقي (5)');
  assert.equal(SIMD.en.ui.moreRoutines(5), 'Show the rest (5)');
  const ui = sim();
  assert.match(ui, /export const SIM_ROUTINES_SHOWN = 3;/);
  assert.match(ui, /U\.moreRoutines\(ORDER\.length - SIM_ROUTINES_SHOWN\)/);
  assert.match(ui, /data-testid="sim-more-routines"/);
  const css = read('components/simulator/simulator.css');
  const block = css.slice(css.indexOf('/* R9 sim'), css.indexOf('/* /R9 sim */'));
  assert.match(block, /\.sim-routines\[data-collapsed='true'\] > \.sim-routine\[data-extra='true'\] \{ display: none; \}/);
  assert.match(block, /\.sim-stages \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(css, /http:/);
});

test('R9 G2: «جرّبه» brings the drawing into view, then plays after the scroll settles (no smooth scroll with reduced motion)', () => {
  const ui = sim();
  assert.match(ui, /const showHouse = \(seq: number, then: \(\) => void\)/);
  assert.match(ui, /behavior: reduceMotion\(\) \? 'auto' : 'smooth'/);
  assert.match(ui, /showHouse\(seq, \(\) => \{ if \(seq === playSeq\.current\) \{ pendingPlay\.current = false; startRoutine\(/);
  assert.match(ui, /ref=\{houseRef\}/);
});

test('R9 G4: «شيل» shows «اتشالت · رجّعها» for 6 s (role=status) and «رجّعها» puts the room back at its old place', () => {
  assert.deepEqual([SIMD.ar.ui.removed, SIMD.ar.ui.undo, SIMD.en.ui.removed, SIMD.en.ui.undo], ['اتشالت', 'رجّعها', 'Removed', 'Undo']);
  assert.ok(SIMD.ar.ui.undoRoom('مطبخ').includes(SIMD.ar.ui.undo), 'the accessible name contains the visible text');
  const ui = sim();
  assert.match(ui, /export const SIM_UNDO_MS = 6000;/);
  assert.match(ui, /className="sim-undo" role="status"/);
  assert.match(ui, /data-testid="sim-undo-remove"/);
  assert.match(ui, /rooms: \[\.\.\.x\.rooms\.slice\(0, u\.index\), u\.room, \.\.\.x\.rooms\.slice\(u\.index\)\]/);
});

test('R9 G5: the team form shows the plan package as one line with «غيّر»; same fields are sent', () => {
  const form = read('components/BookingForm.tsx');
  assert.match(form, /data-testid="sim-plan-package"/);
  assert.match(form, /الباقة: \$\{[^`]+\} \(من خطتك\)/);
  assert.match(form, /Package: \$\{[^`]+\} \(from your plan\)/);
  assert.match(form, /tx\(locale, 'غيّر', 'Change'\)/);
  assert.match(form, /package: pkg,/, 'the submitted package is the same field');
  assert.match(sim(), /packageFromPlan source="simulator"/);
});

test('R9: simulator links: «احجز زيارة» goes to /{locale}/contact; every wa.me link says WhatsApp', () => {
  const ui = sim();
  assert.match(ui, /href=\{bookVisitHref\(locale, has && !rc\.eng \? PK\[rc\.pkg\]\.id : null\)\} data-testid="cta-book">\{B\(U\.bookVisit\)\}/);
  assert.match(ui, /href=\{wa\} \{\.\.\.EXTERNAL_LINK\} data-testid="cta-whatsapp">\{B\(whatsappLabel\(locale\)\)\}/);
  const waLabels = [...ui.matchAll(/href=\{wa\}.*?\{B\(U\.(\w+)\)\}<\/a>/g)].map((m) => m[1]!);
  assert.deepEqual(waLabels.sort(), ['engWa', 'sendWa']);
  for (const k of waLabels) {
    assert.match(SIMD.ar.ui[k as 'engWa'], /واتساب/);
    assert.match(SIMD.en.ui[k as 'engWa'], /WhatsApp/);
  }
});

test('R9 D3: simulator counts use lib/count.ts in the UI and the WhatsApp message', () => {
  assert.deepEqual([1, 2, 6, 16].map((n) => SIMD.ar.chW(n)), ['قناة', 'قناتين', 'قنوات', 'قناة']);
  assert.deepEqual([1, 2, 6, 12].map((n) => SIMD.ar.roomsW(n)), ['أوضة', 'أوضتين', 'أوض', 'أوضة']);
  let n = 0;
  const two = simMk(() => ++n, 'apt').slice(0, 2).map((r) => ({ ...r, lines: 1, dev: {} }));
  const plan = buildPlan('ar', { home: 'apt', rooms: two, lock: false, liked: [] });
  assert.match(plan.msg, /^أهلًا OTONOM، عملت خطة لشقة: 2 أوضتين، 2 قناتين، الباقة المقترحة Essential\./);
  assert.match(buildPlan('en', { home: 'apt', rooms: two.slice(0, 1), lock: false, liked: [] }).msg, /: 1 room, 1 channel,/);
  const ui = sim();
  assert.doesNotMatch(ui, /' ' \+ S\.(chW|roomsW)\(/, 'no hand-built «N noun» in the simulator');
  assert.match(ui, /channels\(rc\.ch, locale\)/);
});
