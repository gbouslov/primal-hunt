// Screenshot harness for the contact-shadow grounding cue.
// Assumes a vite dev server is already running on :5403 (started by the runner).
// `bun tests/shot-grounding.ts`  →  verification/realism/wave6-grounding/*.png
import puppeteer from 'puppeteer-core';
import { CHROME } from './helpers';

const URL = 'http://localhost:5403/grounding.html';
const OUT = 'verification/realism/wave6-grounding';

async function main(): Promise<void> {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('PAGE ERROR:', e.message));
  await page.goto(URL, { waitUntil: 'networkidle0' });
  // Let the GLB avatars stream in + animations settle.
  await new Promise((r) => setTimeout(r, 3500));

  // Frame the two avatars head-to-feet, slightly low so the ground contact reads.
  await page.evaluate(() => {
    const w = window as unknown as { __cam: any; __controls: any };
    w.__cam.position.set(0, 1.1, 5.4);
    w.__controls.target.set(0, 0.85, 0);
    w.__controls.update();
  });
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: `${OUT}/split-grounded-vs-floating.png` });

  // Tight crop on the feet of both avatars (where the contact reads).
  await page.evaluate(() => {
    const w = window as unknown as { __cam: any; __controls: any };
    w.__cam.position.set(0, 0.55, 3.4);
    w.__controls.target.set(0, 0.18, 0);
    w.__controls.update();
  });
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: `${OUT}/feet-closeup.png` });

  // Jump state: RIGHT avatar lifts → shadow fades (proves air-fade behaviour).
  await page.evaluate(() => {
    const w = window as unknown as { __setLift: (v: boolean) => void; __cam: any; __controls: any };
    w.__setLift(true);
    w.__cam.position.set(0, 1.2, 5.4);
    w.__controls.target.set(0, 1.0, 0);
    w.__controls.update();
  });
  await new Promise((r) => setTimeout(r, 1100)); // catch it mid-air (~peak of the 1.4Hz lift)
  await page.screenshot({ path: `${OUT}/jump-shadow-fade.png` });

  const fps = await page.evaluate(() => (window as unknown as { __fps: number }).__fps);
  console.log(`grounding demo fps (mean): ${typeof fps === 'number' ? fps.toFixed(1) : 'n/a'}`);

  await page.close();

  // Isolated A/B: ?nosun kills the directional cast shadow so the CONTACT cue is the
  // ONLY grounding signal — the honest "floating vs grounded" comparison. Fresh page
  // (not in-page nav) so the avatar GLB binds cleanly.
  const page2 = await browser.newPage();
  await page2.setViewport({ width: 1280, height: 800 });
  await page2.goto(`${URL}?nosun`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 4000));
  await page2.evaluate(() => {
    const w = window as unknown as { __cam: any; __controls: any };
    w.__cam.position.set(0, 0.7, 4.6);
    w.__controls.target.set(0, 0.35, 0);
    w.__controls.update();
  });
  await new Promise((r) => setTimeout(r, 700));
  await page2.screenshot({ path: `${OUT}/isolated-floating-vs-grounded.png` });

  console.log(`screenshots → ${OUT}/`);

  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
