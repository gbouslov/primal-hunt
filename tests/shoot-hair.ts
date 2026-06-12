// Wave-3 hair/beard proof shooter for /avatar.html.
// Usage: bun tests/shoot-hair.ts <outName> <port>
// Captures tight HEAD close-ups (front + 3/4) of 3 variants to prove matted
// clumped Ice-Age hair (not a smooth helmet) AND eyes stay clear (no glasses
// regression). Writes verification/realism/wave3-hair/.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/realism/wave3-hair/', import.meta.url).pathname;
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

// hold an idle, no-sway pose
await page.evaluate(() => { const w = window as any; w.__shootAnim = 'idle'; w.__shootSpeed = 0; });
await new Promise((r) => setTimeout(r, 400));

const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 120) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));

// variants at x: -2.4 sapiens-M, -0.8 sapiens-F, 0.8 sapiens-M-dark, 2.4 neander-M.
// head y ~ 1.55. Shoot tight front + 3/4 close-ups for: sapiens-M(-2.4),
// sapiens-F(-0.8), neander-M(2.4).
const shots: [string, number, number[], number[]][] = [
  ['sapiensM-front', -2.4, [-2.4, 1.55, 1.15], [-2.4, 1.52, 0]],
  ['sapiensM-3q', -2.4, [-1.55, 1.55, 1.0], [-2.4, 1.5, 0]],
  ['sapiensF-front', -0.8, [-0.8, 1.5, 1.1], [-0.8, 1.47, 0]],
  ['sapiensF-3q', -0.8, [0.0, 1.5, 0.95], [-0.8, 1.47, 0]],
  ['neander-front', 2.4, [2.4, 1.55, 1.15], [2.4, 1.52, 0]],
  ['neander-3q', 2.4, [3.2, 1.55, 1.0], [2.4, 1.5, 0]],
];
for (const [name, , pos, tgt] of shots) {
  await page.evaluate(([p, t]) => {
    const w = window as any;
    w.__cam.position.set(p[0], p[1], p[2]);
    w.__controls.target.set(t[0], t[1], t[2]);
    w.__controls.update();
  }, [pos, tgt]);
  await new Promise((r) => setTimeout(r, 180));
  await page.screenshot({ path: `${OUT}${outName}-${name}.png` });
}

console.log(`shot: ${outName} (${shots.length} head close-ups)  ~${fps} fps`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
