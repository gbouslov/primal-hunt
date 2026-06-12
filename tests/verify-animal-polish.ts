// Animal-polish verification: leg fur transition, idle weight-shift, antler lag.
// Captures: leg close-up, idle sway (3 frames × 2 s), antler gallop lag, death fall.
// Run: bun tests/verify-animal-polish.ts

import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { spawn } from 'bun';
import { sleep } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const MAMMOTH_PORT = 5410;
const FAUNA_PORT   = 5411;
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = path.join(ROOT, 'verification/animal-polish');
fs.mkdirSync(OUT, { recursive: true });

async function startVite(port: number): Promise<{ kill: () => void }> {
  spawn(['sh', '-c', `lsof -ti :${port} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const proc = spawn([`${ROOT}node_modules/.bin/vite`, '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return { kill: () => proc.kill() }; } catch { /* up soon */ }
    await sleep(250);
  }
  proc.kill();
  throw new Error(`vite did not start on :${port}`);
}

async function open(browser: Browser, url: string): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 30_000 });
  await sleep(3000); // let fur compile + a few gait cycles
  return page;
}

async function shot(page: Page, label: string): Promise<void> {
  await page.screenshot({ path: path.join(OUT, `${label}.png`), type: 'png' });
  console.log(`  saved ${label}.png`);
}

async function main(): Promise<void> {
  const vite = await startVite(MAMMOTH_PORT);
  console.log(`vite up on :${MAMMOTH_PORT}`);

  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
  });

  try {
    // --- TARGET 1: Leg boot fix ---
    // Backlit camera (matches baseline b-backlit-rim.png) so we see leg fur transition
    let p = await open(browser, `http://127.0.0.1:${MAMMOTH_PORT}/mammoth.html?cam=side&pose=graze`);
    await sleep(1000);
    await shot(p, '01-leg-side-graze');
    await p.close();

    // Head camera = near-orthogonal, legs fully visible
    p = await open(browser, `http://127.0.0.1:${MAMMOTH_PORT}/mammoth.html?cam=gait&pose=graze`);
    await sleep(800);
    await shot(p, '01-leg-gait-closeup');
    await p.close();

    // Backlit (matches baseline exactly)
    p = await open(browser, `http://127.0.0.1:${MAMMOTH_PORT}/mammoth.html?cam=side&pose=walk&speed=0`);
    await sleep(500);
    await shot(p, '01-leg-backlit-idle');
    await p.close();

    // --- TARGET 2: Idle weight-shift (3 frames × 2 s) ---
    p = await open(browser, `http://127.0.0.1:${MAMMOTH_PORT}/mammoth.html?cam=side&pose=graze`);
    await sleep(500);
    await shot(p, '02-idle-sway-t0s');
    await sleep(2000);
    await shot(p, '02-idle-sway-t2s');
    await sleep(2000);
    await shot(p, '02-idle-sway-t4s');
    await p.close();

    // --- TARGET 1+2 combined: fauna demo (:5411) ---
    // Use the fauna demo for the multi-animal view
    const vite2 = await startVite(FAUNA_PORT);
    console.log(`fauna vite up on :${FAUNA_PORT}`);

    try {
      // Fauna demo (if it exists on /fauna.html)
      p = await open(browser, `http://127.0.0.1:${FAUNA_PORT}/fauna.html`);
      await sleep(2000);
      await shot(p, '03-fauna-demo-overall');
      await sleep(3000);
      await shot(p, '03-fauna-demo-3s');
      await p.close();

      // Deer gallop — antler lag should be visible as neck overshoots gait impact
      p = await open(browser, `http://127.0.0.1:${FAUNA_PORT}/fauna.html?species=deer&speed=1`);
      await sleep(800);
      for (let i = 0; i < 4; i++) {
        await shot(p, `04-antler-lag-gallop-f${i}`);
        await sleep(150);
      }
      await p.close();

      // Deer death fall — antler overshoot on impact
      p = await open(browser, `http://127.0.0.1:${FAUNA_PORT}/fauna.html?species=deer&pose=dead`);
      await sleep(500);
      for (let i = 0; i < 3; i++) {
        await shot(p, `04-antler-death-f${i}`);
        await sleep(400);
      }
      await p.close();

      // Wolf lope — mane lag
      p = await open(browser, `http://127.0.0.1:${FAUNA_PORT}/fauna.html?species=wolf&speed=0.8`);
      await sleep(800);
      for (let i = 0; i < 3; i++) {
        await shot(p, `05-wolf-mane-lope-f${i}`);
        await sleep(200);
      }
      await p.close();
    } finally {
      vite2.kill();
    }

  } finally {
    await browser.close().catch(() => {});
    vite.kill();
  }

  console.log(`\nAll shots saved to ${OUT}`);
}

await main();
