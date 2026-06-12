// Final comparison screenshot — same angle as live-world-clear.png (original eyesore reference)
// The original had: player facing ~east/northeast (yaw ≈ -PI*0.55), pitch ~0.1 (slight down)
// From live-world-clear.png: neon tufts right, dark trunks left, pink ground

import type { Browser, Page } from 'puppeteer-core';
import { launchBrowser, startDevServer, sleep, URL_ROOT } from './helpers';
import * as path from 'path';
import * as fs from 'fs';

const OUT = path.join(new URL('..', import.meta.url).pathname, 'verification/world-clutter');
fs.mkdirSync(OUT, { recursive: true });

async function bootWorld(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    (b as HTMLButtonElement)?.click();
  });
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 });
  await sleep(4_000);
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('div')].find((d) => d.textContent?.includes('Click to enter'));
    if (el) el.style.display = 'none';
  });
  return page;
}

async function main(): Promise<void> {
  const server = await startDevServer();
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await bootWorld(browser);

    // Yaw/pitch that recreates the original live-world-clear.png angle
    // The original shows: flat steppe ahead, trees left, tufts right, slightly down
    await page.evaluate((yaw, pitch) => {
      const ph = (window as any).__ph;
      ph.player.yaw = yaw;
      ph.player.pitch = pitch;
    }, -Math.PI * 0.45, 0.08);
    await sleep(400);
    const file = path.join(OUT, 'after-final-compare.png');
    await page.screenshot({ path: file, type: 'png' });
    console.log(`saved: ${file}`);

    // Also capture facing directly toward meat-rack / camp
    await page.evaluate((yaw, pitch) => {
      const ph = (window as any).__ph;
      ph.player.yaw = yaw;
      ph.player.pitch = pitch;
    }, 0, 0.05);
    await sleep(400);
    const file2 = path.join(OUT, 'after-camp-facing.png');
    await page.screenshot({ path: file2, type: 'png' });
    console.log(`saved: ${file2}`);

    const fps = await page.evaluate(() => (window as any).__ph.engine.fps as number);
    console.log(`fps: ${fps} (budget: 55+)`);
    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
}

await main();
