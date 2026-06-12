// Staged mammoth-death capture from /mammoth.html?pose=death. Scrubs deadT to each
// stage timestamp (?t=) for deterministic frames, captures the 6-frame collapse, and
// asserts the death beats (bellow/impact) fire deterministically + identically when
// the same deadT is replayed twice (host/guest divergence guard). 1280x800.
// Run: bun tests/verify-mammoth-death.ts
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { spawn } from 'bun';
import { sleep } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5389;
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = path.join(ROOT, 'verification/mammoth-death');
fs.mkdirSync(OUT, { recursive: true });

// stage → deadT (s). See mammoth-death.ts timeline.
const STAGES: [string, number][] = [
  ['1-stagger', 0.30], ['2-buckle', 1.00], ['3-topple', 1.70],
  ['4-impact', 2.06], ['5-settle', 2.60], ['6-still', 3.20],
];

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
  await sleep(2200); // fur compile + a render or two
  return page;
}

async function beats(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __deathBeats: string[] }).__deathBeats ?? []);
}

async function waitForImpact(page: Page): Promise<string[]> {
  await page.waitForFunction(
    () => ((window as unknown as { __deathBeats?: string[] }).__deathBeats ?? [])
      .some((v) => v.startsWith('impact')),
    { timeout: 8_000 },
  );
  return beats(page);
}

async function main(): Promise<void> {
  const vite = await startVite();
  console.log(`vite up on :${PORT}`);
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
  });
  let pass = true;
  try {
    // 6-frame collapse, each at a fixed deadT (deterministic).
    for (const [label, t] of STAGES) {
      const p = await open(browser, `pose=death&cam=death&t=${t}`);
      await sleep(400);
      await page_shot(p, label);
      await p.close();
    }

    // DETERMINISM: replay the full live collapse twice; beats must match exactly
    // (proves host + guest derive identical audio/VFX from the same deadT).
    const runBeats = async (): Promise<string[]> => {
      const p = await open(browser, 'pose=death&cam=death'); // live advance
      const b = await waitForImpact(p);
      await p.close();
      return b;
    };
    const a = await runBeats();
    const b = await runBeats();
    const same = a.length === b.length && a.every((v, i) => v.split('@')[0] === b[i].split('@')[0]);
    const hasBellow = a.some((v) => v.startsWith('bellow'));
    const hasImpact = a.some((v) => v.startsWith('impact'));
    console.log(`  beats run A: ${JSON.stringify(a)}`);
    console.log(`  beats run B: ${JSON.stringify(b)}`);
    console.log(`  bellow fired: ${hasBellow}  impact fired: ${hasImpact}  deterministic: ${same}`);
    if (!hasBellow || !hasImpact || !same) { pass = false; console.error('  FAIL: beat determinism/coverage'); }
  } finally {
    await browser.close().catch(() => {});
    vite.kill();
  }
  console.log(pass ? '\nDEATH VERIFY: PASS' : '\nDEATH VERIFY: FAIL');
  process.exit(pass ? 0 : 1);
}

async function page_shot(page: Page, label: string): Promise<void> {
  await page.screenshot({ path: path.join(OUT, `${label}.png`), type: 'png' });
  console.log(`  saved ${label}.png`);
}

await main();
