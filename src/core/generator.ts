// Builds puzzles: grow a random set of half-turn shapes that tile the board,
// put a star at each centre, then keep the result only if the logic solver
// can finish it on its own (so the answer is unique and needs no guessing).

import { coveredCells, isValidSolution, neighbours, twin, type Shape, type Star } from './grid.ts';
import { pick, shuffle, type Rng } from './rng.ts';
import { solve, type SolveStats } from './solver.ts';

export interface GenOptions {
  w: number;
  h: number;
  /** Highest solver tier the puzzle may need. */
  maxTier: number;
  /** Lowest tier it must need (so a "hard" puzzle is not secretly easy). */
  minTier?: number;
  /** Fewest tier 2+ steps it must need. */
  minHardSteps?: number;
  /** Region size the generator aims for, in cells. */
  minRegion: number;
  maxRegion: number;
  /** Share of one-cell regions allowed. */
  maxSingles: number;
  /** Share of regions allowed to be complete from the start (just the star's own tiles). */
  maxGiven: number;
}

export interface Generated {
  shape: Shape;
  solution: Int16Array;
  stats: SolveStats;
}

function partition(o: GenOptions, r: Rng): { stars: Star[]; owner: Int16Array } | null {
  const { w, h } = o;
  const n = w * h;
  const nb = neighbours(w, h);
  const owner = new Int16Array(n).fill(-1);
  const stars: Star[] = [];
  const target: number[] = [];
  const size: number[] = [];
  const open: number[] = [];

  /** Whether a star at `s` could add at least one pair of tiles right now. */
  const roomy = (s: Star, cov: number[]): boolean => {
    for (const c of cov) {
      for (const d of nb[c]) {
        if (owner[d] >= 0 || cov.includes(d)) continue;
        const t = twin(w, h, d, s);
        if (t >= 0 && owner[t] < 0 && !cov.includes(t)) return true;
      }
    }
    return false;
  };

  const seed = (cell: number): boolean => {
    const x = cell % w;
    const y = Math.floor(cell / w);
    const centre: Star = { x: 2 * x + 1, y: 2 * y + 1 };
    const options: Star[] = [];
    for (const [dx, dy] of [
      [0, 1],
      [2, 1],
      [1, 0],
      [1, 2],
      [0, 0],
      [2, 0],
      [0, 2],
      [2, 2],
    ]) {
      const s = { x: 2 * x + dx, y: 2 * y + dy };
      if (s.x < 1 || s.y < 1 || s.x > 2 * w - 1 || s.y > 2 * h - 1) continue;
      const cov = coveredCells(w, h, s);
      if (cov.every((c) => owner[c] < 0) && roomy(s, cov)) options.push(s);
    }
    // Lean away from single-cell centres (they make dull, tiny regions), but
    // only pick a star that has room to grow.
    const s = options.length && r() < 0.75 ? pick(r, options) : centre;
    const k = stars.length;
    stars.push(s);
    const cov = coveredCells(w, h, s);
    for (const c of cov) owner[c] = k;
    size.push(cov.length);
    target.push(Math.max(cov.length + 2, o.minRegion + Math.floor(Math.pow(r(), 0.9) * (o.maxRegion - o.minRegion + 1))));
    open.push(k);
    return stars.length <= 62;
  };

  const grow = (k: number): boolean => {
    const options: number[] = [];
    const weights: number[] = [];
    let total = 0;
    for (let d = 0; d < n; d++) {
      if (owner[d] >= 0) continue;
      let touching = 0;
      for (const e of nb[d]) if (owner[e] === k) touching++;
      if (!touching) continue;
      const t = twin(w, h, d, stars[k]);
      if (t < 0 || owner[t] >= 0) continue;
      if (t !== d && size[k] + 2 > target[k] + 1) continue;
      // Favour cells that stick out over cells that fill a nook: it gives
      // winding arms and hooks instead of fat rectangles.
      const wt = 1 / (touching * touching * touching);
      options.push(d);
      weights.push(wt);
      total += wt;
    }
    if (!options.length) return false;
    let roll = r() * total;
    let i = 0;
    while (i < options.length - 1 && (roll -= weights[i]) > 0) i++;
    const d = options[i];
    const t = twin(w, h, d, stars[k]);
    owner[d] = k;
    owner[t] = k;
    size[k] += d === t ? 1 : 2;
    return true;
  };

  const free = () => {
    const out: number[] = [];
    for (let c = 0; c < n; c++) if (owner[c] < 0) out.push(c);
    return out;
  };

  /** Free cells farthest from anything taken: seeding there leaves room to grow. */
  const openest = (): number[] => {
    const dist = new Int16Array(n).fill(-1);
    const queue: number[] = [];
    for (let c = 0; c < n; c++) {
      const x = c % w;
      const y = Math.floor(c / w);
      if (owner[c] >= 0) {
        dist[c] = 0;
        queue.push(c);
      } else if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        dist[c] = 1;
        queue.push(c);
      }
    }
    queue.sort((a, b) => dist[a] - dist[b]);
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i];
      for (const d of nb[c]) {
        if (dist[d] < 0) {
          dist[d] = dist[c] + 1;
          queue.push(d);
        }
      }
    }
    let best = 0;
    for (let c = 0; c < n; c++) if (owner[c] < 0) best = Math.max(best, dist[c]);
    const out: number[] = [];
    for (let c = 0; c < n; c++) if (owner[c] < 0 && dist[c] >= best - 1) out.push(c);
    return out;
  };

  let left = free();
  // Plant most of the stars first, spread out, so shapes grow side by side
  // instead of the first few swallowing the board and leaving thin cracks.
  let seeds = Math.max(1, Math.round(n / (((o.minRegion + o.maxRegion) / 2) * 0.9)));
  while (left.length) {
    for (let i = 0; i < seeds && left.length; i++) {
      if (!seed(pick(r, openest()))) return null;
      left = free();
    }
    seeds = 1;
    let progress = true;
    while (progress) {
      progress = false;
      shuffle(r, open);
      // Shapes that are still just their star's tiles go first, so they get room.
      open.sort((a, b) => Number(size[b] > coveredCells(w, h, stars[b]).length) - Number(size[a] > coveredCells(w, h, stars[a]).length));
      for (let i = open.length - 1; i >= 0; i--) {
        const k = open[i];
        if (size[k] >= target[k] || !grow(k)) open.splice(i, 1);
        else progress = true;
      }
    }
    left = free();
  }
  return mergeSmall(o, r, stars, owner);
}

