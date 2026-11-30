/**
 * R8 (owner 2026-11-30): «جرّب بيتك الذكي» follows the customer's home.
 *
 * - Each room type has its own devices (B1); lights stay in every room.
 * - A routine is a list of steps. Each step names the device and the room type it needs, and shows only if a room of
 *   that type has that device (B2). `{أوضة}` / `{room}` becomes the name of the first matching room.
 * - The Alexa commands are built from the home (B3).
 *
 * Pure data and functions; no device, network or storage. This module imports only types from rules.ts, so rules.ts can
 * import it without a cycle.
 */
import type { Locale } from '../i18n.ts';
import type { DevKey, Op, OpRoom, RoomTypeKey, RoutineId, SimRoom } from './rules.ts';

export const STEP_DEVICES = ['none', 'light', 'ac', 'curtain', 'heater', 'fan', 'pump', 'garage', 'lock'] as const;
export type StepDevice = (typeof STEP_DEVICES)[number];
export const STEP_ROOMS = ['any', 'reception', 'bedroom', 'kitchen', 'bathroom', 'hall', 'garden', 'garage'] as const;
export type StepRoom = (typeof STEP_ROOMS)[number];
/** A routine shows only if the home has this device (`none`: any home). */
export const REQUIRES = ['none', 'light', 'ac', 'curtain', 'heater', 'fan', 'pump', 'garage'] as const;
export type Requires = (typeof REQUIRES)[number];

export type RoutineStep = { ar: string; en: string; device: StepDevice; room: StepRoom };
/** Admin-managed steps and `requires` of one routine; an absent or empty list uses the built-in table. */
export type RoutineSteps = { steps?: readonly RoutineStep[] | null; requires?: Requires | null };
export type StepsInput = Partial<Record<RoutineId, RoutineSteps>>;

// ---- B1. Devices per room type -------------------------------------------------------------------------------------
type RoomKit = { ac: boolean; devs: readonly DevKey[]; gas: boolean };
const LIVING: RoomKit = { ac: true, devs: ['curtain', 'other'], gas: false };
const NONE: RoomKit = { ac: false, devs: [], gas: false };
/**
 * What a customer can add per room type (owner table, R8 B1). Kids' room, office and balcony are no longer offered by
 * «+ أوضة»; the first two follow the bedroom (the `over` demo adds an office with AC), the balcony has lights only.
 * Device order follows DEVK, so the buttons keep today's order.
 */
export const ROOM_KIT: Record<RoomTypeKey, RoomKit> = {
  reception: LIVING, bed: LIVING, kids: LIVING, office: LIVING,
  kitchen: { ac: false, devs: ['heater', 'fan'], gas: true },
  bath: { ac: false, devs: ['heater', 'fan'], gas: false },
  corridor: NONE, stairs: NONE, balcony: NONE,
  garden: { ac: false, devs: ['pump'], gas: false },
  garage: { ac: false, devs: ['garage'], gas: false },
};
/** The «+ أوضة» panel, in this order. */
export const ADD_ROOM_TYPES: readonly RoomTypeKey[] = ['reception', 'bed', 'kitchen', 'bath', 'corridor', 'stairs', 'garden', 'garage'];

// ---- Matching ----------------------------------------------------------------------------------------------------
const ROOM_OF: Record<Exclude<StepRoom, 'any'>, readonly RoomTypeKey[]> = {
  reception: ['reception'], bedroom: ['bed'], kitchen: ['kitchen'], bathroom: ['bath'], hall: ['corridor', 'stairs'], garden: ['garden'], garage: ['garage'],
};
/** The room filter of a step: `any` matches every room, `hall` a corridor or stairs. */
export const inRoom = (room: StepRoom, r: Pick<SimRoom, 'type'>) => room === 'any' || ROOM_OF[room].includes(r.type);
/** A light needs at least one lighting line; AC the AC switch; other devices at least one of them. */
export function hasDevice(r: Pick<SimRoom, 'lines' | 'ac' | 'dev'>, d: StepDevice): boolean {
  if (d === 'none' || d === 'lock') return true;
  if (d === 'light') return r.lines > 0;
  if (d === 'ac') return r.ac;
  return (r.dev[d] || 0) > 0;
}
export const homeHas = (rooms: readonly Pick<SimRoom, 'lines' | 'ac' | 'dev'>[], d: Requires) => d === 'none' || rooms.some((r) => hasDevice(r, d));
/** Op target of a room filter (rules.ts `simApply`). */
export const opRoom = (room: StepRoom): OpRoom => (room === 'any' ? 'all' : room === 'bedroom' ? 'bed' : room === 'bathroom' ? 'bath' : room);

