// World-clutter pass verifier — captures before/after screenshots at spawn
// facing tufts, dead trees, and camp fire. Run: bun tests/verify-world-clutter.ts
// NOTE: "before" screenshots only exist if this script was run before the fix.
// In practice we run after the fix to confirm all three eyesores are gone.

import type { Browser, Page } from 'puppeteer-core';
import { launchBrowser, startDevServer, sleep, URL_ROOT } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const OUT = path.join(new URL('..', import.meta.url).pathname, 'verification/world-clutter');
fs.mkdirSync(OUT, { recursive: true });

async function bootWorld(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  // Click HUNT ALONE
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    (b as HTMLButtonElement)?.click();
  });
  // Wait for __ph
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 });
  await sleep(4_000); // let world fully settle
  // Hide the click-to-enter overlay
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find((d) => d.textContent?.includes('Click to enter'));
    if (el) el.style.display = 'none';
  });
  return page;
}

async function screenshot(page: Page, label: string): Promise<void> {
  const file = path.join(OUT, `${label}.png`);
  await page.screenshot({ path: file, type: 'png' });
  console.log(`  saved: ${file}`);
}

async function setCamera(page: Page, yaw: number, pitch: number): Promise<void> {
  await page.evaluate((y, p) => {
    const ph = (window as any).__ph;
    ph.player.yaw = y;
    ph.player.pitch = p;
  }, yaw, pitch);
  await sleep(300);
}

async function readFps(page: Page): Promise<number> {
  let fps = 0;
  for (let i = 0; i < 5; i++) {
    fps = Math.max(fps, await page.evaluate(() => (window as any).__ph.engine.fps as number));
    await sleep(400);
  }
  return fps;
}

async function main(): Promise<void> {
  const server = await startDevServer();
  console.log(`vite preview up on ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await bootWorld(browser);
    console.log('world booted');

    // 1. Face the steppe (yaw = 0 = north/+Z direction, tufts visible ahead right)
    //    Player is at ~{0,0,8} facing +Z by default
    await setCamera(page, 0, 0.1);
    await screenshot(page, 'after-tufts-ahead');

    // 2. Face right (yaw = -PI/2 = east) — tufts more visible on the right
    await setCamera(page, -Math.PI / 2, 0.05);
    await screenshot(page, 'after-tufts-east');

    // 3. Face toward dead trees (yaw ~= 0 to see the forest line with trunks)
    await setCamera(page, Math.PI * 0.1, -0.05); // slight up-tilt for better view of treeline
    await screenshot(page, 'after-trees-north');

    // 4. Face the camp fire (fire is at {3,8}, player spawns at ~{0,8})
    //    Look toward east-ish toward fire ring
    await setCamera(page, -Math.PI * 0.15, 0.0);
    await screenshot(page, 'after-campfire-view');

    // 5. Overhead (face down slightly to see ground tint)
    await setCamera(page, 0, 0.4);
    await screenshot(page, 'after-ground-overhead');

    // FPS check
    const fps = await readFps(page);
    console.log(`fps: ${fps}`);
    if (fps >= 55) {
      console.log(`PASS: fps ${fps} >= 55`);
    } else {
      console.log(`FAIL: fps ${fps} < 55 — budget exceeded`);
    }

    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
}

await main();
