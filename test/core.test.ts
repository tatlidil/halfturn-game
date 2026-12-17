import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coveredCells, isValidSolution, twin, validShape, type Shape } from '../src/core/grid.ts';
import { countSolutions, solve } from '../src/core/solver.ts';
import { generate } from '../src/core/generator.ts';
import { rng } from '../src/core/rng.ts';
import { decode, encode, packOwners, unpackOwners } from '../src/core/codec.ts';
import { Board } from '../src/core/board.ts';
import { inkIndex } from '../src/core/color.ts';

test('a half turn twice is no turn', () => {
  const w = 7;
  const h = 5;
  for (let sx = 1; sx < 2 * w; sx++) {
    for (let sy = 1; sy < 2 * h; sy++) {
      for (let c = 0; c < w * h; c++) {
        const t = twin(w, h, c, { x: sx, y: sy });
        if (t >= 0) assert.equal(twin(w, h, t, { x: sx, y: sy }), c);
      }
    }
  }
});

test('stars cover one, two or four tiles, and those tiles turn onto each other', () => {
  assert.deepEqual(coveredCells(4, 4, { x: 1, y: 1 }), [0]);
  assert.deepEqual(coveredCells(4, 4, { x: 2, y: 1 }), [0, 1]);
  assert.deepEqual(coveredCells(4, 4, { x: 1, y: 2 }), [0, 4]);
  assert.deepEqual(coveredCells(4, 4, { x: 2, y: 2 }), [0, 1, 4, 5]);
  for (const s of [
    { x: 3, y: 5 },
    { x: 4, y: 5 },
    { x: 4, y: 6 },
  ]) {
    const cov = coveredCells(4, 4, s);
    for (const c of cov) assert.ok(cov.includes(twin(4, 4, c, s)));
  }
});

test('shape validation rejects overlaps and out-of-range stars', () => {
  assert.ok(validShape({ w: 3, h: 3, stars: [{ x: 3, y: 3 }] }));
  assert.ok(!validShape({ w: 3, h: 3, stars: [{ x: 0, y: 3 }] }));
  assert.ok(!validShape({ w: 3, h: 3, stars: [{ x: 7, y: 3 }] }));
  assert.ok(!validShape({ w: 3, h: 3, stars: [{ x: 1.5, y: 3 }] }));
  assert.ok(!validShape({ w: 3, h: 3, stars: [{ x: 2, y: 2 }, { x: 1, y: 1 }] }));
  assert.ok(!validShape({ w: 3, h: 3, stars: [] }));
});

test('solution check catches lopsided, split and starless shapes', () => {
  const shape: Shape = { w: 3, h: 1, stars: [{ x: 3, y: 1 }] };
  assert.ok(isValidSolution(shape, [0, 0, 0]));
  const two: Shape = { w: 3, h: 1, stars: [{ x: 1, y: 1 }, { x: 4, y: 1 }] };
  assert.ok(isValidSolution(two, [0, 1, 1]));
  assert.ok(!isValidSolution(two, [1, 1, 1]), 'star 0 must own its own tile');
  assert.ok(!isValidSolution(two, [0, 0, 1]), 'not symmetric');
  // Split: star in the middle of 5 tiles, owning both ends but not its neighbours.
  const split: Shape = { w: 5, h: 1, stars: [{ x: 5, y: 1 }, { x: 3, y: 1 }, { x: 7, y: 1 }] };
  assert.ok(!isValidSolution(split, [0, 1, 0, 2, 0]));
});

test('the logic solver never calls a puzzle unique when it is not', () => {
  const r = rng('soundness');
  let solvedCount = 0;
  let checked = 0;
  for (let i = 0; i < 400; i++) {
    const w = 3 + Math.floor(r() * 4);
    const h = 3 + Math.floor(r() * 4);
    const stars = [];
    const used = new Set<number>();
    const want = 1 + Math.floor(r() * 6);
    for (let j = 0; j < want * 3 && stars.length < want; j++) {
      const s = { x: 1 + Math.floor(r() * (2 * w - 1)), y: 1 + Math.floor(r() * (2 * h - 1)) };
      const cov = coveredCells(w, h, s);
      if (cov.some((c) => used.has(c))) continue;
      cov.forEach((c) => used.add(c));
      stars.push(s);
    }
    const shape = { w, h, stars };
    const res = solve(shape, 3);
    const count = countSolutions(shape, 2);
    checked++;
    if (res.status === 'solved') {
      solvedCount++;
      assert.equal(count, 1, `solver claimed unique: ${JSON.stringify(shape)}`);
      assert.ok(isValidSolution(shape, res.owner));
    }
    if (count === 0) assert.notEqual(res.status, 'solved');
  }
  assert.ok(checked === 400 && solvedCount > 5, `too few solvable samples (${solvedCount})`);
});

