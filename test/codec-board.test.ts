import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connected, coveredCells, isValidSolution, neighbours } from '../src/core/grid.ts';
import { decode, encode, packOwners, unpackOwners } from '../src/core/codec.ts';
import { Board } from '../src/core/board.ts';
import { bookPuzzle, BOOK_IDS, dailyPuzzle, EPOCH } from '../src/core/catalog.ts';
import { BOOKS } from '../src/data/puzzles.ts';
import { rng } from '../src/core/rng.ts';

const B62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

// Hand-made boards: one corner star on 2×2, two corner stars on 4×2.
const TINY = '2222.0000';
const PAIR = '422262.00110011';
// 3×3: centre star A owns the corners 0 and 8 but not the edge tiles between, so A is symmetric but split.
const SPLIT = '333331355214.013403420';

test('hand-made codes decode, and decode keeps what it was given', () => {
  const p = decode('tiny', TINY);
  assert.equal(p.id, 'tiny');
  assert.deepEqual([p.w, p.h, p.stars], [2, 2, [{ x: 2, y: 2 }]]);
  assert.deepEqual([...p.solution], [0, 0, 0, 0]);
  const q = decode('pair', PAIR);
  assert.deepEqual([...q.solution], [0, 0, 1, 1, 0, 0, 1, 1]);
  assert.equal(encode(q, q.solution), PAIR);
});

test('decode refuses malformed codes', () => {
  const bad = [
    // Shape of the string.
    '22', '2222', '22.0000', '2222.', '22222.0000', '.2222.0000', ' 2222.0000', '2222.0000 ', '2222..0000',
    // Lengths of the answer.
    '2222.000', '2222.00000', '2222.' + '0'.repeat(1000),
    // Sizes: too small, too big, not base 36.
    '0022.0000', '1222.00', '2122.00', 'hh22.' + '0'.repeat(289), 'zz11.0', 'A222.0000', '2-22.0000',
    // Stars off the board, on its edge line, or not base 36.
    '2200.0000', '2220.0000', '2242.0000', '2224.0000', '22z2.0000', '22A2.0000', '22-2.0000', '22\u00002.0000',
    // Two stars on the same tile.
    '222211.0000', '222212.0000', '42226262.00110011',
    // Answer chars that are not owners, or point past the last star.
    '2222.000-', '2222.000.', '2222.000?', '2222.0001', '2222.000Z', '2222.000é', '2222.000\ud83d',
    // Lopsided and split answers.
    '422262.00110001', '422262.01010101', '422262.11111111', SPLIT,
  ];
  for (const b of bad) assert.throws(() => decode('bad', b), Error, JSON.stringify(b));
});

test('the split board is refused for the right reason', () => {
  // Every shape is symmetric; only shape 0 does not hold together.
  const shape = { w: 3, h: 3, stars: [{ x: 3, y: 3 }, { x: 3, y: 1 }, { x: 3, y: 5 }, { x: 5, y: 2 }, { x: 1, y: 4 }] };
  const owner = [0, 1, 3, 4, 0, 3, 4, 2, 0];
  assert.ok(!connected(owner, 0, coveredCells(3, 3, shape.stars[0]), neighbours(3, 3)));
  for (let k = 1; k < 5; k++) assert.ok(connected(owner, k, coveredCells(3, 3, shape.stars[k]), neighbours(3, 3)));
  assert.ok(!isValidSolution(shape, owner));
});

test('decode refuses more stars than owners can name', () => {
  const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  let head = 'gg';
  for (let i = 0; i < 63; i++) head += B36[2 * (i % 16) + 1] + B36[2 * Math.floor(i / 16) + 1];
  assert.throws(() => decode('many', head + '.' + '0'.repeat(256)));
});

test('every one-character change to a shipped code is refused or still a valid puzzle', () => {
  const alphabet = B62 + '.-_ ';
  for (const code of [BOOKS.gentle[0], BOOKS.fiendish[149]]) {
    let refused = 0;
    for (let i = 0; i < code.length; i++) {
      const edits = [code.slice(0, i) + code.slice(i + 1)];
      for (const ch of alphabet) {
        if (ch !== code[i]) edits.push(code.slice(0, i) + ch + code.slice(i + 1));
        edits.push(code.slice(0, i) + ch + code.slice(i));
      }
      for (const e of edits) {
        let p;
        try {
          p = decode('edit', e);
        } catch {
          refused++;
          continue;
        }
        assert.ok(isValidSolution(p, p.solution), e);
        assert.equal(encode(p, p.solution), e, 'a code that decodes must re-encode to itself');
      }
    }
    assert.ok(refused > code.length * alphabet.length, 'almost every edit must be refused');
  }
});

