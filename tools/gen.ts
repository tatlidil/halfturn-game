// Builds every puzzle that ships with the game into src/data/puzzles.ts.
// Deterministic: the same seeds always give the same file. Each batch runs in
// its own process so all cores help.
//   node tools/gen.ts

import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { encode } from '../src/core/codec.ts';
import { coveredCells } from '../src/core/grid.ts';
import { generate, type GenOptions } from '../src/core/generator.ts';
import { rng } from '../src/core/rng.ts';

interface Spec extends GenOptions {
  count: number;
}

const GIVEN = 0.3;
/** Candidates made per puzzle kept (cheap small boards get more); the most interesting win. */
const pool = (s: Spec) => (s.w * s.h <= 64 ? 10 : s.w * s.h <= 90 ? 6 : 3);

const BOOKS: Record<string, Spec[]> = {
  gentle: [
    { count: 20, w: 5, h: 5, maxTier: 1, minRegion: 3, maxRegion: 8, maxSingles: 0.1, maxGiven: GIVEN },
    { count: 130, w: 6, h: 6, maxTier: 1, minRegion: 4, maxRegion: 12, maxSingles: 0.1, maxGiven: GIVEN },
  ],
  steady: [{ count: 150, w: 7, h: 9, maxTier: 2, minRegion: 5, maxRegion: 16, maxSingles: 0.1, maxGiven: GIVEN }],
  tricky: [{ count: 150, w: 8, h: 10, maxTier: 2, minRegion: 5, maxRegion: 22, maxSingles: 0.1, maxGiven: GIVEN }],
  fiendish: [{ count: 150, w: 10, h: 12, maxTier: 3, minRegion: 6, maxRegion: 30, maxSingles: 0.1, maxGiven: GIVEN }],
};

// Daily puzzles, by weekday (0 = Sunday). Gentle on Monday, hardest on Sunday.
const DAILY_PER_DAY = 220;
const DAILY: Spec[] = [
  { count: DAILY_PER_DAY, w: 10, h: 12, maxTier: 3, minRegion: 7, maxRegion: 32, maxSingles: 0.1, maxGiven: GIVEN },
  { count: DAILY_PER_DAY, w: 6, h: 7, maxTier: 1, minRegion: 4, maxRegion: 12, maxSingles: 0.1, maxGiven: GIVEN },
  { count: DAILY_PER_DAY, w: 7, h: 8, maxTier: 2, minRegion: 5, maxRegion: 14, maxSingles: 0.1, maxGiven: GIVEN },
  { count: DAILY_PER_DAY, w: 7, h: 9, maxTier: 2, minRegion: 5, maxRegion: 16, maxSingles: 0.1, maxGiven: GIVEN },
  { count: DAILY_PER_DAY, w: 8, h: 10, maxTier: 2, minRegion: 5, maxRegion: 20, maxSingles: 0.1, maxGiven: GIVEN },
  { count: DAILY_PER_DAY, w: 9, h: 11, maxTier: 3, minRegion: 6, maxRegion: 24, maxSingles: 0.1, maxGiven: GIVEN },
  { count: DAILY_PER_DAY, w: 10, h: 12, maxTier: 3, minRegion: 6, maxRegion: 28, maxSingles: 0.1, maxGiven: GIVEN },
];

const seen = new Set<string>();

/** Share of shapes that are not plain rectangles: arms, hooks and steps are what make a board fun. */
function winding(w: number, solution: Int16Array, stars: number): number {
  const box = Array.from({ length: stars }, () => ({ x0: 99, x1: -1, y0: 99, y1: -1, n: 0 }));
  solution.forEach((k, c) => {
    const b = box[k];
    const x = c % w;
    const y = Math.floor(c / w);
    b.x0 = Math.min(b.x0, x);
    b.x1 = Math.max(b.x1, x);
    b.y0 = Math.min(b.y0, y);
    b.y1 = Math.max(b.y1, y);
    b.n++;
  });
  return box.filter((b) => b.n !== (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1)).length / stars;
}

