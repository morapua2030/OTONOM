// R8 (owner 2026-11-30): «جرّب بيتك الذكي» follows the customer's home (devices per room type, routines built from the
// home, Alexa commands from the home), plus the legal renderer and the privacy «آخر تحديث» date.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MARKS, PRESET_META, simAt, simMk, simNames, simRec, type Op, type RoutineId, type SimDeviceState, type SimRoom } from '../src/lib/simulator/rules.ts';
import { SIMD } from '../src/lib/simulator/copy.ts';
import {
  ADD_ROOM_TYPES, alexaCommands, arDefinite, hasDevice, placeRoom, ROOM_KIT, routineShows, SEED_REQUIRES, SEED_STEPS, shownSteps, stepText,
  type RoutineStep,
} from '../src/lib/simulator/steps.ts';
import { heroDemo } from '../src/lib/simulator/hero.ts';
import { privacyBlocks } from '../src/lib/privacy-draft.ts';
import { DEFAULT_SITE_CONTENT, mergeContent, privacyFrom, stepsFrom } from '../src/lib/site-content.ts';
import { approvalTimes } from '../src/collections/SiteContent.ts';

const home = (h: 'apt' | 'duplex' | 'villa') => { let n = 0; return simMk(() => ++n, h); };
const lines = (h: 'apt' | 'duplex' | 'villa', locale: 'ar' | 'en' = 'ar') => {
  const rooms = home(h), names = simNames(rooms, SIMD[locale].rooms);
  const out: Partial<Record<RoutineId, string[]>> = {};
  for (const id of Object.keys(SEED_STEPS) as RoutineId[]) if (routineShows(id, rooms)) out[id] = shownSteps(id, rooms).map((s) => stepText(s, locale, names));
  return out;
};

test('channels and the recommended package do not change: apartment 13, duplex 19, villa 31', () => {
  assert.deepEqual(PRESET_META, { apt: [6, 13], duplex: [8, 19], villa: [11, 31] });
  assert.deepEqual((['apt', 'duplex', 'villa'] as const).map((h) => simRec(home(h), false).pkg), ['Essential', 'Plus', 'Plus']);
  // every preset device is allowed for its room type
  for (const h of ['apt', 'duplex', 'villa'] as const) for (const r of home(h)) {
    for (const [k, n] of Object.entries(r.dev)) if (n) assert.ok(ROOM_KIT[r.type].devs.includes(k as never), `${h} ${r.type} ${k}`);
    if (r.ac) assert.ok(ROOM_KIT[r.type].ac, `${h} ${r.type} ac`);
  }
});

test('room types: devices the customer can add, AC switch and the kitchen gas chip', () => {
  assert.deepEqual(ROOM_KIT.reception, { ac: true, devs: ['curtain', 'other'], gas: false });
  assert.deepEqual(ROOM_KIT.bed, ROOM_KIT.reception);
  assert.deepEqual(ROOM_KIT.kitchen, { ac: false, devs: ['heater', 'fan'], gas: true });
  assert.deepEqual(ROOM_KIT.bath, { ac: false, devs: ['heater', 'fan'], gas: false });
  assert.deepEqual([ROOM_KIT.corridor.devs, ROOM_KIT.stairs.devs, ROOM_KIT.corridor.ac, ROOM_KIT.stairs.ac], [[], [], false, false]);
  assert.deepEqual(ROOM_KIT.garden, { ac: false, devs: ['pump'], gas: false });
  assert.deepEqual(ROOM_KIT.garage, { ac: false, devs: ['garage'], gas: false });
  assert.deepEqual(ADD_ROOM_TYPES.map((t) => SIMD.ar.rooms[t]), ['ريسبشن', 'أوضة نوم', 'مطبخ', 'حمام', 'طرقة', 'سلم', 'جنينة', 'جراج']);
  assert.deepEqual(ADD_ROOM_TYPES.map((t) => SIMD.en.rooms[t]), ['Reception', 'Bedroom', 'Kitchen', 'Bathroom', 'Corridor', 'Stairs', 'Garden', 'Garage']);
  assert.equal(SIMD.ar.ui.gasChip, 'حساس غاز · في كل الباقات');
  assert.equal(SIMD.en.ui.gasChip, 'Gas sensor · in every package');
  assert.deepEqual([SIMD.ar.ui.addRoomQ, SIMD.en.ui.addRoomQ], ['نوع الأوضة إيه؟', 'What kind of room?']);
  assert.deepEqual([SIMD.ar.ui.suggestion, SIMD.en.ui.suggestion], ['زوّد أو قلّل حسب بيتك', 'Add or remove to match your home.']);
  assert.deepEqual([SIMD.ar.ui.devicesLabel, SIMD.en.ui.devicesLabel], ['أجهزة · كل جهاز بياخد قناة', 'Devices · each one uses a channel']);
  assert.equal(SIMD.ar.ui.acLabel, 'تكييف (بالريموت)');
});

