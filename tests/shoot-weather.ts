// Wave-3 skin weathering proof shooter for /avatar.html.
// Usage: bun tests/shoot-weather.ts <outName> <port>
// Tight face+torso close-ups to show baked grime/scars/sun-weathering on skin.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/realism/wave3-weathering/', import.meta.url).pathname;
const [, , outName = 'after', port = '5407'] = process.argv;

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

await page.evaluate(() => {
  const w = window as any; w.__shootAnim = 'idle'; w.__shootSpeed = 0;
});

// material-count proof: how many distinct skin materials across the 4 avatars
const matInfo = await page.evaluate(() => {
  const w = window as any; const SKIN = /Wolf3D_Body|Wolf3D_Skin|Wolf3D_Head/;
  const set = new Set<any>(); let meshes = 0;
  for (const a of w.__avatars) a.group.traverse((o: any) => {
    if (o.isMesh && SKIN.test(`${o.name}|${o.material?.name ?? ''}`)) { set.add(o.material); meshes++; }
  });
  return { distinctSkinMaterials: set.size, skinMeshes: meshes };
});

// FACE close-up on dark sapiens / neander pair
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(1.6, 1.62, 1.5); w.__controls.target.set(1.6, 1.55, 0); w.__controls.update();
});
const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 120) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));
await new Promise((r) => setTimeout(r, 300));
await page.screenshot({ path: `${OUT}${outName}-face.png` });

// TORSO/arms close-up
await page.evaluate(() => {
  const w = window as any;
  w.__cam.position.set(1.6, 1.2, 1.7); w.__controls.target.set(1.6, 1.05, 0); w.__controls.update();
});
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}-torso.png` });

// full lineup
await page.evaluate(() => {
  const w = window as any; w.__cam.position.set(0, 1.5, 6.6); w.__controls.target.set(0, 1.0, 0); w.__controls.update();
});
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}${outName}-lineup.png` });

console.log(`shot: ${outName}-{face,torso,lineup}.png  ~${fps} fps  ${JSON.stringify(matInfo)}`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
