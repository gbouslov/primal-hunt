// David's playtest driver — drives the REAL game on :5388 with CDP input.
// Read-only on src/. Captures screenshots + timing probes to verification/playtest/.
// Run: bun tests/playtest-driver.ts

import { spawn } from 'bun';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5388;
const APP_URL = `http://127.0.0.1:${PORT}/`;
const ROOT = new globalThis.URL('..', import.meta.url).pathname;
const SHOTS = `${ROOT}verification/playtest`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (m: string) => console.log(m);

async function serve() {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const proc = spawn(
    [`${ROOT}node_modules/.bin/vite`, 'preview', '--port', String(PORT), '--strictPort',
     '--host', '127.0.0.1', '--outDir', 'dist-playtest'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(APP_URL)).ok) return proc; } catch {}
    await sleep(250);
  }
  throw new Error('preview did not come up');
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
  log(`  shot: ${name}.png`);
}

async function seq(page: Page, name: string, frames = 3, gapMs = 50) {
  for (let i = 0; i < frames; i++) {
    await page.screenshot({ path: `${SHOTS}/${name}-f${i}.png` });
    if (i < frames - 1) await sleep(gapMs);
  }
  log(`  seq: ${name} x${frames}`);
}

const ph = (page: Page, fn: string) =>
  page.evaluate(new Function('return (' + fn + ')((window).__ph)') as any) as Promise<any>;

async function lock(page: Page): Promise<boolean> {
  // #intro overlay click → input.lock()
  await page.mouse.click(640, 400);
  await sleep(200);
  await page.mouse.click(640, 400);
  return page.waitForFunction(() => document.pointerLockElement !== null, { timeout: 3000 })
    .then(() => true).catch(() => false);
}

async function clickBtn(page: Page, text: string) {
  return page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === t);
    if (b) (b as HTMLButtonElement).click();
    return !!b;
  }, text);
}

const out: string[] = [];
const note = (m: string) => { out.push(m); log('NOTE: ' + m); };