test('step filter: device, room, any, lock and none; routine requires', () => {
  const r = (type: SimRoom['type'], extra: Partial<SimRoom> = {}): SimRoom => ({ id: 1, type, lines: 1, ac: false, dev: {}, ...extra });
  assert.equal(hasDevice(r('corridor', { lines: 0 }), 'light'), false, 'a light needs at least one line');
  assert.equal(hasDevice(r('reception', { ac: true }), 'ac'), true);
  assert.equal(hasDevice(r('garage', { dev: { garage: 1 } }), 'garage'), true);
  const step = (device: RoutineStep['device'], room: RoutineStep['room'], ar = 'x', en = 'x'): RoutineStep => ({ ar, en, device, room });
  const show = (st: RoutineStep, rooms: SimRoom[]) => shownSteps('morning', rooms, { steps: [st] }).length === 1;
  assert.ok(show(step('none', 'garage'), [r('bed')]), 'none always shows');
  assert.ok(show(step('lock', 'any'), [r('bed')]), 'lock always shows');
  assert.ok(!show(step('none', 'garage', 'باب {أوضة}', '{room} door'), [r('bed')]), 'a sentence that names a missing room is hidden');
  assert.ok(show(step('curtain', 'any'), [r('bed', { dev: { curtain: 1 } })]), 'any matches every room');
  assert.ok(!show(step('curtain', 'reception'), [r('bed', { dev: { curtain: 1 } })]), 'the room type must match');
  assert.ok(show(step('light', 'hall'), [r('stairs')]), 'hall = corridor or stairs');
  assert.ok(show(step('light', 'hall'), [r('corridor')]));
  assert.ok(!show(step('light', 'hall'), [r('corridor', { lines: 0 })]), 'no light line, no light step');
  assert.equal(SEED_REQUIRES.pump, 'pump');
  assert.equal(routineShows('pump', home('apt')), false, 'pump routine hidden without a water pump');
  assert.equal(routineShows('pump', home('villa')), true);
  assert.equal(routineShows('pump', home('apt'), { requires: 'none' }), true, 'the admin `requires` wins');
  assert.equal(routineShows('guests', home('villa'), { requires: 'garage' }), true);
  assert.equal(routineShows('guests', home('apt'), { requires: 'garage' }), false);
});

test('room names in sentences: Arabic article rule, English lowercase unless first', () => {
  assert.deepEqual(['ريسبشن', 'مطبخ', 'حمام', 'طرقة', 'سلم', 'جنينة', 'جراج'].map(arDefinite), ['الريسبشن', 'المطبخ', 'الحمام', 'الطرقة', 'السلم', 'الجنينة', 'الجراج']);
  assert.equal(arDefinite('أوضة نوم'), 'أوضة النوم');
  assert.deepEqual([arDefinite('أوضة نوم 1'), arDefinite('حمام 2')], ['أوضة نوم 1', 'حمام 2']);
  assert.equal(placeRoom('نور {أوضة} يولّع', 'ar', 'ريسبشن'), 'نور الريسبشن يولّع');
  assert.equal(placeRoom('{room} light turns on', 'en', 'Bedroom 1'), 'Bedroom 1 light turns on');
  assert.equal(placeRoom('Then the {room} light', 'en', 'Bedroom 1'), 'Then the bedroom 1 light');
  assert.equal(placeRoom('All {room} lights turn on', 'en', 'Reception'), 'All reception lights turn on');
});

