// verification/sprint-perf/isolate-bench.ts
// SPRINT-segment attribution harness. Builds the current dirty tree, serves it,
// then runs the SPRINT segment (W+Shift toward herd at x:130 z:-100, 8s) under a
// set of system-isolation conditions by monkey-patching each suspect's update()
// to a no-op from the page context. Reports SPRINT p5 per condition.
//
// Honors /tmp/ph-bench.lock (assumes caller already holds it; never releases a lock
// it did not take). Run with PH_BENCH_LOCK_HELD=1 when the caller owns the lock.
//
// Usage: PH_BENCH_LOCK_HELD=1 bun verification/sprint-perf/isolate-bench.ts

import { spawn, type Subprocess } from 'bun';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { appendFileSync, mkdirSync } from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = new URL('../..', import.meta.url).pathname;
const VITE = `${ROOT}node_modules/.bin/vite`;
const PORT = 5398;
const OUT = `${ROOT}verification/sprint-perf`;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const note = (s: string) => console.error(`[isolate] ${s}`);

async function reclaim(port: number) {
  const p = spawn(['sh', '-c', `lsof -ti :${port} | xargs kill -9 2>/dev/null; true`]);
  await p.exited;
  await sleep(300);
}

async function buildAndServe(): Promise<Subprocess> {
  note('building current tree …');
  const build = spawn([VITE, 'build', '--outDir', `${ROOT}dist-sprint-iso`], { cwd: ROOT, stdout: 'ignore', stderr: 'pipe' });
  if ((await build.exited) !== 0) throw new Error(`build failed: ${(await new Response(build.stderr).text()).slice(0, 400)}`);
  await reclaim(PORT);
  note(`serving on :${PORT}`);
  const proc = spawn([VITE, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', `${ROOT}dist-sprint-iso`], { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 80; i++) {
    if (proc.exitCode !== null) throw new Error(`preview exited ${proc.exitCode}`);
    try { const r = await fetch(`http://127.0.0.1:${PORT}/`); if (r.ok) { note('serving OK'); return proc; } } catch {}
    await sleep(250);
  }
  proc.kill();
  throw new Error('preview not up');
}

async function launch(): Promise<Browser> {
  return puppeteer.launch({
    executablePath: CHROME, headless: true, protocolTimeout: 120_000,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
  });
}

// Fresh page each condition so monkey-patches never bleed across runs.
async function bootHunt(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle2', timeout: 30_000 });
  await sleep(1500);
  const clicked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    if (b) (b as HTMLButtonElement).click();
    return !!b;
  });
  if (!clicked) throw new Error('HUNT ALONE not found');
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 }).catch(() => note('WARN no __ph'));
  await sleep(2500); // let world settle + grass prime
  return page;
}

// Apply a named isolation by no-op'ing the relevant system update(s) from page ctx.
async function applyIsolation(page: Page, cond: string): Promise<void> {
  await page.evaluate((c) => {
    const ph: any = (window as any).__ph;
    const noop = () => {};
    if (c === 'grass-off' && ph.grass) ph.grass.update = noop;
    if (c === 'ravens-off' && ph.fauna?.scavengers) ph.fauna.scavengers.update = noop;
    if (c === 'tribe-off' && ph.tribe) ph.tribe.update = noop;
    if (c === 'fauna-off' && ph.fauna) ph.fauna.update = noop;
    if (c === 'herd-off' && ph.herd) ph.herd.update = noop;
    if (c === 'fur-off' && ph.herd) { ph.herd.setCamera = noop; }
  }, cond);
}

async function measureSprint(page: Page): Promise<{ mean: number; p5: number; p1: number }> {
  await page.keyboard.down('w');
  await page.keyboard.down('ShiftLeft');
  const r = await page.evaluate(async () => {
    const deltas: number[] = [];
    let last = performance.now(); const t0 = last;
    await new Promise<void>((done) => {
      const frame = () => {
        const now = performance.now();
        deltas.push(now - last); last = now;
        if (now - t0 < 8000) requestAnimationFrame(frame); else done();
      };
      requestAnimationFrame(frame);
    });
    const clean = deltas.slice(3).filter((d) => d > 0 && d < 500);
    const fps = clean.map((d) => 1000 / d).sort((a, b) => a - b);
    const mean = Math.round(fps.reduce((s, v) => s + v, 0) / fps.length);
    const p5 = Math.round(fps[Math.floor(fps.length * 0.05)] ?? fps[0]);
    const p1 = Math.round(fps[Math.floor(fps.length * 0.01)] ?? fps[0]);
    return { mean, p5, p1 };
  });
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('w');
  return r;
}

async function main() {
  const conditions = ['baseline', 'grass-off', 'ravens-off', 'tribe-off', 'fauna-off', 'herd-off', 'fur-off'];
  const REPEATS = 2;
  let proc: Subprocess | null = null;
  const rows: string[] = [];
  try {
    proc = await buildAndServe();
    const browser = await launch();
    try {
      for (const cond of conditions) {
        const samples: { mean: number; p5: number; p1: number }[] = [];
        for (let rep = 0; rep < REPEATS; rep++) {
          const page = await bootHunt(browser);
          if (cond !== 'baseline') await applyIsolation(page, cond);
          const m = await measureSprint(page);
          samples.push(m);
          note(`${cond} rep${rep + 1}: mean ${m.mean} p5 ${m.p5} p1 ${m.p1}`);
          await page.close();
        }
        // best-of-repeats p5 (least-contaminated run)
        const best = samples.reduce((a, b) => (b.p5 > a.p5 ? b : a));
        rows.push(`| ${cond.padEnd(11)} | ${best.mean} | ${best.p5} | ${best.p1} |`);
      }
    } finally { await browser.close(); }
  } finally {
    if (proc) { proc.kill(); await sleep(500); await reclaim(PORT); }
  }
  mkdirSync(OUT, { recursive: true });
  const out = [`\n### SPRINT isolation — ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
    '', '| condition | mean | p5 | p1 |', '|-----------|------|-----|-----|', ...rows, ''].join('\n');
  appendFileSync(`${OUT}/ISOLATION.md`, out + '\n');
  console.log(out);
}

main().catch((e) => { console.error('[isolate] FATAL:', e.message ?? e); process.exit(1); });
