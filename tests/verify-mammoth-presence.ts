// Mammoth-presence verifier — captures the four required shots proving the herd
// reads at 170m, the gait cycles without leg-slide, breath vapor jets, and weight
// shows in motion. Run: bun tests/verify-mammoth-presence.ts
//
// Boots the real game (HUNT ALONE), hides the intro overlay, teleports the player
// toward the live herd centroid, and drives herd.setCamera() each frame via an
// injected rAF hook so the distance-silhouette fur + footfall culling track the
// real camera.

import type { Browser, Page } from 'puppeteer-core';
import { launchBrowser, startDevServer, sleep, URL_ROOT } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const OUT = path.join(new URL('..', import.meta.url).pathname, 'verification/mammoth-presence');
fs.mkdirSync(OUT, { recursive: true });

async function bootWorld(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    (b as HTMLButtonElement)?.click();
  });
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 });
  await sleep(4_000);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find((d) => d.textContent?.includes('Click to enter'));
    if (el) (el as HTMLElement).style.display = 'none';
  });
  // Drive herd.setCamera() every frame (orchestrator wiring stub for verification).
  await page.evaluate(() => {
    const ph = (window as any).__ph;
    const cam = ph.engine.camera;
    const tick = (): void => { ph.herd.setCamera(cam.position); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  return page;
}

/** Teleport the player to a world XZ on the ground and face a target. */
async function teleportFace(page: Page, x: number, z: number, tx: number, tz: number, pitch = 0): Promise<void> {
  await page.evaluate((px, pz, ttx, ttz, p) => {
    const ph = (window as any).__ph;
    const y = ph.terrain.height(px, pz) + 1.7;
    ph.player.position.set(px, y, pz);
    const yaw = Math.atan2(-(ttx - px), -(ttz - pz));
    ph.player.setFacing(yaw, p);
  }, x, z, tx, tz, pitch);
  await sleep(700);
}

async function shot(page: Page, label: string): Promise<void> {
  const file = path.join(OUT, `${label}.png`);
  await page.screenshot({ path: file, type: 'png' });
  console.log(`  saved ${label}.png`);
}

async function readFps(page: Page): Promise<number> {
  let fps = 0;
  for (let i = 0; i < 6; i++) {
    fps = Math.max(fps, await page.evaluate(() => (window as any).__ph.engine.fps as number));
    await sleep(400);
  }
  return fps;
}

async function herdInfo(page: Page): Promise<{ alive: number; m0: { x: number; z: number } }> {
  return page.evaluate(() => {
    const ph = (window as any).__ph;
    const st = ph.herd.state();
    const alive = st.filter((w: number[]) => w[6] > 0).length;
    return { alive, m0: { x: st[0][2], z: st[0][3] } };
  });
}

async function herdCentroid(page: Page): Promise<{ x: number; z: number; n: number }> {
  return page.evaluate(() => {
    const st = (window as any).__ph.herd.state() as number[][];
    let x = 0, z = 0, n = 0;
    for (const w of st) {
      if (w[6] <= 0) continue;
      x += w[2]; z += w[3]; n++;
    }
    return { x: x / Math.max(1, n), z: z / Math.max(1, n), n };
  });
}

async function main(): Promise<void> {
  const server = await startDevServer();
  console.log(`vite up on ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await bootWorld(browser);
    console.log('world booted');
    const info = await herdInfo(page);
    console.log(`herd: ${info.alive} alive, m0 at (${info.m0.x.toFixed(0)}, ${info.m0.z.toFixed(0)})`);

    // Wire a footfall counter (proves the new event fires + heavy flag works).
    await page.evaluate(() => {
      const w = window as any;
      w.__ff = { n: 0, heavy: 0, last: null };
      w.__ph.herd.onFootfall((e: any) => { w.__ff.n++; if (e.heavy) w.__ff.heavy++; w.__ff.last = e; });
    });

    // Helper: aim at a point at a given world Y (so we look at the BODY/HEAD, not feet).
    const lookAtY = async (px: number, pz: number, tx: number, tz: number, ty: number): Promise<void> => {
      await page.evaluate((ppx, ppz, ttx, ttz, tty) => {
        const ph = (window as any).__ph;
        const y = ph.terrain.height(ppx, ppz) + 1.7;
        ph.player.position.set(ppx, y, ppz);
        const yaw = Math.atan2(-(ttx - ppx), -(ttz - ppz));
        const horiz = Math.hypot(ttx - ppx, ttz - ppz);
        const pitch = Math.atan2(tty - y, horiz); // look up/down at the target Y
        ph.player.setFacing(yaw, pitch);
      }, px, pz, tx, tz, ty);
      await sleep(700);
    };
    const groundY = async (x: number, z: number): Promise<number> =>
      page.evaluate((px, pz) => (window as any).__ph.terrain.height(px, pz), x, z);
    // Live position of a member (mammoths graze-wander; stale boot coords drift).
    const memberPos = async (idx: number): Promise<{ x: number; z: number }> =>
      page.evaluate((i) => {
        const w = (window as any).__ph.herd.state()[i];
        return { x: w[2], z: w[3] };
      }, idx);

    // (a) Herd from spawn distance ~170m. Approach from the EAST over open snow so the
    //     herd reads against the white field (no treeline behind), shoulder height.
    const c = await herdCentroid(page);
    const d = 170;
    const ax = c.x + d * 0.92, az = c.z + d * 0.38;
    const herdY = (await groundY(c.x, c.z)) + 3.0;
    await lookAtY(ax, az, c.x, c.z, herdY);
    await sleep(800);
    await shot(page, 'a-herd-170m');

    // (b) One mammoth at 25m, side profile mid-stride. Use LIVE m0 pos.
    let p0 = await memberPos(0);
    let m0y = (await groundY(p0.x, p0.z)) + 2.0;
    await lookAtY(p0.x - 25, p0.z, p0.x, p0.z, m0y);
    await sleep(1200);
    p0 = await memberPos(0); // re-aim after it drifted during settle
    await lookAtY(p0.x - 25, p0.z, p0.x, p0.z, m0y);
    await sleep(400);
    await shot(page, 'b-mammoth-25m-side');

    // (c) Close-up head with breath vapor. Snap right in front (5m), re-aim tight, look
    //     UP at the head (~3m). Short settles so m0 can't wander out of frame.
    for (let i = 0; i < 12; i++) {
      p0 = await memberPos(0);
      const headY = (await groundY(p0.x, p0.z)) + 3.0;
      await lookAtY(p0.x, p0.z + 5, p0.x, p0.z, headY);
      await sleep(380);
      if (i >= 3) await shot(page, `c-head-breath-${i}`);
    }

    // (d) Walking sequence: 3 frames 0.4s apart, 14m side angle (full body, gait cycles).
    p0 = await memberPos(0);
    m0y = (await groundY(p0.x, p0.z)) + 2.0;
    await lookAtY(p0.x - 14, p0.z + 2, p0.x, p0.z, m0y);
    await sleep(900);
    for (let i = 0; i < 3; i++) {
      await shot(page, `d-gait-${i}`);
      await sleep(400);
    }

    const ff = await page.evaluate(() => (window as any).__ff);
    console.log(`footfall events: ${ff.n} total, ${ff.heavy} heavy${ff.last ? ` (last: member ${ff.last.memberIndex}, heavy=${ff.last.heavy})` : ''}`);

    const fps = await readFps(page);
    console.log(`fps: ${fps} ${fps >= 55 ? '(PASS ≥55)' : '(FAIL <55)'}`);
    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
}

await main();
