// Wave-2 silhouette proof shooter for /avatar.html.
// Usage: bun tests/shoot-silhouette.ts <outName> <port>
// Captures a full-body LINEUP (all 4 variants) + a single-character 3/4 view of
// the dark-sapiens (x=0.8) to prove the Paleolithic silhouette reads (cloak +
// loincloth + hide boots). Writes verification/realism/wave2-silhouette/.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/realism/wave2-silhouette/', import.meta.url).pathname;
const [, , outName = 'after', port = '5408'] = process.argv;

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

// hold an idle, no-sway pose for clean silhouettes
await page.evaluate(() => {
  const w = window as any;
  w.__shootAnim = 'idle'; w.__shootSpeed = 0;
});
await new Promise((r) => setTimeout(r, 400));

// FULL-BODY LINEUP — frame all 4 variants head-to-toe
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(0, 1.25, 7.4); w.__controls.target.set(0, 1.0, 0); w.__controls.update();
});
const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 120) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}-lineup.png` });

// SINGLE-CHARACTER 3/4 VIEW — dark sapiens at x=0.8, angled
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(2.0, 1.25, 2.7); w.__controls.target.set(0.8, 1.0, 0); w.__controls.update();
});
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}-3q.png` });

// SINGLE-CHARACTER 3/4 VIEW — neander at x=2.4 (heaviest pelt rung)
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(3.7, 1.25, 2.7); w.__controls.target.set(2.4, 1.0, 0); w.__controls.update();
});
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}-3q-neander.png` });

console.log(`shot: ${outName}-lineup.png + ${outName}-3q.png + ${outName}-3q-neander.png  ~${fps} fps`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
