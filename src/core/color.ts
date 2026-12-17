// Picks an ink for each star so that shapes which touch in the answer never
// share one. DSatur colouring of the answer's neighbour graph.

import type { Puzzle } from './codec.ts';
import { neighbours } from './grid.ts';

export function inkIndex(p: Puzzle, inks: number): number[] {
  const k = p.stars.length;
  const adj: Set<number>[] = Array.from({ length: k }, () => new Set());
  const nb = neighbours(p.w, p.h);
  for (let c = 0; c < p.w * p.h; c++) {
    for (const d of nb[c]) {
      const a = p.solution[c];
      const b = p.solution[d];
      if (a !== b) {
        adj[a].add(b);
        adj[b].add(a);
      }
    }
  }
  const out = new Array<number>(k).fill(-1);
  for (let step = 0; step < k; step++) {
    let best = -1;
    let bestSat = -1;
    let bestDeg = -1;
    for (let s = 0; s < k; s++) {
      if (out[s] >= 0) continue;
      const sat = new Set([...adj[s]].map((t) => out[t]).filter((v) => v >= 0)).size;
      if (sat > bestSat || (sat === bestSat && adj[s].size > bestDeg)) {
        best = s;
        bestSat = sat;
        bestDeg = adj[s].size;
      }
    }
    const used = new Set([...adj[best]].map((t) => out[t]));
    // Rotate the starting ink by star index so boards don't all open on the same colour.
    let ink = -1;
    for (let i = 0; i < inks; i++) {
      const cand = (i + best) % inks;
      if (!used.has(cand)) {
        ink = cand;
        break;
      }
    }
    out[best] = ink < 0 ? best % inks : ink;
  }
  return out;
}
