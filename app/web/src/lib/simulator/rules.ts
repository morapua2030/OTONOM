/**
 * "Try your smart home" simulator (design v4, screen "12 Simulator"): pure rules.
 *
 * The functions below are ported verbatim from the design's `simCh`, `simBest`, `simRec`, `simApply`, `simAt`,
 * `simMk`, `simNames` and `simDemo` (typed, no behaviour change). The owner facts are constants here; package prices,
 * capacities and controller counts are derived from `lib/smart-home-packages.ts`, never typed in a second time.
 *
 * It is a demonstration only: nothing here talks to a device, the network or storage.
 */
import { SMART_HOME_PACKAGES, type SmartHomePackage, type SmartHomePackageId } from '../smart-home-packages.ts';
import { routineShows, shownSteps, START_OPS, type AlexaId, type RoutineSteps, type StepsInput } from './steps.ts';

// ---- Owner facts (DR-110) -------------------------------------------------------------------------------------------
/** 1 lighting line = 1 channel. */
export const CHANNELS_PER_LINE = 1;
/** 1 device (heater, water pump, extractor fan, curtain, garage door, any other device) = 1 channel. */
export const CHANNELS_PER_DEVICE = 1;
/** AC is controlled by the IR remote and uses no channel. */
export const AC_CHANNELS = 0;
/** Above this total the page shows "your project needs an engineer review". */
export const ENGINEER_REVIEW_ABOVE = 64;
export const MAX_ROOMS = 12;
export const MAX_LINES = 16;
export const MAX_PER_DEVICE = 4;
/** Channels per controller model, used to cover channels beyond the package (fewest controllers, least waste, 16R first). */
export const CONTROLLER_CHANNELS = { '16R': 16, '6R': 6, '4R': 4 } as const;
export type ControllerModel = keyof typeof CONTROLLER_CHANNELS;

/**
 * The facts every calculation reads. They start as the owner facts above and are replaced by the admin-managed values
 * (sim-rules, controllers, packages) through `applySimContent`, which the simulator calls with the same props on the
 * server and in the browser. With the built-in values every result is identical to the design's functions.
 */
export const SIM_FACTS: { perLine: number; perDevice: number; ac: number; engineerAbove: number; ctrl: Record<ControllerModel, number> } = {
  perLine: CHANNELS_PER_LINE, perDevice: CHANNELS_PER_DEVICE, ac: AC_CHANNELS, engineerAbove: ENGINEER_REVIEW_ABOVE, ctrl: { ...CONTROLLER_CHANNELS },
};

export const DEVK = ['heater', 'pump', 'fan', 'curtain', 'garage', 'other'] as const;
export type DevKey = (typeof DEVK)[number];
export const RTYPES = ['reception', 'bed', 'kids', 'kitchen', 'bath', 'corridor', 'stairs', 'office', 'garden', 'balcony', 'garage'] as const;
export type RoomTypeKey = (typeof RTYPES)[number];
export const HOMES = ['apt', 'duplex', 'villa'] as const;
export type HomeKey = (typeof HOMES)[number];

export type SimRoom = { id: number; type: RoomTypeKey; lines: number; ac: boolean; dev: Partial<Record<DevKey, number>> };
export type OnMap = Record<string, boolean>;
export type SimDeviceState = { on: OnMap; door: boolean; night: boolean; gas: boolean };

// ---- Packages, derived from the package registry -------------------------------------------------------------------
export const PKG_KEYS = ['Essential', 'Plus', 'Premium'] as const;
export type PkgKey = (typeof PKG_KEYS)[number];
export type PkgFacts = { id: SmartHomePackageId; price: number; cap: number; n16: number; lock: boolean };

