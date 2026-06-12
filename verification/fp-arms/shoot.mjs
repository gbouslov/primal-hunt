// FP-arm screenshot harness — drives /fparms.html headless, swaps weapons, shoots.
// Run: node verification/fp-arms/shoot.mjs  (vite must be up on :5381)
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAGE_URL = 'http://127.0.0.1:5381/fparms.html';
const OUT = dirname(fileURLToPath(import.meta.url)) + '/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
});
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(PAGE_URL, { waitUntil: 'networkidle2', timeout: 30000 });
await page.waitForFunction(() => '__fparms' in window, { timeout: 10000 });
await sleep(1200); // let the rig settle into the carry pose

// ---- grip checks: carry pose, lifted framing, three weapons ----
for (const w of ['spear', 'atlatl', 'sling']) {
  await page.evaluate((k) => window.__fparms.set(k), w);
  await sleep(900); // pose blend + a few frames
  await page.screenshot({ path: `${OUT}${w}.png` });
  console.log(`shot ${w}.png`);
}

// ---- 3-frame throw sequence: spear, LIVE framing (no demo lift) ----
await page.evaluate(() => { window.__fparms.set('spear'); window.__fparms.setLift(false); });
await page.evaluate(() => window.__fparms.setState('windup'));
await sleep(900); // fully cocked
await page.screenshot({ path: `${OUT}throw-windup.png` });
console.log('shot throw-windup.png');
await page.evaluate(() => window.__fparms.setState('release'));
await sleep(70); // mid-snap (~2 blend frames at rate 30)
await page.screenshot({ path: `${OUT}throw-release.png` });
console.log('shot throw-release.png');
await sleep(250); // settled follow-through
await page.screenshot({ path: `${OUT}throw-followthrough.png` });
console.log('shot throw-followthrough.png');

// ---- aim pose check: spear, LIVE framing ----
await page.evaluate(() => window.__fparms.setState('aim'));
await sleep(900);
await page.screenshot({ path: `${OUT}aim-spear.png` });
console.log('shot aim-spear.png');

console.log(errors.length ? `ERRORS: ${errors.slice(0, 5).join(' | ')}` : 'no console errors');
await browser.close();
