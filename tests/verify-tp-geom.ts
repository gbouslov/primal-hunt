// Relative-geometry confirmation of FP<->TP toggle (cam-to-player distance).
// Game preview on :5409. Run: bun tests/verify-tp-geom.ts
import puppeteer, { type Page } from 'puppeteer-core';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const GAME = 'http://127.0.0.1:5409/';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const click = (p: Page, t: string) => p.evaluate((x) => {
  const b = [...document.querySelectorAll('button')].find((e) => e.textContent?.trim() === x);
  if (b) (b as HTMLButtonElement).click(); return !!b;
}, t);

const camToPlayer = (p: Page) => p.evaluate(() => {
  const ph = (window as any).__ph;
  const c = ph.engine.camera.position, pl = ph.player.position;
  return { d: +Math.hypot(c.x - pl.x, c.z - pl.z).toFixed(2), dy: +(c.y - pl.y).toFixed(2) };
});
const V = (p: Page) => p.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' }));
  setTimeout(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyV' })), 120);
});

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
  });
  const page = await browser.newPage();
  await page.goto(GAME, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  await click(page, 'HUNT ALONE');
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 });
  await sleep(4500);
  await page.mouse.click(640, 400);
  await page.waitForFunction(() => (document as any).pointerLockElement !== null, { timeout: 2500 }).catch(() => {});

  const fp = await camToPlayer(page);
  await V(page); await sleep(1000);
  const tp = await camToPlayer(page);
  await V(page); await sleep(1000);
  const back = await camToPlayer(page);
  console.log('[cam-to-player dist] FP=', JSON.stringify(fp), 'TP=', JSON.stringify(tp), 'BACK=', JSON.stringify(back));
  console.log('[verdict] FP~0 ->', fp.d < 0.5, '| TP behind ->', tp.d > 1.5, '| return-to-FP ->', back.d < 0.5);
  await browser.close();
}
await main();
