// A puzzle being played. The board can never hold a lopsided shape: every
// change paints or clears a tile together with its twin, so the only things
// left to get right are which star owns what, and that shapes hold together.

import { coveredCells, isValidSolution, neighbours, twinTable } from './grid.ts';
import type { Puzzle } from './codec.ts';

export interface Change {
  cell: number;
  from: number;
  to: number;
}

export type PaintResult =
  | { ok: true; changes: Change[] }
  /** `off`: the twin falls off the board. `taken`: the tile or its twin sits under another star. */
  | { ok: false; reason: 'off' | 'taken'; cell: number; twin: number };

export class Board {
  readonly p: Puzzle;
  readonly n: number;
  readonly owner: Int16Array;
  /** Star sitting on each tile, or -1. Those tiles are fixed. */
  readonly locked: Int16Array;
  readonly cores: number[][];
  readonly nb: number[][];
  private readonly tw: Int16Array;
  private history: Change[][] = [];
  private stroke: Change[] | null = null;

  constructor(p: Puzzle) {
    this.p = p;
    this.n = p.w * p.h;
    this.tw = twinTable(p);
    this.nb = neighbours(p.w, p.h);
    this.cores = p.stars.map((s) => coveredCells(p.w, p.h, s));
    this.locked = new Int16Array(this.n).fill(-1);
    this.cores.forEach((cells, k) => cells.forEach((c) => (this.locked[c] = k)));
    this.owner = this.locked.slice();
  }

  twin(cell: number, k: number): number {
    return this.tw[k * this.n + cell];
  }

  /** Restores a saved board. Rejects anything that breaks the rules of a board in progress. */
  load(owner: Int16Array): boolean {
    if (owner.length !== this.n) return false;
    for (let c = 0; c < this.n; c++) {
      const k = owner[c];
      if (k < -1 || k >= this.p.stars.length) return false;
      if (this.locked[c] >= 0 && k !== this.locked[c]) return false;
      if (k >= 0 && owner[this.twin(c, k)] !== k) return false;
    }
    this.owner.set(owner);
    this.history = [];
    return true;
  }

  /** Starts grouping changes into one undo step. An open group stays open. */
  begin() {
    if (!this.stroke) this.stroke = [];
  }

  end(): boolean {
    const s = this.stroke;
    this.stroke = null;
    if (s && s.length) {
      this.history.push(s);
      if (this.history.length > 500) this.history.shift();
      return true;
    }
    return false;
  }

  canUndo(): boolean {
    return this.history.length > 0;
  }

  private apply(changes: Change[]) {
    for (const ch of changes) this.owner[ch.cell] = ch.to;
    if (this.stroke) this.stroke.push(...changes);
    else if (changes.length) this.history.push(changes);
  }

  /** Gives `cell` and its twin to star `k`, taking them away from whoever had them. */
  paint(cell: number, k: number): PaintResult {
    const t = this.twin(cell, k);
    if (t < 0) return { ok: false, reason: 'off', cell, twin: -1 };
    for (const c of [cell, t]) {
      if (this.locked[c] >= 0 && this.locked[c] !== k) return { ok: false, reason: 'taken', cell, twin: t };
    }
    if (this.owner[cell] === k) return { ok: true, changes: [] };
    const next = new Map<number, number>();
    for (const c of [cell, t]) {
      const prev = this.owner[c];
      // A tile taken from another star takes its twin there with it.
      if (prev >= 0 && prev !== k) next.set(this.twin(c, prev), -1);
    }
    next.set(cell, k);
    next.set(t, k);
    const changes: Change[] = [];
    for (const [c, to] of next) if (this.owner[c] !== to) changes.push({ cell: c, from: this.owner[c], to });
    this.apply(changes);
    return { ok: true, changes };
  }

  /** Clears `cell` and its twin. Star tiles stay. */
  erase(cell: number): Change[] {
    const k = this.owner[cell];
    if (k < 0 || this.locked[cell] >= 0) return [];
    const changes = [...new Set([cell, this.twin(cell, k)])].map((c) => ({ cell: c, from: k, to: -1 }));
    this.apply(changes);
    return changes;
  }

  undo(): Change[] {
    // Close an open stroke first, so undo never rewinds underneath it.
    this.end();
    const last = this.history.pop();
    if (!last) return [];
    for (let i = last.length - 1; i >= 0; i--) this.owner[last[i].cell] = last[i].from;
    return last.map((c) => ({ cell: c.cell, from: c.to, to: c.from }));
  }

  /** Clears everything but the star tiles. Can be undone. */
  reset(): Change[] {
    const changes: Change[] = [];
    for (let c = 0; c < this.n; c++) {
      if (this.locked[c] < 0 && this.owner[c] >= 0) changes.push({ cell: c, from: this.owner[c], to: -1 });
    }
    this.apply(changes);
    return changes;
  }

  filled(): number {
    let f = 0;
    for (let c = 0; c < this.n; c++) if (this.owner[c] >= 0) f++;
    return f;
  }

  solved(): boolean {
    return isValidSolution(this.p, this.owner);
  }

  /** Tiles of each star that are cut off from it (drawn faded so the player can see the break). */
  stray(): Uint8Array {
    const out = new Uint8Array(this.n);
    const seen = new Uint8Array(this.n);
    for (let k = 0; k < this.cores.length; k++) {
      const stack = [...this.cores[k]];
      for (const c of stack) seen[c] = 1;
      while (stack.length) {
        const c = stack.pop()!;
        for (const d of this.nb[c]) {
          if (!seen[d] && this.owner[d] === k) {
            seen[d] = 1;
            stack.push(d);
          }
        }
      }
    }
    for (let c = 0; c < this.n; c++) if (this.owner[c] >= 0 && !seen[c]) out[c] = 1;
    return out;
  }

  /**
   * One step towards the answer: first take back a wrong tile, otherwise fill
   * an empty tile next to its own shape (or any empty tile).
   */
  hint(): { cell: number; star: number; kind: 'wrong' | 'fill' } | null {
    const sol = this.p.solution;
    for (let c = 0; c < this.n; c++) {
      if (this.owner[c] >= 0 && this.owner[c] !== sol[c]) return { cell: c, star: this.owner[c], kind: 'wrong' };
    }
    let fallback = -1;
    for (let c = 0; c < this.n; c++) {
      if (this.owner[c] >= 0) continue;
      if (fallback < 0) fallback = c;
      if (this.nb[c].some((d) => this.owner[d] === sol[c])) return { cell: c, star: sol[c], kind: 'fill' };
    }
    return fallback < 0 ? null : { cell: fallback, star: sol[fallback], kind: 'fill' };
  }
}