const PKG_ID: Record<PkgKey, SmartHomePackageId> = { Essential: 'essential', Plus: 'plus', Premium: 'premium' };
function facts(key: PkgKey, packages: readonly SmartHomePackage[] = SMART_HOME_PACKAGES): PkgFacts {
  const pkg = (packages.find((entry) => entry.id === PKG_ID[key]) ?? SMART_HOME_PACKAGES.find((entry) => entry.id === PKG_ID[key])) as SmartHomePackage;
  const n16 = pkg.items.filter((item) => item.model === '16r').reduce((total, item) => total + item.quantity, 0);
  return { id: pkg.id, price: pkg.priceEgp, cap: n16 * SIM_FACTS.ctrl['16R'], n16, lock: pkg.items.some((item) => item.key === 'lock') };
}
/** Design `PK` (R10 built-in prices): Essential 25,400 / 16 ch / 1 × 16R; Plus 34,400 / 32 ch / 2 × 16R; Premium 46,900 / 32 ch / 2 × 16R + lock. */
export const PK: Record<PkgKey, PkgFacts> = { Essential: facts('Essential'), Plus: facts('Plus'), Premium: facts('Premium') };
/** Upsell amounts derived from the prices (built-in: +9,000 to Plus, +12,500 to Premium) and the extra channels of Plus. */
export const UPSELL = {
  toPlus: PK.Plus.price - PK.Essential.price,
  toPlusChannels: PK.Plus.cap - PK.Essential.cap,
  toPremium: PK.Premium.price - PK.Plus.price,
};

// ---- Presets and routines (design data) ----------------------------------------------------------------------------
type PresetRow = readonly [RoomTypeKey, number, 0 | 1, Partial<Record<DevKey, number>>];
export const PRESETS: Record<HomeKey, readonly PresetRow[]> = {
  apt: [['reception', 3, 1, {}], ['bed', 2, 1, {}], ['bed', 2, 1, {}], ['kitchen', 2, 0, { fan: 1 }], ['bath', 1, 0, { heater: 1 }], ['corridor', 1, 0, {}]],
  duplex: [['reception', 4, 1, { curtain: 1 }], ['bed', 2, 1, {}], ['bed', 2, 1, {}], ['bed', 2, 1, {}], ['kitchen', 2, 0, { fan: 1 }], ['bath', 1, 0, { heater: 1 }], ['bath', 1, 0, {}], ['stairs', 2, 0, {}]],
  villa: [['reception', 5, 1, { curtain: 2 }], ['bed', 2, 1, {}], ['bed', 2, 1, {}], ['bed', 2, 1, {}], ['bed', 2, 1, {}], ['kitchen', 3, 0, { fan: 1 }], ['bath', 1, 0, { heater: 1 }], ['bath', 1, 0, { heater: 1 }], ['bath', 1, 0, {}], ['garden', 4, 0, { pump: 1 }], ['garage', 1, 0, { garage: 1 }]],
};

/** Rooms an operation targets: a room type, every room, `hall` (corridor or stairs) or one room by its id. */
export type OpRoom = RoomTypeKey | 'all' | 'hall' | number;
export type Op =
  | readonly ['all']
  | readonly ['night' | 'lock' | 'gas', 0 | 1]
  | readonly ['light' | 'ac', OpRoom, 0 | 1]
  | readonly ['dev', DevKey, 0 | 1]
  | readonly ['dev', DevKey, 0 | 1, OpRoom];
/** R8: a routine's steps live in steps.ts (built-in table, or the admin's steps); only its smart-lock rule is here. */
export type Routine = { lock?: 'all' | 'partial' };

export const RORDER = ['morning', 'leave', 'arrive', 'night', 'guests', 'suhoor', 'travel', 'pump', 'gas'] as const;
export type RoutineId = (typeof RORDER)[number];
/** leave and arrive need the smart lock for every step; night's lock step needs it (the line shows «في Premium»). */
const ROUT_LOCK: Partial<Record<RoutineId, 'all' | 'partial'>> = { leave: 'all', arrive: 'all', night: 'partial' };
export const MARKS: ReadonlyArray<{ t: number; r: RoutineId }> = [{ t: 7, r: 'morning' }, { t: 8.5, r: 'leave' }, { t: 18, r: 'arrive' }, { t: 21, r: 'guests' }, { t: 23.5, r: 'night' }];
export const routine = (id: RoutineId): Routine => ({ lock: ROUT_LOCK[id] });
/** A routine that needs the smart lock for every step (leave, arrive) cannot run without Premium. */
export const needsLockAll = (id: RoutineId) => routine(id).lock === 'all';

