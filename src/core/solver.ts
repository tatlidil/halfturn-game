// A logic solver that only ever removes options it can prove impossible.
// If it fills the whole board, that answer is the only one, so it doubles as
// the uniqueness check for the generator. It also grades difficulty by the
// hardest kind of step a puzzle needs:
//
//   tier 1  twins and reach: a tile can only join a star if its twin can too,
//           and if the star's shape can reach it at all.
//   tier 2  bottlenecks: if every way from a star to one of its tiles runs
//           through one cell, that cell is the star's.
//   tier 3  what-ifs: if giving a tile to a star leaves some tile with no
//           star at all, the tile is not that star's.

import { coveredCells, neighbours, twinTable, type Shape } from './grid.ts';

export interface SolveStats {
  /** Hardest tier that was needed. */
  tier: number;
  /** How many times each tier had to unblock the solve. */
  t2: number;
  t3: number;
  /** Sweeps of tier 1 deductions; a rough measure of how long the chain of reasoning is. */
  rounds: number;
}

export interface SolveResult {
  status: 'solved' | 'stuck' | 'contradiction';
  owner: Int16Array;
  stats: SolveStats;
}

class Ctx {
  readonly n: number;
  readonly k: number;
  readonly tw: Int16Array;
  readonly nb: number[][];
  readonly cores: number[][];
  readonly shape: Shape;
  constructor(shape: Shape) {
    this.shape = shape;
    this.n = shape.w * shape.h;
    this.k = shape.stars.length;
    this.tw = twinTable(shape);
    this.nb = neighbours(shape.w, shape.h);
    this.cores = shape.stars.map((s) => coveredCells(shape.w, shape.h, s));
  }
}

class State {
  readonly cx: Ctx;
  readonly cand: Uint8Array;
  readonly count: Uint8Array;
  constructor(cx: Ctx, cand: Uint8Array, count: Uint8Array) {
    this.cx = cx;
    this.cand = cand;
    this.count = count;
  }

  static initial(cx: Ctx): State | null {
    const { n, k, tw, cores } = cx;
    const cand = new Uint8Array(n * k);
    const count = new Uint8Array(n);
    for (let c = 0; c < n; c++) {
      for (let s = 0; s < k; s++) {
        if (tw[s * n + c] >= 0) {
          cand[c * k + s] = 1;
          count[c]++;
        }
      }
    }
    const st = new State(cx, cand, count);
    for (let s = 0; s < k; s++) for (const c of cores[s]) if (!st.fix(c, s)) return null;
    return st;
  }

  clone(): State {
    return new State(this.cx, this.cand.slice(), this.count.slice());
  }

  has(c: number, s: number): boolean {
    return this.cand[c * this.cx.k + s] === 1;
  }

  remove(c: number, s: number): boolean {
    const i = c * this.cx.k + s;
    if (!this.cand[i]) return false;
    this.cand[i] = 0;
    this.count[c]--;
    return true;
  }

  /** Leaves only `s` at `c`. Returns false if `s` was not an option there. */
  fix(c: number, s: number): boolean {
    if (!this.has(c, s)) return false;
    for (let t = 0; t < this.cx.k; t++) if (t !== s) this.remove(c, t);
    return true;
  }

  only(c: number): number {
    const base = c * this.cx.k;
    for (let s = 0; s < this.cx.k; s++) if (this.cand[base + s]) return s;
    return -1;
  }

  done(): boolean {
    for (let c = 0; c < this.cx.n; c++) if (this.count[c] !== 1) return false;
    return true;
  }

  broken(): boolean {
    for (let c = 0; c < this.cx.n; c++) if (this.count[c] === 0) return true;
    return false;
  }

  owner(): Int16Array {
    const o = new Int16Array(this.cx.n).fill(-1);
    for (let c = 0; c < this.cx.n; c++) if (this.count[c] === 1) o[c] = this.only(c);
    return o;
  }
}

/** Twins: an option needs the twin option. A settled tile settles its twin. One sweep. */
function twins(st: State): boolean {
  const { n, k, tw } = st.cx;
  let any = false;
  for (let c = 0; c < n; c++) {
    for (let s = 0; s < k; s++) {
      if (!st.has(c, s)) continue;
      const m = tw[s * n + c];
      if (m < 0 || !st.has(m, s)) any = st.remove(c, s) || any;
    }
  }
  for (let c = 0; c < n; c++) {
    if (st.count[c] !== 1) continue;
    const s = st.only(c);
    const m = tw[s * n + c];
    if (m >= 0 && st.count[m] > 1 && st.has(m, s)) {
      st.fix(m, s);
      any = true;
    }
  }
  return any;
}