function batch(name: string, spec: Spec, sort: boolean): string[] {
  const r = rng(`halfturn:${name}:${spec.w}x${spec.h}`);
  const out: { code: string; score: number; interest: number }[] = [];
  while (out.length < spec.count * pool(spec)) {
    const g = generate(spec, r);
    if (!g) throw new Error(`could not make ${name} ${spec.w}x${spec.h}`);
    const code = encode(g.shape, g.solution);
    if (seen.has(code)) continue;
    seen.add(code);
    const s = g.stats;
    // Longer chains of reasoning, harder steps, and fewer stars per tile all make it harder.
    const score = s.rounds + 4 * s.t2 + 8 * s.t3 + (spec.w * spec.h) / g.shape.stars.length;
    // Share of the board the player actually has to work out.
    let given = 0;
    g.shape.stars.forEach((st, k) => {
      const size = g.solution.filter((v) => v === k).length;
      if (size === coveredCells(spec.w, spec.h, st).length) given += size;
    });
    const open = 1 - given / (spec.w * spec.h);
    out.push({ code, score, interest: open + 1.5 * winding(spec.w, g.solution, g.shape.stars.length) });
  }
  const kept = out
    .map((o, i) => ({ ...o, i }))
    .sort((a, b) => b.interest - a.interest)
    .slice(0, spec.count)
    .sort((a, b) => (sort ? a.score - b.score : a.i - b.i));
  return kept.map((o) => o.code);
}

interface Job {
  name: string;
  spec: Spec;
  sort: boolean;
}

const jobs: Job[] = [
  ...Object.entries(BOOKS).flatMap(([name, specs]) => specs.map((spec) => ({ name, spec, sort: true }))),
  ...DAILY.map((spec, day) => ({ name: `daily${day}`, spec, sort: false })),
];

const OUT = new URL('./out/', import.meta.url);
const arg = process.argv.indexOf('--job');
if (arg > 0) {
  const i = Number(process.argv[arg + 1]);
  const j = jobs[i];
  writeFileSync(new URL(`job-${i}.json`, OUT), JSON.stringify(batch(j.name, j.spec, j.sort)));
} else {
  mkdirSync(OUT, { recursive: true });
  const t0 = performance.now();
  const run = promisify(execFile);
  const cost = (j: Job) => j.spec.count * (j.spec.w * j.spec.h) ** 2;
  const queue = jobs.map((_, i) => i).sort((a, b) => cost(jobs[a]) - cost(jobs[b])); // pop() takes the biggest first
  const workers = Array.from({ length: 9 }, async () => {
    for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
      await run(process.execPath, [new URL(import.meta.url).pathname, '--job', String(i)], { maxBuffer: 1 << 26 });
      console.log(`${jobs[i].name} ${jobs[i].spec.w}x${jobs[i].spec.h} done, ${Math.round((performance.now() - t0) / 1000)}s`);
    }
  });
  await Promise.all(workers);
  const result = jobs.map((_, i) => JSON.parse(readFileSync(new URL(`job-${i}.json`, OUT), 'utf8')) as string[]);
  const books: Record<string, string[]> = {};
  jobs.forEach((j, i) => {
    if (!j.name.startsWith('daily')) books[j.name] = [...(books[j.name] ?? []), ...result[i]];
  });
  const daily = DAILY.map((_, d) => result[jobs.findIndex((j) => j.name === `daily${d}`)]);
  const lines = [
    '// Generated by tools/gen.ts. Do not edit by hand.',
    '// Each string is one puzzle; see src/core/codec.ts for the format.',
    '',
    `export const BOOKS: Record<string, string[]> = ${JSON.stringify(books, null, 1)};`,
    '',
    '/** Daily puzzles by weekday, 0 = Sunday. */',
    `export const DAILY: string[][] = ${JSON.stringify(daily, null, 1)};`,
    '',
  ];
  writeFileSync(new URL('../src/data/puzzles.ts', import.meta.url), lines.join('\n'));
  console.log('all done');
}