test('unpackOwners refuses truncated and garbage saves', () => {
  const p = bookPuzzle('steady', 0);
  const b = new Board(p);
  const n = b.n;
  const k = p.stars.length;
  const packed = packOwners(b.owner);
  assert.deepEqual([...unpackOwners(packed, n, k)!], [...b.owner]);
  for (let len = 0; len < n; len++) assert.equal(unpackOwners(packed.slice(0, len), n, k), null, `cut at ${len}`);
  assert.equal(unpackOwners(packed + '-', n, k), null);
  for (const junk of [null, undefined, 0, n, true, [], [...packed], { length: n }, new String(packed), Symbol('x')]) {
    assert.equal(unpackOwners(junk, n, k), null, String(typeof junk));
  }
  for (const ch of ['.', ' ', '?', '_', '\u0000', 'é', '\ud83d', 'Ⅰ']) {
    assert.equal(unpackOwners(ch + packed.slice(1), n, k), null, JSON.stringify(ch));
  }
  // An emoji is two UTF-16 units: same length, still refused.
  assert.equal(unpackOwners('😀' + packed.slice(2), n, k), null);
  // No stars: only empty tiles fit.
  assert.deepEqual([...unpackOwners('---', 3, 0)!], [-1, -1, -1]);
  assert.equal(unpackOwners('0--', 3, 0), null);
  assert.deepEqual([...unpackOwners('', 0, 5)!], []);
});

test('packOwners and unpackOwners agree on all 62 owners', () => {
  const all = Int16Array.from({ length: 63 }, (_, i) => i - 1);
  const s = packOwners(all);
  assert.equal(s, '-' + B62);
  assert.deepEqual([...unpackOwners(s, 63, 62)!], [...all]);
  assert.equal(unpackOwners(s, 63, 61), null, 'Z is star 61, one past the last of 61 stars');
});

/** What Board.load should accept, written out the slow way. */
function fits(b: Board, owner: Int16Array): boolean {
  if (owner.length !== b.n) return false;
  for (let c = 0; c < b.n; c++) {
    const k = owner[c];
    if (k < -1 || k >= b.p.stars.length) return false;
    if (b.locked[c] >= 0 && k !== b.locked[c]) return false;
    if (k >= 0) {
      const t = b.twin(c, k);
      if (t < 0 || owner[t] !== k) return false;
    }
  }
  return true;
}

test('Board.load accepts exactly the symmetric boards and leaves the board alone otherwise', () => {
  const r = rng('load-fuzz');
  let accepted = 0;
  let refused = 0;
  for (let round = 0; round < 40; round++) {
    const p = round % 2 ? bookPuzzle(BOOK_IDS[round % 4], round) : dailyPuzzle(EPOCH + round);
    const b = new Board(p);
    // A messy but legal board as a starting point.
    for (let i = 0; i < 60; i++) b.paint(Math.floor(r() * b.n), Math.floor(r() * p.stars.length));
    const legal = b.owner.slice();
    assert.ok(b.load(legal.slice()));
    for (let i = 0; i < 60; i++) {
      const o = legal.slice();
      const flips = 1 + Math.floor(r() * 3);
      for (let j = 0; j < flips; j++) o[Math.floor(r() * b.n)] = Math.floor(r() * (p.stars.length + 3)) - 2;
      // Some edits should keep the board symmetric: paint a tile with its twin.
      if (r() < 0.3) {
        const c = Math.floor(r() * b.n);
        const k = Math.floor(r() * p.stars.length);
        if (b.twin(c, k) >= 0) o[c] = o[b.twin(c, k)] = k;
      }
      b.begin();
      b.paint(Math.floor(r() * b.n), 0);
      b.end();
      const before = packOwners(b.owner);
      const couldUndo = b.canUndo();
      const want = fits(b, o);
      assert.equal(b.load(o), want);
      if (want) {
        accepted++;
        assert.equal(packOwners(b.owner), packOwners(o));
        assert.ok(!b.canUndo(), 'a loaded board starts with no undo');
      } else {
        refused++;
        assert.equal(packOwners(b.owner), before, 'a refused load must not touch the board');
        assert.equal(b.canUndo(), couldUndo);
      }
    }
  }
  assert.ok(accepted > 50 && refused > 500, `${accepted} accepted, ${refused} refused`);
});

