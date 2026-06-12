// Focused regression: killing a mammoth in the real hunt must not crash the page.
// Exercises real pointer-lock weapon input -> projectile collision -> herd.takeDamage
// -> kill event -> HUD/audio/session/butcher prompt chain.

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
    await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 });
    await page.evaluate(() => {
      const cards = [...document.querySelectorAll<HTMLElement>('.ph-card')];
      cards.find((c) => c.querySelector('.ph-card-title')?.textContent?.trim() === 'THE HUNT')?.click();
    });
    await sleep(250);
    if (!await clickButton(page, 'HUNT ALONE')) throw new Error('HUNT ALONE button missing');
    await waitForWorld(page, 20_000);
    await sleep(2_500);

    const staged = await page.evaluate(async () => {
      const ph = (window as any).__ph;
      const p = ph.player.position;
      const yaw = 0;
      ph.player.setFacing?.(yaw, 0);
      ph.weapons.configure?.({ current: 'spear' });
      // Camera forward for the FP controller is (-sin(yaw), -cos(yaw)).
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const tx = p.x + fx * 5;
      const tz = p.z + fz * 5;
      ph.herd.takeDamage(0, 90, { x: fx, z: fz }); // leave 10hp: one body spear is lethal.
      ph.herd.devPlace?.(0, tx, tz, yaw + Math.PI);
      await new Promise((r) => requestAnimationFrame(r));
      return { hp: ph.herd.state()[0]?.[6], x: tx, z: tz, weapon: ph.weapons.currentWeapon };
    });

    await page.mouse.click(640, 400);
    const locked = await page
      .waitForFunction(() => document.pointerLockElement !== null, { timeout: 3_000 })
      .then(() => true).catch(() => false);
    if (!locked) throw new Error(`pointer lock unavailable for real weapon kill path: ${JSON.stringify(staged)}`);

    await page.keyboard.down('KeyF');
    await sleep(120);
    await page.mouse.down();
    await sleep(80);
    await page.mouse.up();
    await page.keyboard.up('KeyF');
    await sleep(1_200);

    const killed = await page.evaluate(async () => {
      const ph = (window as any).__ph;
      for (let i = 0; i < 260; i++) await new Promise((r) => requestAnimationFrame(r));
      const promptText = document.body.innerText
        .split('\n')
        .find((line) => /MAMMOTH|BUTCHER|FEAST|TRIBE|FALLS/i.test(line)) ?? '';
      return {
        isDead: ph.herd.isDead?.(0) === true,
        hp: ph.herd.state()[0]?.[6],
        canvas: !!document.querySelector('canvas'),
        weapon: ph.weapons.currentWeapon,
        mode: ph.mode ?? ph.session?.snapshot?.()?.mode ?? '',
        session: ph.session?.snapshot?.() ?? null,
        promptText,
        hudKill: [...document.querySelectorAll('*')]
          .map((n) => n.textContent ?? '')
          .find((t) => /MAMMOTH.*FELLED|MAMMOTH DOWN|BUTCHER/i.test(t)) ?? '',
      };
    });
    await sleep(1_000);

    if (errors.length) throw new Error(`runtime errors after mammoth kill: ${errors.join(' | ')}`);
    if (!killed.isDead) throw new Error(`mammoth did not die: ${JSON.stringify(killed)}`);
    if (!killed.canvas) throw new Error(`canvas disappeared after mammoth kill: ${JSON.stringify(killed)}`);
    if (!/MAMMOTH|BUTCHER|FEAST|TRIBE/i.test(killed.promptText + killed.hudKill)) {
      throw new Error(`kill UI did not surface: ${JSON.stringify(killed)}`);
    }
    console.log(`PASS mammoth-kill-crash: ${JSON.stringify(killed)}`);
  } finally {
    await browser?.close().catch(() => {});
    server?.kill();
  }
}

await main();