// ---- Pure functions (ported verbatim) ------------------------------------------------------------------------------
export const fmtN = (n: number) => n.toLocaleString('en-US');
export const simClk = (t: number) => Math.floor(t) + ':' + String(Math.round((t % 1) * 60)).padStart(2, '0');
/** Channels of one room: lighting lines plus one channel per device. AC adds nothing. */
export const simCh = (r: Pick<SimRoom, 'lines' | 'dev'> & { ac?: boolean }) => r.lines * SIM_FACTS.perLine + DEVK.reduce((a, k) => a + (r.dev[k] || 0) * SIM_FACTS.perDevice, 0) + (r.ac ? SIM_FACTS.ac : 0);

/** Rooms of a home preset; `nextId` numbers them (the design's `self._nid`), or every id is 0 without it. */
export function simMk(nextId: (() => number) | null, h: HomeKey): SimRoom[] {
  return PRESETS[h].map(([type, lines, ac, dev]) => ({ id: nextId ? nextId() : 0, type, lines, ac: !!ac, dev: { ...dev } }));
}
export const PRESET_META: Record<HomeKey, [number, number]> = Object.fromEntries(
  HOMES.map((h) => { const rs = simMk(null, h); return [h, [rs.length, rs.reduce((a, r) => a + simCh(r), 0)]]; }),
) as Record<HomeKey, [number, number]>;

/** Admin-managed inputs of the simulator (lib/site-content.ts); absent parts keep the built-in values. */
export type SimContentInput = {
  packages?: readonly SmartHomePackage[];
  simRules?: { acChannels: number; channelsPerDevice: number; engineerReviewAbove: number };
  controllers?: Partial<Record<'4r' | '6r' | '16r', { channels: number }>>;
};

/** Applies the admin-managed facts (idempotent; the same input gives the same state on the server and in the browser). */
export function applySimContent(input: SimContentInput = {}) {
  SIM_FACTS.perLine = CHANNELS_PER_LINE;
  SIM_FACTS.perDevice = input.simRules?.channelsPerDevice ?? CHANNELS_PER_DEVICE;
  SIM_FACTS.ac = input.simRules?.acChannels ?? AC_CHANNELS;
  SIM_FACTS.engineerAbove = input.simRules?.engineerReviewAbove ?? ENGINEER_REVIEW_ABOVE;
  SIM_FACTS.ctrl = {
    '16R': input.controllers?.['16r']?.channels ?? CONTROLLER_CHANNELS['16R'],
    '6R': input.controllers?.['6r']?.channels ?? CONTROLLER_CHANNELS['6R'],
    '4R': input.controllers?.['4r']?.channels ?? CONTROLLER_CHANNELS['4R'],
  };
  for (const key of PKG_KEYS) Object.assign(PK[key], facts(key, input.packages ?? SMART_HOME_PACKAGES));
  Object.assign(UPSELL, { toPlus: PK.Plus.price - PK.Essential.price, toPlusChannels: PK.Plus.cap - PK.Essential.cap, toPremium: PK.Premium.price - PK.Plus.price });
  for (const h of HOMES) { const rs = simMk(null, h); PRESET_META[h] = [rs.length, rs.reduce((a, r) => a + simCh(r), 0)]; }
}

/** Fewest extra controllers covering `left` channels, then the least waste, then the most 16R. */
export function simBest(left: number): ControllerModel[] {
  let best: { k: [number, number, number]; l: ControllerModel[] } | null = null;
  const s16 = SIM_FACTS.ctrl['16R'], s6 = SIM_FACTS.ctrl['6R'], s4 = SIM_FACTS.ctrl['4R'];
  const reach = (size: number, design: number) => Math.max(design, Math.ceil(SIM_FACTS.engineerAbove / size));
  for (let a = 0; a <= reach(s16, 4); a++) for (let b = 0; b <= reach(s6, 9); b++) for (let c = 0; c <= reach(s4, 13); c++) {
    const tot = s16 * a + s6 * b + s4 * c; if (tot < left) continue;
    const k: [number, number, number] = [a + b + c, tot - left, -a];
    if (!best || k[0] < best.k[0] || (k[0] === best.k[0] && (k[1] < best.k[1] || (k[1] === best.k[1] && k[2] < best.k[2])))) best = { k, l: [...Array<ControllerModel>(a).fill('16R'), ...Array<ControllerModel>(b).fill('6R'), ...Array<ControllerModel>(c).fill('4R')] };
  }
  return best ? best.l : [];
}

