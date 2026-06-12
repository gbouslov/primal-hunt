// Wave-5 garment secondary-motion proof shooter for /avatar.html.
// Usage: bun tests/shoot-sway.ts <port>
// Drives each demo avatar in a circle (translate + yaw) while ticking a
// SwaySystem per avatar, and captures: (a) a STATIC rest frame (sway primed but
// body still) and (b) a MID-SWING frame during a hard turn — to prove the skirt
// panels + hair + cape lag/swing vs the rigid rest pose. Writes
// verification/realism/wave5-sway/.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = new URL('../verification/realism/wave5-sway/', import.meta.url).pathname;
const [, , port = '5412'] = process.argv;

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

// Install SwaySystem on every demo avatar + a private rAF that moves each group
// in a circle and ticks sway. The demo's own loop keeps posing the rig; our loop
// composes group transform + sway on top. w.__swayMode toggles motion on/off.
const partCount = await page.evaluate(async () => {
  const w = window as any;
  const mod = await import('/src/entities/garment-sway.ts');
  w.__shootAnim = 'walk'; w.__shootSpeed = 0.6; // legs move; sway is independent
  const avatars = w.__avatars as any[];
  const systems = avatars.map((av: any) => new mod.SwaySystem().attach(av.group));
  const baseX = avatars.map((av: any) => av.group.position.x);
  w.__sway = { systems, total: systems.reduce((s: number, sy: any) => s + sy.count, 0) };
  w.__swayMode = 'static';
  let t = 0;
  let lastT = performance.now();
  const tmp = avatars[0].group.position.clone(); // reuse as a THREE.Vector3 scratch
  const loop = (): void => {
    const now = performance.now();
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;
    if (w.__swayMode === 'move') t += dt;
    const R = 0.5; const omega = 2.4; // tight fast circle => strong turn whip
    avatars.forEach((av: any, i: number) => {
      const ang = t * omega;
      av.group.position.set(baseX[i] + Math.cos(ang) * R - R, 0.12, Math.sin(ang) * R);
      av.group.rotation.y = ang + Math.PI / 2; // face along the circle tangent
      av.group.updateWorldMatrix(true, true);
      av.group.getWorldPosition(tmp);
      systems[i].update(dt, tmp, av.group.rotation.y);
    });
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return w.__sway.total;
});

// measure fps under motion
await page.evaluate(() => { (window as any).__swayMode = 'move'; });
const fps = await page.evaluate(() => new Promise<number>((res) => {
  let n = 0; const t0 = performance.now();
  const tick = (): void => { n++; if (n >= 150) { res(Math.round((n / (performance.now() - t0)) * 1000)); return; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}));

const cam = (pos: number[], tgt: number[]) => page.evaluate(([p, t]) => {
  const w = window as any;
  w.__cam.position.set(p[0], p[1], p[2]);
  w.__controls.target.set(t[0], t[1], t[2]);
  w.__controls.update();
}, [pos, tgt]);

// STATIC: freeze motion, let the springs settle to rest, shoot a wide + a close.
await page.evaluate(() => { (window as any).__swayMode = 'static'; });
await new Promise((r) => setTimeout(r, 700));
await cam([0, 1.3, 5.2], [0, 1.0, 0]);
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}static-wide.png` });
await cam([-2.4, 1.1, 1.7], [-2.4, 0.85, 0]); // sapiens-M skirt close
await new Promise((r) => setTimeout(r, 200));
await page.screenshot({ path: `${OUT}static-skirt.png` });

// MID-SWING: run the circle, screenshot repeatedly mid-turn so we catch a peak.
await page.evaluate(() => { (window as any).__swayMode = 'move'; });
await new Promise((r) => setTimeout(r, 500));
await cam([0, 1.3, 5.2], [0, 1.0, 0]);
for (let i = 0; i < 4; i++) {
  await new Promise((r) => setTimeout(r, 130));
  await page.screenshot({ path: `${OUT}swing-wide-${i}.png` });
}
await cam([-1.0, 1.1, 1.7], [-1.0, 0.85, 0]);
for (let i = 0; i < 4; i++) {
  await new Promise((r) => setTimeout(r, 130));
  await page.screenshot({ path: `${OUT}swing-skirt-${i}.png` });
}

console.log(`sway parts registered: ${partCount}  ~${fps} fps`);
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join('\n')}` : 'console clean');
await browser.close();
