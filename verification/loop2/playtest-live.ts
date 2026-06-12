// Chat B (verifier loop) — live-production playtest against the 5 first-60s questions.
// `bun verification/loop2/playtest-live.ts [url]` — read-only, no src/ imports, no dev
// server, no shared ports. Screenshots land next to this file.

import { launchBrowser, clickButton, buttonTexts, collectErrors, sleep } from '../../tests/helpers';
import type { Page } from 'puppeteer-core';

const TARGET = process.argv[2] ?? 'https://primal-hunt-bslv.vercel.app';
const OUT = new URL('.', import.meta.url).pathname;
const HERD = { x: 130, z: -100 };

function note(s: string): void { console.log(`[playtest] ${s}`); }

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `${OUT}${name}.png` as `${string}.png` });
  note(`shot → verification/loop2/${name}.png`);
}

async function fps(page: Page, seconds: number): Promise<number> {
  return page.evaluate(async (s) => {
    let n = 0;
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const tick = (): void => { n++; performance.now() - t0 < s * 1000 ? requestAnimationFrame(tick) : done(); };
      requestAnimationFrame(tick);
    });
    return Math.round(n / s);
  }, seconds);
}

async function main(): Promise<void> {
  const browser = await launchBrowser();
  const page = await browser.newPage();
  const errors = collectErrors(page);

  const t0 = Date.now();
  await page.goto(TARGET, { waitUntil: 'networkidle2', timeout: 30_000 });
  note(`loaded ${TARGET} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  await sleep(1500);
  await shot(page, 'live-01-landing');
  const buttons = await buttonTexts(page);
  note(`lobby buttons: [${buttons.filter(Boolean).join(' | ')}]`);
  const headline = await page.evaluate(() =>
    (document.querySelector('h1, .ph-title, .ph-lobby h2')?.textContent ?? '').trim().slice(0, 120));
  note(`headline: "${headline}"`);

  // Enter solo hunt
  const clicked = await clickButton(page, 'HUNT ALONE');
  if (!clicked) { note('FATAL: no HUNT ALONE button'); await browser.close(); return; }
  await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 }).catch(() => note('WARN: __ph never appeared'));
  await sleep(1200);
  await shot(page, 'live-02-first-frame');

  // Intro/objective overlay visible?
  const overlayText = await page.evaluate(() => {
    const els = [...document.querySelectorAll('div')].filter((d) => {
      const r = d.getBoundingClientRect();
      return r.width > 200 && r.height > 40 && d.textContent && d.textContent.length > 20 && d.checkVisibility?.();
    });
    return els.slice(0, 4).map((d) => d.textContent!.trim().replace(/\s+/g, ' ').slice(0, 140));
  });
  note(`visible overlays: ${JSON.stringify(overlayText)}`);

  // Spawn facing: yaw vs herd bearing (295d751 feature — may not be live yet)
  const facing = await page.evaluate((h) => {
    const ph = (window as any).__ph; if (!ph?.player) return null;
    const p = ph.player.position;
    const yaw = ph.player.viewYaw ?? ph.player.yaw ?? null;
    const bearing = Math.atan2(h.x - p.x, -(h.z - p.z)); // three.js -z forward
    return { yaw, bearing, pos: { x: +p.x.toFixed(1), z: +p.z.toFixed(1) } };
  }, HERD);
  note(`spawn facing: ${JSON.stringify(facing)}`);

  // FPS
  const f = await fps(page, 4);
  note(`fps over 4s: ${f}`);

  // Movement feel probe: W for 2s → distance
  const before = await page.evaluate(() => { const p = (window as any).__ph.player.position; return { x: p.x, z: p.z }; });
  await page.keyboard.down('w');
  await sleep(2000);
  await page.keyboard.up('w');
  const after = await page.evaluate(() => { const p = (window as any).__ph.player.position; return { x: p.x, z: p.z }; });
  note(`moved ${Math.hypot(after.x - before.x, after.z - before.z).toFixed(1)}m in 2s of W`);
  await shot(page, 'live-03-after-walk');

  // Throw probe: hold LMB 0.6s, release, screenshot mid-flight
  await page.mouse.move(640, 400);
  await page.mouse.down();
  await sleep(600);
  await page.mouse.up();
  await sleep(180);
  await shot(page, 'live-04-throw-flight');
  await sleep(1200);
  await shot(page, 'live-05-after-throw');

  // ESC settings overlay present? (FEEL2 — may not be live yet)
  await page.keyboard.press('Escape');
  await sleep(400);
  const settingsVisible = await page.evaluate(() =>
    !!([...document.querySelectorAll('div')].find((d) => /SENSITIVITY|FOV/i.test(d.textContent ?? '') && d.checkVisibility?.())));
  note(`ESC settings overlay: ${settingsVisible ? 'PRESENT' : 'ABSENT'}`);
  await shot(page, 'live-06-esc-menu');

  note(`console errors (${errors.length}): ${errors.slice(0, 5).join(' || ') || 'none'}`);
  await browser.close();
}

main();