test('generated puzzles are unique, valid and repeatable', () => {
  const o = { w: 6, h: 6, maxTier: 2, minRegion: 4, maxRegion: 12, maxSingles: 0.1, maxGiven: 0.12 };
  const a = generate(o, rng('repeat'));
  const b = generate(o, rng('repeat'));
  assert.ok(a && b);
  assert.equal(encode(a.shape, a.solution), encode(b.shape, b.solution));
  for (let i = 0; i < 25; i++) {
    const g = generate(o, rng('gen' + i));
    assert.ok(g);
    assert.ok(isValidSolution(g.shape, g.solution));
    assert.equal(countSolutions(g.shape, 2), 1);
  }
});

test('codec round-trips and refuses junk', () => {
  const g = generate({ w: 7, h: 9, maxTier: 2, minRegion: 5, maxRegion: 16, maxSingles: 0.1, maxGiven: 0.12 }, rng('codec'))!;
  const code = encode(g.shape, g.solution);
  const p = decode('x', code);
  assert.equal(encode(p, p.solution), code);
  const bad = ['', '.', '33.', '3311.000', code.slice(0, -1), code.replace('.', ''), code + '0', '\u0000\u0000..'];
  // Flip each solution char: almost every flip breaks the answer and must be refused.
  const dot = code.indexOf('.');
  bad.push(code.slice(0, dot + 1) + (code[dot + 1] === '0' ? '1' : '0') + code.slice(dot + 2));
  for (const b of bad) assert.throws(() => decode('bad', b));
  const r = rng('fuzz');
  const abc = '0123456789abcdefz.-ZX';
  for (let i = 0; i < 2000; i++) {
    let s = '';
    const len = Math.floor(r() * 40);
    for (let j = 0; j < len; j++) s += abc[Math.floor(r() * abc.length)];
    try {
      const q = decode('fuzz', s);
      assert.ok(isValidSolution(q, q.solution));
    } catch {
      /* refused is fine */
    }
  }
});

test('saved boards unpack only when they fit', () => {
  const o = new Int16Array([0, -1, 2, 1]);
  assert.deepEqual([...unpackOwners(packOwners(o), 4, 3)!], [0, -1, 2, 1]);
  assert.equal(unpackOwners(packOwners(o), 5, 3), null);
  assert.equal(unpackOwners(packOwners(o), 4, 2), null);
  assert.equal(unpackOwners(42, 4, 3), null);
  assert.equal(unpackOwners('0-?1', 4, 3), null);
});

function puzzle(seed: string, w = 7, h = 9) {
  const g = generate({ w, h, maxTier: 2, minRegion: 5, maxRegion: 16, maxSingles: 0.1, maxGiven: 0.12 }, rng(seed))!;
  return decode(seed, encode(g.shape, g.solution));
}

function symmetric(b: Board): boolean {
  for (let c = 0; c < b.n; c++) {
    const k = b.owner[c];
    if (k >= 0 && b.owner[b.twin(c, k)] !== k) return false;
    if (b.locked[c] >= 0 && b.owner[c] !== b.locked[c]) return false;
  }
  return true;
}

test('the board stays symmetric whatever the player does, and undo is exact', () => {
  const r = rng('board-fuzz');
  for (let round = 0; round < 30; round++) {
    const p = puzzle('board' + round);
    const b = new Board(p);
    const snapshots: string[] = [];
    for (let step = 0; step < 300; step++) {
      const roll = r();
      const before = packOwners(b.owner);
      let changed = false;
      if (roll < 0.6) {
        b.begin();
        const k = Math.floor(r() * p.stars.length);
        const len = 1 + Math.floor(r() * 5);
        for (let i = 0; i < len; i++) b.paint(Math.floor(r() * b.n), k);
        changed = b.end();
      } else if (roll < 0.75) {
        changed = b.erase(Math.floor(r() * b.n)).length > 0;
      } else if (roll < 0.8) {
        changed = b.reset().length > 0;
      } else if (b.canUndo()) {
        b.undo();
        assert.equal(packOwners(b.owner), snapshots.pop(), 'undo must restore the previous board');
        continue;
      }
      if (changed) snapshots.push(before);
      else assert.equal(packOwners(b.owner), before, 'a no-op must not change the board');
      assert.ok(symmetric(b), 'board went lopsided');
    }
  }
});

