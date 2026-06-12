// Solo-hunt tribe-mate verification shots from /tribe.html. Captures: (a) two
// mates following the player, (b) fan-out flank positions during a hunt, (c) panic
// scatter + a downed (trampled) mate during a charge, (d) campfire idle/celebrate.
// The tribe.ts wiring isn't applied to the real game (see INTEGRATION-tribe.md);
// the harness constructs terrain + player-stub + herd + TribeMates directly.
// Run: bun tests/verify-tribe.ts
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { spawn } from 'bun';
import { sleep } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5403;
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = path.join(ROOT, 'verification/tribe-bots');
fs.mkdirSync(OUT, { recursive: true });

async function startVite(): Promise<{ kill: () => void }> {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const proc = spawn([`${ROOT}node_modules/.bin/vite`, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/tribe.html`)).ok) return { kill: () => proc.kill() }; } catch { /* up soon */ }
    await sleep(250);
  }
  proc.kill();
  throw new Error('vite did not start');
}

async function open(browser: Browser, query: string, settle = 3500): Promise<Page> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errs: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/tribe.html?${query}`, { waitUntil: 'networkidle2', timeout: 30_000 });
  await sleep(settle);
  (page as unknown as { __errs: string[] }).__errs = errs;
  return page;
}

async function shot(page: Page, label: string): Promise<void> {
  await page.screenshot({ path: path.join(OUT, `${label}.png`), type: 'png' });
  const info = await page.$eval('#info', (el) => el.textContent ?? '').catch(() => '');
  console.log(`  saved ${label}.png`);
  console.log(`    ${info.replace(/\n/g, ' | ')}`);
  const errs = (page as unknown as { __errs: string[] }).__errs;
  if (errs.length) console.log(`    !! console errors: ${errs.slice(0, 3).join(' / ')}`);
}

/** Read live mate poses from the harness for numeric proof. */
async function poses(page: Page): Promise<{ name: string; x: number; z: number; anim: string }[]> {
  return page.evaluate(() => {
    const t = (window as unknown as { __tribe: { tribe: { playerStates(): { name: string; x: number; z: number; anim: string }[] } } }).__tribe;
    return t.tribe.playerStates().map((s) => ({ name: s.name, x: Math.round(s.x), z: Math.round(s.z), anim: s.anim }));
  });
}

async function main(): Promise<void> {
  const vite = await startVite();
  console.log(`vite up on :${PORT}`);
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
  });
  try {
    // (a) FOLLOW — mates trail the player in the 8-15m band (run a few seconds).
    let p = await open(browser, 'scene=follow&cam=iso&run=1', 5000);
    const followPose = await poses(p);
    const px = await p.evaluate(() => (window as unknown as { __tribe: { player: { x: number; z: number } } }).__tribe.player);
    const followDists = followPose.map((m) => Math.round(Math.hypot(m.x - px.x, m.z - px.z)));
    console.log(`  FOLLOW player(${Math.round(px.x)},${Math.round(px.z)}) mate dists: ${followDists.join(', ')}m`);
    await shot(p, 'a-follow');
    await p.close();

    // (b) FLANK — player engaged near the herd; mates fan to ±40° standoff.
    // Top-down reads the fan-out geometry (mates ~70m apart around the herd).
    p = await open(browser, 'scene=flank&cam=top&run=1', 5000);
    const flankPose = await poses(p);
    console.log(`  FLANK mates: ${flankPose.map((m) => `${m.name}(${m.x},${m.z})`).join(' ')}`);
    await shot(p, 'b-flank');
    await p.close();

    // (c) PANIC — a charge near the player; one mate trampled-down, both scatter.
    // Top-down reads the scatter vectors away from the charger.
    p = await open(browser, 'scene=panic&cam=top&run=1', 5000);
    const panicPose = await poses(p);
    console.log(`  PANIC mates: ${panicPose.map((m) => `${m.name}(${m.x},${m.z}) ${m.anim}`).join(' ')}`);
    await shot(p, 'c-panic-scatter');
    await p.close();

    // (d) CAMPFIRE — idle/celebrate by the fire (chase cam frames the camp).
    p = await open(browser, 'scene=campfire&cam=iso&run=1', 4000);
    await shot(p, 'd-campfire-idle');
    await p.close();

    console.log('\nVERIFY DONE — shots in verification/tribe-bots/');
  } finally {
    await browser.close();
    vite.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