test('Board.load refuses a tile whose twin falls off the board, and boards of the wrong size', () => {
  // 4×2: star 0 on the corner of tiles 0,1,4,5, star 1 on the edge of tiles 3,7. Tiles 2 and 6 are free,
  // and neither star can turn them onto the board (no answer exists, but a board in progress does not care).
  const p = { id: 'loose', w: 4, h: 2, stars: [{ x: 2, y: 2 }, { x: 7, y: 2 }], solution: new Int16Array(8) };
  const b = new Board(p);
  assert.equal(b.twin(2, 0), -1);
  assert.equal(b.twin(2, 1), -1);
  assert.ok(b.load(Int16Array.from([0, 0, -1, 1, 0, 0, -1, 1])), 'empty tiles are fine');
  assert.ok(!b.load(Int16Array.from([0, 0, 1, 1, 0, 0, -1, 1])), 'twin off the board');
  assert.ok(!b.load(Int16Array.from([0, 0, 0, 1, 0, 0, -1, 1])), 'twin off the board');
  assert.ok(!b.load(Int16Array.from([0, 0, -1, 1, 0, 0, -1, 0])), 'star 1 must keep its own tiles');
  assert.ok(!b.load(Int16Array.from([0, 0, -2, 1, 0, 0, -1, 1])), 'below -1');
  assert.ok(!b.load(new Int16Array(7).fill(-1)));
  assert.ok(!b.load(new Int16Array(9).fill(-1)));
  assert.ok(!b.load(new Int16Array(0)));
  assert.equal(b.paint(2, 1).ok, false, 'painting agrees with loading');
});

test('every hint is a step forward, from any board, until the answer', () => {
  const r = rng('hint-steps');
  const puzzles = [
    ...BOOK_IDS.flatMap((b) => [bookPuzzle(b, 0), bookPuzzle(b, 149)]),
    ...[0, 1, 2, 3, 4, 5, 6].map((d) => dailyPuzzle(EPOCH + d)),
  ];
  for (const [i, p] of puzzles.entries()) {
    for (const density of [0, 20, 400]) {
      const b = new Board(p);
      for (let j = 0; j < density; j++) {
        if (r() < 0.85) b.paint(Math.floor(r() * b.n), Math.floor(r() * p.stars.length));
        else b.erase(Math.floor(r() * b.n));
      }
      const sol = p.solution;
      const wrong = () => [...b.owner].filter((k, c) => k >= 0 && k !== sol[c]).length;
      const right = () => [...b.owner].filter((k, c) => k === sol[c]).length;
      let guard = 0;
      while (!b.solved()) {
        const [w0, r0] = [wrong(), right()];
        const h = b.hint();
        assert.ok(h, `${p.id}: hint ran out`);
        assert.ok(b.locked[h.cell] < 0, 'a hint never points at a star tile');
        if (h.kind === 'wrong') {
          assert.equal(h.star, b.owner[h.cell]);
          assert.notEqual(h.star, sol[h.cell]);
          assert.ok(b.erase(h.cell).length > 0);
          assert.ok(wrong() < w0 && right() === r0, 'taking back removes only wrong tiles');
        } else {
          assert.equal(w0, 0, 'fill hints come only once nothing is wrong');
          assert.equal(h.star, sol[h.cell]);
          assert.equal(b.owner[h.cell], -1);
          assert.ok(b.paint(h.cell, h.star).ok);
          assert.ok(wrong() === 0 && right() > r0, 'filling adds only right tiles');
        }
        assert.ok(++guard <= 2 * b.n, `${p.id} #${i}: too many hints`);
      }
      assert.equal(b.hint(), null);
    }
  }
});
