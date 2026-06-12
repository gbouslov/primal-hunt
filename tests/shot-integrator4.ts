// Standalone screenshot harness for INTEGRATOR-4 evidence. Boots the real game on
// :5399 (own port, own dist), enters HUNT ALONE, drives the session into a FEAST
// state via the __ph.session hook, and captures the HUD (FEAST bar + WELL-FED chip
// + weapon name/ammo). NOT part of the gate suite — verification artifact only.
import puppeteer from 'puppeteer-core';
import { spawn } from 'bun';

const PORT = 5399;
const APP_URL = `http://127.0.0.1:${PORT}/`;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/integrator-4/', import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const proc = spawn(
  ['npx', 'vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', 'dist-e2e'],
  { cwd: new URL('..', import.meta.url).pathname, stdout: 'ignore', stderr: 'ignore' },
);
for (let i = 0; i < 60; i++) { try { if ((await fetch(APP_URL)).ok) break; } catch { /* up soon */ } await sleep(250); }

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage();
  await page.goto(APP_URL, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    (b as HTMLButtonElement)?.click();
  });
  await page.waitForFunction(() => (window as any).__ph?.session, { timeout: 12_000 });
  // Drive a FEAST state: fill the meter (fires feastTier celebrations) + grant meat
  // so the HUD shows the FEAST bar filled, the WELL-FED chip, and a fresh weapon read.
  await page.evaluate(() => {
    const s = (window as any).__ph.session;
    s.addTribeMeat?.('sapiens', 4);
    s.meat = 3;           // personal meat in hand (private field; runtime-mutable for the artifact)
    s.setFeast(72);       // GREAT-HUNT tier — bar fills + is-tier glow
    s.feed?.();           // consumes 1 meat → grants WELL-FED (60s) → pill shows
  });
  // Dismiss the #intro splash so the HUD reads clean (no pointer-lock needed for the shot).
  await page.evaluate(() => document.getElementById('intro')?.classList.add('hidden'));
  await sleep(900);
  const feast = await page.evaluate(() => (window as any).__ph.session.getFeast());
  const wf = await page.evaluate(() => (window as any).__ph.session.wellFed);
  await page.screenshot({ path: `${OUT}hud-feast.png` });
  // Crops for legible evidence: FEAST bar + WELL-FED chip (top-center), weapon read (bottom-right).
  await page.screenshot({ path: `${OUT}hud-feast-top.png`, clip: { x: 440, y: 4, width: 400, height: 120 } });
  await page.screenshot({ path: `${OUT}hud-weapon.png`, clip: { x: 980, y: 660, width: 300, height: 140 } });
  // Re-fire WELL-FED so the pill is fresh, let the toast column fade, then crop the chip.
  await page.evaluate(() => { const s = (window as any).__ph.session; s.meat = 1; s.feed?.(); });
  await sleep(3200);
  await page.screenshot({ path: `${OUT}hud-wellfed.png`, clip: { x: 500, y: 40, width: 280, height: 90 } });
  // SAGA CARD (round-end). No 12-min wait — drive timeLeft→0 and tick the session so
  // end() fires roundEnd, which main.ts mounts as the cave-painting SagaCard (ASK 3).
  await page.evaluate(() => {
    const s = (window as any).__ph.session;
    s.noteThrow?.(); s.noteThrow?.(); s.noteThrow?.();  // seed a saga line
    s.noteHit?.(34); s.noteKill?.('mammoth');
    s.timeLeft = 0.001;
    s.update(0.002);                                     // crosses sundown → roundEnd
  });
  await sleep(700);
  const saga = await page.evaluate(() => !!document.querySelector('.ph-saga, [class*="saga"]'));
  await page.screenshot({ path: `${OUT}saga-card.png` });
  console.log(`captured — feast=${feast} wellFed=${wf} sagaMounted=${saga}`);
} finally {
  await browser.close();
  proc.kill();
}
