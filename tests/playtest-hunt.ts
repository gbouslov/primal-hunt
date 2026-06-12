// Focused pass: actually aim at a mammoth, throw, land hits, measure throw latency
// + hitstop, and try to complete kill→butcher→feed. Read-only on src/.
import { spawn } from 'bun';
import puppeteer, { type Page } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5388;
const APP_URL = `http://127.0.0.1:${PORT}/`;
const ROOT = new globalThis.URL('..', import.meta.url).pathname;
const SHOTS = `${ROOT}verification/playtest`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const out: string[] = [];
const note = (m: string) => { out.push(m); console.log('NOTE: ' + m); };

async function serve() {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const proc = spawn([`${ROOT}node_modules/.bin/vite`, 'preview', '--port', String(PORT),
    '--strictPort', '--host', '127.0.0.1', '--outDir', 'dist-playtest'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(APP_URL)).ok) return proc; } catch {} await sleep(250); }
  throw new Error('no preview');
}
const shot = (p: Page, n: string) => p.screenshot({ path: `${SHOTS}/${n}.png` });

async function nearestMammoth(page: Page) {
  return page.evaluate(() => {
    const ph: any = (window as any).__ph;
    const p = ph.player.position;
    const herd = ph.herd.state().map((w: any) => ({ id: w[0], x: w[2], z: w[3], hp: w[6] }))
      .filter((m: any) => m.hp > 0);
    let best = null, bd = Infinity;
    for (const m of herd) { const d = Math.hypot(m.x - p.x, m.z - p.z); if (d < bd) { bd = d; best = { ...m, d }; } }
    const yawTo = best ? Math.atan2(best.x - p.x, best.z - p.z) : 0; // game yaw convention
    return { best, yawTo, viewYaw: ph.player.viewYaw, px: p.x, pz: p.z };
  });
}

// Steer mouse to reduce |viewYaw - targetYaw|. controls sens ~0.0022 rad/px → ~450px/rad.
async function faceYaw(page: Page, targetYaw: number, tries = 20) {
  for (let i = 0; i < tries; i++) {
    const st = await page.evaluate(() => ({ y: (window as any).__ph.player.viewYaw }));
    let dy = targetYaw - st.y;
    while (dy > Math.PI) dy -= 2 * Math.PI;
    while (dy < -Math.PI) dy += 2 * Math.PI;
    if (Math.abs(dy) < 0.05) return true;
    // viewYaw decreases as mouse moves right (typical). Move proportional, clamp.
    const px = Math.max(-300, Math.min(300, -dy * 450));
    await page.mouse.move(640 + px, 400, { steps: 3 });
    await sleep(40);
  }
  return false;
}

