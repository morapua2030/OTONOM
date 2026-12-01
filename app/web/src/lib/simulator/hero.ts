/**
 * R7 (owner 2026-11-29): the home hero's compact «جرّب بيتك الذكي» demo (desktop). Everything comes from the /try
 * simulator: the apartment preset and its starting state (`simDemoState('night')`, the `?demo=night` preset), the day
 * scenes (`MARKS` + `simAt`), the room, device and control names (`SIMD`) and the routine titles and Premium flags
 * (the admin-managed routines, read the same way as /try). It is computed on the server; the client component only
 * flips keys and swaps in the precomputed scene states, so no simulator data is copied into a second place.
 * A demonstration only: no device, no network, no storage.
 */
import type { Locale } from '../i18n.ts';
import { rooms as roomCount } from '../count.ts';
import { SIMD } from './copy.ts';
import { DEVK, MARKS, routine, simAt, simClk, simDemoState, simNames, type DevKey, type OnMap, type RoutineId } from './rules.ts';
import type { Requires, RoutineStep, StepsInput } from './steps.ts';

export type HeroControl = { key: string; kind: 'light' | 'ac' | DevKey; label: string };
export type HeroRoom = { id: number; name: string; lines: string; layout: 'wide' | 'full' | 'one'; controls: HeroControl[] };
export type HeroScene = { id: RoutineId; time: string; title: string; premium: string | null; on: OnMap; night: boolean };
export type HeroDemoData = {
  kicker: string;
  /** Status line by the number of lit rooms (index 0 = every light off). */
  status: string[];
  rooms: HeroRoom[];
  scenes: HeroScene[];
  start: { on: OnMap; night: boolean };
  copy: { day: string; night: string; dayNight: string; play: string; scenes: string; plan: string };
};
/**
 * The admin-managed routines (lib/site-content.ts): the title, the Premium flag and (R8) the steps, which decide what
 * each day scene turns on with the same rules as /try. The apartment preset already matches them, so the demo looks
 * the same as in R7.
 */
export type HeroRoutines = ReadonlyArray<{ id: RoutineId; title: { ar: string; en: string }; premium: boolean; steps?: readonly RoutineStep[]; requires?: Requires }>;

const HERO_COPY: Record<Locale, { demo: string; play: string; allOff: string; lit: (n: number) => string; plan: string }> = {
  ar: { demo: 'عرض توضيحي', play: 'شغّل يوم في بيتك', allOff: 'كل الأنوار مطفية', lit: (n) => (n === 1 ? 'أوضة واحدة منوّرة' : `${roomCount(n, 'ar')} ${n > 10 ? 'منوّرة' : 'منوّرين'}`), plan: 'رسمة الشقة' },
  en: { demo: 'Demo', play: 'Play a day in your home', allOff: 'All the lights are off', lit: (n) => (n === 1 ? '1 room lit' : `${n} rooms lit`), plan: 'Apartment plan' },
};
/** Hint under the hero buttons (desktop). */
export const HERO_HINT: Record<Locale, string> = {
  ar: 'دوس على أي أوضة في الرسمة، أو شغّل يوم كامل في بيتك.',
  en: 'Tap any room in the plan, or play a full day in your home.',
};
/**
 * Mobile sticky bar (below 1024 px). The optional header pill was not added: at 360 px the header row overflowed with
 * it (Arabic +6 px, English +51 px), so the menu button left the screen.
 */
export const HERO_BAR: Record<Locale, { title: string; line: string }> = {
  ar: { title: SIMD.ar.nav, line: 'صمّم بيتك ولعّب في النور والتكييف' },
  en: { title: SIMD.en.nav, line: 'Design your home and play with the lights and AC' },
};

export function heroDemo(locale: Locale, routines?: HeroRoutines): HeroDemoData {
  const S = SIMD[locale], H = HERO_COPY[locale];
  let n = 0;
  const preset = simDemoState('night', () => ++n);
  if (!preset) throw new Error('simulator night preset missing');
  const rooms = preset.state.rooms;
  const names = simNames(rooms, S.rooms);
  const admin = (id: RoutineId) => routines?.find((r) => r.id === id);
  // As on /try: the admin flag decides the «في Premium» label; the apartment has no smart lock, so it is not Premium.
  const premiumOnly = (id: RoutineId) => admin(id)?.premium ?? routine(id).lock === 'all';
  const steps: StepsInput = Object.fromEntries((routines ?? []).map((r) => [r.id, { steps: r.steps, requires: r.requires }]));
  return {
    kicker: `${H.demo} · ${S.homes.apt} · ${rooms.length} ${S.roomsW(rooms.length)}`,
    status: [H.allOff, ...rooms.map((_, i) => H.lit(i + 1))],
    rooms: rooms.map((r, i) => {
      const nm = names[i] ?? '';
      const controls: HeroControl[] = [];
      if (r.lines > 0) controls.push({ key: `${r.id}:l`, kind: 'light', label: S.tLight(nm) });
      if (r.ac) controls.push({ key: `${r.id}:a`, kind: 'ac', label: S.tAc(nm) });
      for (const k of DEVK) for (let j = 0; j < (r.dev[k] || 0); j++) controls.push({ key: `${r.id}:${k}${j}`, kind: k, label: S.tDev(S.devs[k], nm) });
      return { id: r.id, name: nm, lines: S.lines(r.lines), layout: r.type === 'reception' ? 'wide' : r.type === 'corridor' ? 'full' : 'one', controls };
    }),
    scenes: MARKS.map((m) => {
      const st = simAt(m.t, rooms, false, steps);
      return { id: m.r, time: simClk(m.t), title: admin(m.r)?.title[locale] ?? S.routines[m.r].t, premium: premiumOnly(m.r) ? S.inPremium : null, on: st.on, night: st.night };
    }),
    start: { on: preset.state.on, night: preset.state.night },
    copy: { day: S.ui.day, night: S.ui.night, dayNight: S.ui.dayNight, play: H.play, scenes: S.ui.dayInHome, plan: H.plan },
  };
}
