// Puzzles ship as short strings:  <w><h><x0><y0><x1><y1>… "." <owner of each cell>
// Sizes and star coordinates are base 36, owners base 62.

import { isValidSolution, validShape, type Shape } from './grid.ts';

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const B62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

export interface Puzzle extends Shape {
  id: string;
  solution: Int16Array;
}

export function encode(shape: Shape, solution: ArrayLike<number>): string {
  let s = B36[shape.w] + B36[shape.h];
  for (const st of shape.stars) s += B36[st.x] + B36[st.y];
  s += '.';
  for (let i = 0; i < solution.length; i++) s += B62[solution[i]];
  return s;
}

export function decode(id: string, code: string): Puzzle {
  const dot = code.indexOf('.');
  const head = code.slice(0, dot);
  const tail = code.slice(dot + 1);
  if (dot < 4 || head.length % 2 !== 0) throw new Error(`bad puzzle ${id}`);
  const num = (ch: string, abc: string) => {
    const v = abc.indexOf(ch);
    if (v < 0) throw new Error(`bad puzzle ${id}`);
    return v;
  };
  const w = num(head[0], B36);
  const h = num(head[1], B36);
  const stars = [];
  for (let i = 2; i < head.length; i += 2) stars.push({ x: num(head[i], B36), y: num(head[i + 1], B36) });
  const shape = { w, h, stars };
  if (!validShape(shape) || tail.length !== w * h) throw new Error(`bad puzzle ${id}`);
  const solution = new Int16Array(w * h);
  for (let i = 0; i < tail.length; i++) solution[i] = num(tail[i], B62);
  if (!isValidSolution(shape, solution)) throw new Error(`bad puzzle ${id}`);
  return { id, w, h, stars, solution };
}

/** Owners of a board in progress, "-" for an empty tile. */
export function packOwners(owner: ArrayLike<number>): string {
  let s = '';
  for (let i = 0; i < owner.length; i++) s += owner[i] < 0 ? '-' : B62[owner[i]];
  return s;
}

export function unpackOwners(s: unknown, n: number, stars: number): Int16Array | null {
  if (typeof s !== 'string' || s.length !== n) return null;
  const o = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    if (s[i] === '-') o[i] = -1;
    else {
      const v = B62.indexOf(s[i]);
      if (v < 0 || v >= stars) return null;
      o[i] = v;
    }
  }
  return o;
}
