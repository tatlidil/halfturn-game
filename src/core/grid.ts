// Geometry shared by the solver, the generator and the game.
//
// Cells are indexed row by row: i = y * w + x.
// Stars live on a doubled lattice so they can sit in a cell's centre (odd, odd),
// on the edge between two cells (one coordinate even) or on the corner where
// four cells meet (even, even). A cell's centre is (2x + 1, 2y + 1).

export interface Star {
  x: number;
  y: number;
}

export interface Shape {
  w: number;
  h: number;
  stars: Star[];
}

/** Cells a star sits on. Those cells always belong to it. */
export function coveredCells(w: number, h: number, s: Star): number[] {
  const xs = s.x % 2 === 1 ? [(s.x - 1) / 2] : [s.x / 2 - 1, s.x / 2];
  const ys = s.y % 2 === 1 ? [(s.y - 1) / 2] : [s.y / 2 - 1, s.y / 2];
  const out: number[] = [];
  for (const y of ys) for (const x of xs) if (x >= 0 && y >= 0 && x < w && y < h) out.push(y * w + x);
  return out;
}

/** The cell you land on after turning `cell` half a turn around `s`, or -1 if that falls off the board. */
export function twin(w: number, h: number, cell: number, s: Star): number {
  const x = s.x - (cell % w) - 1;
  const y = s.y - Math.floor(cell / w) - 1;
  return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
}

export function neighbours(w: number, h: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    const y = Math.floor(i / w);
    const n: number[] = [];
    if (x > 0) n.push(i - 1);
    if (x < w - 1) n.push(i + 1);
    if (y > 0) n.push(i - w);
    if (y < h - 1) n.push(i + w);
    out.push(n);
  }
  return out;
}

/** twins[s * n + cell] for every star and cell. */
export function twinTable(shape: Shape): Int16Array {
  const n = shape.w * shape.h;
  const t = new Int16Array(shape.stars.length * n);
  shape.stars.forEach((s, k) => {
    for (let c = 0; c < n; c++) t[k * n + c] = twin(shape.w, shape.h, c, s);
  });
  return t;
}

/** A star is valid if it is inside the board and none of its cells is shared with another star. */
export function validShape(shape: Shape): boolean {
  const { w, h, stars } = shape;
  if (!(w >= 2 && h >= 2 && w <= 16 && h <= 16) || stars.length === 0 || stars.length > 62) return false;
  const seen = new Set<number>();
  for (const s of stars) {
    if (!Number.isInteger(s.x) || !Number.isInteger(s.y)) return false;
    if (s.x < 1 || s.y < 1 || s.x > 2 * w - 1 || s.y > 2 * h - 1) return false;
    for (const c of coveredCells(w, h, s)) {
      if (seen.has(c)) return false;
      seen.add(c);
    }
  }
  return true;
}

/**
 * Checks a full answer: every cell owned, every region turns onto itself around
 * its star, covers the star's cells, and holds together.
 */
export function isValidSolution(shape: Shape, owner: ArrayLike<number>): boolean {
  const { w, h, stars } = shape;
  const n = w * h;
  if (owner.length !== n) return false;
  for (let c = 0; c < n; c++) {
    const k = owner[c];
    if (!(k >= 0 && k < stars.length)) return false;
    const t = twin(w, h, c, stars[k]);
    if (t < 0 || owner[t] !== k) return false;
  }
  const nb = neighbours(w, h);
  for (let k = 0; k < stars.length; k++) {
    const core = coveredCells(w, h, stars[k]);
    if (core.some((c) => owner[c] !== k)) return false;
    if (!connected(owner, k, core, nb)) return false;
  }
  return true;
}

/** Whether every cell owned by `k` can be reached from `core` through cells owned by `k`. */
export function connected(owner: ArrayLike<number>, k: number, core: number[], nb: number[][]): boolean {
  const seen = new Uint8Array(owner.length);
  const stack = [...core];
  for (const c of core) seen[c] = 1;
  let reached = core.length;
  while (stack.length) {
    const c = stack.pop()!;
    for (const d of nb[c]) {
      if (!seen[d] && owner[d] === k) {
        seen[d] = 1;
        reached++;
        stack.push(d);
      }
    }
  }
  let total = 0;
  for (let c = 0; c < owner.length; c++) if (owner[c] === k) total++;
  return reached === total;
}
