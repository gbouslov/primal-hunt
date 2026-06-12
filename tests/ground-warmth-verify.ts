/**
 * Ground warmth verify — round-1 of sun-facing warmth shader verification.
 * Captures sun-facing field, anti-sun shadow side, and spawn vista from port 5394.
 * Output: verification/loop2/fidelity/ground/warmth-round-1-*.png
 */
import { launchBrowser, sleep } from './helpers.ts';
import type { Page, Browser } from 'puppeteer-core';
import { mkdir } from 'fs/promises';

const PORT = 5394;
const URL  = `http://127.0.0.1:${PORT}/`;
const OUT  = `/Users/gab3ski/Code/primal-hunt/verification/loop2/fidelity/ground`;
const ROUND = process.env.ROUND ?? '1';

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
  // Click HUNT ALONE
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button')];
    const solo = btns.find(b => /HUNT ALONE/i.test(b.textContent ?? ''));
    if (solo) { (solo as HTMLButtonElement).click(); return; }
    const primary = document.querySelector<HTMLButtonElement>('.ph-btn-primary');
    if (primary) primary.click();
  });
  // Wait for __ph.terrain
  for (let i = 0; i < 120; i++) {
    const ready = await page.evaluate(() => '__ph' in window && (window as any).__ph.terrain != null);
    if (ready) break;
    await sleep(500);
  }
  await sleep(6000); // settle
}

async function setCamera(page: Page, opts: {
  x?: number; y?: number; z?: number;
  yaw?: number; pitch?: number;
}): Promise<void> {
  await page.evaluate((o) => {
    const ph = (window as any).__ph;
    if (!ph) return;
    try {
      const pos = ph.player?.position ?? ph.camera?.position;
      if (pos) {
        if (o.x !== undefined) pos.x = o.x;
        if (o.y !== undefined) pos.y = o.y;
        if (o.z !== undefined) pos.z = o.z;
      }
    } catch(e) {}
    try {
      const ctrl = ph.controls ?? ph.camera?.userData?.controls;
      if (ctrl && o.yaw !== undefined) ctrl.yaw = o.yaw;
      if (ctrl && o.pitch !== undefined) ctrl.pitch = o.pitch;
    } catch(e) {}
  }, opts);
  await sleep(600);
}

async function shot(page: Page, name: string): Promise<void> {
  await sleep(400);
  const path = `${OUT}/warmth-round-${ROUND}-${name}`;
  await page.screenshot({ path });
  console.log(`  captured ${path}`);
}

async function run() {
  const browser: Browser = await launchBrowser();
  const page = await browser.newPage();

  await page.goto(URL, { waitUntil: 'networkidle0', timeout: 30_000 });
  await sleep(1000);

  await waitForWorld(page);
  console.log('  World loaded.');

  // SHOT 1: Sun-facing field (face SSW toward sun at ~205°)
  await setCamera(page, { x: 0, z: 0, y: 2.5, yaw: Math.PI * 1.14, pitch: -0.05 });
  await shot(page, 'sun-facing-field.png');

  // SHOT 2: Anti-sun (face NNE — back to sun, shadow side)
  await setCamera(page, { x: 0, z: 0, y: 2.5, yaw: 0.2, pitch: -0.05 });
  await shot(page, 'anti-sun.png');

  // SHOT 3: Spawn vista (default boot angle, wide steppe view)
  await setCamera(page, { x: 0, z: 0, y: 3, yaw: Math.PI * 0.9, pitch: -0.05 });
  await shot(page, 'spawn-vista.png');

  // SHOT 4: Down at feet — sun facing, to see warmth on near ground
  await setCamera(page, { x: 5, z: 5, y: 2.0, yaw: Math.PI * 1.14, pitch: -0.9 });
  await shot(page, 'feet-sun-facing.png');

  // SHOT 5: Herd path — sun behind player, ground in shadow
  await setCamera(page, { x: 80, z: -60, y: 4, yaw: 0.2, pitch: -0.05 });
  await shot(page, 'herd-path-anti-sun.png');

  const fps = await measureFps(page);
  console.log(`\n  FPS: ${fps.toFixed(0)}`);

  await browser.close();
  console.log(`\n✓ Warmth round-${ROUND} shots saved to ${OUT}`);
  console.log(`  FPS: ${fps.toFixed(0)}`);
  console.log(`  JSON: {"round":${ROUND},"fps":${fps.toFixed(0)}}`);
}

run().catch((err) => {
  console.error('GROUND-WARMTH ERROR:', err);
  process.exit(1);
});