export type SimRecommendation = { ch: number; pkg: PkgKey; cap: number; extras: ControllerModel[]; extraCap: number; ctrlTxt: string; extrasTxt: string; over: boolean; eng: boolean };

/** Smallest package that covers the need (Essential, then Plus); the smart lock means Premium; extras beyond it. */
export function simRec(rooms: readonly Pick<SimRoom, 'lines' | 'dev'>[], lock: boolean): SimRecommendation {
  const ch = rooms.reduce((a, r) => a + simCh(r), 0);
  const pkg: PkgKey = lock ? 'Premium' : ch <= PK.Essential.cap ? 'Essential' : 'Plus';
  const cap = PK[pkg].cap, left = Math.max(0, ch - cap), eng = ch > SIM_FACTS.engineerAbove;
  const extras = left && !eng ? simBest(left) : [];
  const extraCap = extras.reduce((a, m) => a + SIM_FACTS.ctrl[m], 0);
  const cnt = (m: ControllerModel) => extras.filter((x) => x === m).length;
  const n16 = PK[pkg].n16 + cnt('16R');
  const ctrlTxt = [n16 + ' × 16R', ...(['6R', '4R'] as const).filter((m) => cnt(m)).map((m) => (cnt(m) > 1 ? cnt(m) + ' × ' + m : m))].join(' + ');
  const extrasTxt = (['16R', '6R', '4R'] as const).filter((m) => cnt(m)).map((m) => (cnt(m) > 1 ? cnt(m) + ' × ' + m : m)).join(' + ');
  return { ch, pkg, cap, extras, extraCap, ctrlTxt, extrasTxt, over: left > 0, eng };
}

/** Applies routine/command operations to the demo house (lights, AC, devices, door, night, gas). */
export function simApply(base: SimDeviceState, rooms: readonly SimRoom[], ops: ReadonlyArray<Op>): SimDeviceState {
  let on: OnMap = { ...base.on }, door = base.door, night = base.night, gas = base.gas;
  ops.forEach((op) => {
    const [name, a, b] = op as readonly [string, unknown?, unknown?];
    if (name === 'all') on = {};
    if (name === 'night') night = !!a;
    if (name === 'lock') door = !!a;
    if (name === 'gas') gas = !!a;
    if (name === 'light' || name === 'ac') rooms.forEach((r) => { if (inTarget(a as OpRoom, r) && (name === 'light' ? r.lines > 0 : r.ac)) on[r.id + (name === 'light' ? ':l' : ':a')] = !!b; });
    if (name === 'dev') rooms.forEach((r) => { if (!inTarget((op[3] ?? 'all') as OpRoom, r)) return; for (let i = 0; i < (r.dev[a as DevKey] || 0); i++) on[r.id + ':' + a + i] = !!b; });
  });
  return { on, door, night, gas };
}
const inTarget = (target: OpRoom, r: SimRoom) => target === 'all' || (typeof target === 'number' ? r.id === target : target === 'hall' ? r.type === 'corridor' || r.type === 'stairs' : r.type === target);

/**
 * Plays one routine on the house (R8): its start (night, all off, lock, gas alarm), then every step that shows in this
 * home; the smart-lock step only with Premium. `upTo` stops after that many shown steps (the routine demo).
 */
export function simRoutine(base: SimDeviceState, rooms: readonly SimRoom[], id: RoutineId, prem: boolean, input?: RoutineSteps, upTo = Infinity): SimDeviceState {
  let st = simApply(base, rooms, START_OPS[id] ?? []);
  shownSteps(id, rooms, input).forEach((step, k) => { if (k < upTo && !(step.lock && !prem)) st = simApply(st, rooms, step.ops); });
  return st;
}

/** House state at time `t` (0–24) of "A day in your home": every marker up to `t`; lock steps only with Premium. */
export function simAt(t: number, rooms: readonly SimRoom[], prem: boolean, steps?: StepsInput): SimDeviceState {
  let st: SimDeviceState = { on: {}, door: false, night: false, gas: false };
  MARKS.forEach((m) => {
    if (m.t > t || (needsLockAll(m.r) && !prem) || !routineShows(m.r, rooms, steps?.[m.r])) return;
    st = simRoutine(st, rooms, m.r, prem, steps?.[m.r]);
  });
  st.night = t < 6 || t >= 18.5;
  return st;
}

