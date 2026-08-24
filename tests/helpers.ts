// e2e harness helpers — dev server, browser, console capture, result log.
// Run via `bun tests/e2e.ts`. No src/ imports: tests drive the real page.

import { spawn, type Subprocess } from 'bun';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

export const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const PORT = 5377; // 5199 belongs to other agents — never use it
export const URL_ROOT = `http://127.0.0.1:${PORT}/`;
const ROOT = new URL('..', import.meta.url).pathname;
const BENCH_LOCK = '/tmp/ph-bench.lock';
const LOCK_STALE_MS = 10 * 60_000;

// ---- server ----
// NOT `vite dev`: concurrent agents editing src/ trigger HMR full page reloads
// mid-test (observed: "page reload src/entities/deer.ts" wiping the lobby click).
// We snapshot via `vite build` (no tsc — transient agent TS errors shouldn't block
// e2e) and serve the static bundle with `vite preview`, which never reloads.

const VITE = `${ROOT}node_modules/.bin/vite`; // direct bin — `bun x` wraps vite in a child
// that survives proc.kill() and squats on :5377 as an orphan (bit us on run 2).

async function waitForBenchLock(): Promise<void> {
  if (process.env.PH_BENCH_LOCK_HELD === '1') return;
  for (;;) {
    const stat = spawn(['sh', '-c', `[ -d ${BENCH_LOCK} ] && stat -f %m ${BENCH_LOCK} || true`], {
      stdout: 'pipe', stderr: 'ignore',
    });
    const mtime = (await new Response(stat.stdout).text()).trim();
    await stat.exited;
    if (!mtime) return;
    const age = Date.now() - Number(mtime) * 1000;
    if (age > LOCK_STALE_MS) {
      const rm = spawn(['rm', '-rf', BENCH_LOCK]);
      await rm.exited;
      return;
    }
    console.log(`[bench-lock] ${BENCH_LOCK} active; waiting before browser suite`);
    await sleep(5000);
  }
}

export async function startDevServer(): Promise<Subprocess> {
  await waitForBenchLock();
  // Pre-flight: reclaim OUR port from any orphan of a previous run (5377 is e2e-owned).
  const orphans = spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await orphans.exited;
  for (let attempt = 1; ; attempt++) { // a mid-edit save can break one build — retry once
    const build = spawn([VITE, 'build', '--outDir', 'dist-e2e'], {
      cwd: ROOT, stdout: 'ignore', stderr: 'pipe',
    });
    if ((await build.exited) === 0) break;
    if (attempt >= 2) throw new Error(`vite build failed twice: ${await new Response(build.stderr).text()}`);
  }
  const proc = spawn(
    [VITE, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', 'dist-e2e'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' },
  );
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) throw new Error(`vite preview exited early (code ${proc.exitCode}) — port :${PORT} taken?`);
    try {
      const r = await fetch(URL_ROOT);
      if (r.ok) return proc;
    } catch { /* not up yet */ }
    await sleep(250);
  }
  proc.kill();
  throw new Error(`vite preview did not serve on :${PORT} within 15s`);
}

// ---- browser ----

export async function launchBrowser(): Promise<Browser> {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true, // puppeteer-core 25: true = new headless
    defaultViewport: { width: 1280, height: 800 },
    args: [
      '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', // real GPU for WebGL fps
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding', // keep rAF alive on both MP pages
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1280,800',
    ],
  });
}

// ---- console error capture ----

