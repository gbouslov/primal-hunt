// verification/loop2/perf-bench.ts — repeatable FPS regression harness
// Usage:
//   bun verification/loop2/perf-bench.ts baseline    # build HEAD worktree → port 5393
//   bun verification/loop2/perf-bench.ts current     # build dirty tree   → port 5394
//   bun verification/loop2/perf-bench.ts <url>       # tour an arbitrary URL directly
//
// Gate: 55+ fps at 1280x800. >10% fps-p5 drop or >1.5x draw calls vs baseline = regression.
// Output: JSON to stdout + row appended to verification/loop2/PERF-REPORT.md

import { spawn, type Subprocess } from 'bun';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { existsSync, appendFileSync, mkdirSync, rmSync, statSync, writeFileSync } from 'fs';
import { execSync } from 'child_process';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = new URL('../..', import.meta.url).pathname; // repo root
const VITE = `${ROOT}node_modules/.bin/vite`;
const BASELINE_WORKTREE = '/tmp/ph-perf-baseline';
const PORT_BASELINE = 5393;
const PORT_CURRENT = 5394;
const BENCH_LOCK = '/tmp/ph-bench.lock';
const LOCK_STALE_MS = 10 * 60_000;
const SEGMENTS = ['SPAWN', 'WALK', 'VISTA', 'SPRINT'] as const;
type Segment = typeof SEGMENTS[number];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SegmentMetrics {
  segment: Segment;
  fpsMean: number;
  fpsP5: number;
  fpsP1: number;
  drawCalls: number;
  triangles: number;
  heapMB: number | null;
}

