// In-game staged death: boots the real solo hunt, teleports a mammoth in front of
// the player, kills it via window.__ph.herd.takeDamage, and captures the LIVE
// collapse + impact dust. Also runs the deterministic guard: replays applyDead from
// the same deadT seed twice in a throwaway scene and asserts identical group pose
// (proves host + guests fold identically). Run: bun tests/verify-death-ingame.ts
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { spawn } from 'bun';
import { sleep } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5405;
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = path.join(ROOT, 'verification/mammoth-death');
fs.mkdirSync(OUT, { recursive: true });

async function startVite(): Promise<{ kill: () => void }> {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const proc = spawn([`${ROOT}node_modules/.bin/vite`, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) return { kill: () => proc.kill() }; } catch { /* up soon */ }
    await sleep(250);
  }
  proc.kill();
  throw new Error('vite did not start');
}

async function boot(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  // click THE HUNT card then HUNT ALONE
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ph-card')] as HTMLElement[];
    cards.find((c) => c.querySelector('.ph-card-title')?.textContent?.trim() === 'THE HUNT')?.click();
  });
  await sleep(300);
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('HUNT ALONE'))?.click();
  });
  await page.waitForFunction(() => !!(window as any).__ph, { timeout: 12_000 });
  await sleep(4000); // world settle
  return page;
}

async function main(): Promise<void> {
  const vite = await startVite();
  console.log(`vite up on :${PORT}`);
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
  });
  let pass = true;
  try {
    const page = await boot(browser);

    // Teleport mammoth 0 in front of the player and aim the camera at it.
    const placed = await page.evaluate(() => {
      const ph = (window as any).__ph;
      const p = ph.player.position;
      const yaw = ph.player.viewYaw ?? 0;
      // 14m ahead along the player's look direction
      const tx = p.x + Math.sin(yaw) * 14, tz = p.z + Math.cos(yaw) * 14;
      ph.herd.devPlace(0, tx, tz, yaw + Math.PI); // face the player
      return { tx, tz, yaw };
    });
    console.log(`  placed mammoth 0 at ${placed.tx.toFixed(1)},${placed.tz.toFixed(1)}`);
    await sleep(600);
    await shot(page, 'ingame-0-alive');

    // KILL it (lethal damage from the player's direction).
    await page.evaluate(() => {
      const ph = (window as any).__ph;
      const p = ph.player.position;
      const m = ph.herd.state()[0]; // [id,kind,x,z,...]
      ph.herd.takeDamage(0, 999, { x: m[2] - p.x, z: m[3] - p.z });
    });

    // Capture the live collapse across the 3.2s staging window.
    const FRAMES: [string, number][] = [
      ['ingame-1-stagger', 350], ['ingame-2-buckle', 700], ['ingame-3-topple', 700],
      ['ingame-4-impact', 350], ['ingame-5-settle', 550], ['ingame-6-still', 700],
    ];
    for (const [label, wait] of FRAMES) { await sleep(wait); await shot(page, label); }

    const deadOk = await page.evaluate(() => (window as any).__ph.herd.isDead(0) === true);
    console.log(`  mammoth 0 isDead: ${deadOk}`);
    if (!deadOk) { pass = false; console.error('  FAIL: mammoth did not die'); }

    // DETERMINISTIC GUARD: in a throwaway scene, fold two fresh mammoths from the
    // SAME deadT seed and compare final group rotation/position — host & guests must
    // land byte-identical poses (the carcass contract: derive from deadT only).
    const det = await page.evaluate(async () => {
      const death = await import('/src/entities/mammoth-death.ts');
      const mam = await import('/src/entities/mammoth.ts');
      const fur = await import('/src/entities/mammoth-fur.ts');
      const mkPose = (seed: number, deadT: number): number[] => {
        const f = new fur.FurMaterialSet(10);
        const m = new mam.Mammoth(f);
        const st = death.makeDeathState(((seed * 2 + 1) % 3) - 1);
        // tick in 16ms steps up to deadT (same as the sim) — beats latch deterministically
        for (let t = 0; t <= deadT; t += 0.016) {
          death.foldDeath(m, st, t, 1.2, 0.05, 3.0, true, () => {}, false);
        }
        const g = m.group;
        return [g.rotation.x, g.rotation.y, g.rotation.z, g.position.y].map((v) => +v.toFixed(5));
      };
      const a = mkPose(0, 3.2);
      const b = mkPose(0, 3.2); // identical seed → identical pose
      return { a, b, same: a.every((v, i) => v === b[i]) };
    });
    console.log(`  determinism A=${JSON.stringify(det.a)} B=${JSON.stringify(det.b)} same=${det.same}`);
    if (!det.same) { pass = false; console.error('  FAIL: applyDead not deterministic from deadT'); }

    await page.close();
  } catch (e) {
    pass = false;
    console.error('  ERROR', e);
  } finally {
    await browser.close().catch(() => {});
    vite.kill();
  }
  console.log(pass ? '\nINGAME DEATH VERIFY: PASS' : '\nINGAME DEATH VERIFY: FAIL');
  process.exit(pass ? 0 : 1);
}

async function shot(page: Page, label: string): Promise<void> {
  await page.screenshot({ path: path.join(OUT, `${label}.png`), type: 'png' });
  console.log(`  saved ${label}.png`);
}

await main();
