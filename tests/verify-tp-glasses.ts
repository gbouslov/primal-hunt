// Standalone verifier: 3rd-person POV (V) + glasses face-bug fix.
// Game preview on :5409, avatar preview on :5410. Run: bun tests/verify-tp-glasses.ts
import puppeteer, { type Page } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const GAME = 'http://127.0.0.1:5409/';
const AVATAR = 'http://127.0.0.1:5410/avatar.html';
const OUT = new URL('../verification/realism/verify-tp-glasses/', import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function clickButton(page: Page, text: string): Promise<boolean> {
  return page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === t);
    if (b) (b as HTMLButtonElement).click();
    return !!b;
  }, text);
}

async function main(): Promise<void> {
  const headless = process.env.HEADLESS !== '0';
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless,
    defaultViewport: { width: 1280, height: 800 },
    args: [
      '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1280,800',
    ],
  });
  const errors: string[] = [];
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto(GAME, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  console.log('[lobby] loaded');

  await clickButton(page, 'HUNT ALONE');
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 });
  console.log('[world] booted (__ph present)');
  await sleep(5_000);

  await page.mouse.click(640, 400);
  let locked = await page
    .waitForFunction(() => (document as any).pointerLockElement !== null, { timeout: 2_500 })
    .then(() => true).catch(() => false);
  console.log(`[pointerlock] after click: ${locked}`);

  const fps = await page.evaluate(() => (window as any).__ph.engine.fps as number);
  console.log(`[fps] ${fps}`);

  await page.keyboard.down('KeyW');
  await sleep(1200);
  await page.keyboard.up('KeyW');

  await page.screenshot({ path: `${OUT}fp-view.png` });
  console.log('[shot] fp-view.png');

  const phState = () => page.evaluate(() => {
    const cam = (window as any).__ph.engine.camera.position;
    return {
      locked: (document as any).pointerLockElement !== null,
      camX: +cam.x.toFixed(2), camY: +cam.y.toFixed(2), camZ: +cam.z.toFixed(2),
    };
  });
  const fpCam = await phState();
  console.log('[fp cam]', JSON.stringify(fpCam));

  const dispatchV = (type: string) => page.evaluate((t) => {
    window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyV', key: 'v', bubbles: true }));
  }, type);

  await dispatchV('keydown'); await sleep(150); await dispatchV('keyup');
  await sleep(900);
  let tpCam = await phState();
  console.log('[after V #1 cam]', JSON.stringify(tpCam));
  let toggled = Math.hypot(tpCam.camX - fpCam.camX, tpCam.camZ - fpCam.camZ) > 1.0
    || Math.abs(tpCam.camY - fpCam.camY) > 0.3;

  if (!toggled && !locked) {
    console.log('[warn] V no-op (lock false) — re-trying lock + V');
    await page.evaluate(() => document.getElementById('intro')?.click());
    await sleep(400);
    await page.mouse.click(640, 400);
    locked = await page.waitForFunction(() => (document as any).pointerLockElement !== null, { timeout: 2_500 })
      .then(() => true).catch(() => false);
    console.log(`[pointerlock] retry: ${locked}`);
    await sleep(400);
    await dispatchV('keydown'); await sleep(150); await dispatchV('keyup');
    await sleep(900);
    tpCam = await phState();
    console.log('[after V retry cam]', JSON.stringify(tpCam));
    toggled = Math.hypot(tpCam.camX - fpCam.camX, tpCam.camZ - fpCam.camZ) > 1.0
      || Math.abs(tpCam.camY - fpCam.camY) > 0.3;
  }

  // Walk in TP and capture two frames to confirm body animation (limb pose changes).
  await page.keyboard.down('KeyW');
  await sleep(900);
  await page.screenshot({ path: `${OUT}tp-view.png` });
  await sleep(500);
  await page.screenshot({ path: `${OUT}tp-view-2.png` });
  await page.keyboard.up('KeyW');
  console.log(`[shot] tp-view.png + tp-view-2.png  (toggled=${toggled})`);

  await dispatchV('keydown'); await sleep(150); await dispatchV('keyup');
  await sleep(900);
  const backCam = await phState();
  const backToFP = Math.hypot(backCam.camX - fpCam.camX, backCam.camZ - fpCam.camZ) < 1.2
    && Math.abs(backCam.camY - fpCam.camY) < 0.4;
  console.log('[after V #2 cam]', JSON.stringify(backCam), 'backToFP=', backToFP);
  await page.screenshot({ path: `${OUT}fp-return.png` });

  console.log('[VERDICT-TP]', JSON.stringify({ fps, locked, toggled, backToFP }));
  console.log('[errors]', JSON.stringify(errors.slice(0, 8)));
  await page.close();

  // ---- Face close-up via avatar.html (dev page) on :5410 ----
  try {
    const fpage = await browser.newPage();
    fpage.on('pageerror', (e) => console.log('[avatar pageerror]', e.message));
    await fpage.goto(AVATAR, { waitUntil: 'networkidle2', timeout: 25_000 });
    await sleep(7_000);
    await fpage.screenshot({ path: `${OUT}face-clear.png` });
    console.log('[shot] face-clear.png (avatar.html)');
    await fpage.close();
  } catch (e) {
    console.log('[face] avatar.html unavailable:', (e as Error).message);
  }

  await browser.close();
}

await main();
