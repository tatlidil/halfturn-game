// End-to-end test through the real interface in headless Chrome at phone size.
// The app has no test hooks: this script reads the puzzles from the source,
// works out where each tile is on the canvas, and taps like a player would.
//
//   npm run build && npx vite preview --port 5351 --strictPort &
//   node tools/e2e/play.ts            (HT_URL overrides the address)

import puppeteer, { type Page } from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { bookPuzzle, dailyPuzzle, dayNumber } from '../../src/core/catalog.ts';
import { TUTORIAL } from '../../src/core/tutorial.ts';
import { coveredCells, twin } from '../../src/core/grid.ts';
import type { Puzzle } from '../../src/core/codec.ts';

const URL = process.env.HT_URL ?? 'http://127.0.0.1:5351/';
const SHOTS = new globalThis.URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const errors: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(ok: unknown, what: string) {
  if (ok) console.log(`  ok  ${what}`);
  else {
    failures++;
    console.log(`  FAIL ${what}`);
  }
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width: 402, height: 874, deviceScaleFactor: 2, isMobile: true, hasTouch: false });
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + (e as Error).message));

async function shot(name: string) {
  await page.screenshot({ path: `${SHOTS}${name}.png` });
}

async function clickText(text: string, sel = 'button') {
  const ok = await page.evaluate(
    (text, sel) => {
      const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.innerText.trim().includes(text) && !e.closest('.to-left, .to-right'));
      el?.click();
      return !!el;
    },
    text,
    sel,
  );
  if (!ok) throw new Error(`no ${sel} with "${text}"`);
  await sleep(380);
}

/** Centre of tile `c` on screen, using the same layout rule as BoardView.resize. */
async function tileAt(p: Puzzle, c: number): Promise<[number, number]> {
  const r = await page.evaluate(() => {
    const cv = [...document.querySelectorAll<HTMLCanvasElement>('canvas.board')].pop()!;
    const b = cv.getBoundingClientRect();
    return { x: b.left, y: b.top, w: b.width, h: b.height };
  });
  const cell = Math.floor(Math.min((r.w - 8) / p.w, (r.h - 8) / p.h, 76));
  const ox = Math.round((r.w - cell * p.w) / 2);
  const oy = Math.round((r.h - cell * p.h) / 2);
  return [r.x + ox + (c % p.w) * cell + cell / 2, r.y + oy + Math.floor(c / p.w) * cell + cell / 2];
}

async function tap(p: Puzzle, c: number) {
  const [x, y] = await tileAt(p, c);
  await page.mouse.click(x, y);
  await sleep(15);
}

/** Paints the answer tile by tile: pick up each star, then tap every tile of its shape once. */
async function solveByTapping(p: Puzzle, skipStar = -1) {
  const painted = new Set<number>(p.stars.flatMap((s) => coveredCells(p.w, p.h, s)));
  for (let k = 0; k < p.stars.length; k++) {
    if (k === skipStar) continue;
    const cells = [...p.solution.keys()].filter((c) => p.solution[c] === k);
    await tap(p, coveredCells(p.w, p.h, p.stars[k])[0]);
    for (const c of cells) {
      if (painted.has(c)) continue;
      await tap(p, c);
      painted.add(c);
      painted.add(twin(p.w, p.h, c, p.stars[k]));
    }
  }
}

async function sheetOpen(): Promise<boolean> {
  return page.evaluate(() => !!document.querySelector('.sheet.open'));
}

async function waitFor(fn: () => Promise<boolean>, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
}

const store = () => page.evaluate(() => ({ ...localStorage }));

async function goBack() {
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll<HTMLElement>('.screen:not(.to-left):not(.to-right) .bar .iconbtn[aria-label="Back"]')];
    btns.pop()?.click();
  });
  await sleep(380);
}

/** A star whose shape is more than its own tiles, so leaving it out leaves the board unsolved. */
const openStar = (p: Puzzle) =>
  p.stars.findIndex((s, k) => [...p.solution].filter((v) => v === k).length > coveredCells(p.w, p.h, s).length);