test('painting refuses tiles whose twin is off the board or under another star', () => {
  const p = puzzle('refuse');
  const b = new Board(p);
  let off = 0;
  let taken = 0;
  for (let k = 0; k < p.stars.length; k++) {
    for (let c = 0; c < b.n; c++) {
      const t = b.twin(c, k);
      const before = packOwners(b.owner);
      const res = b.paint(c, k);
      if (t < 0) {
        assert.ok(!res.ok && res.reason === 'off');
        off++;
      } else if ((b.locked[c] >= 0 && b.locked[c] !== k) || (b.locked[t] >= 0 && b.locked[t] !== k)) {
        assert.ok(!res.ok && res.reason === 'taken');
        taken++;
      } else assert.ok(res.ok);
      if (!res.ok) assert.equal(packOwners(b.owner), before);
    }
  }
  assert.ok(off > 0 && taken > 0);
});

test('following hints always reaches the answer, even from a messy board', () => {
  const r = rng('hints');
  for (let round = 0; round < 15; round++) {
    const p = puzzle('hint' + round);
    const b = new Board(p);
    for (let i = 0; i < 40; i++) b.paint(Math.floor(r() * b.n), Math.floor(r() * p.stars.length));
    let guard = 0;
    while (!b.solved()) {
      const h = b.hint();
      assert.ok(h, 'hint ran out before the puzzle was solved');
      if (h.kind === 'wrong') b.erase(h.cell);
      else assert.ok(b.paint(h.cell, h.star).ok);
      assert.ok(++guard < b.n * 3, 'hints went in circles');
    }
    assert.equal(b.hint(), null);
    assert.deepEqual([...b.owner], [...p.solution]);
  }
});

test('a board only counts as solved when it is the answer', () => {
  const p = puzzle('solved');
  const b = new Board(p);
  assert.ok(!b.solved());
  b.load(p.solution.slice());
  assert.ok(b.solved());
  assert.equal(b.stray().reduce((a, v) => a + v, 0), 0);
  b.reset();
  assert.ok(!b.solved());
});

test('loading a save refuses boards that break the rules', () => {
  const p = puzzle('load');
  const b = new Board(p);
  const lop = new Int16Array(b.n).fill(-1);
  b.locked.forEach((k, c) => (lop[c] = k));
  assert.ok(b.load(lop.slice()));
  // Steal a star tile.
  const stolen = lop.slice();
  const c0 = b.cores[0][0];
  stolen[c0] = 1 % p.stars.length === 0 ? 0 : 1;
  if (p.stars.length > 1) assert.ok(!b.load(stolen));
  // Give one tile without its twin.
  const free = [...lop.keys()].find((c) => lop[c] < 0 && b.twin(c, 0) >= 0 && b.twin(c, 0) !== c)!;
  const lopsided = lop.slice();
  lopsided[free] = 0;
  assert.ok(!b.load(lopsided));
  const outOfRange = lop.slice();
  outOfRange[free] = p.stars.length;
  assert.ok(!b.load(outOfRange));
});

test('neighbouring shapes never share an ink', async () => {
  const { BOOKS, DAILY } = await import('../src/data/puzzles.ts');
  const codes = [...Object.values(BOOKS).flat(), ...DAILY.flat()];
  for (const [i, code] of codes.entries()) {
    const p = decode(`ink${i}`, code);
    const ink = inkIndex(p, 7);
    for (let c = 0; c < p.w * p.h; c++) {
      const right = c % p.w < p.w - 1 ? c + 1 : -1;
      const down = c + p.w < p.w * p.h ? c + p.w : -1;
      for (const d of [right, down]) {
        if (d >= 0 && p.solution[c] !== p.solution[d]) assert.notEqual(ink[p.solution[c]], ink[p.solution[d]], p.id);
      }
    }
  }
});

test('undo in the middle of a stroke never leaves a tile without its twin', () => {
  const p = puzzle('mid-stroke');
  const b = new Board(p);
  const free = [...Array(b.n).keys()].filter((c) => b.locked[c] < 0);
  let checked = 0;
  for (const c of free) {
    for (let a = 0; a < p.stars.length && checked < 200; a++) {
      for (let k = 0; k < p.stars.length && checked < 200; k++) {
        if (a === k) continue;
        b.reset();
        b.paint(c, a);
        b.begin();
        b.paint(c, k);
        b.undo();
        assert.ok(symmetric(b), `undo mid-stroke broke symmetry (cell ${c}, ${a} then ${k})`);
        // A second begin while one is open keeps the open stroke.
        b.begin();
        b.paint(c, a);
        b.begin();
        b.paint(c, k);
        b.end();
        b.undo();
        assert.ok(symmetric(b));
        checked++;
      }
    }
  }
  assert.ok(checked > 50);
});