test('routines follow the home: the owner table (PDF page 8) for the apartment and the villa', () => {
  assert.deepEqual(lines('apt'), {
    morning: ['نور أوضة نوم 1 يولّع', 'السخان يشتغل'],
    leave: ['كل الأنوار تطفي', 'كل التكييفات تطفي', 'السخان يطفي'],
    arrive: ['نور الطرقة يولّع', 'نور الريسبشن يولّع', 'تكييف الريسبشن يشتغل'],
    night: ['كل الأنوار تطفي', 'نور الطرقة يفضل والع', 'تكييف أوضة نوم 1 يفضل شغال', 'الباب يتقفل'],
    guests: ['كل أنوار الريسبشن تولّع', 'تكييف الريسبشن يشتغل'],
    suhoor: ['نور المطبخ يولّع', 'نور الطرقة يولّع', 'باقي الأنوار تفضل مطفية'],
    travel: ['نور الريسبشن يولّع', 'بعدها نور أوضة نوم 1', 'وبعدها نور المطبخ'],
    gas: ['إنذار عالي', 'إشعار على الموبايل', 'الشفاط يشتغل', 'نور المطبخ يولّع'],
  });
  assert.deepEqual(lines('villa'), {
    morning: ['نور أوضة نوم 1 يولّع', 'ستارة الريسبشن تتفتح', 'السخان يشتغل'],
    leave: ['كل الأنوار تطفي', 'كل التكييفات تطفي', 'السخان يطفي', 'باب الجراج يتقفل'],
    arrive: ['نور الريسبشن يولّع', 'تكييف الريسبشن يشتغل'],
    night: ['كل الأنوار تطفي', 'تكييف أوضة نوم 1 يفضل شغال', 'الباب يتقفل'],
    guests: ['كل أنوار الريسبشن تولّع', 'ستارة الريسبشن تتقفل', 'تكييف الريسبشن يشتغل'],
    suhoor: ['نور المطبخ يولّع', 'باقي الأنوار تفضل مطفية'],
    travel: ['نور الريسبشن يولّع', 'بعدها نور أوضة نوم 1', 'وبعدها نور المطبخ'],
    pump: ['الموتور يشتغل', 'الموتور يطفي'],
    gas: ['إنذار عالي', 'إشعار على الموبايل', 'الشفاط يشتغل', 'نور المطبخ يولّع'],
  });
  // duplex: a curtain in the reception, stairs instead of a corridor
  assert.deepEqual(lines('duplex').morning, ['نور أوضة نوم 1 يولّع', 'ستارة الريسبشن تتفتح', 'السخان يشتغل']);
  assert.equal(lines('duplex').night?.[1], 'نور السلم يفضل والع');
  const en = lines('apt', 'en');
  assert.deepEqual(en.morning, ['Bedroom 1 light turns on', 'Heater turns on']);
  assert.deepEqual(en.travel, ['Reception light turns on', 'Then the bedroom 1 light', 'And then the kitchen light']);
  assert.deepEqual(en.suhoor, ['Kitchen light turns on', 'Corridor light turns on', 'All other lights stay off']);
  // trigger changes and the unchanged titles
  assert.deepEqual([SIMD.ar.routines.guests.tr, SIMD.en.routines.guests.tr], ['«Alexa، وضع الضيوف»', '“Alexa, guest mode”']);
  assert.deepEqual([SIMD.ar.routines.travel.tr, SIMD.en.routines.travel.tr], ['بالليل، في مواعيد بتحددها', 'In the evening, at times you choose']);
  assert.equal(SIMD.ar.everyPkg, 'شغال دايمًا، في كل الباقات');
});

test('Alexa commands come from the home: first five that apply, in the owner order', () => {
  const cmds = (h: 'apt' | 'villa', locale: 'ar' | 'en') => { const rooms = home(h); return alexaCommands(rooms, simNames(rooms, SIMD[locale].rooms), locale).map((c) => c.text); };
  assert.deepEqual(cmds('apt', 'ar'), ['Alexa، ولّع نور الريسبشن', 'Alexa، شغّل تكييف أوضة نوم 1', 'Alexa، اطفي كل الأنوار', 'Alexa، تصبح على خير']);
  assert.deepEqual(cmds('villa', 'ar'), ['Alexa، ولّع نور الريسبشن', 'Alexa، شغّل تكييف أوضة نوم 1', 'Alexa، اقفل باب الجراج', 'Alexa، افتح ستارة الريسبشن', 'Alexa، اطفي كل الأنوار']);
  assert.deepEqual(cmds('apt', 'en'), ['Alexa, turn on the reception light', 'Alexa, turn on the bedroom 1 AC', 'Alexa, turn off all the lights', 'Alexa, good night']);
  assert.deepEqual(cmds('villa', 'en').slice(2, 4), ['Alexa, close the garage door', 'Alexa, open the reception curtain']);
  // the bedroom command turns on that bedroom's AC only
  const rooms = home('apt');
  const ac = alexaCommands(rooms, simNames(rooms, SIMD.en.rooms), 'en')[1]!;
  assert.deepEqual(ac.ops, [['ac', rooms[1]!.id, 1]]);
});

