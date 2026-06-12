// Wave-1 skin/garment material proof shooter for /avatar.html.
// Usage: bun tests/shoot-skin.ts <outName> <port>
// Captures a close-up of the sapiens-M-dark + neander pair to show fleshier
// SSS skin + garment material depth. Writes verification/realism/wave1-material/.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/realism/wave1-material/', import.meta.url).pathname;
const [, , outName = 'after', port = '5403'] = process.argv;

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
});
const page = await browser.newPage();
const errors: string[] = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(`http://localhost:${port}/avatar.html`, { waitUntil: 'networkidle0' });
await page.waitForFunction(
  () => { const a = (window as any).__avatars; return a && a.length === 4 && a.every((v: any) => v.group.children.length > 0); },
  { timeout: 25000 },
).catch(() => console.error('WARN: not all avatars loaded'));

// idle, no sway; frame a tight close-up on the dark-sapiens / neander pair (x≈0.8..2.4)
await page.evaluate(() => {
  const w = window as any;
  w.__shootAnim = 'idle'; w.__shootSpeed = 0;
  w.__cam.position.set(1.6, 1.35, 2.6);
  w.__controls.target.set(1.6, 1.15, 0);
  w.__controls.update();
});

const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 120) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));

await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: `${OUT}${outName}.png` });
// also a full lineup
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(0, 1.5, 6.6); w.__controls.target.set(0, 1.0, 0); w.__controls.update();
});
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}-lineup.png` });

console.log(`shot: ${outName}.png + ${outName}-lineup.png  ~${fps} fps`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
