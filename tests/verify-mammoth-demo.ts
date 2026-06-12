// Controlled mammoth-presence shots from /mammoth.html (no flee interference).
// Captures head+breath close-up, gait cycle (3 frames), state poses, and the
// distance silhouette. Run: bun tests/verify-mammoth-demo.ts
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { spawn } from 'bun';
import { sleep } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5388;
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = path.join(ROOT, 'verification/mammoth-presence');
fs.mkdirSync(OUT, { recursive: true });

async function startVite(): Promise<{ kill: () => void }> {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const proc = spawn([`${ROOT}node_modules/.bin/vite`, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/mammoth.html`)).ok) return { kill: () => proc.kill() }; } catch { /* up soon */ }
    await sleep(250);
  }
  proc.kill();
  throw new Error('vite did not start');
}

async function open(browser: Browser, query: string): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(`http://127.0.0.1:${PORT}/mammoth.html?${query}`, { waitUntil: 'networkidle2', timeout: 30_000 });
  await sleep(2500); // let fur compile + a few gait cycles
  return page;
}

async function shot(page: Page, label: string): Promise<void> {
  await page.screenshot({ path: path.join(OUT, `${label}.png`), type: 'png' });
  console.log(`  saved ${label}.png`);
}

async function main(): Promise<void> {
  const vite = await startVite();
  console.log(`vite up on :${PORT}`);
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
  });
  try {
    // head close-up (domed skull, tusks, eyes)
    let p = await open(browser, 'cam=head&pose=walk');
    await sleep(600);
    await shot(p, 'demo-c-head');
    await p.close();

    // breath vapor — wounded/winded breathes fast; sample many frames to catch a jet
    p = await open(browser, 'cam=breath&pose=wounded');
    for (let i = 0; i < 14; i++) { await sleep(220); await shot(p, `demo-c-breath-${i}`); }
    await p.close();

    // gait cycle: 3 frames 0.4s apart from the side (legs must visibly move, no slide)
    p = await open(browser, 'cam=gait&pose=walk&speed=0.5');
    await sleep(800);
    for (let i = 0; i < 3; i++) { await shot(p, `demo-d-gait-${i}`); await sleep(400); }
    await p.close();

    // distance silhouette (~175m) — must read as a dark mass on snow
    p = await open(browser, 'cam=far&pose=walk');
    await shot(p, 'demo-a-far-silhouette');
    await p.close();

    // state poses
    for (const pose of ['charge', 'wounded', 'alert', 'graze']) {
      p = await open(browser, `cam=side&pose=${pose}`);
      await sleep(700);
      await shot(p, `demo-state-${pose}`);
      await p.close();
    }
  } finally {
    await browser.close().catch(() => {});
    vite.kill();
  }
}

await main();
