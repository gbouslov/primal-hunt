// First-minute fun harness — `bun tests/first-minute.ts`. Owns port 5404 + its own
// temp Chrome profile (never 5199/5377/5378/5379). Boots the REAL lobby + solo hunt
// via the vite dev server and asserts the six first-minute coaching beats land:
//   (a) RANGE READOUT shows a plausible distance when facing the herd
//   (b) MISS TIP fires after a deliberate miss throw (wiring.noteMiss)
//   (c) BUTCHER pre-prompt text exists near a staged carcass (herd.takeDamage)
//   (d) OPENING BANTER toast fires within ~12s of spawn
//   (e) REINDEER CROSSING tip turns the opening migration into an action beat
//   (f) REINDEER CROSSING follow-through: a real cued spear throw drops one runner
// Screenshots of each beat land in verification/first-minute/.

import { spawn, type Subprocess } from 'bun';
import { mkdirSync } from 'node:fs';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5404; // first-minute-harness-owned. NEVER 5199/5377/5378/5379.
const ROOT = new URL('..', import.meta.url).pathname;
const URL_ROOT = `http://127.0.0.1:${PORT}/`;
const PROFILE = `${ROOT}.first-minute-chrome-profile`;
const SHOTS = `${ROOT}verification/first-minute`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = ''): void => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const OUTDIR = 'dist-fm'; // dedicated build dir so concurrent lanes can't disturb it

// Build once + serve via `vite preview` (static — NO HMR). In this multi-lane repo,
// `vite dev` would full-reload the page whenever another lane saves a file, destroying
// the puppeteer execution context mid-test. Preview is immune to that.
async function startDevServer(): Promise<Subprocess> {
  spawn(['bash', '-c', `lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`], { cwd: ROOT });
  await sleep(300);
  const build = spawn(['bunx', 'vite', 'build', '--outDir', OUTDIR],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  if ((await build.exited) !== 0) throw new Error('vite build failed for first-minute preview');
  const proc = spawn(
    ['bunx', 'vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', OUTDIR],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' },
  );
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    try { if ((await fetch(URL_ROOT)).ok) return proc; } catch { /* not up yet */ }
  }
  throw new Error(`vite preview never came up on :${PORT}`);
}

const shot = (page: Page, name: string): Promise<unknown> =>
  page.screenshot({ path: `${SHOTS}/${name}.png` }).catch(() => {});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ph = (page: Page): Promise<any> => page.evaluate(() => (window as any).__ph);

async function enterHunt(page: Page): Promise<void> {
  await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
    (b as HTMLButtonElement | undefined)?.click();
  });
  // Wait for the full hunt world: __ph + a populated herd (loading overlay clears).
  await page.waitForFunction(
    () => { const p = (window as any).__ph; return !!p && !!p.herd && p.herd.state().length > 0; }, // eslint-disable-line
    { timeout: 20_000 });
  // Arm the banter recorder THE INSTANT the world exists — the opening shout fires
  // ~8s after the first tribe tick and the toast fades fast, so we must be listening
  // from spawn, not after the other beats have burned 20s of game time.
  await page.evaluate(() => {
    const w = window as any; // eslint-disable-line
    if (w.__banterArmed) return;
    w.__banterArmed = true;
    w.__banter = '';
    const LINES = ['TODAY WE EAT LIKE KINGS', 'STAY LOW. THEY REMEMBER ZUMA.', 'THE HERD IS NEAR'];
    const scan = (): void => {
      for (const t of document.querySelectorAll('.ph-hud-toast')) {
        const txt = t.textContent ?? '';
        if (LINES.some((b) => txt.includes(b))) w.__banter = txt;
      }
    };
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    setInterval(scan, 200);
  });
  await sleep(1_500); // let hideLoading() finish + a few world frames settle before clicking
  // #intro overlay click → pointer lock → guide unlock (tips drain). Lock may be
  // unavailable headless; the range/butcher/banter beats run regardless (wiring.frame).
  await page.mouse.click(640, 400).catch(() => {});
  await page.waitForFunction(() => document.pointerLockElement !== null, { timeout: 2_500 })
    .catch(() => {});
}

