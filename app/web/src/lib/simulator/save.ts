/**
 * R9 G3: the visitor's simulator design, kept in this browser only (`localStorage`, key `otonom-sim-v1`), so a reload
 * offers «كمّل تصميمك». Only what rebuilds the design is kept: the home type, the rooms (type, lines, AC, devices), the
 * smart-lock choice and the routines added to the plan. No personal data, nothing is sent anywhere.
 *
 * Every storage access is wrapped in try/catch (blocked storage, private mode, quota): the simulator works without it.
 * Anything that does not match this exact shape is ignored.
 */
import { DEVK, HOMES, MAX_LINES, MAX_PER_DEVICE, MAX_ROOMS, RORDER, RTYPES, type DevKey, type HomeKey, type RoutineId, type SimRoom } from './rules.ts';

export const SIM_SAVE_KEY = 'otonom-sim-v1';
export const SIM_SAVE_VERSION = 1;
/** A design is a few hundred bytes; anything far larger is not ours. */
const MAX_RAW = 20_000;

export type SavedRoom = Omit<SimRoom, 'id'>;
export type SimSaved = { v: typeof SIM_SAVE_VERSION; home: HomeKey; rooms: SavedRoom[]; lock: boolean; liked: RoutineId[] };
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const isInt = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= max;
const has = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

function room(x: unknown): SavedRoom | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  if (!has(RTYPES, r.type) || !isInt(r.lines, MAX_LINES) || typeof r.ac !== 'boolean' || !r.dev || typeof r.dev !== 'object' || Array.isArray(r.dev)) return null;
  const dev: Partial<Record<DevKey, number>> = {};
  for (const [k, n] of Object.entries(r.dev as Record<string, unknown>)) {
    if (!has(DEVK, k) || !isInt(n, MAX_PER_DEVICE)) return null;
    if (n > 0) dev[k] = n;
  }
  return { type: r.type, lines: r.lines, ac: r.ac, dev };
}

/** The design from its stored text, or null when it is missing, of another version or malformed in any way. */
export function parseDesign(raw: string | null | undefined): SimSaved | null {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_RAW) return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  if (d.v !== SIM_SAVE_VERSION || !has(HOMES, d.home) || typeof d.lock !== 'boolean') return null;
  if (!Array.isArray(d.rooms) || d.rooms.length > MAX_ROOMS || !Array.isArray(d.liked) || d.liked.length > RORDER.length) return null;
  const rooms = d.rooms.map(room);
  if (rooms.some((r) => !r)) return null;
  if (!d.liked.every((id) => has(RORDER, id))) return null;
  return { v: SIM_SAVE_VERSION, home: d.home, rooms: rooms as SavedRoom[], lock: d.lock, liked: [...new Set(d.liked as RoutineId[])] };
}

/** The stored text of a design (room ids are dropped; they are given again on restore). */
export function serializeDesign(d: { home: HomeKey; rooms: readonly SimRoom[]; lock: boolean; liked: readonly RoutineId[] }): string {
  const saved: SimSaved = {
    v: SIM_SAVE_VERSION, home: d.home, lock: d.lock, liked: [...d.liked],
    rooms: d.rooms.map((r) => ({ type: r.type, lines: r.lines, ac: r.ac, dev: Object.fromEntries(DEVK.filter((k) => (r.dev[k] || 0) > 0).map((k) => [k, r.dev[k]])) })),
  };
  return JSON.stringify(saved);
}

/** Rooms of a stored design with fresh ids. */
export const restoreRooms = (saved: SimSaved, nextId: () => number): SimRoom[] => saved.rooms.map((r) => ({ id: nextId(), type: r.type, lines: r.lines, ac: r.ac, dev: { ...r.dev } }));

function store(): StorageLike | null {
  try { return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null; } catch { return null; }
}

export function loadDesign(s: StorageLike | null = store()): SimSaved | null {
  try { return s ? parseDesign(s.getItem(SIM_SAVE_KEY)) : null; } catch { return null; }
}
export function saveDesign(d: Parameters<typeof serializeDesign>[0], s: StorageLike | null = store()): boolean {
  try { if (!s) return false; s.setItem(SIM_SAVE_KEY, serializeDesign(d)); return true; } catch { return false; }
}
export function clearDesign(s: StorageLike | null = store()): void {
  try { s?.removeItem(SIM_SAVE_KEY); } catch { /* storage blocked: nothing to clear */ }
}
