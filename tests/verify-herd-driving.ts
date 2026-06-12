// Verification harness for the SIGNATURE MECHANIC (drive the herd + frozen lake).
// `bun tests/verify-herd-driving.ts` — boots solo, stages a frozen-lake breakthrough
// and a two-angle fear drive, screenshots to verification/herd-driving/.
import type { Browser, Page } from 'puppeteer-core';
import {
  URL_ROOT, clickButton, launchBrowser, log, sleep, startDevServer, waitForWorld,
} from './helpers';

const OUT = new URL('../verification/herd-driving/', import.meta.url).pathname;
const LAKE = { cx: 294, cz: 46 }; // water.ts BASIN #2 (the trap zone the drive targets)

const shot = (p: Page, name: string) => p.screenshot({ path: `${OUT}${name}` });

async function main(): Promise<number> {
  const server = await startDevServer();
  log(`vite up on ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
    await clickButton(page, 'HUNT ALONE');
    await waitForWorld(page, 8_000);
    await sleep(500);

    // ---- 1+2: FROZEN-LAKE BREAKTHROUGH ----
    // Drop the player onto the lake shore looking at the ice, place mammoth 0 on the
    // thick-ice centre, then let the host sim crack → break over ~4s.
    await page.evaluate((L) => {
      const ph = (window as any).__ph;
      // Stand ~11m back from the trapped mammoth, eyes pitched down onto the ice so
      // the crack decal + chest-deep sink read clearly.
      const px = L.cx - 7, pz = L.cz - 9;
      ph.player.position.set(px, ph.terrain.height(px, pz) + 1.7, pz);
      ph.player.setFacing(Math.atan2(-(L.cx - px), -(L.cz - pz)), -0.28);
      ph.herd.devPlace(0, L.cx, L.cz, Math.PI * 0.5);
    }, LAKE);
    await sleep(1600); // creak + early decal
    // keep pinning the mammoth on the ice each frame so it cannot wander off pre-break
    const pin = setInterval(() => page.evaluate((L) => (window as any).__ph.herd.devPlace(0, L.cx, L.cz), LAKE).catch(() => {}), 100);
    await sleep(400);
    await shot(page, 'a-crack-decal.png'); // ~2s: radial crack under the mammoth
    await sleep(2400); // cross BREAK_AT (3.5s)
    const mired = await page.evaluate(() => (window as any).__ph.herd.isMired(0));
    await shot(page, 'b-breakthrough-thrash.png'); // mammoth chest-deep, thrashing
    clearInterval(pin);
    log(`breakthrough: isMired(0)=${mired}`);

    // mired vulnerability: a body hit should now bite 2.5×. Sample hp before/after.
    const hp0 = await page.evaluate(() => (window as any).__ph.herd.state()[0][6]);
    await page.evaluate(() => (window as any).__ph.herd.takeDamage(0, 10, { x: 1, z: 0 }));
    const hp1 = await page.evaluate(() => (window as any).__ph.herd.state()[0][6]);
    log(`mired damage: hp ${hp0} -> ${hp1} (10 dmg → expected 25 off)`);

    // ---- 3: DRIVE SEQUENCE — fear-steering changes flee direction ----
    // Spawn the herd back on open ground, set the player as a SCARY threat from two
    // different angles, capture the herd's flee bearing each time.
    // Herd centroid is ~ (136,-94). Place a SCARY threat 12m off one side, hold
    // long enough for ALERT(1.5s)→FLEE + contagion, then read the fleeing herd's
    // average displacement direction (drift from the cluster centroid).
    const HC = { x: 136, z: -94 };
    // Hold a SCARY threat ~9m off one side, pinning the herd cluster each frame so
    // it stays in range + FLEE, then read the steered mean flee vector directly.
    const driveVec = async (px: number, pz: number): Promise<{ ang: number; x: number }> => {
      for (let k = 0; k < 26; k++) {
        await page.evaluate((d) => {
          const ph = (window as any).__ph;
          // tight 2m cluster + threat ~16m off → ALERT→FLEE without tripping the
          // 8m/2s CHARGE provoke (which would empty the flee set).
          for (let i = 0; i < 7; i++) ph.herd.devPlace(i, d.c.x + (i % 3) - 1, d.c.z + Math.floor(i / 3) - 1);
          ph.player.position.set(d.p.x, ph.terrain.height(d.p.x, d.p.z) + 1.7, d.p.z);
        }, { c: HC, p: { x: px, z: pz } });
        await sleep(100); // ~2.6s under continuous pressure → ALERT→FLEE
      }
      return page.evaluate(() => {
        const v = (window as any).__ph.herd.devFleeVector();
        const l = Math.hypot(v.x, v.z) || 1;
        return { ang: Math.atan2(v.x / l, v.z / l), x: v.x / l };
      });
    };
    const A = await driveVec(HC.x - 16, HC.z); // threat WEST → herd flees EAST (+x)
    await shot(page, 'c-drive-from-west.png');
    const B = await driveVec(HC.x + 16, HC.z); // threat EAST → herd flees WEST (-x)
    await shot(page, 'd-drive-from-east.png');
    const deg = (r: number) => Math.round((r * 180) / Math.PI);
    const raw = Math.abs(deg(A.ang) - deg(B.ang)) % 360;
    const delta = raw > 180 ? 360 - raw : raw; // circular angular difference
    log(`drive flee-vector: WEST-threat→${deg(A.ang)}° (x=${A.x.toFixed(2)})  EAST-threat→${deg(B.ang)}° (x=${B.x.toFixed(2)})  Δ=${delta}°`);

    // Steering proof: opposite threat sides flip the flee vector's x sign.
    const opposite = A.x > 0.3 && B.x < -0.3;
    const pass = mired && hp1 <= hp0 - 20 && delta > 120 && opposite;
    log(pass ? 'VERIFY PASS' : 'VERIFY FAIL');
    return pass ? 0 : 1;
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
}

main().then((c) => process.exit(c));
