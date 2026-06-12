// INTEGRATOR-5 verification — boot on :5401, pick NEANDERTHAL, HUNT ALONE, and
// assert via window.__ph that the per-species hunt profile + perks applied (vs the
// sapiens identity baseline). Screenshots to verification/integrator-5/.
// Run: bun tests/verify-species5-neanderthal.ts

import { spawn } from 'bun';
import { launchBrowser } from './helpers';

const PORT = 5401;
const ROOT = new URL('..', import.meta.url).pathname;
const URL_ROOT = `http://127.0.0.1:${PORT}/`;
const OUT = `${ROOT}verification/integrator-5`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function startPreview() {
  await spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]).exited;
  const build = spawn(['npx', 'vite', 'build', '--outDir', 'dist-i5'], { cwd: ROOT, stdout: 'ignore', stderr: 'pipe' });
  if ((await build.exited) !== 0) throw new Error(`build failed: ${await new Response(build.stderr).text()}`);
  const proc = spawn(['npx', 'vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', 'dist-i5'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(URL_ROOT)).ok) return proc; } catch { /* booting */ }
    await sleep(250);
  }
  proc.kill(); throw new Error(`preview never served :${PORT}`);
}

// Click the species card whose title text matches, then HUNT ALONE.
async function pickSpeciesAndHunt(page: any, title: string): Promise<void> {
  const picked = await page.evaluate((t: string) => {
    const card = [...document.querySelectorAll('.ph-card-sp')].find(
      (c) => c.querySelector('.ph-card-title')?.textContent?.trim() === t);
    if (!card) return false;
    (card as HTMLElement).click();
    return true;
  }, title);
  if (!picked) throw new Error(`species card "${title}" not found`);
  await sleep(150);
  const hunted = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    if (!b) return false; (b as HTMLElement).click(); return true;
  });
  if (!hunted) throw new Error('HUNT ALONE button not found');
}

async function readPh(page: any): Promise<any> {
  return page.evaluate(() => {
    const w = (window as any).__ph;
    if (!w) return null;
    return {
      species: w.species,
      perk: w.perk,
      huntProfile: w.huntProfile,
      stealth01: w.stealth01,
      dmgTakenMul: w.dmgTakenMul,
      // Live readable signal: actual camera eye height the controls eased toward.
      eyeY: w.player?.position?.y ?? null,
      staminaRegenMul: (w.player as any)?.staminaRegenMul ?? '(private)',
    };
  });
}

async function main(): Promise<number> {
  const preview = await startPreview();
  const browser = await launchBrowser();
  let fail = 0;
  try {
    const page = await browser.newPage();
    await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded' });
    await sleep(400);

    // --- NEANDERTHAL run ---
    await pickSpeciesAndHunt(page, 'NEANDERTHAL');
    await page.waitForFunction(() => !!(window as any).__ph?.player, { timeout: 15000 });
    await sleep(800); // let the camera ease into the species profile + world settle
    const neu = await readPh(page);
    await page.screenshot({ path: `${OUT}/neanderthal-hunt.png` });
    console.log('[NEANDERTHAL] __ph:', JSON.stringify(neu, null, 0));

    // --- SAPIENS baseline (fresh page) for the delta proof ---
    const page2 = await browser.newPage();
    await page2.goto(URL_ROOT, { waitUntil: 'domcontentloaded' });
    await sleep(400);
    await pickSpeciesAndHunt(page2, 'SAPIENS');
    await page2.waitForFunction(() => !!(window as any).__ph?.player, { timeout: 15000 });
    await sleep(800);
    const sap = await readPh(page2);
    await page2.screenshot({ path: `${OUT}/sapiens-hunt.png` });
    console.log('[SAPIENS]     __ph:', JSON.stringify(sap, null, 0));

    // --- Assertions ---
    const check = (name: string, ok: boolean, detail: string) => {
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
      if (!ok) fail++;
    };
    check('species-applied', neu.species === 'neanderthal', `__ph.species=${neu.species}`);
    check('neanderthal-perk', neu.perk?.maxHpMul === 1.25 && neu.perk?.knockbackResist === 0.5,
      `maxHpMul=${neu.perk?.maxHpMul} knockbackResist=${neu.perk?.knockbackResist} label="${neu.perk?.label}"`);
    check('dmg-taken-scaled', Math.abs(neu.dmgTakenMul - 0.8) < 1e-6,
      `dmgTakenMul=${neu.dmgTakenMul} (=1/1.25; sapiens=${sap.dmgTakenMul})`);
    check('eye-height-differs', Math.abs(neu.huntProfile.eyeHeightMul - sap.huntProfile.eyeHeightMul) > 1e-3,
      `neanderthal eyeMul=${neu.huntProfile.eyeHeightMul.toFixed(4)} vs sapiens=${sap.huntProfile.eyeHeightMul.toFixed(4)}`);
    // Raw camera eyeY is terrain-dominated (~10m) so its ~0.07m stature delta is
    // noise-swamped across two runs — informational only. The deterministic stature
    // signal is the applied profile delta asserted above (eye-height-differs).
    console.log(`INFO  camera eyeY neanderthal=${neu.eyeY?.toFixed(3)} vs sapiens=${sap.eyeY?.toFixed(3)} (terrain-dominated)`);
    // Sapiens "keeps e2e green" = its speedMul + dmgTakenMul are exactly neutral
    // (movement stays ~10m/2s); eye height is intentionally 1.0282 (sapiens is the
    // tallest ladder rung, heightScale 1.047), so it is NOT asserted to be 1.0.
    check('sapiens-baseline-neutral',
      sap.perk?.maxHpMul === 1 && Math.abs(sap.dmgTakenMul - 1) < 1e-6
      && Math.abs(sap.huntProfile.speedMul - 1) < 1e-6 && sap.stealth01 === 0,
      `sapiens maxHpMul=${sap.perk?.maxHpMul} dmgTakenMul=${sap.dmgTakenMul} speedMul=${sap.huntProfile.speedMul} stealth01=${sap.stealth01}`);
    check('sapiens-marksman', sap.perk?.throwSpeedMul === 1.15 && sap.perk?.accuracyErrorRad === 0,
      `throwSpeedMul=${sap.perk?.throwSpeedMul} accuracyErrorRad=${sap.perk?.accuracyErrorRad}`);
  } finally {
    await browser.close();
    preview.kill();
  }
  console.log(`\n==== ${fail === 0 ? 'ALL PASS' : fail + ' FAILED'} ====`);
  return fail === 0 ? 0 : 1;
}

main().then((c) => process.exit(c));