// ---- B2. The built-in routine table (owner seed, R8) ----------------------------------------------------------------
type SeedStep = RoutineStep & { ops: readonly Op[] };
const s = (ar: string, en: string, device: StepDevice, room: StepRoom, ops: readonly Op[]): SeedStep => ({ ar, en, device, room, ops });

/**
 * The owner's seed table. `ops` is what each step does in the demo house; they are today's routine operations split per
 * line, so the apartment and the villa play exactly as before (test/r8-simulator.test.ts compares them with R7).
 */
export const SEED_STEPS: Record<RoutineId, readonly SeedStep[]> = {
  morning: [
    s('نور {أوضة} يولّع', '{room} light turns on', 'light', 'bedroom', [['light', 'bed', 1]]),
    s('ستارة {أوضة} تتفتح', '{room} curtain opens', 'curtain', 'any', [['dev', 'curtain', 1]]),
    s('السخان يشتغل', 'Heater turns on', 'heater', 'any', [['dev', 'heater', 1]]),
  ],
  leave: [
    s('كل الأنوار تطفي', 'All lights turn off', 'none', 'any', [['light', 'all', 0]]),
    s('كل التكييفات تطفي', 'All ACs turn off', 'ac', 'any', [['ac', 'all', 0]]),
    s('السخان يطفي', 'Heater turns off', 'heater', 'any', [['dev', 'heater', 0]]),
    s('باب الجراج يتقفل', 'Garage door closes', 'garage', 'any', [['dev', 'garage', 0]]),
  ],
  arrive: [
    s('نور {أوضة} يولّع', '{room} light turns on', 'light', 'hall', [['light', 'hall', 1]]),
    s('نور {أوضة} يولّع', '{room} light turns on', 'light', 'reception', [['light', 'reception', 1]]),
    s('تكييف {أوضة} يشتغل', '{room} AC turns on', 'ac', 'reception', [['ac', 'reception', 1]]),
  ],
  night: [
    s('كل الأنوار تطفي', 'All lights turn off', 'none', 'any', [['light', 'all', 0]]),
    s('نور {أوضة} يفضل والع', '{room} light stays on', 'light', 'hall', [['light', 'hall', 1]]),
    s('تكييف {أوضة} يفضل شغال', '{room} AC stays on', 'ac', 'bedroom', [['ac', 'all', 0], ['ac', 'bed', 1]]),
    s('الباب يتقفل', 'The door locks', 'lock', 'any', [['lock', 1]]),
  ],
  guests: [
    s('كل أنوار {أوضة} تولّع', 'All {room} lights turn on', 'light', 'reception', [['light', 'reception', 1]]),
    s('ستارة {أوضة} تتقفل', '{room} curtain closes', 'curtain', 'reception', [['dev', 'curtain', 0, 'reception']]),
    s('تكييف {أوضة} يشتغل', '{room} AC turns on', 'ac', 'reception', [['ac', 'reception', 1]]),
  ],
  suhoor: [
    s('نور {أوضة} يولّع', '{room} light turns on', 'light', 'kitchen', [['light', 'kitchen', 1]]),
    s('نور {أوضة} يولّع', '{room} light turns on', 'light', 'hall', [['light', 'hall', 1]]),
    s('باقي الأنوار تفضل مطفية', 'All other lights stay off', 'none', 'any', []),
  ],
  travel: [
    s('نور {أوضة} يولّع', '{room} light turns on', 'light', 'reception', [['light', 'reception', 1]]),
    s('بعدها نور {أوضة}', 'Then the {room} light', 'light', 'bedroom', [['light', 'reception', 0], ['light', 'bed', 1]]),
    s('وبعدها نور {أوضة}', 'And then the {room} light', 'light', 'kitchen', [['light', 'bed', 0], ['light', 'kitchen', 1]]),
  ],
  pump: [
    s('الموتور يشتغل', 'Pump turns on', 'none', 'any', [['dev', 'pump', 1]]),
    s('الموتور يطفي', 'Pump turns off', 'none', 'any', [['dev', 'pump', 0]]),
  ],
  gas: [
    s('إنذار عالي', 'Loud alarm', 'none', 'any', []),
    s('إشعار على الموبايل', 'Phone notification', 'none', 'any', []),
    s('الشفاط يشتغل', 'Extractor fan turns on', 'fan', 'any', [['dev', 'fan', 1]]),
    s('نور {أوضة} يولّع', '{room} light turns on', 'light', 'kitchen', [['light', 'kitchen', 1]]),
  ],
};
export const SEED_REQUIRES: Record<RoutineId, Requires> = { morning: 'none', leave: 'none', arrive: 'none', night: 'none', guests: 'none', suhoor: 'none', travel: 'none', pump: 'pump', gas: 'none' };
/** Scene changes a routine makes when it starts (night or day, all off, lock, gas alarm); not tied to a line. */
export const START_OPS: Partial<Record<RoutineId, readonly Op[]>> = {
  morning: [['night', 0]], leave: [['lock', 1]], arrive: [['lock', 0]], night: [['night', 1]], suhoor: [['night', 1], ['all']], travel: [['night', 1], ['all']], gas: [['gas', 1]],
};

