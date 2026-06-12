// World-stories visual verification — starts its own vite, drives /stories.html,
// stages the wolf-steal beat, captures the four story screenshots.
// `bun tests/stories-verify.ts`
import { spawn } from 'bun';
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5396;
const PAGE_URL = `http://127.0.0.1:${PORT}/stories.html`;
const OUT = new URL('../verification/world-stories/', import.meta.url).pathname;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function waitServer(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(PAGE_URL)).ok) return; } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('vite never came up');
}

async function main(): Promise<void> {
  const server = spawn(['npx', 'vite', '--port', String(PORT), '--host', '127.0.0.1'], {
    cwd: new URL('..', import.meta.url).pathname, stdout: 'ignore', stderr: 'ignore',
  });
  try {
    await waitServer();
    const browser = await puppeteer.launch({
      executablePath: CHROME, headless: true,
      defaultViewport: { width: 1280, height: 800 },
      args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
    });
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(PAGE_URL, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForFunction('!!window.__stories', { timeout: 15_000 });
    await sleep(1500);

    const modes = (): Promise<{ mode: string; hasMeat: boolean; x: number; z: number }[]> =>
      page.evaluate('window.__stories.wolfModes()') as Promise<{ mode: string; hasMeat: boolean; x: number; z: number }[]>;
    const carc = (): Promise<{ x: number; z: number }> =>
      page.evaluate('window.__stories.carcass()') as Promise<{ x: number; z: number }>;
    const near = async (r: number): Promise<number> => {
      const c = await carc(); const ms = await modes();
      return ms.filter((m) => Math.hypot(m.x - c.x, m.z - c.z) < r).length;
    };

    // --- Aurora ---
    await page.evaluate("window.__stories.look('aurora')");
    await sleep(1300);
    await page.screenshot({ path: `${OUT}aurora.png` });
    console.log('captured aurora.png');

    // --- Stage a deer carcass + converge (player away → undefended) ---
    await page.evaluate('window.__stories.setPlayer(40, 300, 0)');
    await page.evaluate('window.__stories.stageDeerKill()');
    await page.evaluate("window.__stories.look('converge')");
    // Freeze the frame when ≥3 wolves are tight on the carcass (within ~12 m) — the
    // pack-on-the-kill read. Pause so they don't scatter before the shutter.
    let converged = false;
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      if ((await near(12)) >= 3) { converged = true; break; }
    }
    await page.evaluate('window.__stories.pause(true)');
    await sleep(150);
    await page.screenshot({ path: `${OUT}wolves-converge.png` });
    await page.evaluate('window.__stories.pause(false)');
    console.log(`captured wolves-converge.png (converged=${converged})`);

    // --- Meat-drag: wait for hasMeat, then chase-cam the carrying wolf ---
    let stole = false, carrier = -1;
    for (let i = 0; i < 70; i++) {
      const ms = await modes();
      carrier = ms.findIndex((m) => m.hasMeat);
      if (carrier >= 0) { stole = true; break; }
      await sleep(150);
    }
    if (carrier >= 0) {
      // Freeze the sim mid-drag so the carrier + the red chunk in its jaws stay framed.
      await page.evaluate('window.__stories.pause(true)');
      await page.evaluate(`window.__stories.lookWolf(${carrier})`);
      await sleep(300);
    }
    await page.screenshot({ path: `${OUT}meat-drag.png` });
    await page.evaluate('window.__stories.pause(false)');
    console.log(`captured meat-drag.png (stole=${stole}, carrier=${carrier})`);

    // --- Ravens over the carcass (player AT the kill so the flock wheels there) ---
    await page.evaluate('window.__stories.stageDeerKill()');
    await page.evaluate('window.__stories.setPlayer(80, 350, 0)');
    await page.evaluate("window.__stories.look('ravens')");
    await sleep(2200); // let the flock ease its wheel center onto the carcass
    const ravens = await page.evaluate('window.__stories.ravenCount()');
    await page.screenshot({ path: `${OUT}ravens.png` });
    console.log(`captured ravens.png (instanced=${ravens})`);

    console.log('final wolf modes:', JSON.stringify(await modes()));
    console.log('console errors:', errors.filter((e) => !/favicon/i.test(e)).slice(0, 5));
    await browser.close();
  } finally {
    server.kill();
  }
}

await main();