async function main() {
  const server = await serve();
  log(`server up ${APP_URL}`);
  const errors: string[] = [];
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
  });
  try {
    // ============ HUNT MODE ============
    const page = await browser.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
    await page.goto(APP_URL, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10000 }).catch(() => {});
    await shot(page, '01-lobby');

    await clickBtn(page, 'HUNT ALONE');
    await page.waitForFunction(() => '__ph' in window, { timeout: 15000 });
    await sleep(4000); // settle
    await shot(page, '02-spawn-prelock');

    // probe spawn orientation: are mammoths in front of the camera?
    const spawnInfo = await page.evaluate(() => {
      const ph: any = (window as any).__ph;
      const p = ph.player.position;
      const herd = ph.herd.state().map((w: number[]) => ({ x: w[2], z: w[3], hp: w[6] }));
      const alive = herd.filter((m: any) => m.hp > 0);
      const cx = alive.reduce((s: number, m: any) => s + m.x, 0) / Math.max(1, alive.length);
      const cz = alive.reduce((s: number, m: any) => s + m.z, 0) / Math.max(1, alive.length);
      const dist = Math.hypot(cx - p.x, cz - p.z);
      return { px: p.x, pz: p.z, herdCx: cx, herdCz: cz, herdDist: dist, mammoths: alive.length,
               viewYaw: ph.player.viewYaw, fps: ph.engine.fps };
    });
    note(`spawn: player(${spawnInfo.px.toFixed(0)},${spawnInfo.pz.toFixed(0)}) herd centroid ${spawnInfo.herdDist.toFixed(0)}m away, ${spawnInfo.mammoths} mammoths, fps=${spawnInfo.fps}`);

    const locked = await lock(page);
    note(`pointer lock: ${locked}`);
    await sleep(500);
    await shot(page, '03-locked-firstview');

    // ---- input latency probe: count frames between LMB release and projectile spawn ----
    // spear windupS=0, so tap should throw. We instrument via __ph if projectiles exposed; else visual.
    await page.keyboard.down('KeyF'); // aim
    await sleep(250);
    await seq(page, '04-aim-spear', 3, 40);
    // measure: mark perf.now at mouse.up, poll for a new projectile or HUD pip drop
    const beforePips = await page.evaluate(() => document.querySelectorAll('.ph-hud-pip.is-on').length);
    const t0 = await page.evaluate(() => performance.now());
    await page.mouse.down();
    await sleep(80);
    await page.mouse.up();
    // capture 3-frame throw sequence immediately
    await seq(page, '05-throw-release', 4, 33);
    const throwData = await page.evaluate(() => {
      return new Promise<{ ms: number; pips: number }>((resolve) => {
        const start = performance.now();
        const t = setInterval(() => {
          const pips = document.querySelectorAll('.ph-hud-pip.is-on').length;
          if (pips < (window as any).__beforePips || performance.now() - start > 1500) {
            clearInterval(t);
            resolve({ ms: performance.now() - start, pips });
          }
        }, 8);
      });
    });
    await page.keyboard.up('KeyF');
    note(`throw: pips ${beforePips}→${throwData.pips}, detected ~${throwData.ms.toFixed(0)}ms after release-poll-start`);

    // ---- approach the herd, throw at a mammoth, watch reaction ----
    await page.keyboard.up('KeyF').catch(() => {});
    // turn toward herd centroid
    await page.evaluate((info) => {
      // no-op: we drive movement, can't set yaw directly without pointer move
    }, spawnInfo);
    // sprint toward herd: hold W + Shift, with periodic mouse nudges to keep heading
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyW');
    await seq(page, '06-sprint-grass', 3, 50);
    for (let i = 0; i < 30; i++) { await sleep(200); }
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    await shot(page, '07-after-sprint');
    const afterSprint = await page.evaluate(() => {
      const ph: any = (window as any).__ph;
      const p = ph.player.position;
      const herd = ph.herd.state().map((w: number[]) => ({ x: w[2], z: w[3], hp: w[6] }));
      const alive = herd.filter((m: any) => m.hp > 0);
      let nearest = Infinity;
      for (const m of alive) nearest = Math.min(nearest, Math.hypot(m.x - p.x, m.z - p.z));
      return { px: p.x, pz: p.z, nearest, fps: ph.engine.fps, stamina: ph.player.stamina };
    });
    note(`after 6s sprint: nearest mammoth ${afterSprint.nearest.toFixed(0)}m, fps=${afterSprint.fps}, stamina=${afterSprint.stamina?.toFixed?.(0)}`);

    // ---- friction / glide test: release W and measure stopping distance ----
    await page.keyboard.down('KeyW');
    await sleep(1500);
    const vBefore = await page.evaluate(() => {
      const ph: any = (window as any).__ph;
      return { x: ph.player.position.x, z: ph.player.position.z, gs: ph.player.groundSpeed };
    });
    await page.keyboard.up('KeyW');
    const glide = await page.evaluate(() => {
      const ph: any = (window as any).__ph;
      const start = { x: ph.player.position.x, z: ph.player.position.z };
      return new Promise<{ dist: number; ms: number }>((resolve) => {
        const t0 = performance.now();
        const iv = setInterval(() => {
          if (ph.player.groundSpeed < 0.2 || performance.now() - t0 > 2000) {
            clearInterval(iv);
            const d = Math.hypot(ph.player.position.x - start.x, ph.player.position.z - start.z);
            resolve({ dist: d, ms: performance.now() - t0 });
          }
        }, 16);
      });
    });
    note(`glide after W release: ${glide.dist.toFixed(2)}m over ${glide.ms.toFixed(0)}ms (groundSpeed was ${vBefore.gs?.toFixed?.(1)})`);

    // ---- camera smoothness during strafe+turn ----
    await page.keyboard.down('KeyD');
    for (let i = 0; i < 12; i++) { await page.mouse.move(640 + i * 6, 400, { steps: 2 }); await sleep(30); }
    await seq(page, '08-strafe-turn', 3, 40);
    await page.keyboard.up('KeyD');

    // ---- DIE in hunt: walk into the herd and let mammoths trample (provoke) ----
    // hammer spears at nearest mammoth to provoke a charge
    note('attempting to provoke mammoth charge / death in hunt mode...');
    await page.keyboard.down('KeyW');
    await sleep(3000);
    await page.keyboard.up('KeyW');
    // throw all spears
    for (let s = 0; s < 4; s++) {
      await page.keyboard.down('KeyF'); await sleep(200);
      await page.mouse.down(); await sleep(60); await page.mouse.up();
      await page.keyboard.up('KeyF'); await sleep(400);
    }
    await seq(page, '09-mammoth-react', 3, 60);
    const hpProbe = await page.evaluate(() => {
      const ph: any = (window as any).__ph;
      const herd = ph.herd.state().map((w: number[]) => ({ x: w[2], z: w[3], hp: w[6] }));
      return { selfHp: ph.player.hp ?? ph.session?.hp, herd: herd.slice(0, 6) };
    });
    note(`after volley: ${JSON.stringify(hpProbe).slice(0, 200)}`);
    // sit in the herd to take damage
    await page.keyboard.down('KeyW');
    await sleep(8000);
    await page.keyboard.up('KeyW');
    await shot(page, '10-in-herd');
    const dmgProbe = await page.evaluate(() => {
      const ph: any = (window as any).__ph;
      return { selfHp: ph.player.hp, pos: ph.player.position };
    });
    note(`after sitting in herd 8s: selfHp=${dmgProbe.selfHp}`);

    await page.close();

    // ============ EVOLUTION MODE ============
    const evo = await browser.newPage();
    evo.on('console', (m) => { if (m.type() === 'error') errors.push('EVO ' + m.text()); });
    await evo.goto(APP_URL, { waitUntil: 'networkidle2', timeout: 30000 });
    await evo.waitForSelector('.ph-lobby', { timeout: 10000 }).catch(() => {});
    const texts = await evo.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent?.trim()));
    const evoBtn = texts.find((t) => /EVOL/i.test(t || ''));
    note(`evolution lobby button: ${evoBtn}`);
    await shot(evo, '11-evo-lobby');
    if (evoBtn) {
      await clickBtn(evo, evoBtn);
      await evo.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => /BEGIN EVOLUTION/i.test(b.textContent || '')), { timeout: 5000 }).catch(() => {});
      await shot(evo, '12-evo-selected');
      await clickBtn(evo, 'BEGIN EVOLUTION');
      const booted = await evo.waitForFunction(() => '__ph' in window, { timeout: 15000 }).then(() => true).catch(() => false);
      note(`evo booted: ${booted}`);
      if (booted) {
        await sleep(4000);
        await shot(evo, '13-evo-spawn');
        const evoState = await evo.evaluate(() => {
          const ph: any = (window as any).__ph;
          const b = ph.bots?.state?.() ?? ph.evo?.bots ?? [];
          return { bots: b.length ?? -1, fps: ph.engine.fps, hasEvo: !!ph.evo,
                   ladder: !!document.querySelector('.ph-evo-ladder') || !!document.querySelector('.ph-evo') };
        });
        note(`evo: bots=${evoState.bots}, fps=${evoState.fps}, hasEvo=${evoState.hasEvo}, ladder=${evoState.ladder}`);
        const elocked = await lock(evo);
        note(`evo pointer lock: ${elocked}`);
        await sleep(500);
        await shot(evo, '14-evo-locked');
        // melee swing sequence
        await seq(evo, '15-evo-melee', 4, 33);
        await evo.mouse.down(); await sleep(50);
        await seq(evo, '16-evo-melee-swing', 4, 33);
        await evo.mouse.up();
        // play ~3 min: chase bots, attack, move
        const startT = Date.now();
        let kills = 0;
        for (let round = 0; round < 18 && Date.now() - startT < 180000; round++) {
          // find nearest bot, move toward it
          const target = await evo.evaluate(() => {
            const ph: any = (window as any).__ph;
            const p = ph.player.position;
            const bots = ph.bots?.state?.() ?? [];
            let best = null, bd = Infinity;
            for (const b of bots) {
              const bx = b.x ?? b[2], bz = b.z ?? b[3];
              if (bx === undefined) continue;
              const d = Math.hypot(bx - p.x, bz - p.z);
              if (d < bd) { bd = d; best = { x: bx, z: bz, d }; }
            }
            return best;
          }).catch(() => null);
          await evo.keyboard.down('KeyW');
          await evo.keyboard.down('ShiftLeft');
          for (let i = 0; i < 8; i++) { await evo.mouse.move(640 + (i % 2 ? 20 : -20), 400, { steps: 2 }); await sleep(120); }
          // swing repeatedly
          await evo.mouse.down(); await sleep(80); await evo.mouse.up();
          await sleep(120);
          await evo.mouse.down(); await sleep(80); await evo.mouse.up();
          await evo.keyboard.up('KeyW');
          await evo.keyboard.up('ShiftLeft');
          if (round === 2) await seq(evo, '17-evo-combat', 3, 50);
          if (round === 5) await shot(evo, '18-evo-mid');
          const k = await evo.evaluate(() => {
            const ph: any = (window as any).__ph;
            return ph.evo?.selfKills ?? ph.session?.kills ?? 0;
          }).catch(() => 0);
          if (k > kills) { kills = k; note(`evo kill! total=${kills}`); }
        }
        note(`evo after ~3min: kills=${kills}`);
        await shot(evo, '19-evo-end');
        // die in evo: stand still and let bots attack
        await sleep(15000);
        await shot(evo, '20-evo-death-attempt');
        const evoHp = await evo.evaluate(() => {
          const ph: any = (window as any).__ph;
          return { hp: ph.player.hp ?? ph.evo?.selfHp, rung: ph.evo?.selfRung };
        }).catch(() => ({}));
        note(`evo end hp/rung: ${JSON.stringify(evoHp)}`);
      }
      await evo.close();
    }
  } finally {
    note(`console errors captured: ${errors.length}`);
    errors.slice(0, 15).forEach((e) => out.push('  ERR: ' + e.slice(0, 160)));
    await browser.close().catch(() => {});
    server.kill();
  }
  await Bun.write(`${SHOTS}/notes.txt`, out.join('\n') + '\n');
  log('\n==== NOTES ====\n' + out.join('\n'));
}

main();
