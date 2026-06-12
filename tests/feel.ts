// Game-feel harness — `bun tests/feel.ts`. Owns port 5379 + its own temp Chrome
// profile (never 5199/5377/5378). Asserts the FeelManager dilation/recoil math
// and that Settings persist to localStorage. Module-level: it imports the real
// /src/core/feel.ts + /src/ui/settings.ts via the vite dev server (raw ESM), so
// the asserts run against shipped code, not a copy.

import { spawn, type Subprocess } from 'bun';
import puppeteer, { type Browser } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5379; // FEEL-harness-owned. NEVER 5199/5377/5378.
const ROOT = new URL('..', import.meta.url).pathname;
const URL_ROOT = `http://127.0.0.1:${PORT}/`;
const PROFILE = `${ROOT}.feel-chrome-profile`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = ''): void => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

async function startDevServer(): Promise<Subprocess> {
  // vite dev (not preview) so we can import raw /src ESM modules in the page.
  spawn(['bash', '-c', `lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`], { cwd: ROOT });
  await sleep(300);
  const proc = spawn(
    ['bunx', 'vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' },
  );
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    try { if ((await fetch(URL_ROOT)).ok) return proc; } catch { /* not up yet */ }
  }
  throw new Error(`vite dev never came up on :${PORT}`);
}

