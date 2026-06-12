// Fidelity screenshot harness for the fauna look pass. Captures per-species hero
// 3/4 shots, side silhouettes, and a 4-up lineup at idle. Static build + preview
// (no HMR) so concurrent agents can't reset window.__fauna mid-capture.
// Usage: bun tests/fauna-look-shot.ts [outdir]   (default verification/fauna-look/after)
import { spawn } from 'bun';
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5407;
const ROOT = new URL('..', import.meta.url).pathname;
const VITE = `${ROOT}node_modules/.bin/vite`;
const OUT = `${ROOT}${process.argv[2] ?? 'verification/fauna-look/after'}`;
const CFG = `${ROOT}tests/fauna-build.config.ts`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

async function serve() {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(400);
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

declare const window: { __fauna: { setSpeed(v: number): void; setAlert(v: number): void; cam(spec: string): void } };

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
  const cam = (spec: string) => page.evaluate((s) => window.__fauna.cam(s), spec);

  await page.evaluate(() => window.__fauna.setSpeed(0));
  await page.evaluate(() => window.__fauna.setAlert(1));
  await sleep(900);

  // 4-up lineup (default cam) idle
  await cam('lineup');
  await sleep(300); await shot('lineup');

  // per-species hero 3/4 + side silhouette
  for (const k of ['deer', 'wolf', 'hare', 'bison']) {
    await cam(`hero:${k}`); await sleep(300); await shot(`hero-${k}`);
    await cam(`side:${k}`); await sleep(300); await shot(`side-${k}`);
    await cam(`front:${k}`); await sleep(300); await shot(`front-${k}`);
  }
  console.log('console errors:', errs.length ? errs.slice(0, 6).join(' | ') : 'none');
  console.log(`screenshots → ${OUT}`);
} finally {
  await browser.close();
  proc.kill();
}
