// Where puzzles come from: four books that get harder as they go, and one
// daily puzzle that is the same for everyone on the same calendar date.

import { BOOKS, DAILY } from '../data/puzzles.ts';
import { decode, type Puzzle } from './codec.ts';

export const BOOK_IDS = ['gentle', 'steady', 'tricky', 'fiendish'] as const;
export type BookId = (typeof BOOK_IDS)[number];

/** Day number (days since 1970-01-01) of Daily #1: 9 November 2026, the night Halfturn was made. */
export const EPOCH = 20766;

const cache = new Map<string, Puzzle>();

function load(id: string, code: string): Puzzle {
  let p = cache.get(id);
  if (!p) {
    p = decode(id, code);
    cache.set(id, p);
  }
  return p;
}

export function bookSize(book: BookId): number {
  return BOOKS[book].length;
}

/** `i` counts from 0. */
export function bookPuzzle(book: BookId, i: number): Puzzle {
  return load(`${book}-${i + 1}`, BOOKS[book][i]);
}

/** The local calendar date as a day number. */
export function dayNumber(d: Date): number {
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}

export function dateOf(day: number): Date {
  const u = new Date(day * 864e5);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
}

/** 0 = Sunday. */
export function weekday(day: number): number {
  return (((day + 4) % 7) + 7) % 7;
}

export function dailyNumber(day: number): number {
  return day - EPOCH + 1;
}

export function dailyPuzzle(day: number): Puzzle {
  const pool = DAILY[weekday(day)];
  const week = Math.floor((day - EPOCH) / 7);
  const i = ((week % pool.length) + pool.length) % pool.length;
  return load(`d${day}`, pool[i]);
}

/** Parses an id made by the functions above. Null if it is not one of ours. */
export function puzzleById(id: string): Puzzle | null {
  const d = /^d([1-9]\d{0,5})$/.exec(id);
  if (d) return dailyPuzzle(Number(d[1]));
  const b = /^([a-z]+)-([1-9]\d{0,3})$/.exec(id);
  if (b && (BOOK_IDS as readonly string[]).includes(b[1])) {
    const i = Number(b[2]) - 1;
    if (i >= 0 && i < bookSize(b[1] as BookId)) return bookPuzzle(b[1] as BookId, i);
  }
  return null;
}