// ---- The day scenes and the R7 home demo look the same as before (apartment and villa) -----------------------------
// R7 routine operations, copied verbatim from rules.ts at 5daf9e14, as the oracle.
type LegacyOp = readonly [string, unknown?, unknown?];
const R7: Record<string, { lock?: 'all' | 'partial'; lockStep?: number; steps: LegacyOp[][] }> = {
  morning: { steps: [[['night', 0], ['light', 'bed', 1]], [['dev', 'curtain', 1]], [['dev', 'heater', 1]]] },
  leave: { lock: 'all', steps: [[['lock', 1], ['light', 'all', 0]], [['ac', 'all', 0]], [['dev', 'heater', 0]], [['dev', 'garage', 0]]] },
  arrive: { lock: 'all', steps: [[['lock', 0], ['light', 'corridor', 1], ['light', 'reception', 1]], [['ac', 'reception', 1]]] },
  night: { lock: 'partial', lockStep: 2, steps: [[['night', 1], ['light', 'all', 0], ['light', 'corridor', 1]], [['ac', 'all', 0], ['ac', 'bed', 1]], [['lock', 1]]] },
  guests: { steps: [[['light', 'reception', 1]], [['dev', 'curtain', 0]], [['ac', 'reception', 1]]] },
};
function r7Apply(base: SimDeviceState, rooms: SimRoom[], ops: LegacyOp[]): SimDeviceState {
  let on = { ...base.on }, door = base.door, night = base.night;
  const gas = base.gas;
  for (const [name, a, b] of ops) {
    if (name === 'all') on = {};
    if (name === 'night') night = !!a;
    if (name === 'lock') door = !!a;
    if (name === 'light' || name === 'ac') rooms.forEach((r) => { if ((a === 'all' || r.type === a) && (name === 'light' ? r.lines > 0 : r.ac)) on[r.id + (name === 'light' ? ':l' : ':a')] = !!b; });
    if (name === 'dev') rooms.forEach((r) => { for (let i = 0; i < (r.dev[a as 'curtain'] || 0); i++) on[r.id + ':' + a + i] = !!b; });
  }
  return { on, door, night, gas };
}
function r7At(t: number, rooms: SimRoom[], prem: boolean): SimDeviceState {
  let st: SimDeviceState = { on: {}, door: false, night: false, gas: false };
  MARKS.forEach((m) => { if (m.t > t) return; const R = R7[m.r]!; if (R.lock === 'all' && !prem) return; R.steps.forEach((ops, k) => { if (R.lockStep === k && !prem) return; st = r7Apply(st, rooms, ops); }); });
  st.night = t < 6 || t >= 18.5;
  return st;
}
const lit = (st: SimDeviceState) => Object.fromEntries(Object.entries(st.on).filter(([, v]) => v).sort());

test('day scenes: apartment and villa reach exactly the R7 states at every quarter hour, with and without Premium', () => {
  for (const h of ['apt', 'villa'] as const) for (const prem of [false, true]) for (let t = 0; t <= 24; t += 0.25) {
    const rooms = home(h), a = simAt(t, rooms, prem), b = r7At(t, rooms, prem);
    assert.deepEqual([lit(a), a.door, a.night], [lit(b), b.door, b.night], `${h} prem=${prem} t=${t}`);
  }
  // the R7 home demo (apartment) has the same scenes
  const demo = heroDemo('ar');
  let n = 0;
  const rooms = (() => { const r = simMk(() => ++n, 'apt'); return r; })();
  demo.scenes.forEach((s, i) => assert.deepEqual(lit({ on: s.on, door: false, night: s.night, gas: false }), lit(r7At(MARKS[i]!.t, rooms, false)), s.id));
});