interface BenchRun {
  mode: string;
  commit: string;
  timestamp: string;
  segments: SegmentMetrics[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function note(s: string): void { console.error(`[perf-bench] ${s}`); }

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const lockAgeMs = (): number => {
  try { return Date.now() - statSync(BENCH_LOCK).mtimeMs; }
  catch { return 0; }
};

async function acquireBenchLock(): Promise<boolean> {
  if (process.env.PH_BENCH_LOCK_HELD === '1') return false;
  for (;;) {
    try {
      mkdirSync(BENCH_LOCK);
      writeFileSync(`${BENCH_LOCK}/owner`, `perf-bench pid=${process.pid} ${new Date().toISOString()}\n`);
      note(`bench lock acquired: ${BENCH_LOCK}`);
      return true;
    } catch {
      const age = lockAgeMs();
      if (age > LOCK_STALE_MS) {
        note(`removing stale bench lock (${Math.round(age / 1000)}s old)`);
        rmSync(BENCH_LOCK, { recursive: true, force: true });
        continue;
      }
      note(`bench lock busy (${Math.round(age / 1000)}s old), waiting…`);
      await sleep(5000);
    }
  }
}

function releaseBenchLock(held: boolean): void {
  if (held) rmSync(BENCH_LOCK, { recursive: true, force: true });
}

async function reclaim(port: number): Promise<void> {
  const p = spawn(['sh', '-c', `lsof -ti :${port} | xargs kill -9 2>/dev/null; true`]);
  await p.exited;
  await sleep(300);
}

async function buildAndServe(srcDir: string, outDir: string, port: number): Promise<Subprocess> {
  note(`building ${srcDir} → ${outDir} …`);
  for (let attempt = 1; attempt <= 2; attempt++) {
    const build = spawn(
      [VITE, 'build', '--outDir', outDir],
      { cwd: srcDir, stdout: 'ignore', stderr: 'pipe' },
    );
    const code = await build.exited;
    if (code === 0) break;
    const err = await new Response(build.stderr).text();
    if (attempt >= 2) throw new Error(`vite build failed (attempt ${attempt}): ${err.slice(0, 400)}`);
    note(`build attempt ${attempt} failed — retrying in 60s: ${err.slice(0, 200)}`);
    await sleep(60_000);
  }

  await reclaim(port);
  note(`serving on :${port} …`);
  const proc = spawn(
    [VITE, 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--outDir', outDir],
    { cwd: srcDir, stdout: 'ignore', stderr: 'ignore' },
  );

  for (let i = 0; i < 80; i++) {
    if (proc.exitCode !== null) throw new Error(`vite preview exited (code ${proc.exitCode}) — port :${port} taken?`);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/`);
      if (r.ok) { note(`serving OK on :${port}`); return proc; }
    } catch { /* not up yet */ }
    await sleep(250);
  }
  proc.kill();
  throw new Error(`vite preview not up on :${port} within 20s`);
}

async function ensureBaselineWorktree(): Promise<void> {
  if (existsSync(`${BASELINE_WORKTREE}/package.json`)) {
    note(`baseline worktree exists at ${BASELINE_WORKTREE} — reusing`);
    return;
  }
  note(`creating baseline worktree at ${BASELINE_WORKTREE} …`);
  const head = execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim();
  try {
    execSync(`git worktree add ${BASELINE_WORKTREE} ${head}`, { cwd: ROOT, stdio: 'pipe' });
  } catch (e: any) {
    // If worktree path exists but not a proper worktree, remove and re-add
    execSync(`rm -rf ${BASELINE_WORKTREE}`, { stdio: 'pipe' });
    execSync(`git worktree add ${BASELINE_WORKTREE} ${head}`, { cwd: ROOT, stdio: 'pipe' });
  }
  note(`installing deps in worktree …`);
  const install = spawn(['bun', 'install'], { cwd: BASELINE_WORKTREE, stdout: 'ignore', stderr: 'pipe' });
  const code = await install.exited;
  if (code !== 0) throw new Error(`bun install in worktree failed: ${await new Response(install.stderr).text()}`);
}

// ---------------------------------------------------------------------------
// Browser + tour
// ---------------------------------------------------------------------------

async function launchBrowser(): Promise<Browser> {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    protocolTimeout: 120_000,
    defaultViewport: { width: 1280, height: 800 },
    args: [
      '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1280,800',
    ],
  });
}

// Measures FPS over `seconds` using rAF deltas → returns { mean, p5, p1 }.
// Optional warmupSeconds records but discards early frames (useful for SPAWN,
// where boot-time uploads are tracked separately from playable-frame stability).
const measureFps = async (
  page: Page,
  seconds: number,
  warmupSeconds = 0,
): Promise<{ mean: number; p5: number; p1: number }> => {
  return page.evaluate(async ({ s, w }) => {
    const deltas: { dt: number; t: number }[] = [];
    let last = performance.now();
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const frame = (): void => {
        const now = performance.now();
        deltas.push({ dt: now - last, t: now - t0 });
        last = now;
        if (now - t0 < (s + w) * 1000) requestAnimationFrame(frame);
        else done();
      };
      requestAnimationFrame(frame);
    });
    // drop first few frames (warmup)
    const clean = deltas
      .filter((d) => d.t >= w * 1000)
      .slice(3)
      .map((d) => d.dt)
      .filter((d) => d > 0 && d < 500);
    if (clean.length === 0) return { mean: 0, p5: 0, p1: 0 };
    const fps = clean.map((d) => 1000 / d).sort((a, b) => a - b);
    const mean = fps.reduce((s2, v) => s2 + v, 0) / fps.length;
    const p5 = fps[Math.floor(fps.length * 0.05)] ?? fps[0];
    const p1 = fps[Math.floor(fps.length * 0.01)] ?? fps[0];
    return { mean: Math.round(mean), p5: Math.round(p5), p1: Math.round(p1) };
  }, { s: seconds, w: warmupSeconds });
};

// Sample renderer.info via cumulative diff: install a per-frame accumulator once,
// then snapshot it at 1s intervals. This avoids fighting THREE's own reset().
const installRendererSampler = async (page: Page): Promise<void> => {
  await page.evaluate(() => {
    if ((window as any).__ph_sampler) return; // already installed
    const ph = (window as any).__ph;
    if (!ph?.engine?.renderer) return;
    const renderer = ph.engine.renderer;
    const orig = renderer.render.bind(renderer);
    let callsAcc = 0;
    let trisAcc = 0;
    let frameCount = 0;
    (renderer as any).render = function (...args: unknown[]) {
      orig(...args);
      callsAcc += renderer.info.render?.calls ?? 0;
      trisAcc += renderer.info.render?.triangles ?? 0;
      frameCount++;
    };
    (window as any).__ph_sampler = {
      snap: () => {
        const c = callsAcc;
        const t = trisAcc;
        const f = frameCount;
        callsAcc = 0; trisAcc = 0; frameCount = 0;
        return { calls: f > 0 ? Math.round(c / f) : -1, triangles: f > 0 ? Math.round(t / f) : -1 };
      },
    };
  });
};

// Take one sample: per-frame-averaged draw calls + triangles + heap
const sampleRenderer = async (page: Page): Promise<{ calls: number; triangles: number; heapMB: number | null }> => {
  return page.evaluate(() => {
    const sampler = (window as any).__ph_sampler;
    const heapMB = (performance as any).memory
      ? Math.round((performance as any).memory.usedJSHeapSize / 1_048_576)
      : null;
    if (!sampler) return { calls: -1, triangles: -1, heapMB };
    const { calls, triangles } = sampler.snap();
    return { calls, triangles, heapMB };
  });
};

// Average multiple renderer samples taken 1s apart over `count` seconds
const avgRenderer = async (
  page: Page,
  count: number,
  warmupSeconds = 0,
): Promise<{ drawCalls: number; triangles: number; heapMB: number | null }> => {
  await installRendererSampler(page);
  if (warmupSeconds > 0) {
    await sleep(warmupSeconds * 1000);
    await sampleRenderer(page); // flush warmup accumulator
  }
  const samples: { calls: number; triangles: number; heapMB: number | null }[] = [];
  for (let i = 0; i < count; i++) {
    await sleep(1000);
    samples.push(await sampleRenderer(page));
  }
  const valid = samples.filter((s) => s.calls >= 0);
  if (valid.length === 0) return { drawCalls: -1, triangles: -1, heapMB: null };
  const drawCalls = Math.round(valid.reduce((a, s) => a + s.calls, 0) / valid.length);
  const triangles = Math.round(valid.reduce((a, s) => a + s.triangles, 0) / valid.length);
  const heapMB = valid.some((s) => s.heapMB !== null)
    ? Math.round(valid.filter((s) => s.heapMB !== null).reduce((a, s) => a + s.heapMB!, 0) / valid.filter((s) => s.heapMB !== null).length)
    : null;
  return { drawCalls, triangles, heapMB };
};

async function runTour(page: Page, url: string): Promise<SegmentMetrics[]> {
  const results: SegmentMetrics[] = [];

  note(`navigating to ${url}`);
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 30_000 });
  await sleep(1500);

  // Click HUNT ALONE
  const clicked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    if (b) (b as HTMLButtonElement).click();
    return !!b;
  });
  if (!clicked) throw new Error('HUNT ALONE button not found');

  // Wait for game world
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 }).catch(() => {
    note('WARN: __ph never appeared within 15s — proceeding anyway');
  });
  await sleep(2000); // let the world settle

  note('segment: SPAWN (2.5s warmup discard, then standing still 6s)');
  const [spawnFps, spawnRend] = await Promise.all([
    measureFps(page, 6, 2.5),
    avgRenderer(page, 6, 2.5),
  ]);
  results.push({ segment: 'SPAWN', fpsMean: spawnFps.mean, fpsP5: spawnFps.p5, fpsP1: spawnFps.p1, ...spawnRend });

  note('segment: WALK (hold W 6s)');
  await page.keyboard.down('w');
  const [walkFps, walkRend] = await Promise.all([
    measureFps(page, 6),
    avgRenderer(page, 6),
  ]);
  await page.keyboard.up('w');
  results.push({ segment: 'WALK', fpsMean: walkFps.mean, fpsP5: walkFps.p5, fpsP1: walkFps.p1, ...walkRend });

  note('segment: VISTA (yaw sweep 120deg, 6s)');
  // Try __ph yaw control; if not available, dispatch pointer-locked mousemove events
  const hasYawCtrl = await page.evaluate(() => {
    const ph = (window as any).__ph;
    return !!(ph?.player?.viewYaw !== undefined || ph?.player?.yaw !== undefined);
  });
  if (hasYawCtrl) {
    // Rotate via direct property mutation (avoids pointer lock requirement)
    await page.evaluate(() => {
      const ph = (window as any).__ph;
      const player = ph.player;
      const startYaw = player.viewYaw ?? player.yaw ?? 0;
      const targetYaw = startYaw + (2 * Math.PI * 120) / 360;
      const steps = 60;
      const step = (targetYaw - startYaw) / steps;
      let i = 0;
      const id = setInterval(() => {
        i++;
        const y = startYaw + step * i;
        if ('viewYaw' in player) player.viewYaw = y;
        else player.yaw = y;
        if (i >= steps) clearInterval(id);
      }, 100);
    });
  } else {
    // Synthetic mousemove events (works even without pointer lock in some engines)
    await page.mouse.move(640, 400);
    const totalPx = 600; // ~120 degrees at typical sensitivity
    const steps = 60;
    for (let i = 0; i < steps; i++) {
      await page.mouse.move(640 + Math.round((totalPx / steps) * i), 400);
      await sleep(100);
    }
  }
  const [vistaFps, vistaRend] = await Promise.all([
    measureFps(page, 6),
    avgRenderer(page, 6),
  ]);
  results.push({ segment: 'VISTA', fpsMean: vistaFps.mean, fpsP5: vistaFps.p5, fpsP1: vistaFps.p1, ...vistaRend });

  note('segment: SPRINT (W+Shift toward herd 8s)');
  await page.keyboard.down('w');
  await page.keyboard.down('ShiftLeft');
  const [sprintFps, sprintRend] = await Promise.all([
    measureFps(page, 8),
    avgRenderer(page, 8),
  ]);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('w');
  results.push({ segment: 'SPRINT', fpsMean: sprintFps.mean, fpsP5: sprintFps.p5, fpsP1: sprintFps.p1, ...sprintRend });

  return results;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

const REPORT_PATH = new URL('PERF-REPORT.md', import.meta.url).pathname;

function ensureReportHeader(): void {
  if (existsSync(REPORT_PATH)) return;
  const header = `# Primal Hunt — Performance Benchmark Report

Auto-generated by \`bun verification/loop2/perf-bench.ts\`.

## Usage

\`\`\`
bun verification/loop2/perf-bench.ts baseline    # build git HEAD → port 5393
bun verification/loop2/perf-bench.ts current     # build dirty tree → port 5394
bun verification/loop2/perf-bench.ts <url>       # tour any URL
\`\`\`

## Gate: 55+ fps at 1280×800

**Visual agents:** run \`baseline\` once before your change, then \`current\` after.
Regression = **>10% fps p5 drop** OR **>1.5× draw calls** vs baseline → fix before commit.

## Results

`;
  appendFileSync(REPORT_PATH, header);
}

function appendReportRow(run: BenchRun): void {
  ensureReportHeader();
  const lines: string[] = [];
  lines.push(`### ${run.timestamp} — mode: ${run.mode} — commit: \`${run.commit}\``);
  lines.push('');
  lines.push('| segment | fps mean | fps p5 | fps p1 | draw calls | triangles | heap MB |');
  lines.push('|---------|----------|--------|--------|------------|-----------|---------|');
  for (const s of run.segments) {
    lines.push(
      `| ${s.segment} | ${s.fpsMean} | ${s.fpsP5} | ${s.fpsP1} | ${s.drawCalls} | ${s.triangles} | ${s.heapMB ?? 'n/a'} |`,
    );
  }
  lines.push('');
  appendFileSync(REPORT_PATH, lines.join('\n') + '\n');
}

// ---------------------------------------------------------------------------
// Regression detection
// ---------------------------------------------------------------------------

function checkRegressions(baseline: BenchRun, current: BenchRun): string[] {
  const regressions: string[] = [];
  for (const seg of SEGMENTS) {
    const b = baseline.segments.find((s) => s.segment === seg);
    const c = current.segments.find((s) => s.segment === seg);
    if (!b || !c) continue;
    if (b.fpsP5 > 0 && c.fpsP5 < b.fpsP5 * 0.9) {
      regressions.push(`${seg}: fps p5 dropped ${b.fpsP5} → ${c.fpsP5} (${Math.round((1 - c.fpsP5 / b.fpsP5) * 100)}% drop)`);
    }
    if (b.drawCalls > 0 && c.drawCalls > b.drawCalls * 1.5) {
      regressions.push(`${seg}: draw calls increased ${b.drawCalls} → ${c.drawCalls} (${(c.drawCalls / b.drawCalls).toFixed(2)}×)`);
    }
    if (c.fpsP5 < 55) {
      regressions.push(`${seg}: fps p5 ${c.fpsP5} below 55fps gate`);
    }
  }
  return regressions;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const lockHeld = await acquireBenchLock();
  const arg = process.argv[2] ?? 'baseline';
  const mode = arg === 'baseline' || arg === 'current' ? arg : 'url';

  let serverProc: Subprocess | null = null;
  let url: string;
  let commit = 'unknown';
  let srcDir = ROOT;
  let outDir = '';
  let port = 0;

  try {
    if (mode === 'url') {
      url = arg;
      commit = 'external';
    } else if (mode === 'baseline') {
      await ensureBaselineWorktree();
      srcDir = BASELINE_WORKTREE;
      outDir = `${BASELINE_WORKTREE}/dist-perf`;
      port = PORT_BASELINE;
      commit = execSync('git rev-parse --short HEAD', { cwd: BASELINE_WORKTREE }).toString().trim() + '-wt';
      await reclaim(port);
      serverProc = await buildAndServe(srcDir, outDir, port);
      url = `http://127.0.0.1:${port}/`;
    } else {
      // current
      srcDir = ROOT;
      outDir = `${ROOT}/dist-perf-b2`;
      port = PORT_CURRENT;
      commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim() + '-dirty';
      await reclaim(port);
      serverProc = await buildAndServe(srcDir, outDir, port);
      url = `http://127.0.0.1:${port}/`;
    }

    const browser = await launchBrowser();
    let segments: SegmentMetrics[];
    try {
      const page = await browser.newPage();
      segments = await runTour(page, url);
    } finally {
      await browser.close();
    }

    const run: BenchRun = {
      mode: mode === 'url' ? `url:${arg}` : mode,
      commit,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      segments,
    };

    appendReportRow(run);

    // Build summary for stdout
    const fpsBySegment: Record<string, { mean: number; p5: number; p1: number }> = {};
    const callsBySegment: Record<string, number> = {};
    const trisBySegment: Record<string, number> = {};
    for (const s of segments) {
      fpsBySegment[s.segment] = { mean: s.fpsMean, p5: s.fpsP5, p1: s.fpsP1 };
      callsBySegment[s.segment] = s.drawCalls ?? -1;
      trisBySegment[s.segment] = s.triangles;
    }

    const output = {
      mode: run.mode,
      commit: run.commit,
      timestamp: run.timestamp,
      fpsBySegment,
      calls: callsBySegment,
      tris: trisBySegment,
      segments,
    };
    console.log(JSON.stringify(output, null, 2));

  } finally {
    if (serverProc) {
      serverProc.kill();
      await sleep(500);
      if (port) await reclaim(port);
    }
    releaseBenchLock(lockHeld);
  }
}

main().catch((e) => {
  console.error('[perf-bench] FATAL:', e.message ?? e);
  process.exit(1);
});