/** Errors that are known-harmless (FACTS.md) or expected network flake. */
const IGNORE = [
  /favicon/i, // known 404, fix slated for P7
  /WebSocket|wss:|relay|nostr/i, // trystero nostr relays flake; MP tests tolerate
  /ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|net::/i,
];

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (!IGNORE.some((re) => re.test(text))) errors.push(`console: ${text}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

// ---- page actions ----

/** Click a lobby button by exact trimmed text (programmatic click — handlers are onclick). */
export async function clickButton(page: Page, text: string): Promise<boolean> {
  return page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === t);
    if (b) (b as HTMLButtonElement).click();
    return !!b;
  }, text);
}

export async function buttonTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? ''));
}

/** Wait until window.__ph exists (game world booted). */
export async function waitForWorld(page: Page, timeoutMs: number): Promise<void> {
  await page.waitForFunction(() => '__ph' in window, { timeout: timeoutMs });
}

// AnimalWire tuple layout: [id, kindIdx, x, z, yaw, speed01, hp];
// kind 0=mammoth 1=deer 2=wolf 3=hare 4=bison 5=reindeer.
export interface AnimalSnap { id: number; kind: number; x: number; z: number; hp: number }
export type AnimalCounts = {
  mammoths: number;
  deer: number;
  wolves: number;
  hares: number;
  bison: number;
  reindeer: number;
};

export async function herdState(page: Page): Promise<AnimalSnap[]> {
  return page.evaluate(() => (window as any).__ph.herd.state()
    .map((w: number[]) => ({ id: w[0], kind: w[1], x: w[2], z: w[3], hp: w[6] })));
}

export async function faunaState(page: Page): Promise<AnimalSnap[]> {
  return page.evaluate(() => (window as any).__ph.fauna.state()
    .map((w: number[]) => ({ id: w[0], kind: w[1], x: w[2], z: w[3], hp: w[6] })));
}

export function animalCounts(herd: AnimalSnap[], fauna: AnimalSnap[]): AnimalCounts {
  const liveHerd = herd.filter((a) => a.hp > 0);
  const liveFauna = fauna.filter((a) => a.hp > 0);
  return {
    mammoths: liveHerd.length,
    deer: liveFauna.filter((a) => a.kind === 1).length,
    wolves: liveFauna.filter((a) => a.kind === 2).length,
    hares: liveFauna.filter((a) => a.kind === 3).length,
    bison: liveFauna.filter((a) => a.kind === 4).length,
    reindeer: liveFauna.filter((a) => a.kind === 5).length,
  };
}

export function animalRosterOk(c: AnimalCounts): boolean {
  return c.mammoths >= 6 && c.deer >= 16 && c.wolves >= 4
    && c.hares >= 5 && c.bison >= 5 && c.reindeer >= 12;
}

export function animalCountsDetail(c: AnimalCounts): string {
  return `mammoths=${c.mammoths}/>=6 deer=${c.deer}/>=16 hares=${c.hares}/>=5 `
    + `bison=${c.bison}/>=5 reindeer=${c.reindeer}/>=12 wolves=${c.wolves}/>=4`;
}

export async function playerPos(page: Page): Promise<{ x: number; y: number; z: number }> {
  return page.evaluate(() => {
    const p = (window as any).__ph.player.position;
    return { x: p.x, y: p.y, z: p.z };
  });
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export const dist2d = (a: { x: number; z: number }, b: { x: number; z: number }): number =>
  Math.hypot(a.x - b.x, a.z - b.z);

// ---- result log ----

export type Status = 'PASS' | 'FAIL' | 'SKIPPED';
const results: { name: string; status: Status; detail: string }[] = [];
const lines: string[] = [];

export function log(msg: string): void {
  lines.push(msg);
  console.log(msg);
}

export function record(name: string, status: Status, detail = ''): void {
  results.push({ name, status, detail });
  log(`[${status}] ${name}${detail ? ` — ${detail}` : ''}`);
}

export function summarize(): { exitCode: number; text: string } {
  const pass = results.filter((r) => r.status === 'PASS').length;
  const fail = results.filter((r) => r.status === 'FAIL').length;
  const skip = results.filter((r) => r.status === 'SKIPPED').length;
  log('');
  log('==== SUMMARY ====');
  for (const r of results) log(`${r.status.padEnd(7)} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
  log(`TOTAL: ${pass} pass, ${fail} fail, ${skip} skipped`);
  return { exitCode: fail > 0 ? 1 : 0, text: lines.join('\n') + '\n' };
}
