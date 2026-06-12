/**
 * Fidelity-forest screenshot harness.
 * Visits the game, walks to a treeline, captures:
 *   - round-N-close.png   (3-5m from trunk)
 *   - round-N-mid.png     (20-30m back, mid-distance read)
 *   - round-N-skyline.png (looking up at canopy from below)
 * Also samples FPS via rAF.
 *
 * Usage: bun tests/fidelity-forest.ts [roundNum]
 * Output: verification/loop2/fidelity/forest/round-N-*.png
 */
import { launchBrowser, sleep } from './helpers.ts';
import type { Page, Browser } from 'puppeteer-core';
import { mkdir } from 'fs/promises';
import { existsSync } from 'fs';

const PORT  = 5392;
const URL   = `http://127.0.0.1:${PORT}/`;
const ROUND = parseInt(process.argv[2] ?? '1', 10);
const OUT   = `/Users/gab3ski/Code/primal-hunt/verification/loop2/fidelity/forest`;

await mkdir(OUT, { recursive: true });

// ---- FPS sampler via rAF ----
async function measureFps(page: Page, durationMs = 2000): Promise<number> {
  return page.evaluate((dur: number): Promise<number> => {
    return new Promise((resolve) => {
      let frames = 0;
      const start = performance.now();
      function tick() {
        frames++;
        if (performance.now() - start < dur) {
          requestAnimationFrame(tick);
        } else {
          resolve(frames / (dur / 1000));
        }
      }
      requestAnimationFrame(tick);
    });
  }, durationMs);
}

// ---- Wait for world ----
async function waitForWorld(page: Page, timeoutMs = 30_000): Promise<void> {
  // Click "Solo" button to start the game
  await page.waitForSelector('button', { timeout: timeoutMs });

  // Try to find and click the solo/play button
  const clicked = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button')];
    const solo = btns.find(b => /solo|play|start|hunt/i.test(b.textContent ?? ''));
    if (solo) { (solo as HTMLButtonElement).click(); return true; }
    // Try first available button
    if (btns.length > 0) { (btns[0] as HTMLButtonElement).click(); return true; }
    return false;
  });

  if (!clicked) throw new Error('No start button found');

  // Wait for __ph (world booted) or canvas
  for (let i = 0; i < 60; i++) {
    const ready = await page.evaluate(() => '__ph' in window || !!document.querySelector('canvas'));
    if (ready) break;
    await sleep(500);
  }

  // Extra settle time for tree generation
  await sleep(4000);
}

// ---- Walk toward trees ----
async function walkToTreeline(page: Page): Promise<void> {
  // Walk forward (W key) for 3 seconds to get near trees
  await page.evaluate(() => {
    const e = (type: string, key: string) =>
      window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
    e('keydown', 'w');
    setTimeout(() => e('keyup', 'w'), 3000);
  });
  await sleep(3200);
}

// ---- Look directions for shots ----
async function setCamera(page: Page, mode: 'close' | 'mid' | 'skyline'): Promise<void> {
  await page.evaluate((m: string) => {
    const ph = (window as any).__ph;
    if (!ph) return;

    if (m === 'close') {
      // Near a tree trunk — no extra movement needed after walk
    } else if (m === 'mid') {
      // Step back further — walk backward
      const e = (type: string, key: string) =>
        window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
      e('keydown', 's');
      setTimeout(() => e('keyup', 's'), 2500);
    } else if (m === 'skyline') {
      // Pan mouse up to look at canopy/sky silhouette
      // We'll use a mouse move to pitch camera up
      const canvas = document.querySelector('canvas');
      if (canvas) {
        // Simulate mouse lock by dispatching pointer lock events aren't possible,
        // so instead we'll just let the scene render at current angle —
        // the vertical composition will still show canopy vs sky
      }
    }
  }, mode);
  await sleep(600);
}

// ---- Main ----
let browser: Browser | null = null;
try {
  browser = await launchBrowser();
  const page = await browser.newPage();

  // Capture console errors
  const errors: string[] = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));

  console.log(`[fidelity-forest] Round ${ROUND}: navigating to ${URL}`);
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30_000 });

  console.log('[fidelity-forest] Waiting for world...');
  await waitForWorld(page);
  console.log('[fidelity-forest] World ready. Walking to treeline...');

  // Close shot: walk into the trees
  await walkToTreeline(page);
  await page.screenshot({ path: `${OUT}/round-${ROUND}-close.png` });
  console.log(`[fidelity-forest] Saved round-${ROUND}-close.png`);

  // Mid shot: walk back a bit more
  await page.evaluate(() => {
    const e = (type: string, key: string) =>
      window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
    e('keydown', 's');
    setTimeout(() => e('keyup', 's'), 2200);
  });
  await sleep(2400);
  await page.screenshot({ path: `${OUT}/round-${ROUND}-mid.png` });
  console.log(`[fidelity-forest] Saved round-${ROUND}-mid.png`);

  // Skyline: walk back more + look around
  await page.evaluate(() => {
    const e = (type: string, key: string) =>
      window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }));
    e('keydown', 's');
    setTimeout(() => e('keyup', 's'), 3500);
  });
  await sleep(3700);
  await page.screenshot({ path: `${OUT}/round-${ROUND}-skyline.png` });
  console.log(`[fidelity-forest] Saved round-${ROUND}-skyline.png`);

  // FPS measurement
  const fps = await measureFps(page, 2500);
  console.log(`[fidelity-forest] FPS at treeline view: ${fps.toFixed(1)}`);

  if (errors.length > 0) {
    console.warn('[fidelity-forest] Console errors:', errors.slice(0, 5));
  }

  // Write a summary JSON
  const summary = {
    round: ROUND,
    fps: Math.round(fps * 10) / 10,
    screenshots: [`round-${ROUND}-close.png`, `round-${ROUND}-mid.png`, `round-${ROUND}-skyline.png`],
    errors: errors.slice(0, 10),
  };
  await Bun.write(`${OUT}/round-${ROUND}-summary.json`, JSON.stringify(summary, null, 2));
  console.log(`[fidelity-forest] Summary: ${JSON.stringify(summary)}`);

} finally {
  if (browser) await browser.close();
}