/** The star a set of cells turns around, if it is symmetric at all (it must be its centroid). */
function centreOf(w: number, h: number, cells: number[], mark: Int32Array, stamp: number): Star | null {
  let sx = 0;
  let sy = 0;
  for (const c of cells) {
    sx += 2 * (c % w) + 1;
    sy += 2 * Math.floor(c / w) + 1;
  }
  if (sx % cells.length || sy % cells.length) return null;
  const s = { x: sx / cells.length, y: sy / cells.length };
  for (const c of cells) {
    const t = twin(w, h, c, s);
    if (t < 0 || mark[t] !== stamp) return null;
  }
  for (const c of coveredCells(w, h, s)) if (mark[c] !== stamp) return null;
  return s;
}

/**
 * Tiny shapes (one tile, or nothing but their star's tiles) make a board
 * feel pre-solved. Merge them with neighbours whenever the union is still a
 * proper half-turn shape.
 */
function mergeSmall(o: GenOptions, r: Rng, stars0: Star[], owner0: Int16Array): { stars: Star[]; owner: Int16Array } {
  const { w, h } = o;
  const n = w * h;
  const nb = neighbours(w, h);
  const owner = owner0.slice();
  const stars: (Star | null)[] = stars0.slice();
  const cells: number[][] = stars.map(() => []);
  for (let c = 0; c < n; c++) cells[owner[c]].push(c);
  const mark = new Int32Array(n);
  let stamp = 0;
  const small = (k: number) => {
    const s = stars[k];
    return !!s && (cells[k].length === 1 || cells[k].length === coveredCells(w, h, s).length);
  };
  const touching = (group: number[]) => {
    const out = new Set<number>();
    for (const k of group) for (const c of cells[k]) for (const d of nb[c]) out.add(owner[d]);
    for (const k of group) out.delete(k);
    return [...out];
  };
  for (let pass = 0; pass < 4; pass++) {
    let merged = false;
    const order = shuffle(
      r,
      stars.map((_, k) => k).filter(small),
    );
    for (const k of order) {
      if (!small(k)) continue;
      const tries: number[][] = [];
      for (const q of touching([k])) {
        tries.push([k, q]);
        for (const x of touching([k, q])) {
          tries.push([k, q, x]);
          for (const y of touching([k, q, x])) if (y > x) tries.push([k, q, x, y]);
        }
      }
      shuffle(r, tries);
      for (const group of tries) {
        let size = 0;
        for (const g of group) size += cells[g].length;
        if (size > o.maxRegion) continue;
        const union = group.flatMap((g) => cells[g]);
        stamp++;
        for (const c of union) mark[c] = stamp;
        const s = centreOf(w, h, union, mark, stamp);
        if (!s || union.length === coveredCells(w, h, s).length) continue;
        const [keep, ...gone] = group;
        for (const c of union) owner[c] = keep;
        cells[keep] = union;
        stars[keep] = s;
        for (const g of gone) {
          stars[g] = null;
          cells[g] = [];
        }
        merged = true;
        break;
      }
    }
    if (!merged) break;
  }
  // Renumber the surviving stars.
  const map = new Int16Array(stars.length).fill(-1);
  const out: Star[] = [];
  stars.forEach((s, k) => {
    if (s) {
      map[k] = out.length;
      out.push(s);
    }
  });
  for (let c = 0; c < n; c++) owner[c] = map[owner[c]];
  return { stars: out, owner };
}