/** What a step does: the built-in step of the same routine with the same device and room (in order), else the device turning on. */
function opsOf(id: RoutineId, steps: readonly RoutineStep[]): Array<readonly Op[]> {
  const seed = SEED_STEPS[id], used = new Set<number>();
  return steps.map((st) => {
    const i = seed.findIndex((x, j) => !used.has(j) && x.device === st.device && x.room === st.room);
    if (i >= 0) { used.add(i); return seed[i]!.ops; }
    const target = opRoom(st.room);
    if (st.device === 'none') return [];
    if (st.device === 'lock') return [['lock', 1]];
    if (st.device === 'light' || st.device === 'ac') return [[st.device, target, 1]];
    return [['dev', st.device, 1, target]];
  });
}

const AR_TOKEN = /\{أوضة\}/g;
const EN_TOKEN = /\{room\}/gi;
const hasToken = (st: Pick<RoutineStep, 'ar' | 'en'>) => /\{أوضة\}/.test(st.ar) || /\{room\}/i.test(st.en);

export type ShownStep = { step: RoutineStep; room: number; lock: boolean; ops: readonly Op[] };

/** The steps of one routine for this home, in order: hidden steps are left out. `room` is the index of the named room or -1. */
export function shownSteps(id: RoutineId, rooms: readonly SimRoom[], input?: RoutineSteps): ShownStep[] {
  const list: readonly RoutineStep[] = input?.steps?.length ? input.steps : SEED_STEPS[id];
  const ops = opsOf(id, list);
  const out: ShownStep[] = [];
  list.forEach((step, i) => {
    const free = step.device === 'none' || step.device === 'lock';
    const room = rooms.findIndex((r) => inRoom(step.room, r) && hasDevice(r, step.device));
    // `none` and `lock` always show, unless the sentence names a room the home does not have
    if (free ? hasToken(step) && room < 0 : room < 0) return;
    out.push({ step, room, lock: step.device === 'lock', ops: ops[i] ?? [] });
  });
  return out;
}

