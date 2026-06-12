/**
 * CRITIC-FINAL tour harness.
 * Captures 10 standard shots from port 5397 (already running, dist-fid-critic).
 * Matches round-1 tour angles for direct before/after comparison.
 * Output: verification/loop2/fidelity/critic/final/
 */
import { launchBrowser, sleep } from './helpers.ts';
import type { Page, Browser } from 'puppeteer-core';
import { mkdir } from 'fs/promises';

const PORT = 5397;
const URL  = `http://127.0.0.1:${PORT}/`;
const OUT  = `/Users/gab3ski/Code/primal-hunt/verification/loop2/fidelity/critic/final`;

await mkdir(OUT, { recursive: true });

async function measureFps(page: Page, durationMs = 1500): Promise<number> {
  return page.evaluate((dur: number): Promise<number> => {
    return new Promise((resolve) => {
      let frames = 0;
      const start = performance.now();
      function tick() {
        frames++;
        if (performance.now() - start < dur) requestAnimationFrame(tick);
        else resolve(frames / (dur / 1000));
      }
      requestAnimationFrame(tick);
    });
  }, durationMs);
}

async function waitForWorld(page: Page): Promise<void> {
  await page.waitForSelector('button', { timeout: 20_000 });

  // Step 1: Find and click the "THE HUNT" mode card (ph-card containing "THE HUNT" title)
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ph-card')];
    const huntCard = cards.find(c => /THE HUNT/i.test(c.querySelector('.ph-card-title')?.textContent ?? ''));
    if (huntCard) (huntCard as HTMLButtonElement).click();
  });
  await sleep(500);

  // Step 2: Click "HUNT ALONE" primary action button
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button')];
    const solo = btns.find(b => /HUNT ALONE/i.test(b.textContent ?? ''));
    if (solo) { (solo as HTMLButtonElement).click(); return; }
    const primary = document.querySelector<HTMLButtonElement>('.ph-btn-primary');
    if (primary) { primary.click(); return; }
  });

  // Wait for __ph.terrain (world loaded)
  for (let i = 0; i < 120; i++) {
    const ready = await page.evaluate(() => '__ph' in window && (window as any).__ph.terrain != null);
    if (ready) break;
    await sleep(500);
  }
  // Settle: entities, terrain, postfx, mist init
  await sleep(8000);
}

/** Set camera to exact position + yaw + pitch via __ph internals */
async function setCamera(page: Page, opts: {
  x?: number; y?: number; z?: number;
  yaw?: number;   // radians, 0=north, π=south (sun is at ~205° = Math.PI*1.14)
  pitch?: number; // radians, negative = look down
}): Promise<void> {
  await page.evaluate((o) => {
    const ph = (window as any).__ph;
    if (!ph) return;
    // Position
    if (o.x !== undefined || o.z !== undefined) {
      try {
        const pos = ph.player?.position ?? ph.camera?.position;
        if (pos) {
          if (o.x !== undefined) pos.x = o.x;
          if (o.y !== undefined) pos.y = o.y;
          if (o.z !== undefined) pos.z = o.z;
        }
      } catch(e) { /* may fail if player not accessible */ }
    }
    // Camera orientation via controls
    try {
      const ctrl = ph.controls ?? ph.camera?.userData?.controls;
      if (ctrl && o.yaw !== undefined) ctrl.yaw = o.yaw;
      if (ctrl && o.pitch !== undefined) ctrl.pitch = o.pitch;
    } catch(e) { /* */ }
  }, opts);
  await sleep(600);
}

async function shot(page: Page, name: string): Promise<void> {
  await sleep(400);
  await page.screenshot({ path: `${OUT}/${name}` });
  console.log(`  captured ${name}`);
}

async function run() {
  const browser: Browser = await launchBrowser();
  const page = await browser.newPage();

  // ---- SHOT 00: Timeout state (before world boots — captures UI/overlay) ----
  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30_000 });
  await sleep(1500);
  await shot(page, '00-timeout-state.png');

  // Boot world
  await waitForWorld(page);

  // ---- SHOT 01: Spawn Vista — default boot yaw, wide steppe view ----
  await setCamera(page, { yaw: Math.PI * 1.14, pitch: -0.05 });
  await shot(page, '01-spawn-vista.png');

  // ---- SHOT 02: Treeline Close — face north (treeline direction from spawn) ----
  await setCamera(page, { yaw: 0, pitch: 0 });
  await shot(page, '02-treeline-close.png');

  // ---- SHOT 03: Lake Shore — walk south toward ice basin, face north across lake ----
  await setCamera(page, { x: -30, z: 310, y: 3, yaw: Math.PI, pitch: -0.03 });
  await shot(page, '03-lake-shore.png');

  // ---- SHOT 04: Sun-Facing Field — face sun direction SSW ----
  await setCamera(page, { x: 0, z: 0, y: 3, yaw: Math.PI * 1.14, pitch: 0 });
  await shot(page, '04-sun-field.png');

  // ---- SHOT 05: Anti-Sun — face NNE (back to sun, herd path direction) ----
  await setCamera(page, { x: 0, z: 0, y: 3, yaw: 0.2, pitch: 0 });
  await shot(page, '05-anti-sun.png');

  // ---- SHOT 06: Down at Feet — look down at ground detail ----
  await setCamera(page, { x: 5, z: 5, y: 2.5, yaw: Math.PI * 1.14, pitch: -1.0 });
  await shot(page, '06-feet.png');

  // ---- SHOT 07: Herd Path — face toward mammoth spawn area (130,-100) ----
  await setCamera(page, { x: 80, z: -60, y: 4, yaw: Math.PI * 1.14, pitch: -0.05 });
  await shot(page, '07-herd-path.png');

  // ---- SHOT 08: Camp Turn-Around — face camp from beyond, warm fire area ----
  await setCamera(page, { x: 10, z: 25, y: 3, yaw: 0, pitch: -0.08 });
  await shot(page, '08-camp.png');

  // ---- SHOT 09: Skyline Pan — wide sky/mountain shot, looking slightly up ----
  await setCamera(page, { x: 0, z: 0, y: 4, yaw: Math.PI * 0.8, pitch: 0.12 });
  await shot(page, '09-skyline.png');

  // ---- SHOT 10: Walking toward lake at {294, 46} — 8s walk ----
  // Set position near the second ice basin approach
  await setCamera(page, { x: 294, z: 20, y: 3, yaw: Math.PI * 1.5, pitch: -0.03 });
  await sleep(300);
  // Simulate 8s of forward movement
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true })), 8000);
  });
  await sleep(8200);
  await shot(page, '10-lake-walk.png');

  const fps = await measureFps(page);
  console.log(`\n  FPS at end of tour: ${fps.toFixed(0)}`);

  await browser.close();
  console.log(`\n✓ All 11 critic-final shots saved to ${OUT}`);
  console.log(`  FPS: ${fps.toFixed(0)}`);
}

run().catch((err) => {
  console.error('CRITIC-FINAL ERROR:', err);
  process.exit(1);
});