async function main() {
  const server = await serve();
  const errors: string[] = [];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(APP_URL, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'HUNT ALONE')?.click());
    await page.waitForFunction(() => '__ph' in window, { timeout: 15000 });
    await sleep(3500);
    await page.mouse.click(640, 400); await sleep(150); await page.mouse.click(640, 400);
    const locked = await page.waitForFunction(() => document.pointerLockElement !== null, { timeout: 3000 }).then(() => true).catch(() => false);
    note(`lock=${locked}`);

    // close on the herd: face it, sprint, repeat until within 40m
    for (let leg = 0; leg < 10; leg++) {
      const t = await nearestMammoth(page);
      if (!t.best) break;
      note(`leg${leg}: nearest mammoth ${t.best.d.toFixed(0)}m (hp ${t.best.hp})`);
      if (t.best.d < 40) break;
      await faceYaw(page, t.yawTo);
      await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
      await sleep(3000);
      await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
      await sleep(600); // stamina catch
    }
    const approach = await nearestMammoth(page);
    note(`final approach: ${approach.best ? approach.best.d.toFixed(0) + 'm hp' + approach.best.hp : 'NO MAMMOTH'}`);
    await shot(page, '21-hunt-approach');

    // ---- THROW LATENCY: face mammoth, aim, measure frames LMB-up → projectile/hp change ----
    if (approach.best) {
      // throw the whole quiver, re-aiming each time, watch hp + measure first-throw latency
      let measured = -1;
      for (let s = 0; s < 6; s++) {
        const t = await nearestMammoth(page);
        if (!t.best) break;
        await faceYaw(page, t.yawTo, 25);
        // slight up-pitch for lob at range
        await page.mouse.move(640, 392, { steps: 2 });
        await page.keyboard.down('KeyF'); // aim
        await sleep(250);
        const hpBefore = t.best.hp;
        // measure latency on first throw via rAF frame counting injected in page
        const lat = await page.evaluate(() => new Promise<number>((resolve) => {
          const ph: any = (window as any).__ph;
          // hook: count rAF frames from now; resolve when herd min-hp drops or 1.5s
          const herdMin = () => Math.min(...ph.herd.state().map((w: any) => w[6]).filter((h: number) => h > 0), 999);
          const base = herdMin();
          let frames = 0; const t0 = performance.now();
          (window as any).__throwReady = true;
          const loop = () => {
            frames++;
            if (herdMin() < base || performance.now() - t0 > 1500) {
              resolve(performance.now() - t0);
            } else requestAnimationFrame(loop);
          };
          requestAnimationFrame(loop);
        }));
        await page.mouse.down(); await sleep(60); await page.mouse.up();
        await page.keyboard.up('KeyF');
        await sleep(900);
        const after = await nearestMammoth(page);
        const hit = after.best && after.best.hp < hpBefore;
        if (hit && measured < 0) measured = lat;
        note(`throw ${s}: aimed at ${t.best.d.toFixed(0)}m, hp ${hpBefore}→${after.best?.hp ?? '?'} ${hit ? 'HIT' : 'miss'}`);
        if (s === 0) await shot(page, '22-first-throw');
      }
      note(`first connecting-throw hp-drop latency ~${measured.toFixed(0)}ms (rAF-measured)`);

      // recover spears (walk over them) then keep hammering nearest until dead
      for (let s = 0; s < 12; s++) {
        const t = await nearestMammoth(page);
        if (!t.best) { note('all mammoths dead/fled'); break; }
        if (t.best.d > 45) { // walk to pick up spears / close again
          await faceYaw(page, t.yawTo); await page.keyboard.down('KeyW'); await sleep(2200); await page.keyboard.up('KeyW');
        }
        await faceYaw(page, t.yawTo, 20);
        await page.keyboard.down('KeyF'); await sleep(200);
        await page.mouse.down(); await sleep(50); await page.mouse.up();
        await page.keyboard.up('KeyF'); await sleep(700);
      }
      const dead = await page.evaluate(() => {
        const ph: any = (window as any).__ph;
        return ph.herd.state().filter((w: any) => w[6] <= 0).length;
      });
      note(`dead mammoths after sustained hunt: ${dead}`);
      await shot(page, '23-after-hunt');

      // ---- BUTCHER: walk to a carcass, hold E ----
      const carcass = await page.evaluate(() => {
        const ph: any = (window as any).__ph;
        const dead = ph.herd.state().map((w: any, i: number) => ({ i, hp: w[6], x: w[2], z: w[3] })).filter((m: any) => m.hp <= 0);
        if (!dead.length) return null;
        const p = ph.player.position;
        const c = dead[0];
        return { yawTo: Math.atan2(c.x - p.x, c.z - p.z), d: Math.hypot(c.x - p.x, c.z - p.z) };
      });
      if (carcass) {
        note(`carcass ${carcass.d.toFixed(0)}m away — walking to butcher`);
        await faceYaw(page, carcass.yawTo);
        await page.keyboard.down('KeyW'); await sleep((carcass.d / 5) * 1000 + 500); await page.keyboard.up('KeyW');
        await shot(page, '24-at-carcass');
        await page.keyboard.down('KeyE'); await sleep(3500); await page.keyboard.up('KeyE');
        const meat = await page.evaluate(() => document.querySelector('.ph-hud-meat')?.textContent);
        note(`after E-hold butcher: meat HUD = "${meat}"`);
        await shot(page, '25-after-butcher');
        // FEED: press Q
        await page.keyboard.down('KeyQ'); await sleep(120); await page.keyboard.up('KeyQ');
        await sleep(500);
        const hunger = await page.evaluate(() => {
          const f = document.querySelector('.ph-hud-hunger .ph-hud-fill') as HTMLElement;
          return { meat: document.querySelector('.ph-hud-meat')?.textContent, hungerW: f?.style.width };
        });
        note(`after Q-feed: meat="${hunger.meat}" hungerBar=${hunger.hungerW}`);
        await shot(page, '26-after-feed');
      } else note('NO carcass to butcher — kill never landed');
    }
    note(`hunt-pass console errors: ${errors.length}`);
    await page.close();
  } finally {
    await browser.close().catch(() => {});
    server.kill();
  }
  await Bun.write(`${SHOTS}/hunt-notes.txt`, out.join('\n') + '\n');
  console.log('\n==== HUNT NOTES ====\n' + out.join('\n'));
}
main();
