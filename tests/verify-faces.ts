// Face close-ups of hominins to verify the "glasses" hair/brow bug fix.
// avatar.html dev page on :5410. Run: bun tests/verify-faces.ts
import puppeteer from 'puppeteer-core';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const AVATAR = 'http://127.0.0.1:5410/avatar.html';
const OUT = new URL('../verification/realism/verify-tp-glasses/', import.meta.url).pathname;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const FACES = [
  { name: 'face-sapiens-light', x: -2.4 },
  { name: 'face-neander', x: 2.4 },
  { name: 'face-sapiens-dark', x: 0.8 },
];

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(AVATAR, { waitUntil: 'networkidle2', timeout: 25_000 });
  await sleep(6_000); // let GLBs load

  // Stop auto-cycle, force idle so the face holds still and forward.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' })); // auto off
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1' })); // idle
  });
  await sleep(1000);

  for (const f of FACES) {
    await page.evaluate((fx) => {
      const w = window as any;
      const cam = w.__cam, ctr = w.__controls;
      const headY = 1.62; // group y 0.12 + ~1.5 head height
      ctr.target.set(fx, headY, 0);
      // place camera in front of the face, slightly above, close.
      cam.position.set(fx, headY + 0.04, 1.15);
      cam.lookAt(fx, headY, 0);
      ctr.update();
    }, f.x);
    await sleep(900);
    await page.screenshot({ path: `${OUT}${f.name}.png` });
    console.log('[shot]', f.name);
  }

  await browser.close();
}
await main();