/** Cells reachable from star `s`'s core through cells where `s` is still an option, skipping `skip`. */
function reachable(st: State, s: number, skip: number): Uint8Array {
  const { n, nb, cores } = st.cx;
  const seen = new Uint8Array(n);
  const stack: number[] = [];
  for (const c of cores[s]) {
    if (c !== skip && st.has(c, s)) {
      seen[c] = 1;
      stack.push(c);
    }
  }
  while (stack.length) {
    const c = stack.pop()!;
    for (const d of nb[c]) {
      if (!seen[d] && d !== skip && st.has(d, s)) {
        seen[d] = 1;
        stack.push(d);
      }
    }
  }
  return seen;
}

/** Reach: a star cannot own a tile its shape could never grow to. */
function reach(st: State): boolean {
  const { n, k } = st.cx;
  let any = false;
  for (let s = 0; s < k; s++) {
    const seen = reachable(st, s, -1);
    for (let c = 0; c < n; c++) if (!seen[c]) any = st.remove(c, s) || any;
  }
  return any;
}

/** Tier 1 to a standstill. Returns false on a contradiction. */
function settle(st: State, stats?: SolveStats): boolean {
  for (;;) {
    if (stats) stats.rounds++;
    const a = twins(st);
    if (st.broken()) return false;
    const b = reach(st);
    if (st.broken()) return false;
    if (!a && !b) return true;
  }
}

/** Bottlenecks: a cell every path to a settled tile must pass through. */
function bottleneck(st: State): boolean {
  const { n, k, cores } = st.cx;
  let any = false;
  for (let s = 0; s < k; s++) {
    const targets: number[] = [];
    for (let c = 0; c < n; c++) if (st.count[c] === 1 && st.has(c, s) && !cores[s].includes(c)) targets.push(c);
    if (!targets.length) continue;
    const base = reachable(st, s, -1);
    for (let x = 0; x < n; x++) {
      if (!base[x] || st.count[x] === 1 || !st.has(x, s)) continue;
      const seen = reachable(st, s, x);
      if (targets.some((t) => !seen[t])) {
        st.fix(x, s);
        any = true;
      }
    }
  }
  return any;
}

/** What-ifs: try each option, keep it only if tier 1 cannot break it. */
function whatIf(st: State): boolean {
  const { n, k } = st.cx;
  for (let c = 0; c < n; c++) {
    if (st.count[c] < 2) continue;
    for (let s = 0; s < k; s++) {
      if (!st.has(c, s)) continue;
      const trial = st.clone();
      trial.fix(c, s);
      if (!settle(trial)) {
        st.remove(c, s);
        return true;
      }
    }
  }
  return false;
}

export function solve(shape: Shape, maxTier = 3): SolveResult {
  const cx = new Ctx(shape);
  const stats: SolveStats = { tier: 1, t2: 0, t3: 0, rounds: 0 };
  const st = State.initial(cx);
  if (!st) return { status: 'contradiction', owner: new Int16Array(cx.n).fill(-1), stats };
  for (;;) {
    if (!settle(st, stats)) return { status: 'contradiction', owner: st.owner(), stats };
    if (st.done()) return { status: 'solved', owner: st.owner(), stats };
    if (maxTier >= 2 && bottleneck(st)) {
      stats.t2++;
      stats.tier = Math.max(stats.tier, 2);
      continue;
    }
    if (maxTier >= 3 && whatIf(st)) {
      stats.t3++;
      stats.tier = 3;
      continue;
    }
    return { status: 'stuck', owner: st.owner(), stats };
  }
}

/**
 * Exhaustive count of answers (stops at `limit`). Slow; only for tests, to
 * prove the logic solver never claims a puzzle is unique when it is not.
 */
export function countSolutions(shape: Shape, limit = 2): number {
  const cx = new Ctx(shape);
  const st0 = State.initial(cx);
  if (!st0) return 0;
  let found = 0;
  const go = (st: State) => {
    if (found >= limit) return;
    if (!settle(st)) return;
    if (st.done()) {
      found++;
      return;
    }
    let best = -1;
    for (let c = 0; c < cx.n; c++) if (st.count[c] > 1 && (best < 0 || st.count[c] < st.count[best])) best = c;
    for (let s = 0; s < cx.k && found < limit; s++) {
      if (!st.has(best, s)) continue;
      const next = st.clone();
      next.fix(best, s);
      go(next);
    }
  };
  go(st0);
  return found;
}