async function main(): Promise<number> {
  const server = await startDevServer();
  console.log(`vite up on ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      userDataDir: PROFILE,
      defaultViewport: { width: 1280, height: 800 },
      args: ['--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
    });
    const page = await browser.newPage();
    await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded' });

    // ---- 1: FeelManager time dilation (hitstop + kill slow-mo) ----
    const dil = await page.evaluate(async (base) => {
      const { FeelManager } = await import(`${base}src/core/feel.ts`);
      const f = new FeelManager();
      const normal = f.scale(0.016); // no event → unchanged
      f.hit('body', false); // animal connect → hitstop
      const stopped = f.scale(0.016); // dilated
      // drain the hitstop, then test kill slow-mo
      for (let i = 0; i < 10; i++) f.scale(0.016);
      f.kill();
      const slow = f.scale(0.016);
      return { normal, stopped, slow };
    }, URL_ROOT);
    check('hitstop dilates dt', dil.stopped < dil.normal * 0.5,
      `normal=${dil.normal.toFixed(5)} stopped=${dil.stopped.toFixed(5)}`);
    check('kill slow-mo dilates dt', dil.slow < dil.normal && dil.slow > dil.stopped,
      `slow=${dil.slow.toFixed(5)}`);

    // ---- 2: hitmarker callback fires with correct kind ----
    const marks = await page.evaluate(async (base) => {
      const { FeelManager } = await import(`${base}src/core/feel.ts`);
      const f = new FeelManager();
      const got: string[] = [];
      f.onHitmarker = (k: string) => got.push(k);
      f.hit('body', true);
      f.hit('head', true);
      f.kill();
      return got;
    }, URL_ROOT);
    check('hitmarker emits normal/headshot/kill',
      marks.join(',') === 'normal,headshot,kill', marks.join(','));

    // ---- 3: recoil kick + camera impulse moves the quaternion ----
    const recoil = await page.evaluate(async (base) => {
      const THREE = await import(`${base}node_modules/three/build/three.module.js`);
      const { FeelManager } = await import(`${base}src/core/feel.ts`);
      const f = new FeelManager();
      const cam = new THREE.PerspectiveCamera(72, 1, 0.1, 100);
      cam.quaternion.identity();
      f.recoilKick(1);
      for (let i = 0; i < 3; i++) f.applyTo(cam, 0.016); // let the kick snap in
      return Math.abs(cam.rotation.x); // pitch should be non-zero (up-kick)
    }, URL_ROOT);
    check('recoil kick rotates the camera', recoil > 0.001, `|pitch|=${recoil.toFixed(5)}`);

    // ---- 4: low-hp heartbeat fires below 30hp, silent above ----
    const heart = await page.evaluate(async (base) => {
      const { FeelManager } = await import(`${base}src/core/feel.ts`);
      const f = new FeelManager();
      let beats = 0; f.onHeartbeat = () => beats++;
      for (let i = 0; i < 120; i++) f.lowHpPulse(50, 0.016); // healthy → silent
      const above = beats;
      for (let i = 0; i < 120; i++) f.lowHpPulse(12, 0.016); // ~2s at low hp
      return { above, below: beats };
    }, URL_ROOT);
    check('heartbeat silent above 30hp', heart.above === 0, `beats=${heart.above}`);
    check('heartbeat fires below 30hp', heart.below >= 2, `beats=${heart.below}`);

    // ---- 5: Settings persist to ph-settings-v1 ----
    const persist = await page.evaluate(async (base) => {
      localStorage.removeItem('ph-settings-v1');
      const { Settings } = await import(`${base}src/ui/settings.ts`);
      const s = new Settings({ relock: () => {} });
      // default sensitivity == 1
      const def = s.sensMul;
      // simulate the slider writing a new value + persist (mirror slider handler)
      const raw = JSON.parse(localStorage.getItem('ph-settings-v1') ?? '{}');
      // construct again after writing a custom value to prove load() reads it
      localStorage.setItem('ph-settings-v1', JSON.stringify({ ...raw, sens: 2.5, fov: 90 }));
      const s2 = new Settings({ relock: () => {} });
      return { def, loadedSens: s2.sensMul, loadedFov: s2.fov };
    }, URL_ROOT);
    check('settings default sensitivity = 1', persist.def === 1, `def=${persist.def}`);
    check('settings persist + reload', persist.loadedSens === 2.5 && persist.loadedFov === 90,
      `sens=${persist.loadedSens} fov=${persist.loadedFov}`);

    const gfx = await page.evaluate(async (base) => {
      localStorage.removeItem('ph-settings-v1');
      document.querySelectorAll('.ph-set-overlay').forEach((el) => el.remove());
      const w = window as unknown as { __testSpark?: number };
      const { WorldQuality } = await import(`${base}src/world/world-quality.ts`);
      WorldQuality.register({
        key: 'test.spark', label: 'Test Spark', kind: 'toggle', def: 1,
        set: (v: number) => { w.__testSpark = v; },
        get: () => w.__testSpark ?? 1,
      });
      const { Settings } = await import(`${base}src/ui/settings.ts`);
      const s = new Settings({ relock: () => {} });
      s.show();
      const row = Array.from(document.querySelectorAll('.ph-set-row'))
        .find((el) => el.textContent?.includes('Test Spark'));
      row?.querySelector('button')?.click();
      const saved = JSON.parse(localStorage.getItem('ph-settings-v1') ?? '{}');
      return {
        heading: document.body.textContent?.includes('GRAPHICS') ?? false,
        control: !!row,
        stored: saved.graphics?.['test.spark'],
        applied: w.__testSpark,
      };
    }, URL_ROOT);
    check('settings render graphics registry controls', gfx.heading && gfx.control,
      `heading=${gfx.heading} control=${gfx.control}`);
    check('settings persist graphics control changes', gfx.stored === 0 && gfx.applied === 0,
      `stored=${gfx.stored} applied=${gfx.applied}`);

    const menu = await page.evaluate(async (base) => {
      document.querySelectorAll('.ph-set-overlay').forEach((el) => el.remove());
      const { Settings } = await import(`${base}src/ui/settings.ts`);
      let quitCount = 0;
      const s = new Settings({ relock: () => {}, quitMatch: () => { quitCount++; } });
      s.show();
      const panel = document.querySelector('.ph-set-panel');
      const top = panel?.querySelector('.ph-set-top-actions button')?.textContent?.trim() ?? '';
      const bottom = panel?.querySelector('.ph-set-quit')?.textContent?.trim() ?? '';
      panel?.querySelector<HTMLButtonElement>('.ph-set-quit')?.click();
      return { top, bottom, quitCount };
    }, URL_ROOT);
    check('settings menu has top resume and bottom quit',
      menu.top === 'RESUME' && menu.bottom === 'QUIT MATCH' && menu.quitCount === 1,
      `top=${menu.top} bottom=${menu.bottom} quit=${menu.quitCount}`);

    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
    spawn(['bash', '-c', `lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`]);
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} feel checks passed`);
  return passed === results.length ? 0 : 1;
}

process.exit(await main());
