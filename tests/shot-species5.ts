// Species5 verification — screenshots the 5-card hunt lobby with each species
// selected so the preview morph + card readability can be eyeballed.
// `bun tests/shot-species5.ts` → verification/species5/*.png on :5400.

import puppeteer from 'puppeteer-core';
import { spawn } from 'bun';
import { mkdir } from 'node:fs/promises';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VITE = 'node_modules/.bin/vite';
const PORT = 5400;
const ROOT = `http://127.0.0.1:${PORT}/`;
const OUT = new URL('../verification/species5/', import.meta.url).pathname;

const SPECIES = ['afarensis', 'erectus', 'heidelbergensis', 'neanderthal', 'sapiens'];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const server = spawn([VITE, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', 'dist'],
    { stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 30; i++) {
    try { if ((await fetch(ROOT)).ok) break; } catch { /* not up yet */ }
    await sleep(500);
  }

  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
  });
  try {
    const page = await browser.newPage();
    await page.goto(ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForSelector('.ph-card-sp', { timeout: 10_000 });
    // Ensure HUNT mode (it is default, but click the card by title to be safe).
    for (const sp of SPECIES) {
      // click the species card whose title matches the short code (prefix match)
      const clicked = await page.evaluate((species: string) => {
        const cards = [...document.querySelectorAll<HTMLButtonElement>('.ph-card-sp')];
        // map species → expected title prefix
        const titles: Record<string, string> = {
          afarensis: 'AFAREN', erectus: 'ERECTUS', heidelbergensis: 'HEIDEL',
          neanderthal: 'NEANDER', sapiens: 'SAPIENS',
        };
        const want = titles[species];
        const card = cards.find((c) => c.querySelector('.ph-card-title')?.textContent?.startsWith(want));
        if (card) { card.click(); return true; }
        return false;
      }, sp);
      if (!clicked) { console.log(`[WARN] could not find card for ${sp}`); continue; }
      await sleep(2200); // let the preview rebuild + morph apply + turntable sway
      await page.screenshot({ path: `${OUT}lobby-${sp}.png` });
      console.log(`[shot] ${sp} → verification/species5/lobby-${sp}.png`);
    }
    // a full-panel shot of the 5-card row at default (sapiens)
    await page.screenshot({ path: `${OUT}lobby-5cards.png` });
    console.log('[shot] 5-card row → verification/species5/lobby-5cards.png');
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }
}

await main();
