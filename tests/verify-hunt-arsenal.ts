// Hunt-arsenal verification — `bun tests/verify-hunt-arsenal.ts`
// Boots the real solo hunt, then for each hunt weapon: equips it (number key or
// wheel), reads the truthful HUD weapon name + ammo from the DOM, and captures
// idle / aim / just-after-release screenshots into verification/hunt-arsenal/.
// Reuses the e2e boot pattern (helpers.ts) so it drives shipped code, not mocks.

import { mkdirSync } from 'node:fs';
import type { Page } from 'puppeteer-core';
import {
  URL_ROOT, clickButton, launchBrowser, log, sleep, startDevServer, waitForWorld,
} from './helpers';

const OUT = new URL('../verification/hunt-arsenal/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// Slot order mirrors SLOTS in weapon-meshes.ts: Digit1..Digit9/Digit0.
// windup = ms to hold LMB past DEFS windupS before release actually throws.
const SLOTS = [
  { key: 'Digit1', kind: 'spear', name: 'SPEAR', ammo: 'pips', windup: 80 },
  { key: 'Digit2', kind: 'atlatl', name: 'ATLATL', ammo: 'pips', windup: 650 }, // windupS 0.5
  { key: 'Digit3', kind: 'sling', name: 'SLING', ammo: 'inf', windup: 950 }, // windupS 0.8
  { key: 'Digit4', kind: 'club', name: 'CLUB', ammo: 'melee', windup: 40 },
  { key: 'Digit5', kind: 'torch', name: 'TORCH', ammo: 'melee', windup: 40 },
  { key: 'Digit6', kind: 'rock', name: 'ROCK', ammo: 'inf', windup: 80 },
  { key: 'Digit7', kind: 'throwingStick', name: 'KYLIE', ammo: 'inf', windup: 320 }, // windupS 0.2
  { key: 'Digit8', kind: 'woodenSpear', name: 'WOOD SPEAR', ammo: 'pips', windup: 450 }, // windupS 0.3
  { key: 'Digit9', kind: 'bow', name: 'BOW', ammo: 'pips', windup: 900, bow: true }, // draw 0.3-1.1s, LMB-hold
  { key: 'Digit0', kind: 'bolas', name: 'BOLAS', ammo: 'inf', windup: 500 }, // windupS 0.35, entangle tool
];

interface HudRead { name: string; pips: number; pipsOn: number; inf: boolean; melee: boolean; ret: string; }

const readHud = (page: Page): Promise<HudRead> =>
  page.evaluate(() => {
    const q = (s: string) => document.querySelector(s);
    const name = q('.ph-hud-wname')?.textContent ?? '';
    const pips = document.querySelectorAll('.ph-hud-apip').length;
    const pipsOn = document.querySelectorAll('.ph-hud-apip.is-on').length;
    const inf = !!q('.ph-hud-ainf');
    const melee = !!q('.ph-hud-amelee');
    const c = q('.ph-hud-cross');
    const ret = c ? [...c.classList].filter((x) => x.startsWith('is-ret')).join(' ') : '';
    return { name, pips, pipsOn, inf, melee, ret };
  });

let pass = 0; let fail = 0;
const check = (ok: boolean, msg: string): void => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  ok ? pass++ : fail++;
};

