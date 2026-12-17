// Screenshots the icon page into PNGs. Needs `npm run dev` on port 5350.
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1024, height: 1024, deviceScaleFactor: 1 });
for (const [q, out] of [
  ['', 'tools/icon/icon-1024.png'],
  ['?dark=1', 'tools/icon/icon-dark-1024.png'],
] as const) {
  await page.goto(`http://localhost:5350/icon.html${q}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('body[data-ready="1"]');
  const el = await page.$('#c');
  await el!.screenshot({ path: out });
}
await browser.close();
for (const [size, name] of [
  [180, 'public/apple-touch-icon.png'],
  [64, 'public/favicon.png'],
] as const) {
  execFileSync('sips', ['-z', String(size), String(size), 'tools/icon/icon-1024.png', '--out', name]);
}
console.log('icon done');