function quality(o: GenOptions, stars: Star[], owner: Int16Array): boolean {
  const counts = new Array(stars.length).fill(0);
  for (const k of owner) counts[k]++;
  const singles = counts.filter((c) => c === 1).length;
  if (singles > Math.floor(o.maxSingles * stars.length)) return false;
  // Shapes that are nothing but their star's own tiles give the player nothing to do.
  const given = stars.filter((s, k) => counts[k] === coveredCells(o.w, o.h, s).length).length;
  if (given > Math.max(1, Math.floor(o.maxGiven * stars.length))) return false;
  // At least one region with some real shape to it.
  if (Math.max(...counts) < Math.min(6, Math.floor((o.w * o.h) / 6))) return false;
  return true;
}

/** Keeps trying seeds from `r` until a puzzle passes. Gives up after `tries`. */
export function generate(o: GenOptions, r: Rng, tries = 20000): Generated | null {
  for (let i = 0; i < tries; i++) {
    const p = partition(o, r);
    if (!p || !quality(o, p.stars, p.owner)) continue;
    const shape: Shape = { w: o.w, h: o.h, stars: p.stars };
    const res = solve(shape, o.maxTier);
    if (res.status !== 'solved') continue;
    if (o.minTier && res.stats.tier < o.minTier) continue;
    if (o.minHardSteps && res.stats.t2 + res.stats.t3 < o.minHardSteps) continue;
    // The solver's answer is the only answer, so it must be the one we built.
    if (!isValidSolution(shape, res.owner) || res.owner.some((k, c) => k !== p.owner[c])) {
      throw new Error('solver disagrees with the generator');
    }
    return { shape, solution: res.owner, stats: res.stats };
  }
  return null;
}