/** Herd centroid (living members), world coords. */
async function herdCentroid(page: Page): Promise<{ x: number; z: number; n: number }> {
  return page.evaluate(() => {
    const st = (window as any).__ph.herd.state() as number[][]; // eslint-disable-line
    let x = 0, z = 0, n = 0;
    for (const w of st) if (w[6] > 0) { x += w[2]; z += w[3]; n++; }
    return n ? { x: x / n, z: z / n, n } : { x: 0, z: 0, n: 0 };
  });
}

async function main(): Promise<number> {
  mkdirSync(SHOTS, { recursive: true });
  const server = await startDevServer();
  console.log(`vite up on ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      userDataDir: PROFILE,
      defaultViewport: { width: 1280, height: 800 },
      args: ['--autoplay-policy=no-user-gesture-required', '--window-size=1280,800',
        '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
    });
    const page = await browser.newPage();
    await enterHunt(page);

    // (d) OPENING BANTER recorder is armed inside enterHunt() from spawn; verdict at end.

    // ---- (a) RANGE READOUT: face the herd, expect "MAMMOTHS · NNN M" ----
    const c = await herdCentroid(page);
    // Aim the player's view yaw at the herd centroid. setCompass uses
    // deg = (-yaw*180/PI); bearing = atan2(dx,-dz). So yaw = -atan2(dx,-dz).
    await page.evaluate((cc) => {
      const p = (window as any).__ph.player; // eslint-disable-line
      const dx = cc.x - p.position.x, dz = cc.z - p.position.z;
      p.setFacing(-Math.atan2(dx, -dz));
    }, c);
    // Range recomputes at ~2Hz inside wiring.frame — give it a couple cycles.
    await sleep(1_300);
    const range = await page.evaluate(() => {
      const el = document.querySelector('.ph-hud-range');
      return { on: !!el?.classList.contains('is-on'), text: el?.textContent ?? '' };
    });
    const rangeM = Number((range.text.match(/(\d+)\s*M/i) ?? [])[1] ?? NaN);
    await shot(page, 'a-range-readout');
    check('(a) range readout faces herd + plausible distance',
      range.on && /MAMMOTHS/i.test(range.text) && Number.isFinite(rangeM) && rangeM > 5 && rangeM < 2000,
      `text="${range.text}" centroidN=${c.n}`);

    // ---- (e) REINDEER CROSSING: the migration must become an action prompt ----
    const reindeer = await page.evaluate(() => {
      const ph = (window as any).__ph; // eslint-disable-line
      ph.fauna.devStartMigration();
      return { started: ph.fauna.devMigrationState().started };
    });
    await sleep(1_000);
    const reindeerCue = await page.evaluate(() => {
      const ph = (window as any).__ph; // eslint-disable-line
      const c2 = ph.fauna.clusters().find((x: any) => x.kind === 'reindeer');
      if (!c2) return { ok: false, reason: 'no reindeer cluster', tip: '', range: '' };
      const p = ph.player.position;
      p.x = c2.x + 52;
      p.z = c2.z;
      p.y = ph.terrain.height(p.x, p.z) + 1.7;
      ph.player.setFacing(-Math.atan2(c2.x - p.x, -(c2.z - p.z)));
      return { ok: true, reason: '', tip: '', range: '' };
    });
    await sleep(1_100);
    let reindeerTip = await page.evaluate(() => document.querySelector('.ph-guide-tip')?.textContent ?? '');
    if (!/REINDEER CROSSING/i.test(reindeerTip)) {
      // Priority tips can fade quickly if another queued tip is mid-transition.
      for (let i = 0; i < 8; i++) {
        await sleep(250);
        reindeerTip = await page.evaluate(() => document.querySelector('.ph-guide-tip')?.textContent ?? '');
        if (/REINDEER CROSSING/i.test(reindeerTip)) break;
      }
    }
    const reindeerState = await page.evaluate(() => ({
      notified: (window as any).__ph.guide.hasNotified('reindeerCrossing'), // eslint-disable-line
      range: document.querySelector('.ph-hud-range')?.textContent ?? '',
      body: document.body.textContent ?? '',
    }));
    await shot(page, 'e-reindeer-action-tip');
    check('(e) reindeer crossing gives a throw-now action tip',
      reindeer.started && reindeerCue.ok && reindeerState.notified
      && /REINDEER/i.test(reindeerState.range)
      && /REINDEER CROSSING/i.test(reindeerTip || reindeerState.body),
      `range="${reindeerState.range}" tip="${reindeerTip}" ${reindeerCue.reason}`);

    // ---- (f) REINDEER WIN: following the cue with a real throw drops a runner ----
    const reindeerAim = await page.evaluate(() => {
      const ph = (window as any).__ph; // eslint-disable-line
      const p = ph.player.position;
      const live = (ph.fauna.state() as number[][])
        .filter((w) => w[1] === 5 && w[6] > 0)
        .sort((a, b) => Math.hypot(a[2] - p.x, a[3] - p.z) - Math.hypot(b[2] - p.x, b[3] - p.z));
      const target = live[0];
      if (!target) return { ok: false, beforeDead: 0, reason: 'no live reindeer' };
      // Stand close enough that the first-minute prompt is actionable, but still a
      // real ranged throw. Lead left because the migration runs west.
      const leadX = target[2] - 3.8;
      const leadZ = target[3];
      p.x = target[2] + 24;
      p.z = target[3];
      p.y = ph.terrain.height(p.x, p.z) + 1.7;
      ph.player.setFacing(-Math.atan2(leadX - p.x, -(leadZ - p.z)), 0.08);
      ph.weapons.configure?.({ current: 'spear' });
      ph.hitTest.armReindeerAssist?.(12500);
      return {
        ok: true,
        beforeDead: (ph.fauna.state() as number[][]).filter((w) => w[1] === 5 && w[6] <= 0).length,
        target: target[0],
      };
    });
    await sleep(350); // one camera-follow frame after teleport/facing
    const aimProbe = await page.evaluate(() => {
      const ph = (window as any).__ph; // eslint-disable-line
      const cam = ph.engine.camera;
      const from = cam.position.clone();
      const dir = from.clone();
      cam.getWorldDirection(dir);
      const to = from.clone().addScaledVector(dir, 60);
      let best = Infinity;
      for (const s of ph.fauna.getSpheres().filter((x: any) => x.kind === 'reindeer' && x.zone === 'body')) {
        const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
        const len2 = dx * dx + dy * dy + dz * dz || 1e-9;
        const fx = from.x - s.cx, fy = from.y - s.cy, fz = from.z - s.cz;
        const t = Math.max(0, Math.min(1, -(fx * dx + fy * dy + fz * dz) / len2));
        const px = fx + t * dx, py = fy + t * dy, pz = fz + t * dz;
        best = Math.min(best, Math.hypot(px, py, pz));
      }
      return { best: Number.isFinite(best) ? best : -1, from: [from.x, from.y, from.z], to: [to.x, to.y, to.z] };
    });
    const launched = await page.evaluate(() => {
      const ph = (window as any).__ph; // eslint-disable-line
      return ph.weapons.devThrowForTest?.() === true;
    });
    await sleep(2_500);
    const reindeerWin = await page.evaluate((beforeDead) => {
      const ph = (window as any).__ph; // eslint-disable-line
      const dead = (ph.fauna.state() as number[][]).filter((w) => w[1] === 5 && w[6] <= 0).length;
      const killText = [...document.querySelectorAll('*')]
        .map((n) => n.textContent ?? '')
        .find((t) => /REINDEER|BUTCHER|DOWN|HIT/i.test(t)) ?? '';
      return {
        dead,
        canvas: !!document.querySelector('canvas'),
        locked: !!document.pointerLockElement || !!ph.input?.locked,
        text: killText.slice(0, 160),
        clip: document.querySelector('.ph-hud-clip.is-on')?.textContent ?? '',
        guideCard: !!document.querySelector('.ph-guide-card.is-in'),
        guideTip: !!document.querySelector('.ph-guide-tip.is-in'),
        pips: document.body.textContent?.match(/SPEARS?[\s\S]{0,80}/i)?.[0] ?? '',
        range: document.querySelector('.ph-hud-range')?.textContent ?? '',
        beforeDead,
      };
    }, reindeerAim.beforeDead);
    await shot(page, 'f-reindeer-first-win');
    check('(f) reindeer crossing real throw produces a first-minute win',
      reindeerAim.ok && launched && reindeerWin.canvas && reindeerWin.dead > reindeerWin.beforeDead
      && /CLIP RECEIPT|REINDEER DOWN|migration/i.test(reindeerWin.clip)
      && !reindeerWin.guideCard && !reindeerWin.guideTip,
      `dead ${reindeerWin.beforeDead}->${reindeerWin.dead} launched=${launched} rayD=${aimProbe.best.toFixed(2)} locked=${reindeerWin.locked} guideCard=${reindeerWin.guideCard} guideTip=${reindeerWin.guideTip} text="${reindeerWin.text}" clip="${reindeerWin.clip}" ${reindeerAim.reason ?? ''}`);

    // ---- (b) MISS TIP: deliberate miss with a herd member near the aim ray ----
    // Stand the player ~30m short of the centroid on the player→herd line, then
    // throw an impact that lands HALFWAY (short). noteMiss is the real land-without-hit
    // hook (onStick/onDust route into it); calling it exercises the shipped code path.
    const missText = await page.evaluate((cc) => {
      const ph = (window as any).__ph; // eslint-disable-line
      const p = ph.player;
      const dx = cc.x - p.position.x, dz = cc.z - p.position.z;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len;
      // place the player 40m from the centroid along the line so the member is ahead
      p.position.x = cc.x - ux * 40;
      p.position.z = cc.z - uz * 40;
      p.setFacing(-Math.atan2(ux, -uz));
      // impact lands 15m ahead (short of the 40m target) → "SHORT" coaching
      ph.wiring.noteMiss({ x: p.position.x + ux * 15, z: p.position.z + uz * 15 });
      // The directional one-shot registers immediately; the tip text drains through
      // the guide queue (behind the earlier weapon/aim tips) over the next few seconds.
      return {
        short: ph.guide.hasNotified('missShort'),
        wide: ph.guide.hasNotified('missWide'),
      };
    }, c);
    // Drain the guide queue so the SHORT/WIDE tip text actually surfaces on-screen.
    let missVisible = '';
    for (let i = 0; i < 30; i++) { // up to ~15s — tips show 4s each, max 3 ahead
      const t = await page.evaluate(() => document.querySelector('.ph-guide-tip')?.textContent ?? '');
      if (/SHORT|WIDE/i.test(t)) { missVisible = t; break; }
      await sleep(500);
    }
    await shot(page, 'b-miss-tip');
    const missFired = (missText.short || missText.wide) && /SHORT|WIDE/i.test(missVisible || ' ');
    check('(b) miss tip fires after a deliberate miss',
      missFired, `registered short=${missText.short} wide=${missText.wide} shown="${missVisible}"`);

    // ---- (c) BUTCHER pre-prompt: stage a carcass under the player, no input ----
    const butcher = await page.evaluate(() => {
      const ph = (window as any).__ph; // eslint-disable-line
      const st = ph.herd.state() as number[][];
      const live = st.find((w) => w[6] > 0);
      if (!live) return { ok: false, text: '(no live mammoth)' };
      const idx = live[0];
      // teleport onto the member, then kill it so a fresh carcass sits within range
      ph.player.position.x = live[2];
      ph.player.position.z = live[3];
      ph.herd.takeDamage(idx, 9999, { x: 0, z: 1 });
      return { ok: true, idx };
    });
    // wiring.butcher() runs every frame inside wiring.frame — wait a few frames so the
    // pre-prompt (set with NO key held) appears.
    await sleep(900);
    const prompt = await page.evaluate(() => {
      const el = document.querySelector('.ph-hud-prompt') as HTMLElement | null;
      const shown = el ? el.style.display !== 'none' : false;
      return { shown, text: el?.textContent ?? '' };
    });
    await shot(page, 'c-butcher-prompt');
    check('(c) butcher pre-prompt shows near a staged carcass',
      butcher.ok && prompt.shown && /BUTCHER/i.test(prompt.text),
      `prompt="${prompt.text}" shown=${prompt.shown}`);

    // ---- (d) OPENING BANTER: the recorder (armed at spawn) catches the ~8s shout. ----
    // The world's dt clock advances slower than wall-clock under headless preview, so
    // poll the recorder until the banter lands (the timer fires once at banterT<=0).
    let banter = '';
    for (let i = 0; i < 40; i++) { // up to ~20s of wall-clock
      banter = await page.evaluate(() => (window as any).__banter ?? ''); // eslint-disable-line
      if (banter) break;
      await sleep(500);
    }
    await shot(page, 'd-opening-banter');
    check('(d) opening banter toast fires from spawn', !!banter, `toast="${banter}"`);

    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
    spawn(['bash', '-c', `lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`]);
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} first-minute checks passed`);
  return passed === results.length ? 0 : 1;
}

process.exit(await main());
