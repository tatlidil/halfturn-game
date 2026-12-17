// Quick looks at every screen in every theme, for checking the design by eye.
//   npm run dev &   (or HT_URL=http://127.0.0.1:5351/ against a preview build)
//   node tools/look/snap.ts [out-dir] [width] [height]

import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { bookPuzzle, dailyPuzzle, dayNumber } from '../../src/core/catalog.ts';
import { packOwners, type Puzzle } from '../../src/core/codec.ts';
import { coveredCells } from '../../src/core/grid.ts';

const URL = process.env.HT_URL ?? 'http://127.0.0.1:5350/';
const OUT = process.argv[2] ?? new globalThis.URL('../out/look/', import.meta.url).pathname;
const W = Number(process.argv[3] ?? 390);
const H = Number(process.argv[4] ?? 844);
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = Date.now();
const today = dayNumber(new Date());

function partial(p: Puzzle, keep: (k: number) => boolean): string {
  const cover = new Set(p.stars.flatMap((s) => coveredCells(p.w, p.h, s)));
  return packOwners(Array.from(p.solution, (k, c) => (keep(k) || cover.has(c) ? k : -1)));
}
const recs = (ids: string[]) => Object.fromEntries(ids.map((id, i) => [id, { best: 90_000 + i * 7000, hints: 0, at: now }]));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: true });

async function open(theme: string, extra: Record<string, unknown> = {}) {
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.evaluate((s) => {
    localStorage.clear();
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
  }, {
    'ht.flags': ['howto'],
    'ht.settings': { sound: false, haptics: false, timer: true, theme },
    'ht.records': { ...recs(Array.from({ length: 23 }, (_, i) => `gentle-${i + 1}`)), ...recs([1, 2, 3].map((d) => `d${today - d}`)) },
    ...extra,
  });
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(250);
}
const click = async (sel: string, text = '') => {
  await page.evaluate((sel, text) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.innerText.includes(text))?.click(), sel, text);
  await sleep(450);
};
const snap = (n: string) => page.screenshot({ path: `${OUT}${n}.png` });

for (const theme of (process.env.HT_THEMES ?? 'light,dark,night').split(',')) {
  const p = dailyPuzzle(today);
  await open(theme, { 'ht.saves': { [p.id]: { o: partial(p, (k) => k % 2 === 0), t: 74_000, h: 0, u: now } } });
  await snap(`${theme}-1-home`);
  await click('.today');
  await sleep(200);
  await snap(`${theme}-2-game`);
  await open(theme);
  await click('.row-item', 'Gentle');
  await snap(`${theme}-3-book`);
  await open(theme);
  await page.evaluate(() => (document.querySelector('.bar .iconbtn') as HTMLElement | null)?.click());
  await click('.bar .iconbtn[aria-label="Settings"]');
  await snap(`${theme}-4-settings`);
  // A finished book board with the sheet up.
  const b = bookPuzzle('gentle', 30);
  await open(theme, { 'ht.saves': { [b.id]: { o: packOwners(b.solution), t: 61_000, h: 1, u: now } } });
  await click('.row-item', 'Gentle');
  await page.evaluate(() => (document.querySelectorAll('.tile')[30] as HTMLElement).click());
  await sleep(3200);
  await snap(`${theme}-5-solved`);
  await open(theme, { 'ht.flags': [] });
  await snap(`${theme}-6-howto`);
}
await browser.close();