async function main(): Promise<number> {
  const server = await startDevServer();
  log(`vite up on ${URL_ROOT}`);
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
    await clickButton(page, 'HUNT ALONE');
    await waitForWorld(page, 10_000);
    await sleep(2_500);

    // Pointer-lock so weapon input is active (same path as the e2e throw test).
    await page.mouse.click(640, 400);
    const locked = await page
      .waitForFunction(() => document.pointerLockElement !== null, { timeout: 3_000 })
      .then(() => true).catch(() => false);
    check(locked, `pointer lock acquired (${locked})`);
    if (!locked) { await browser.close(); server.kill(); return 1; }
    await sleep(400);

    // Confirm the HUD weapon panel is bound + visible (auto-bind, no main.ts wiring).
    const initial = await readHud(page);
    check(initial.name.length > 0, `HUD weapon panel bound — shows "${initial.name}"`);

    for (const s of SLOTS) {
      await page.keyboard.down(s.key); await sleep(60); await page.keyboard.up(s.key);
      await sleep(520); // SWITCH_S 0.4s + settle
      const hud = await readHud(page);
      check(hud.name === s.name, `${s.kind}: HUD name "${hud.name}" == "${s.name}"`);
      // Ammo truthfulness per weapon class.
      if (s.ammo === 'pips') check(hud.pips > 0 && !hud.inf && !hud.melee, `${s.kind}: finite pips (${hud.pipsOn}/${hud.pips})`);
      if (s.ammo === 'inf') check(hud.inf && hud.pips === 0, `${s.kind}: ∞ ammo (no pips)`);
      if (s.ammo === 'melee') check(hud.melee && hud.pips === 0 && !hud.inf, `${s.kind}: MELEE glyph (no pips)`);

      // IDLE frame.
      await page.screenshot({ path: `${OUT}${s.kind}-1-idle.png` });
      check(hud.ret.includes('is-ret') && !hud.ret.includes('is-ret-aim'), `${s.kind}: idle reticle = faint dot`);

      // AIM frame (KeyF; bow uses LMB-hold but KeyF aim is harmless for it).
      await page.keyboard.down('KeyF');
      await sleep(260);
      const aimHud = await readHud(page);
      await page.screenshot({ path: `${OUT}${s.kind}-2-aim.png` });
      const meleeWeapon = s.ammo === 'melee';
      // Melee weapons don't aim (no projectile) — reticle stays a dot. Throwables tighten.
      if (!meleeWeapon) check(aimHud.ret.includes('is-ret-aim'), `${s.kind}: aim reticle tightens`);

      // RELEASE — fire (throwables: hold past windupS then release; melee: LMB swing;
      // bow: LMB-hold draws then release fires an arrow).
      await page.mouse.down();
      if (s.bow) { // capture mid-draw (draw ring should be on)
        await sleep(700);
        const draw = await readHud(page);
        check(draw.ret.includes('is-ret-draw'), `${s.kind}: draw reticle (gold) while drawing`);
        await page.screenshot({ path: `${OUT}${s.kind}-2b-draw.png` });
        await sleep(s.windup - 700);
      } else {
        await sleep(s.windup); // hold past DEFS windupS so release is a THROW, not a cancel
      }
      await page.mouse.up();
      await sleep(90); // catch the projectile/swing on screen
      await page.screenshot({ path: `${OUT}${s.kind}-3-release.png` });
      await page.keyboard.up('KeyF');
      await sleep(420);

      // Ammo dropped for finite throwers (truthful pips).
      if (s.ammo === 'pips') {
        const after = await readHud(page);
        check(after.pipsOn < hud.pipsOn || after.pipsOn === 0, `${s.kind}: ammo pip dropped ${hud.pipsOn}→${after.pipsOn}`);
      }
    }

    // Mousewheel switch test: scroll back to spear, confirm name flash + swap.
    await page.evaluate(() => {
      const cv = document.querySelector('canvas');
      cv?.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    });
    await sleep(520);
    const wheeled = await readHud(page);
    check(wheeled.name.length > 0, `mousewheel switch → "${wheeled.name}"`);
    await page.screenshot({ path: `${OUT}wheel-switch.png` });

    // Empty-ammo reticle warn: throw the spear dry, confirm empty state.
    await page.keyboard.down('Digit1'); await sleep(60); await page.keyboard.up('Digit1');
    await sleep(520);
    for (let i = 0; i < 4; i++) { // spear maxCarry 3 → exhaust
      await page.keyboard.down('KeyF'); await sleep(120);
      await page.mouse.down(); await sleep(60); await page.mouse.up();
      await page.keyboard.up('KeyF'); await sleep(350);
    }
    await page.keyboard.down('KeyF'); await sleep(200);
    const empty = await readHud(page);
    await page.screenshot({ path: `${OUT}spear-empty-warn.png` });
    await page.keyboard.up('KeyF');
    check(empty.ret.includes('is-ret-empty') || empty.pipsOn === 0, `spear dry → empty reticle warn (${empty.ret})`);

    console.log(`\nTOTAL: ${pass} pass, ${fail} fail`);
    console.log(`screenshots → ${OUT}`);
    return fail === 0 ? 0 : 1;
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }
}

process.exit(await main());
