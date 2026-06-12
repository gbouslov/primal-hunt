// Wave-4 FACE/SKULL proof shooter for /morph.html (all FIVE hominin rungs).
// Usage: bun tests/shoot-face.ts <outName> <port>
// Captures front + profile HEAD close-ups of each species so the five skulls
// read as DISTINCT (neanderthal brow+bun vs sapiens flat) and the eyes stay
// clear. Writes verification/realism/wave4-face/.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/realism/wave4-face/', import.meta.url).pathname;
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

await page.goto(`http://localhost:${port}/morph.html`, { waitUntil: 'networkidle0' });
await page.waitForFunction(
  () => { const s = (window as any).__stands; return s && s.length === 5 && s.every((v: any) => v.av.group.children.length > 0); },
  { timeout: 25000 },
).catch(() => console.error('WARN: not all stands loaded'));

// hold an idle, no-sway pose so faces are still
await page.evaluate(() => {
  const w = window as any;
  for (const s of w.__stands) { s.av.setLook(0, 0); s.av.update(0.016, 0, 'idle', 0); }
});
await new Promise((r) => setTimeout(r, 500));

const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 120) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));

const SPECIES = ['afarensis', 'erectus', 'heidelbergensis', 'neanderthal', 'sapiens'];

// read each stand's head world position from the rig (via matrixWorld) so we can
// frame the face precisely regardless of per-rung stature scale.
const headPos: { x: number; y: number; z: number }[] = await page.evaluate(() =>
  (window as any).__stands.map((s: any) => {
    const h = s.av.group.getObjectByName('Head');
    const v = { x: s.x, y: 1.5, z: 0 };
    if (h) {
      h.updateWorldMatrix(true, false);
      v.x = h.matrixWorld.elements[12];
      v.y = h.matrixWorld.elements[13];
      v.z = h.matrixWorld.elements[14];
    }
    return v;
  }));

for (let i = 0; i < 5; i++) {
  const h = headPos[i];
  const sp = SPECIES[i];
  // FRONT: camera straight in front of the head, slightly above
  const frontPos = [h.x, h.y + 0.02, h.z + 0.9];
  // PROFILE: camera to the side (so brow projection + occipital bun read),
  // pulled out along +Z too so it clears the neighbouring stand.
  const profPos = [h.x + 0.5, h.y + 0.02, h.z + 0.62];
  const tgt = [h.x, h.y, h.z];
  for (const [tag, pos] of [['front', frontPos], ['profile', profPos]] as [string, number[]][]) {
    await page.evaluate(([p, t]) => {
      const w = window as any;
      w.__cam.position.set(p[0], p[1], p[2]);
      w.__controls.target.set(t[0], t[1], t[2]);
      w.__controls.update();
    }, [pos, tgt]);
    await new Promise((r) => setTimeout(r, 160));
    await page.screenshot({ path: `${OUT}${outName}-${i + 1}-${sp}-${tag}.png` });
  }
}

// also a full 5-up lineup head row from the front
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(0, 1.55, 5.4);
  w.__controls.target.set(0, 1.35, 0);
  w.__controls.update();
});
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}-lineup.png` });

console.log(`shot: ${outName} — 5 species × (front+profile) + lineup  ~${fps} fps`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
