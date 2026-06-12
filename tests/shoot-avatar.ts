// One-off screenshot driver for /avatar.html — avatar-identity iteration.
// Usage: bun tests/shoot-avatar.ts <outName> [anim] [camera]
//   anim:   idle | walk | run    (default idle)
//   camera: lineup | close | neander    (default lineup)
// Writes verification/avatar-identity/<outName>.png, prints console errors + fps.

import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5389;
const OUT = new URL('../verification/avatar-identity/', import.meta.url).pathname;

const [, , outName = 'shot', anim = 'idle', cam = 'lineup'] = process.argv;

const CAMS: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
  lineup: { pos: [0, 1.5, 6.6], target: [0, 1.0, 0] },
  close: { pos: [-2.4, 1.5, 2.3], target: [-2.4, 1.2, 0] },
  neander: { pos: [2.4, 1.5, 2.3], target: [2.4, 1.2, 0] },
  // sapiens-M-dark (x=0.8) beside neander-M (x=2.4) — species-difference proof
  pair: { pos: [1.6, 1.4, 3.4], target: [1.6, 1.05, 0] },
};

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
});
const page = await browser.newPage();
const errors: string[] = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('response', (r) => { if (r.status() === 404 && !/favicon/i.test(r.url())) errors.push(`404: ${r.url()}`); });

await page.goto(`http://127.0.0.1:${PORT}/avatar.html`, { waitUntil: 'networkidle0' });

await page.waitForFunction(
  () => { const a = (window as any).__avatars; return a && a.length === 4 && a.every((v: any) => v.group.children.length > 0); },
  { timeout: 20000 },
).catch(() => console.error('WARN: not all avatars loaded'));

// stop auto-cycle + look-sway, hold a fixed anim, set camera
const c = CAMS[cam] ?? CAMS.lineup;
const speedFor = (a: string): number => (a === 'run' ? 1 : a === 'walk' ? 0.6 : 0);
await page.evaluate((anim, c, speed) => {
  const w = window as any;
  w.__controls.target.set(c.target[0], c.target[1], c.target[2]);
  w.__cam.position.set(c.pos[0], c.pos[1], c.pos[2]);
  w.__controls.update();
  // override the demo loop: cancel its rAF effect by monkeypatching update inputs.
  // The demo reads module-local `auto`/`anim`; we can't touch those, so we run our
  // own loop and stop the demo's by replacing setAnimationLoop callback.
  w.__shootAnim = anim; w.__shootSpeed = speed;
}, anim, c, speedFor(anim));

// the demo's own setAnimationLoop now drives the forced anim; let it run + measure fps
const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 80) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));

await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}.png` });
console.log(`shot: verification/avatar-identity/${outName}.png  anim=${anim} cam=${cam}  ~${fps} fps`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
