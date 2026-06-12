// Wave-5 PROPORTIONS proof shooter for /morph.html (all FIVE hominin rungs).
// Usage: bun tests/shoot-proportions.ts <outName> <port>
// Captures a wide FULL-BODY lineup so stature + build read as DISTINCT silhouettes
// (afarensis shortest+slim, erectus tall-lean, heidel tallest+broad, neander
// short+widest barrel, sapiens medium-lean) plus a per-species front body shot.
// Writes verification/realism/wave5-proportions/.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/realism/wave5-proportions/', import.meta.url).pathname;
const [, , outName = 'after', port = '5409'] = process.argv;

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

await page.goto(`http://localhost:${port}/morph.html`, { waitUntil: 'networkidle0' });
await page.waitForFunction(
  () => { const s = (window as any).__stands; return s && s.length === 5 && s.every((v: any) => v.av.group.children.length > 0); },
  { timeout: 25000 },
).catch(() => console.error('WARN: not all stands loaded'));

// hold a still idle pose so silhouettes are stable (let morph apply settle)
await new Promise((r) => setTimeout(r, 600));
await page.evaluate(() => {
  const w = window as any;
  for (const s of w.__stands) { s.av.setLook(0, 0); s.av.update(0.016, 0, 'idle', 0); }
});
await new Promise((r) => setTimeout(r, 300));

const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 120) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));

// report the actual applied group scales (visual stature × breadth)
const scales = await page.evaluate(() =>
  (window as any).__stands.map((s: any) => ({
    rung: s.rung,
    sx: +s.av.group.scale.x.toFixed(3),
    sy: +s.av.group.scale.y.toFixed(3),
  })));

const SPECIES = ['afarensis', 'erectus', 'heidelbergensis', 'neanderthal', 'sapiens'];

// WIDE LINEUP — frame all 5 full bodies, ground at bottom, heads at top.
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(0, 1.15, 8.6);
  w.__controls.target.set(0, 1.0, 0);
  w.__controls.update();
});
await new Promise((r) => setTimeout(r, 250));
await page.screenshot({ path: `${OUT}${outName}-lineup.png` });

// slight 3/4 angle so depth/breadth reads (barrel chest vs slim torso)
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(4.0, 1.2, 7.6);
  w.__controls.target.set(0, 1.0, 0);
  w.__controls.update();
});
await new Promise((r) => setTimeout(r, 250));
await page.screenshot({ path: `${OUT}${outName}-lineup-3q.png` });

// per-species full-body front
const xs: number[] = await page.evaluate(() => (window as any).__stands.map((s: any) => s.x));
for (let i = 0; i < 5; i++) {
  await page.evaluate((x) => {
    const w = window as any;
    w.__cam.position.set(x, 1.0, 3.0);
    w.__controls.target.set(x, 0.95, 0);
    w.__controls.update();
  }, xs[i]);
  await new Promise((r) => setTimeout(r, 180));
  await page.screenshot({ path: `${OUT}${outName}-${i + 1}-${SPECIES[i]}-body.png` });
}

console.log(`shot: ${outName} — 5 species full-body + lineup + 3q  ~${fps} fps`);
console.log('group scales (sx=breadth×stature, sy=stature):');
for (const s of scales) console.log(`  rung ${s.rung} ${SPECIES[s.rung - 1].padEnd(16)} sx=${s.sx} sy=${s.sy}`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
