// Focused regression: evolving from afarensis to Homo erectus must not crash.
// This catches page/runtime errors after the exact rung-1 → rung-2 transition.

import type { Browser } from 'puppeteer-core';
import {
  URL_ROOT as LOCAL_URL_ROOT, clickButton, collectErrors, launchBrowser, sleep, startDevServer, waitForWorld,
} from './helpers';

const argRoot = process.argv.find((a) => /^https?:\/\//.test(a));
const URL_ROOT = argRoot ? new URL(argRoot.endsWith('/') ? argRoot : `${argRoot}/`).href : LOCAL_URL_ROOT;

async function main(): Promise<void> {
  const server = argRoot ? null : await startDevServer();
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    const errors = collectErrors(page);
    await page.goto(`${URL_ROOT}?mode=evolution`, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 });
    const clicked = await clickButton(page, 'BEGIN EVOLUTION');
    if (!clicked) throw new Error('BEGIN EVOLUTION button missing');
    await waitForWorld(page, 20_000);
    await sleep(2_000);

    const before = await page.evaluate(() => {
      const ph = (window as any).__ph;
      ph.evo?.update?.(999);
      return {
        mode: ph.mode,
        rung: ph.localStanding?.()?.rung ?? ph.evo?.selfRung ?? null,
        bots: ph.bots?.profiles?.()?.length ?? 0,
      };
    });

    const evolved = await page.evaluate(async () => {
      const ph = (window as any).__ph;
      const first = ph.evoDebug?.localKill?.();
      await new Promise((r) => requestAnimationFrame(r));
      const second = ph.evoDebug?.localKill?.();
      for (let i = 0; i < 8; i++) await new Promise((r) => requestAnimationFrame(r));
      const standing = ph.localStanding?.();
      return {
        first,
        second,
        standing,
        mode: ph.mode,
        banner: {
          kicker: document.querySelector('.ph-evo-kicker')?.textContent ?? '',
          title: document.querySelector('.ph-evo-title')?.textContent ?? '',
        },
        canvas: !!document.querySelector('canvas'),
        bodyText: document.body.innerText.slice(0, 500),
      };
    });
    await sleep(1_000);

    if (errors.length) throw new Error(`runtime errors after evolve: ${errors.join(' | ')}`);
    if (before.mode !== 'evolution') throw new Error(`wrong mode before evolve: ${JSON.stringify(before)}`);
    if (evolved.mode !== 'evolution') throw new Error(`wrong mode after evolve: ${JSON.stringify(evolved)}`);
    if (evolved.second?.rung !== 2 || evolved.standing?.rung !== 2) {
      throw new Error(`did not reach rung 2: ${JSON.stringify(evolved)}`);
    }
    if (!/HOMO ERECTUS/i.test(evolved.banner.title)) {
      throw new Error(`missing Homo erectus banner: ${JSON.stringify(evolved.banner)}`);
    }
    if (!evolved.canvas) throw new Error('canvas disappeared after evolve');
    console.log(`PASS evolution-rung-crash: rung=${evolved.standing.rung} banner=${evolved.banner.kicker} ${evolved.banner.title}`);
  } finally {
    await browser?.close().catch(() => {});
    server?.kill();
  }
}

await main();
