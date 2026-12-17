import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOKS, DAILY } from '../src/data/puzzles.ts';
import {
  BOOK_IDS,
  EPOCH,
  bookPuzzle,
  bookSize,
  dailyNumber,
  dailyPuzzle,
  dateOf,
  dayNumber,
  puzzleById,
  weekday,
} from '../src/core/catalog.ts';
import { decode } from '../src/core/codec.ts';
import { solve } from '../src/core/solver.ts';
import { inkIndex } from '../src/core/color.ts';

const all: [string, string][] = [
  ...Object.entries(BOOKS).flatMap(([b, list]) => list.map((c, i) => [`${b}-${i + 1}`, c] as [string, string])),
  ...DAILY.flatMap((list, d) => list.map((c, i) => [`daily${d}-${i}`, c] as [string, string])),
];

test('every shipped puzzle has exactly one answer, reachable by logic alone', () => {
  for (const [id, code] of all) {
    const p = decode(id, code);
    const res = solve(p, 3);
    assert.equal(res.status, 'solved', id);
    assert.deepEqual([...res.owner], [...p.solution], id);
  }
});

test('no puzzle ships twice', () => {
  const codes = all.map(([, c]) => c);
  assert.equal(new Set(codes).size, codes.length);
});

test('books are full and fit a phone', () => {
  for (const b of BOOK_IDS) {
    assert.equal(bookSize(b), 150);
    for (let i = 0; i < bookSize(b); i++) {
      const p = bookPuzzle(b, i);
      assert.ok(p.w <= 10 && p.h <= 12);
      assert.ok(Math.max(...inkIndex(p, 7)) < 7);
    }
  }
  assert.equal(DAILY.length, 7);
  for (const pool of DAILY) assert.ok(pool.length >= 200);
});

test('daily #1 is 9 November 2026 and the calendar maths holds', () => {
  assert.equal(dayNumber(new Date(2026, 10, 9)), EPOCH);
  assert.equal(dailyNumber(EPOCH), 1);
  assert.equal(weekday(EPOCH), 1, '9 Nov 2026 is a Monday');
  assert.equal(dayNumber(dateOf(EPOCH + 400)), EPOCH + 400);
  // Late at night and early in the morning are the same day.
  assert.equal(dayNumber(new Date(2026, 10, 9, 0, 0, 1)), dayNumber(new Date(2026, 10, 9, 23, 59, 59)));
  // Across a DST change (US: 1 Nov 2026) every day still moves by one.
  for (let d = 0; d < 400; d++) {
    const day = dayNumber(new Date(2026, 9, 1 + d, 12));
    assert.equal(day, dayNumber(new Date(2026, 9, 1, 12)) + d);
  }
});

test('daily puzzles: same date same puzzle, no repeats for years', () => {
  assert.equal(dailyPuzzle(EPOCH + 3).id, puzzleById(`d${EPOCH + 3}`)!.id);
  const seen = new Set<string>();
  const days = 7 * Math.min(...DAILY.map((p) => p.length));
  for (let d = EPOCH; d < EPOCH + days; d++) {
    const p = dailyPuzzle(d);
    const key = JSON.stringify(p.stars) + p.w + 'x' + p.h;
    assert.ok(!seen.has(key), `repeat on day ${d}`);
    seen.add(key);
  }
  assert.ok(days > 365 * 4);
  // Days before launch still resolve (clock set wrong), they just wrap.
  assert.ok(dailyPuzzle(EPOCH - 10));
});

test('ids from the outside are checked', () => {
  assert.equal(puzzleById('gentle-1')!.id, 'gentle-1');
  assert.equal(puzzleById('fiendish-150')!.id, 'fiendish-150');
  for (const bad of ['gentle-0', 'gentle-151', 'nope-1', '__proto__-1', 'd', 'd1234567', 'd-5', 'gentle-1x', '', 'constructor-1']) {
    assert.equal(puzzleById(bad), null, bad);
  }
});

test('tutorial boards are proper puzzles', async () => {
  const { TUTORIAL } = await import('../src/core/tutorial.ts');
  assert.equal(TUTORIAL.length, 3);
  for (const p of TUTORIAL) assert.equal(solve(p, 1).status, 'solved', p.id);
});