test('admin steps: empty or invalid lists use the built-in table; valid lists replace it', () => {
  assert.equal(stepsFrom([]), null);
  assert.equal(stepsFrom(null), null);
  assert.equal(stepsFrom([{ textAr: 'x', textEn: '' }]), null);
  assert.deepEqual(stepsFrom([{ textAr: ' نور {أوضة} ', textEn: '{room} light', device: 'light', room: 'kitchen' }, { textAr: 'a', textEn: 'b', device: 'zzz', room: 'zzz' }]), [
    { ar: 'نور {أوضة}', en: '{room} light', device: 'light', room: 'kitchen' },
    { ar: 'a', en: 'b', device: 'none', room: 'any' },
  ]);
  const doc = (id: string, extra: Record<string, unknown> = {}) => ({ routineId: id, titleAr: 't', titleEn: 't', triggerAr: 'x', triggerEn: 'x', actionsAr: 'old', actionsEn: 'old', ...extra });
  const c = mergeContent({ routines: [doc('morning', { steps: [] }), doc('pump', { requires: 'none', steps: [{ textAr: 'ش', textEn: 'p', device: 'pump', room: 'garden' }] })] });
  const morning = c.routines.find((r) => r.id === 'morning')!, pump = c.routines.find((r) => r.id === 'pump')!;
  assert.deepEqual(morning.steps.map((s) => s.ar), SEED_STEPS.morning.map((s) => s.ar), 'empty steps: built-in table');
  assert.equal(morning.requires, 'none');
  assert.deepEqual([pump.requires, pump.steps.length], ['none', 1]);
  assert.ok(!('actions' in morning), 'the old actions are not read');
  // a published routine without the new columns (read before the migration) keeps the built-in requires
  assert.equal(mergeContent({ routines: [doc('pump')] }).routines[0]!.requires, 'pump');
  // migrated but not seeded (steps empty, column default 'none'): the built-in steps AND the built-in requires
  assert.equal(mergeContent({ routines: [doc('pump', { requires: 'none', steps: [] })] }).routines[0]!.requires, 'pump');
  assert.deepEqual(DEFAULT_SITE_CONTENT.routines.find((r) => r.id === 'pump')!.requires, 'pump');
  // an unknown admin step still animates its own device (turning it on)
  const villa = home('villa');
  const shown = shownSteps('guests', villa, { steps: [{ ar: 'x', en: 'x', device: 'pump', room: 'garden' }] });
  assert.deepEqual(shown.map((s) => s.ops), [[['dev', 'pump', 1, 'garden']] as Op[]]);
});

test('legal renderer: only the first line of a # block is the heading', () => {
  assert.deepEqual(privacyBlocks('## A\nbody'), [{ kind: 'h2', text: 'A' }, { kind: 'p', text: 'body' }]);
  assert.deepEqual(privacyBlocks('# A\nline 1\nline 2\n\n### B\n\nplain'), [{ kind: 'h2', text: 'A' }, { kind: 'p', text: 'line 1' }, { kind: 'p', text: 'line 2' }, { kind: 'h2', text: 'B' }, { kind: 'p', text: 'plain' }]);
  assert.deepEqual(privacyBlocks('plain 1\nplain 2'), [{ kind: 'p', text: 'plain 1\nplain 2' }], 'a block without a heading is unchanged');
  assert.deepEqual(privacyBlocks('## Only a heading\n\nA paragraph.'), [{ kind: 'h2', text: 'Only a heading' }, { kind: 'p', text: 'A paragraph.' }], 'the older sections render as before');
  assert.deepEqual(privacyBlocks('#hashtag text'), [{ kind: 'p', text: '#hashtag text' }]);
  // both legal pages use this renderer (and nothing else does)
  for (const page of ['privacy', 'returns']) assert.match(readFileSync(new URL(`../src/app/(site)/[locale]/legal/${page}/page.tsx`, import.meta.url), 'utf8'), /privacyBlocks\(/);
});

test('privacy «آخر تحديث»: the newest of the text date and the approval times; the hook sets and clears them', () => {
  const body = { bodyAr: 'نص', bodyEn: 'text' };
  assert.equal(privacyFrom({ ...body, lastUpdated: '2026-11-04T10:00:00.000Z' })!.lastUpdated, '2026-11-04');
  assert.equal(privacyFrom({ ...body, lastUpdated: '2026-11-04T10:00:00.000Z', approvedAt: '2026-11-05T10:00:00.000Z', ordersApprovedAt: '2026-11-29T10:00:00.000Z', accountsApprovedAt: null })!.lastUpdated, '2026-11-29');
  assert.equal(privacyFrom({ ...body, lastUpdated: '2026-11-04T10:00:00.000Z', accountsApprovedAt: '2026-11-30T23:30:00.000Z' })!.lastUpdated, '2026-12-01', 'Cairo date');
  const now = new Date('2026-11-30T12:00:00.000Z');
  assert.deepEqual(approvalTimes({ ordersApproved: true, accountsApproved: false, ordersApprovedAt: '1999-01-01' }, { ordersApproved: false, accountsApproved: true, accountsApprovedAt: 'x' }, now), { ordersApproved: true, accountsApproved: false, ordersApprovedAt: now.toISOString(), accountsApprovedAt: null });
  assert.deepEqual(approvalTimes({ ordersApproved: true, ordersApprovedAt: 'forged' }, { ordersApproved: true, ordersApprovedAt: '2026-11-29T00:00:00.000Z' }, now).ordersApprovedAt, '2026-11-29T00:00:00.000Z', 'a client value is never kept');
});
