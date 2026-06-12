// Captures the FAUNA AAA life-and-death evidence on /fauna.html, port :5406.
// Per species: a 3-frame gait cycle at speed (no skating), a hit flinch, and a
// 4-frame death sequence (buckle → drop → kick → still). Saves PNGs to
// verification/fauna-aaa/. Run: bun tests/fauna-aaa-verify.ts
import { spawn } from 'bun';
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5406;
const ROOT = new URL('..', import.meta.url).pathname;
const VITE = `${ROOT}node_modules/.bin/vite`;
const OUT = `${ROOT}verification/fauna-aaa`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true });

const CFG = `${ROOT}tests/fauna-build.config.ts`;

async function serve() {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(400);
  // STATIC build + preview (no HMR) — concurrent agents editing src/ would otherwise
  // trigger a dev-server reload that wipes window.__fauna mid-capture. The throwaway
  // config adds fauna.html as a build input (the shipping config builds index.html only).
  const build = spawn([VITE, 'build', '--config', CFG], { cwd: ROOT, stdout: 'ignore', stderr: 'pipe' });
  if ((await build.exited) !== 0) throw new Error(`build failed: ${await new Response(build.stderr).text()}`);
  const proc = spawn(
    [VITE, 'preview', '--config', CFG, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' },
  );
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/fauna.html`)).ok) return proc; } catch { /* wait */ }
    await sleep(250);
  }
  proc.kill();
  throw new Error('preview never came up');
}

type Fauna = {
  setSpeed(v: number): void; setCreep(v: number): void; setAlert(v: number): void;
  killAll(s: number): void; kill(k: string, s: number): void; flinchAll(): void;
  reviveAll(): void; deadT(k: string): number;
};
declare const window: { __fauna: Fauna };

const proc = await serve();
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  const errs: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/fauna.html`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !!(window as unknown as { __fauna?: unknown }).__fauna, { timeout: 10_000 });
  const shot = (name: string) => page.screenshot({ path: `${OUT}/${name}.png` });

  // --- GAIT: gallop/lope at speed, 3 frames across one stride (look for plant, no skate) ---
  await page.evaluate(() => window.__fauna.setSpeed(0.9));
  await sleep(800);
  for (let i = 0; i < 3; i++) { await shot(`gait-gallop-${i}`); await sleep(150); }

  // mid gaits for the contact sheet
  await page.evaluate(() => window.__fauna.setSpeed(0.35));
  await sleep(700); await shot('gait-trot-lope');
  await page.evaluate(() => window.__fauna.setSpeed(0.14));
  await sleep(700); await shot('gait-walk');
  await page.evaluate(() => window.__fauna.setSpeed(0));
  await page.evaluate(() => window.__fauna.setAlert(0));
  await sleep(900); await shot('idle');

  // --- FLINCH: non-lethal hit jerk while moving ---
  await page.evaluate(() => window.__fauna.setSpeed(0.3));
  await sleep(500);
  await page.evaluate(() => window.__fauna.flinchAll());
  await sleep(60); await shot('flinch-impact');
  await sleep(140); await shot('flinch-settle');

  // --- DEATH: killed at speed → buckle, drop, kick, still ---
  await page.evaluate(() => window.__fauna.reviveAll());
  await page.evaluate(() => window.__fauna.setSpeed(0.85));
  await sleep(700);
  await page.evaluate(() => window.__fauna.killAll(0.85));
  await sleep(120); await shot('death-0-buckle');
  await sleep(350); await shot('death-1-drop');
  await sleep(700); await shot('death-2-kick');
  await sleep(1600); await shot('death-3-still');
  const deadT = await page.evaluate(() => ({
    deer: window.__fauna.deadT('deer'), wolf: window.__fauna.deadT('wolf'),
    hare: window.__fauna.deadT('hare'), bison: window.__fauna.deadT('bison'),
  }));

  // --- standing-still death (no momentum) for comparison ---
  await page.evaluate(() => window.__fauna.reviveAll());
  await page.evaluate(() => window.__fauna.setSpeed(0));
  await sleep(600);
  await page.evaluate(() => window.__fauna.killAll(0));
  await sleep(120); await shot('death-static-buckle');
  await sleep(900); await shot('death-static-settled');

  console.log('deadT after kill (s):', JSON.stringify(deadT));
  console.log('console errors:', errs.length ? errs.slice(0, 5).join(' | ') : 'none');
  console.log(`screenshots → ${OUT}`);
} finally {
  await browser.close();
  proc.kill();
}