// ---------------------------------------------------------------------------
console.log('first launch: the lesson');
await page.goto(URL, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
check(await page.evaluate(() => document.querySelector('.howto') !== null), 'lesson opens on first launch');
await shot('01-lesson');
for (let i = 0; i < TUTORIAL.length; i++) {
  const p = TUTORIAL[i];
  // The first lesson holds the star for you: tapping its core would drop it, so start with a plain tap.
  await solveByTapping(p);
  const advanced = await waitFor(async () =>
    i + 1 < TUTORIAL.length
      ? page.evaluate((n) => document.querySelectorAll('.dots span.on')[0] === document.querySelectorAll('.dots span')[n], i + 1)
      : page.evaluate(() => !!document.querySelector('.howto-end')),
  );
  check(advanced, `lesson ${i + 1} solved and moved on`);
  await sleep(500); // let the next board slide into place
}
await shot('02-lesson-done');
check(await page.evaluate(() => document.querySelectorAll('.howto-end .rules li').length === 3), 'lesson ends with the three rules');
await clickText('Start playing');
check(await page.evaluate(() => !!document.querySelector('.home')), 'home after the lesson');
await shot('03-home');

// ---------------------------------------------------------------------------
console.log('a book puzzle, solved by tapping');
await clickText('Gentle', '.row-item');
await shot('04-book');
await page.evaluate(() => (document.querySelector('.tile') as HTMLElement).click());
await sleep(500);
const g1 = bookPuzzle('gentle', 0);
await solveByTapping(g1);
check(await waitFor(sheetOpen), 'solved sheet appears');
await shot('05-solved');
const s1 = await store();
check(JSON.parse(s1['ht.records'] ?? '{}')['gentle-1'], 'solve recorded');
check(!JSON.parse(s1['ht.saves'] ?? '{}')['gentle-1'], 'save dropped after solve');
await clickText('Next puzzle');
check(await page.evaluate(() => document.querySelector('.bar-title')?.textContent?.includes('2')), 'next puzzle opens');

// ---------------------------------------------------------------------------
console.log('progress survives a reload, undo and restart work');
const g2 = bookPuzzle('gentle', 1);
const k2 = openStar(g2);
await solveByTapping(g2, k2);
await sleep(200);
const before = JSON.parse((await store())['ht.saves'] ?? '{}')['gentle-2'];
check(before && before.o.includes('-'), 'board in progress is saved');
await page.reload({ waitUntil: 'networkidle0' });
await clickText('Gentle', '.row-item');
await page.evaluate(() => (document.querySelectorAll('.tile')[1] as HTMLElement).click());
await sleep(400);
const restored = JSON.parse((await store())['ht.saves'] ?? '{}')['gentle-2'];
check(restored && restored.o === before.o, 'saved board restored');
// Undo after a fresh change.
const cells0 = [...g2.solution.keys()].filter((c) => g2.solution[c] === k2);
const cover2 = coveredCells(g2.w, g2.h, g2.stars[k2]);
const loose = cells0.find((c) => !cover2.includes(c));
if (loose !== undefined) {
  const core0 = cover2[0];
  await tap(g2, core0);
  await tap(g2, loose);
  await sleep(150);
  await clickText('Undo');
  const afterUndo = JSON.parse((await store())['ht.saves'] ?? '{}')['gentle-2'];
  check(afterUndo && afterUndo.o === before.o, 'undo returns the board to how it was');
}
await clickText('Restart');
await shot('06-restart-ask');
await clickText('Clear', '.modal button');
await sleep(200);
const cleared = JSON.parse((await store())['ht.saves'] ?? '{}')['gentle-2'];
check(!cleared || cleared.o.split('').filter((ch: string) => ch !== '-').length < before.o.split('').filter((ch: string) => ch !== '-').length, 'restart clears the board');

// ---------------------------------------------------------------------------
console.log('hints alone can finish a puzzle');
for (let i = 0; i < 400 && !(await sheetOpen()); i++) {
  await clickText('Hint');
}
check(await sheetOpen(), 'hints finish the board');
check(await page.evaluate(() => /hint/i.test(document.querySelector('.sheet-line')?.textContent ?? '')), 'sheet counts the hints');
await shot('07-hinted');
await clickText('Back');
await goBack();

// ---------------------------------------------------------------------------
console.log('today');
const today = dailyPuzzle(dayNumber(new Date()));
await page.evaluate(() => (document.querySelector('.today') as HTMLElement).click());
await sleep(400);
await shot('08-daily-open');
await solveByTapping(today);
check(await waitFor(sheetOpen), 'daily solved');
check(await page.evaluate(() => [...document.querySelectorAll('.sheet button')].some((b) => b.textContent?.includes('Share'))), 'daily offers sharing');
await shot('09-daily-solved');
await clickText('Done');
check(await page.evaluate(() => document.querySelector('.today .pill')?.classList.contains('done')), 'home shows today as solved');

// ---------------------------------------------------------------------------
console.log('rules and the lesson stay one tap away');
await page.evaluate(() => (document.querySelector('.today') as HTMLElement).click());
await sleep(500);
await clickText('Rules', '.tool');
check(await page.evaluate(() => document.querySelectorAll('.modal .rules li').length === 3), 'rules open from a puzzle');
await clickText('Show me', '.modal button');
await sleep(300);
check(await page.evaluate(() => !!document.querySelector('.howto .lesson-title')), 'lesson opens from the rules');
await clickText('Skip');
check(await page.evaluate(() => !!document.querySelector('.screen:not(.to-left):not(.to-right) canvas.board') && !document.querySelector('.howto:not(.to-right)')), 'skip goes back to the puzzle');
await goBack();
await page.evaluate(() => (document.querySelector('.bar .iconbtn[aria-label="How to play"]') as HTMLElement).click());
await sleep(400);
check(await page.evaluate(() => !!document.querySelector('.howto')), 'lesson opens from home');
await clickText('Skip');

// ---------------------------------------------------------------------------
console.log('settings');
await page.evaluate(() => (document.querySelector('.bar .iconbtn[aria-label="Settings"]') as HTMLElement).click());
await sleep(400);
await clickText('Dark', '.look');
check(await page.evaluate(() => document.documentElement.dataset.theme === 'dark'), 'dark theme applies');
await shot('10-settings-dark');
await clickText('Night', '.look');
check(
  await page.evaluate(() => document.documentElement.dataset.theme === 'night' && getComputedStyle(document.querySelector('.screen')!).backgroundImage.includes('gradient')),
  'night theme applies, with its sky',
);
check(JSON.parse((await store())['ht.settings'] ?? '{}').theme === 'night', 'night theme is saved');
await page.reload({ waitUntil: 'networkidle0' });
check(await page.evaluate(() => document.documentElement.dataset.theme === 'night'), 'night theme survives a restart');
await page.evaluate(() => (document.querySelector('.bar .iconbtn[aria-label="Settings"]') as HTMLElement).click());
await sleep(400);
check(await page.evaluate(() => document.querySelector('.look.on')?.getAttribute('aria-checked') === 'true'), 'picker marks the chosen look');
await shot('11-settings-night');
await clickText('Erase all progress');
await clickText('Erase', '.modal button');
check(!JSON.parse((await store())['ht.records'] ?? '{}')['gentle-1'], 'erase clears records');
await clickText('Light', '.look');

// ---------------------------------------------------------------------------
console.log('a damaged store does not break the game');
await page.evaluate(() => {
  localStorage.setItem('ht.records', '{"gentle-1":{"best":"x"},"__proto__":{"best":1,"hints":0,"at":1}}');
  localStorage.setItem('ht.saves', '{"gentle-3":{"o":"zzzz","t":5,"h":0,"u":1},"bad":42}');
  localStorage.setItem('ht.settings', '"nonsense"');
  localStorage.setItem('ht.flags', '{"x":1}');
});
await page.reload({ waitUntil: 'networkidle0' });
check(await page.evaluate(() => !!document.querySelector('.home, .howto')), 'app still opens');
if (await page.evaluate(() => !!document.querySelector('.howto'))) await clickText('Skip');
await clickText('Gentle', '.row-item');
await page.evaluate(() => (document.querySelectorAll('.tile')[2] as HTMLElement).click());
await sleep(400);
check(await page.evaluate(() => !!document.querySelector('canvas.board')), 'puzzle with a broken save opens clean');

console.log('');
check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
if (failures) {
  console.log(`${failures} check(s) failed`);
  process.exit(1);
}
console.log('all end-to-end checks passed');