/** Display names: the type label, numbered when the same type occurs more than once ("Bedroom 1", "Bedroom 2"). */
export function simNames(rooms: readonly Pick<SimRoom, 'type'>[], labels: Record<RoomTypeKey, string>): string[] {
  const tot: Partial<Record<RoomTypeKey, number>> = {}, seen: Partial<Record<RoomTypeKey, number>> = {};
  rooms.forEach((r) => { tot[r.type] = (tot[r.type] || 0) + 1; });
  return rooms.map((r) => { seen[r.type] = (seen[r.type] || 0) + 1; return labels[r.type] + ((tot[r.type] || 0) > 1 ? ' ' + seen[r.type] : ''); });
}

// ---- Clamps used by the room cards (design limits) -----------------------------------------------------------------
export const clampLines = (n: number) => Math.max(0, Math.min(MAX_LINES, n));
export const clampDevice = (n: number) => Math.max(0, Math.min(MAX_PER_DEVICE, n));
export const canAddRoom = (rooms: readonly unknown[]) => rooms.length < MAX_ROOMS;

// ---- Demo presets (`simDemo`), allow-listed --------------------------------------------------------------------------
import { type SimDemo } from './demo.ts';
export { isSimDemo, SIM_DEMOS, type SimDemo } from './demo.ts';

export type SimCoreState = {
  home: HomeKey | null; rooms: SimRoom[]; on: OnMap; night: boolean; gas: boolean; door: boolean; lock: boolean;
  /** The Alexa command in the bubble (steps.ts `AlexaId`). */
  bubble: AlexaId | null; play: RoutineId | null; step: number; up: RoutineId | null; dayMode: boolean; liked: RoutineId[]; t: number;
};
export const FRESH_STATE: SimCoreState = { home: null, rooms: [], on: {}, night: false, gas: false, door: false, lock: false, bubble: null, play: null, step: 0, up: null, dayMode: false, liked: [], t: 7 };

/**
 * Port of the design's `simDemo`: the preset state for one allow-listed demo value, and the stage it scrolls to.
 * The Alexa bubble is kept as the command index (0–3) so the copy stays per locale.
 */
export function simDemoState(d: SimDemo, nextId: () => number): { state: SimCoreState; target: 's2' | 's3' | 's4' } | null {
  if (d === 'fresh') return null;
  const villa = d === 'day' || d === 'over';
  const rooms = simMk(nextId, villa ? 'villa' : 'apt');
  if (d === 'over') { rooms[0]!.lines = 8; rooms.push({ id: nextId(), type: 'office', lines: 3, ac: true, dev: {} }); }
  const x: SimCoreState = { ...FRESH_STATE, home: villa ? 'villa' : 'apt', rooms, on: {}, liked: [] };
  const ap = (ops: ReadonlyArray<Op>) => { const r = simApply({ on: x.on, door: x.door, night: x.night, gas: x.gas }, x.rooms, ops); Object.assign(x, r); };
  const play = (id: RoutineId, upTo = Infinity) => Object.assign(x, simRoutine({ on: x.on, door: x.door, night: x.night, gas: x.gas }, x.rooms, id, false, undefined, upTo));
  if (d === 'night') { ap([['night', 1], ['light', 'reception', 1], ['light', 'corridor', 1], ['ac', 'bed', 1]]); x.bubble = 'light'; }
  if (d === 'routine') { x.play = 'morning'; x.step = 1; play('morning', 2); }
  if (d === 'gas') { play('gas'); x.play = 'gas'; x.step = shownSteps('gas', x.rooms).length; }
  if (d === 'day') { const st = simAt(19, rooms, false); Object.assign(x, { t: 19, dayMode: true, on: st.on, door: st.door, night: st.night }); }
  if (d === 'plan') { x.liked = ['morning', 'gas']; }
  const target = ({ apartment: 's2', over: 's2', plan: 's4' } as const)[d as 'apartment' | 'over' | 'plan'] ?? 's3';
  return { state: x, target };
}