/** A routine shows when the home has its `requires` device and at least one of its steps shows. */
export function routineShows(id: RoutineId, rooms: readonly SimRoom[], input?: RoutineSteps): boolean {
  return homeHas(rooms, input?.requires ?? SEED_REQUIRES[id]) && shownSteps(id, rooms, input).length > 0;
}

// ---- Room names in sentences ---------------------------------------------------------------------------------------
/** «ريسبشن» → «الريسبشن», «أوضة نوم» → «أوضة النوم»; numbered names («أوضة نوم 1», «حمام 2») stay as they are. */
export function arDefinite(name: string): string {
  if (/\d$/.test(name)) return name;
  if (name.startsWith('أوضة ')) return 'أوضة ال' + name.slice('أوضة '.length);
  return 'ال' + name;
}
const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
/** Puts the room name into a sentence: Arabic with the article rule, English lowercased unless it starts the sentence. */
export function placeRoom(text: string, locale: Locale, name: string): string {
  if (locale === 'ar') return text.replace(AR_TOKEN, arDefinite(name));
  return text.replace(EN_TOKEN, (_m: string, offset: number) => (text.slice(0, offset).trim() === '' ? name : lowerFirst(name)));
}
/** The text of a shown step in the page language. */
export const stepText = (st: ShownStep, locale: Locale, names: readonly string[]) => {
  const text = locale === 'ar' ? st.step.ar : st.step.en;
  return st.room >= 0 ? placeRoom(text, locale, names[st.room] ?? '') : text;
};

// ---- B3. Alexa commands --------------------------------------------------------------------------------------------
export type AlexaId = 'light' | 'ac' | 'garage' | 'curtain' | 'off' | 'night';
const ALEXA: ReadonlyArray<{ id: AlexaId; ar: string; en: string; device: StepDevice; room: StepRoom }> = [
  { id: 'light', ar: 'ولّع نور {أوضة}', en: 'turn on the {room} light', device: 'light', room: 'reception' },
  { id: 'ac', ar: 'شغّل تكييف {أوضة}', en: 'turn on the {room} AC', device: 'ac', room: 'bedroom' },
  { id: 'garage', ar: 'اقفل باب الجراج', en: 'close the garage door', device: 'garage', room: 'any' },
  { id: 'curtain', ar: 'افتح ستارة {أوضة}', en: 'open the {room} curtain', device: 'curtain', room: 'any' },
  { id: 'off', ar: 'اطفي كل الأنوار', en: 'turn off all the lights', device: 'none', room: 'any' },
  { id: 'night', ar: 'تصبح على خير', en: 'good night', device: 'none', room: 'any' },
];
export const ALEXA_MAX = 5;
export type AlexaCmd = { id: AlexaId; text: string; ops: readonly Op[] };

/** The first five commands that apply to this home, in the owner's order; `night` plays the good-night routine. */
export function alexaCommands(rooms: readonly SimRoom[], names: readonly string[], locale: Locale): AlexaCmd[] {
  const out: AlexaCmd[] = [];
  for (const c of ALEXA) {
    const i = rooms.findIndex((r) => inRoom(c.room, r) && hasDevice(r, c.device));
    if (i < 0) continue;
    const r = rooms[i]!;
    const ops: readonly Op[] = c.id === 'light' ? [['light', r.id, 1]] : c.id === 'ac' ? [['ac', r.id, 1]] : c.id === 'garage' ? [['dev', 'garage', 0]]
      : c.id === 'curtain' ? [['dev', 'curtain', 1, r.id]] : c.id === 'off' ? [['light', 'all', 0]] : [];
    const body = placeRoom(locale === 'ar' ? c.ar : c.en, locale, names[i] ?? '');
    out.push({ id: c.id, text: (locale === 'ar' ? 'Alexa، ' : 'Alexa, ') + body, ops });
    if (out.length === ALEXA_MAX) break;
  }
  return out;
}
