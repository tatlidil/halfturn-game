// The lesson, step by step, in one theme: ghost finger, twin tip, end card, rules box.
//   node tools/look/howto.ts [out-dir] [width] [height] [theme]

import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { TUTORIAL } from '../../src/core/tutorial.ts';
import { coveredCells, twin } from '../../src/core/grid.ts';
import type { Puzzle } from '../../src/core/codec.ts';

const URL = process.env.HT_URL ?? 'http://127.0.0.1:5350/';
const OUT = process.argv[2] ?? new globalThis.URL('../out/howto/', import.meta.url).pathname;
const W = Number(process.argv[3] ?? 390);
const H = Number(process.argv[4] ?? 844);
const THEME = process.argv[5] ?? 'light';
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: true });
await page.goto(URL, { waitUntil: 'networkidle0' });
await page.evaluate((th) => {
  localStorage.clear();
  localStorage.setItem('ht.settings', JSON.stringify({ sound: false, haptics: false, timer: true, theme: th }));
}, THEME);
await page.reload({ waitUntil: 'networkidle0' });
const snap = (n: string) => page.screenshot({ path: `${OUT}${THEME}-${n}.png` });

async function tile(p: Puzzle, c: number): Promise<[number, number]> {
  const r = await page.evaluate(() => {
    const b = [...document.querySelectorAll('canvas.board')].pop()!.getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  });
  const cell = Math.floor(Math.min((r.w - 8) / p.w, (r.h - 8) / p.h, 76));
  return [r.x + Math.round((r.w - cell * p.w) / 2) + ((c % p.w) + 0.5) * cell, r.y + Math.round((r.h - cell * p.h) / 2) + (Math.floor(c / p.w) + 0.5) * cell];
}
async function tap(p: Puzzle, c: number) {
  const [x, y] = await tile(p, c);
  await page.mouse.click(x, y);
  await sleep(20);
}
async function solve(p: Puzzle, already: number[] = []) {
  const done = new Set([...p.stars.flatMap((s) => coveredCells(p.w, p.h, s)), ...already]);
  for (let k = 0; k < p.stars.length; k++) {
    await tap(p, coveredCells(p.w, p.h, p.stars[k])[0]);
    for (const c of [...p.solution.keys()].filter((c) => p.solution[c] === k)) {
      if (done.has(c)) continue;
      await tap(p, c);
      done.add(c);
      done.add(twin(p.w, p.h, c, p.stars[k]));
    }
  }
}

await sleep(1900);
await snap('1-demo');
await tap(TUTORIAL[0], 1);
await sleep(300);
await snap('2-twin');
await solve(TUTORIAL[0], [1, 7]);
await sleep(3200);
for (let i = 0; i < 4; i++) {
  await sleep(700);
  await snap(`3-step2-${i}`);
}
await solve(TUTORIAL[1]);
await sleep(4500);
await snap('4-step3');
await solve(TUTORIAL[2]);
await sleep(4000);
await snap('5-end');
await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.howto-end button')].pop()?.click());
await sleep(500);
await page.evaluate(() => (document.querySelector('.today') as HTMLElement).click());
await sleep(700);
await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tool')].pop()?.click());
await sleep(400);
await snap('6-rules');
await browser.close();
