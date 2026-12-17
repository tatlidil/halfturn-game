// What the player has done, and how they like the game set up.
// Everything stays on the device. Anything read back is checked before use,
// so a damaged or hand-edited store can never break the game.

import { BOOK_IDS, bookSize, type BookId } from '../core/catalog.ts';
import { Store } from '../services/storage.ts';

export type Theme = 'system' | 'light' | 'dark' | 'night';

export interface Settings {
  sound: boolean;
  haptics: boolean;
  timer: boolean;
  theme: Theme;
}

export interface SolveRecord {
  /** Best time in ms. */
  best: number;
  /** Fewest hints used in a solve. */
  hints: number;
  /** When it was first solved (ms since epoch). */
  at: number;
}

export interface Save {
  /** Owners, see packOwners. */
  o: string;
  /** Time spent so far, ms. */
  t: number;
  /** Hints used so far. */
  h: number;
  /** Last touched, for trimming old saves. */
  u: number;
}

const K_SETTINGS = 'ht.settings';
const K_RECORDS = 'ht.records';
const K_SAVES = 'ht.saves';
const K_FLAGS = 'ht.flags';
export const STORE_KEYS = [K_SETTINGS, K_RECORDS, K_SAVES, K_FLAGS];

const MAX_SAVES = 40;
// No leading zeros: one puzzle has exactly one id.
const DAILY_ID = /^d[1-9]\d{0,5}$/;
const BOOK_ID = /^([a-z]+)-([1-9]\d{0,3})$/;

/** Only ids of puzzles that exist, so a tampered store cannot push counts past a book's size. */
function knownId(id: string): boolean {
  if (DAILY_ID.test(id)) return true;
  const m = BOOK_ID.exec(id);
  if (!m || !(BOOK_IDS as readonly string[]).includes(m[1])) return false;
  const n = Number(m[2]);
  return n >= 1 && n <= bookSize(m[1] as BookId);
}

export const settings: Settings = { sound: true, haptics: true, timer: true, theme: 'system' };

let records: Map<string, SolveRecord> = new Map();
let saves: Map<string, Save> = new Map();
let flags: Set<string> = new Set();

const isObj = (v: unknown): v is { [k: string]: unknown } => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;

export function loadProfile() {
  const s = Store.get<unknown>(K_SETTINGS, {});
  if (isObj(s)) {
    if (typeof s.sound === 'boolean') settings.sound = s.sound;
    if (typeof s.haptics === 'boolean') settings.haptics = s.haptics;
    if (typeof s.timer === 'boolean') settings.timer = s.timer;
    if (s.theme === 'system' || s.theme === 'light' || s.theme === 'dark' || s.theme === 'night') settings.theme = s.theme;
  }

  records = new Map();
  const r = Store.get<unknown>(K_RECORDS, {});
  if (isObj(r)) {
    for (const [id, v] of Object.entries(r)) {
      if (knownId(id) && isObj(v) && num(v.best) && num(v.hints) && num(v.at)) {
        records.set(id, { best: v.best, hints: v.hints, at: v.at });
      }
    }
  }

  saves = new Map();
  const sv = Store.get<unknown>(K_SAVES, {});
  if (isObj(sv)) {
    for (const [id, v] of Object.entries(sv)) {
      if (knownId(id) && isObj(v) && typeof v.o === 'string' && v.o.length <= 256 && num(v.t) && num(v.h) && num(v.u)) {
        saves.set(id, { o: v.o, t: v.t, h: v.h, u: v.u });
      }
    }
  }

  const f = Store.get<unknown>(K_FLAGS, []);
  flags = new Set(Array.isArray(f) ? f.filter((x): x is string => typeof x === 'string' && x.length < 40) : []);
}

export function saveSettings() {
  Store.set(K_SETTINGS, settings);
}

export const record = (id: string): SolveRecord | undefined => records.get(id);
export const solved = (id: string): boolean => records.has(id);

/** Stores a solve. Returns true if it is a new best. */
export function addRecord(id: string, ms: number, hints: number, now = Date.now()): boolean {
  const old = records.get(id);
  const best = !old || ms < old.best;
  records.set(id, {
    best: old ? Math.min(old.best, ms) : ms,
    hints: old ? Math.min(old.hints, hints) : hints,
    at: old ? old.at : now,
  });
  Store.set(K_RECORDS, Object.fromEntries(records));
  return best;
}

export const save = (id: string): Save | undefined => saves.get(id);

export function putSave(id: string, s: Save) {
  saves.set(id, s);
  if (saves.size > MAX_SAVES) {
    // Never the one just put: a clock set back must not throw away the board in play.
    const oldest = [...saves.entries()].filter(([k]) => k !== id).sort((a, b) => a[1].u - b[1].u)[0][0];
    saves.delete(oldest);
  }
  Store.set(K_SAVES, Object.fromEntries(saves));
}

export function dropSave(id: string) {
  if (saves.delete(id)) Store.set(K_SAVES, Object.fromEntries(saves));
}

export const flag = (f: string): boolean => flags.has(f);

export function setFlag(f: string) {
  if (flags.has(f)) return;
  flags.add(f);
  Store.set(K_FLAGS, [...flags]);
}

export function resetProgress() {
  records = new Map();
  saves = new Map();
  Store.remove(K_RECORDS);
  Store.remove(K_SAVES);
}

/** Solved daily puzzles in a row up to `today` (today may still be open). */
export function dailyStreak(today: number): number {
  let d = solved(`d${today}`) ? today : today - 1;
  let n = 0;
  while (solved(`d${d}`)) {
    n++;
    d--;
  }
  return n;
}

export function countSolved(prefix: string): number {
  let n = 0;
  for (const id of records.keys()) if (id.startsWith(prefix)) n++;
  return n;
}

/** Solves finished without a single hint. */
export function countClean(): number {
  let n = 0;
  for (const r of records.values()) if (r.hints === 0) n++;
  return n;
}
