// Primal Hunt e2e suite — `bun tests/e2e.ts`
// Drives the real lobby + game in headless system Chrome against a vite dev
// server it starts itself on :5377. Output mirrors to tests/last-run.txt.

import type { Browser, Page } from 'puppeteer-core';
import {
  URL_ROOT, animalCounts, animalCountsDetail, animalRosterOk, buttonTexts, clickButton,
  collectErrors, dist2d, faunaState, herdState, launchBrowser, log, playerPos, record,
  sleep, startDevServer, summarize, waitForWorld,
} from './helpers';

const CAMP = { x: 0, z: 8 }; // spawn/respawn camp (src/world/camp.ts)
const HERO_ICE = { x: -36, z: 322 }; // first frozen lake basin (src/world/water.ts)

async function main(): Promise<number> {
  const server = await startDevServer();
  log(`vite up on ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const solo = await testBootAndSolo(browser); // tests 1–2 (returns world page or null)
    if (solo) {
      await testAnimals(solo); // 3
      await testTribeMates(solo); // 4
      await testWaterfowlFlush(solo); // 4b
      await testWildlifeReadout(solo); // 3b
      await testWolfRespect(solo); // 4
      await testRedDeerStampede(solo); // 5
      await testReindeerMigration(solo); // 5b
      await testGuideTorch(solo); // 6
      await testNoiseDrive(solo); // 7
      await testBolasEntangle(solo); // 8
      await testSnowHares(solo); // 9
      await testMovement(solo); // 10
      await testThrow(solo); // 11
      await solo.close();
    } else {
      for (const n of ['animals', 'waterfowl-flush', 'wildlife-readout', 'tribe-mates', 'wolf-respect', 'red-deer-stampede', 'reindeer-migration', 'guide-torch', 'noise-drive', 'bolas-entangle', 'snow-hares', 'movement', 'throw']) record(n, 'SKIPPED', 'solo world failed to boot');
    }
    await testEvolutionMode(browser); // 12 (cheap, before MP relay traffic)
    await testOneClickPartyUrls(browser); // 13 (cheap lobby-only invite URLs)
    await testMultiplayer(browser); // 14 — FLAKY-tolerant, 2 retries
    await testEvolutionParty(browser); // 15 — FLAKY-tolerant (trystero relays)
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
  const { exitCode, text } = summarize();
  await Bun.write(new URL('last-run.txt', import.meta.url), text);
  return exitCode;
}

// ---- 1+2: boot, lobby buttons, solo world, fps ----

async function testBootAndSolo(browser: Browser): Promise<Page | null> {
  const page = await browser.newPage();
  const errors = collectErrors(page);
  await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  const texts = await buttonTexts(page);
  const wanted = ['HUNT ALONE', 'CREATE PARTY', 'JOIN PARTY'];
  const missing = wanted.filter((w) => !texts.includes(w));
  if (missing.length || errors.length) {
    record('boot', 'FAIL', `missing buttons: [${missing.join(', ')}] errors: ${errors.slice(0, 3).join(' | ')}`);
  } else {
    record('boot', 'PASS', `lobby + ${wanted.length} buttons, 0 console errors`);
  }
  const headline = await page.evaluate(() => ({
    firstMode: document.querySelector('.ph-cards .ph-card-title')?.textContent?.trim() ?? '',
    primary: document.querySelector('.ph-btn-primary')?.textContent?.trim() ?? '',
    copy: [...document.querySelectorAll('.ph-card-blurb')]
      .map((n) => n.textContent ?? '').find((t) => t.includes('clubbed')) ?? '',
  }));
  record('evolution-headliner',
    headline.firstMode === 'EVOLUTION'
    && headline.primary === 'BEGIN EVOLUTION'
    && /go back to ape/i.test(headline.copy)
      ? 'PASS' : 'FAIL',
    `first=${headline.firstMode} primary=${headline.primary} copy=${headline.copy}`);

  const huntCopy = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ph-card')];
    const hunt = cards.find((c) => c.querySelector('.ph-card-title')?.textContent?.trim() === 'THE HUNT');
    return {
      tag: hunt?.querySelector('.ph-card-tag')?.textContent?.trim() ?? '',
      blurb: hunt?.querySelector('.ph-card-blurb')?.textContent?.trim() ?? '',
    };
  });
  const huntSellsFantasy = /DRIVE THE HERD/i.test(huntCopy.tag)
    && /hunter/i.test(huntCopy.blurb)
    && /cracking ice/i.test(huntCopy.blurb)
    && /feed the fire/i.test(huntCopy.blurb)
    && !/want you dead/i.test(huntCopy.blurb);
  record('hunt-positioning', huntSellsFantasy ? 'PASS' : 'FAIL',
    `tag=${huntCopy.tag} copy=${huntCopy.blurb}`);

  const worldSelector = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.ph-card')];
    const hunt = cards.find((c) => c.querySelector('.ph-card-title')?.textContent?.trim() === 'THE HUNT') as HTMLElement | undefined;
    hunt?.click();
    return [...document.querySelectorAll('.ph-world-card')].map((b) => ({
      title: b.querySelector('.ph-world-title')?.textContent?.trim() ?? '',
      tag: b.querySelector('.ph-world-tag')?.textContent?.trim() ?? '',
      picked: b.classList.contains('is-picked'),
    }));
  });
  record('world-selector',
    worldSelector.length === 4
    && worldSelector.some((w) => w.title === 'ICE VALLEY' && w.picked)
    && worldSelector.some((w) => w.title === 'PINE BASIN')
    && worldSelector.some((w) => w.title === 'WIND STEPPE')
    && worldSelector.some((w) => w.title === 'BONEFIELD')
    ? 'PASS' : 'FAIL',
    worldSelector.map((w) => `${w.title}:${w.tag}${w.picked ? ':picked' : ''}`).join('|') || 'missing world cards');

  await clickButton(page, 'HUNT ALONE');
  try {
    await waitForWorld(page, 8_000);
  } catch {
    record('solo-world', 'FAIL', '__ph not present within 8s of HUNT ALONE');
    return null;
  }
  await sleep(5_000); // settle
  let fps = 0;
  for (let i = 0; i < 5; i++) { // engine.fps refreshes every 0.5s — take the best of 5 reads
    fps = Math.max(fps, await page.evaluate(() => (window as any).__ph.engine.fps as number));
    await sleep(600);
  }
  const spectacle = await page.evaluate(() => {
    const ph = (window as any).__ph;
    return {
      active: ph.blueHour?.active?.() === true,
      skySunY: ph.sky?.skySunDirection?.y ?? ph.sky?.sunDirection?.y ?? 1,
      keyY: ph.sky?.sunDirection?.y ?? -1,
      exposure: ph.engine?.renderer?.toneMappingExposure ?? 0,
    };
  });
  const fresh = errors.filter((e) => !/Audio|user gesture/i.test(e));
  if (fps >= 40 && fresh.length === 0 && spectacle.active && spectacle.skySunY < 0 && spectacle.keyY > 0 && spectacle.exposure < 1) {
    record('solo-world', 'PASS',
      `__ph present, ${fps} fps, 0 console errors, blue-hour skySunY=${spectacle.skySunY.toFixed(2)} keyY=${spectacle.keyY.toFixed(2)} exposure=${spectacle.exposure.toFixed(2)}`);
  } else {
    record('solo-world', 'FAIL',
      `fps=${fps} (need ≥40), blueHour=${spectacle.active}, skySunY=${spectacle.skySunY.toFixed(2)}, keyY=${spectacle.keyY.toFixed(2)}, exposure=${spectacle.exposure.toFixed(2)}, errors: ${fresh.slice(0, 3).join(' | ')}`);
  }
  return page;
}

// ---- 3: animals ----

async function testAnimals(page: Page): Promise<void> {
  const herd = await herdState(page);
  const fauna = await faunaState(page);
  const aliveM = herd.filter((a) => a.hp > 0);
  const deer = fauna.filter((a) => a.kind === 1 && a.hp > 0);
  const wolves = fauna.filter((a) => a.kind === 2 && a.hp > 0);
  const hares = fauna.filter((a) => a.kind === 3 && a.hp > 0);
  const bison = fauna.filter((a) => a.kind === 4 && a.hp > 0);
  const reindeer = fauna.filter((a) => a.kind === 5 && a.hp > 0);
  const ecosystem = await page.evaluate(() => (window as any).__ph.fauna.devEcosystemState?.());
  const cx = aliveM.reduce((s, a) => s + a.x, 0) / Math.max(1, aliveM.length);
  const cz = aliveM.reduce((s, a) => s + a.z, 0) / Math.max(1, aliveM.length);
  const campDist = dist2d({ x: cx, z: cz }, CAMP);
  const iceDist = dist2d({ x: cx, z: cz }, HERO_ICE);
  const ok = aliveM.length >= 6 && deer.length >= 16 && wolves.length >= 4
    && hares.length >= 5 && bison.length >= 5
    && reindeer.length >= 12
    && ecosystem?.bison >= 5 && ecosystem?.hares >= 5 && ecosystem?.reindeer >= 12
    && campDist <= 400 && iceDist <= 70;
  record('animals', ok ? 'PASS' : 'FAIL',
    `mammoths=${aliveM.length}/≥6 deer=${deer.length}/≥16 hare-kind=${hares.length}/≥5 bison-kind=${bison.length}/≥5 reindeer-kind=${reindeer.length}/≥12 bison=${ecosystem?.bison ?? 0}/≥5 hares=${ecosystem?.hares ?? 0}/≥5 reindeer=${ecosystem?.reindeer ?? 0}/≥12 wolves=${wolves.length}/≥4 herd↔camp=${campDist.toFixed(0)}m/≤400m herd↔ice=${iceDist.toFixed(0)}m/≤70m`);
}

async function testWaterfowlFlush(page: Page): Promise<void> {
  const before = await page.evaluate(() => (window as any).__ph.waterfowl?.devState?.());
  await page.evaluate(() => {
    const ph = (window as any).__ph;
    const p = ph.player.position;
    p.x = 294;
    p.z = 100;
    p.y = ph.terrain.height(p.x, p.z) + 1.7;
    ph.player.setFacing(0);
  });
  await sleep(900);
  const after = await page.evaluate(() => ({
    state: (window as any).__ph.waterfowl?.devState?.(),
    body: document.body.textContent ?? '',
    saga: document.querySelector('.ph-hud-saga.is-on')?.textContent ?? '',
  }));
  const ok = before?.count >= 14
    && before?.resting >= 5
    && after.state?.flushedBasins > (before?.flushedBasins ?? -1)
    && (after.state?.flushing ?? 0) + (after.state?.flying ?? 0) >= 5
    && after.state?.visible >= 5
    && /WINGBURST ON THE ICE/i.test(after.body)
    && /WINGBURST|world is alive/i.test(after.saga);
  record('waterfowl-flush', ok ? 'PASS' : 'FAIL',
    `count=${before?.count ?? 0}/≥14 rest=${before?.resting ?? 0}/≥5 flushed=${before?.flushedBasins ?? 0}->${after.state?.flushedBasins ?? 0} airborne=${((after.state?.flushing ?? 0) + (after.state?.flying ?? 0))}/≥5 visible=${after.state?.visible ?? 0}/≥5 cue=${/WINGBURST ON THE ICE/i.test(after.body)}`);
}

async function testWildlifeReadout(page: Page): Promise<void> {
  const read = async (kind: string): Promise<string> => {
    await page.evaluate((targetKind) => {
      const ph = (window as any).__ph;
      const c = ph.fauna.clusters().find((x: any) => x.kind === targetKind);
      if (!c) return;
      const p = ph.player.position;
      p.x = 0; p.z = 8;
      p.y = ph.terrain.height(p.x, p.z) + 1.7;
      ph.player.setFacing(-Math.atan2(c.x - p.x, -(c.z - p.z)));
    }, kind);
    await sleep(700);
    return page.evaluate(() => document.querySelector('.ph-hud-range')?.textContent ?? '');
  };
  const hare = await read('hare');
  const bison = await read('bison');
  const visibleMarks = await page.evaluate(() => [...document.querySelectorAll('.ph-hud-mark')]
    .filter((m) => (m as HTMLElement).style.display !== 'none').length);
  const ok = /HARES/i.test(hare) && /BISON/i.test(bison) && visibleMarks >= 2;
  record('wildlife-readout', ok ? 'PASS' : 'FAIL',
    `hare="${hare}" bison="${bison}" visibleMarks=${visibleMarks}/≥2`);
}

async function testTribeMates(page: Page): Promise<void> {
  await page.evaluate(() => {
    const ph = (window as any).__ph;
    ph.player?.setFacing?.(-0.88, 0);
  });
  await sleep(1_500);
  const tribe = await page.evaluate(() => {
    const ph = (window as any).__ph;
    const states = ph.tribe?.playerStates?.() ?? [];
    const player = ph.player?.position;
    const e = ph.engine?.camera?.matrixWorld?.elements ?? [];
    const len = Math.hypot(-e[8], -e[10]) || 1;
    const viewX = -e[8] / len, viewZ = -e[10] / len;
    const rightX = viewZ, rightZ = -viewX;
    const frontBlockers = player ? states.filter((s: any) => {
      const dx = s.x - player.x, dz = s.z - player.z;
      const forward = dx * viewX + dz * viewZ;
      const lateral = dx * rightX + dz * rightZ;
      return forward > -1 && forward < 16 && Math.abs(lateral) < 3;
    }).length : Infinity;
    return {
      count: states.length,
      names: states.map((s: any) => s.name).join(','),
      maxCampDist: Math.max(...states.map((s: any) => Math.hypot(s.x - 0, s.z - 8)), 0),
      maxPlayerDist: player ? Math.max(...states.map((s: any) => Math.hypot(s.x - player.x, s.z - player.z)), 0) : Infinity,
      frontBlockers,
      threats: ph.tribe?.herdThreats?.()?.length ?? -1,
    };
  });
  const ok = tribe.count === 2
    && /ZUMA/.test(tribe.names)
    && /KETA/.test(tribe.names)
    && tribe.maxCampDist < 35
    && tribe.maxPlayerDist < 35
    && tribe.frontBlockers === 0
    && tribe.threats === 0;
  record('tribe-mates', ok ? 'PASS' : 'FAIL',
    `count=${tribe.count}/2 names=${tribe.names} camp≤${tribe.maxCampDist.toFixed(0)}m player≤${tribe.maxPlayerDist.toFixed(0)}m sightlineBlockers=${tribe.frontBlockers}/0 idleThreats=${tribe.threats}`);
}

async function testWolfRespect(page: Page): Promise<void> {
  const routed = await page.evaluate(() => {
    const ph = (window as any).__ph;
    const live = ph.fauna.devWolfState().filter((w: any) => w.hp > 0);
    const target = live[0];
    if (!target) return { ok: false, reason: 'no live wolf', fleeing: 0, total: 0, hud: '' };
    ph.fauna.takeDamage(target.id, 6, { x: 1, z: 0 }, 'wolf');
    const after = ph.fauna.devWolfState().filter((w: any) => w.hp > 0);
    return {
      ok: true,
      fleeing: after.filter((w: any) => w.mode === 'FLEE' && w.cd > 3).length,
      total: after.length,
      woundedHp: after.find((w: any) => w.id === target.id)?.hp ?? -1,
      hud: document.body.textContent ?? '',
    };
  });
  await sleep(250);
  const hud = await page.evaluate(() => document.body.textContent ?? '');
  const ok = routed.ok && routed.woundedHp > 0 && routed.fleeing >= 2
    && /WOLVES RESPECT THE WOUND|WOLF RESPECTS THE WOUND|PACK BREAKS/i.test(`${routed.hud} ${hud}`);
  record('wolf-respect', ok ? 'PASS' : 'FAIL',
    routed.ok
      ? `fleeing=${routed.fleeing}/≥2 live=${routed.total} woundedHp=${routed.woundedHp}`
      : routed.reason);
}

async function testRedDeerStampede(page: Page): Promise<void> {
  const before = await page.evaluate(() => {
    const ph = (window as any).__ph;
    return ph.fauna.devStampedeState();
  });
  await page.evaluate(() => (window as any).__ph.fauna.devStartStampede());
  await sleep(1_200);
  const after = await page.evaluate(() => {
    const ph = (window as any).__ph;
    return {
      stampede: ph.fauna.devStampedeState(),
      hud: document.body.textContent ?? '',
      fast: ph.fauna.state().filter((w: number[]) => w[1] === 1 && w[5] > 0.55 && w[6] > 0).length,
    };
  });
  const advanced = after.stampede.maxX > before.maxX + 5;
  const ok = after.stampede.count >= 7 && after.stampede.moving >= 5 && after.fast >= 5
    && advanced && /STAMPEDE|RED DEER/i.test(after.hud);
  record('red-deer-stampede', ok ? 'PASS' : 'FAIL',
    `count=${after.stampede.count} moving=${after.stampede.moving} fast=${after.fast} dx=${(after.stampede.maxX - before.maxX).toFixed(1)}`);
}

async function testReindeerMigration(page: Page): Promise<void> {
  const before = await page.evaluate(() => {
    const ph = (window as any).__ph;
    return ph.fauna.devMigrationState();
  });
  await page.evaluate(() => (window as any).__ph.fauna.devStartMigration());
  await sleep(1_200);
  const after = await page.evaluate(() => {
    const ph = (window as any).__ph;
    return {
      migration: ph.fauna.devMigrationState(),
      hud: document.body.textContent ?? '',
      fast: ph.fauna.state().filter((w: number[]) => w[1] === 5 && w[5] > 0.5 && w[6] > 0).length,
    };
  });
  await page.evaluate(() => {
    const ph = (window as any).__ph;
    const c = ph.fauna.clusters().find((x: any) => x.kind === 'reindeer');
    if (!c) return;
    const p = ph.player.position;
    p.x = c.x + 52;
    p.z = c.z;
    p.y = ph.terrain.height(p.x, p.z) + 1.7;
    ph.player.setFacing(-Math.atan2(c.x - p.x, -(c.z - p.z)));
  });
  await sleep(800);
  const actionTip = await page.evaluate(() => ({
    notified: (window as any).__ph.guide.hasNotified('reindeerCrossing'),
    visible: document.querySelector('.ph-guide-tip')?.textContent ?? '',
    range: document.querySelector('.ph-hud-range')?.textContent ?? '',
    body: document.body.textContent ?? '',
  }));
  const advanced = after.migration.minX < before.minX - 5;
  const naturallyActive = before.started && before.moving >= 10;
  const hudCalledOut = /MIGRATION|REINDEER/i.test(after.hud);
  const sagaMoment = /REINDEER RIVER|Lead one throw|make the clip/i.test(actionTip.body);
  const actionable = actionTip.notified && /REINDEER CROSSING/i.test(actionTip.visible || actionTip.body)
    && /REINDEER/i.test(actionTip.range);
  const ok = after.migration.count >= 12 && after.migration.moving >= 10 && after.fast >= 10
    && ((advanced && hudCalledOut) || naturallyActive)
    && actionable
    && sagaMoment;
  record('reindeer-migration', ok ? 'PASS' : 'FAIL',
    `count=${after.migration.count} moving=${after.migration.moving} fast=${after.fast} dx=${(before.minX - after.migration.minX).toFixed(1)} natural=${naturallyActive} hud=${hudCalledOut} action=${actionable} saga=${sagaMoment} range="${actionTip.range}" tip="${actionTip.visible}"`);
}

async function testGuideTorch(page: Page): Promise<void> {
  await page.keyboard.press('KeyH');
  await sleep(180);
  const guide = await page.evaluate(() => {
    const help = document.querySelector('.ph-guide-help') as HTMLElement | null;
    return {
      open: !!help && getComputedStyle(help).display !== 'none',
      text: help?.textContent ?? '',
    };
  });
  await page.keyboard.press('KeyH');
  const ok = guide.open
    && /1\s*[–-]\s*9\s*\/\s*0/.test(guide.text)
    && /TORCH/i.test(guide.text)
    && /BOLAS/i.test(guide.text)
    && /ENTANGLE|snare/i.test(guide.text)
    && /HERD DRIVE|drive mammoths|mammoths flee/i.test(guide.text);
  record('guide-torch', ok ? 'PASS' : 'FAIL',
    ok ? 'guide teaches 1-9/0 weapons + torch/bolas herd control'
      : `open=${guide.open} text=${guide.text.slice(0, 120)}`);
}

async function testNoiseDrive(page: Page): Promise<void> {
  const HC = { x: 136, z: -94 };
  const driveVec = async (nx: number): Promise<{ x: number; n: number; active: number }> => {
    await page.evaluate((d) => {
      const ph = (window as any).__ph;
      ph.noiseDrive.clear();
      for (let i = 0; i < 7; i++) ph.herd.devPlace(i, d.c.x + (i % 3) - 1, d.c.z + Math.floor(i / 3) - 1);
      ph.noiseDrive.add(d.nx, d.c.z);
    }, { c: HC, nx });
    for (let k = 0; k < 26; k++) {
      await page.evaluate((c) => {
        const ph = (window as any).__ph;
        for (let i = 0; i < 7; i++) ph.herd.devPlace(i, c.x + (i % 3) - 1, c.z + Math.floor(i / 3) - 1);
      }, HC);
      await sleep(100);
    }
    return page.evaluate(() => {
      const ph = (window as any).__ph;
      const v = ph.herd.devFleeVector();
      const l = Math.hypot(v.x, v.z) || 1;
      return { x: v.x / l, n: v.n, active: ph.noiseDrive.active() };
    });
  };
  const west = await driveVec(HC.x - 16);
  const east = await driveVec(HC.x + 16);
  await page.evaluate(() => (window as any).__ph.noiseDrive.clear());
  const ok = west.x > 0.3 && east.x < -0.3 && west.n > 0 && east.n > 0;
  record('noise-drive', ok ? 'PASS' : 'FAIL',
    `rock-noise WEST→x=${west.x.toFixed(2)} n=${west.n} active=${west.active}; `
    + `EAST→x=${east.x.toFixed(2)} n=${east.n} active=${east.active}`);
}

async function testBolasEntangle(page: Page): Promise<void> {
  const HC = { x: 120, z: -70 };
  await page.evaluate((c) => {
    const ph = (window as any).__ph;
    ph.noiseDrive.clear();
    ph.herd.devPlace(0, c.x, c.z, 0);
    ph.herd.entangle(0, 3, { x: 1, z: 0 });
  }, HC);
  await sleep(1_600);
  const r = await page.evaluate(() => {
    const ph = (window as any).__ph;
    const w = ph.herd.state()[0] as number[];
    const v = ph.herd.devFleeVector();
    return { speed: w[5], hp: w[6], n: v.n };
  });
  const ok = r.hp > 0 && r.n > 0 && r.speed > 0.05 && r.speed <= 0.36;
  record('bolas-entangle', ok ? 'PASS' : 'FAIL',
    `entangled speed=${r.speed.toFixed(2)}/≤0.36 n=${r.n} hp=${r.hp}`);
}

async function testSnowHares(page: Page): Promise<void> {
  const fauna = await faunaState(page);
  const oneHit = fauna.filter((a) => a.kind === 3 && a.hp > 0 && a.hp <= 1);
  const near = oneHit.filter((a) => dist2d(a, CAMP) < 150);
  record('snow-hares', oneHit.length >= 5 && near.length >= 3 ? 'PASS' : 'FAIL',
    `1hp prey=${oneHit.length}/≥5 near-spawn=${near.length}/≥3`);
}

// ---- 4: movement + jump ----

async function testMovement(page: Page): Promise<void> {
  const before = await playerPos(page);
  await page.keyboard.down('KeyW');
  await sleep(2_000);
  await page.keyboard.up('KeyW');
  const after = await playerPos(page);
  const moved = dist2d(before, after);

  await sleep(400); // let velocity die down
  const y0 = (await playerPos(page)).y;
  await page.keyboard.down('Space');
  let peak = y0;
  for (let i = 0; i < 24; i++) { // sample the arc for 1.2s
    await sleep(50);
    peak = Math.max(peak, (await playerPos(page)).y);
  }
  await page.keyboard.up('Space');
  const rose = peak - y0;
  const ok = moved >= 5 && rose > 0.25;
  record('movement', ok ? 'PASS' : 'FAIL',
    `W 2s moved ${moved.toFixed(1)}m/≥5m; Space peak +${rose.toFixed(2)}m/>0.25m`);
}

// ---- 5: throw (needs pointer lock — may be unavailable headless) ----

async function testThrow(page: Page): Promise<void> {
  // #intro overlay click → input.lock() → requestPointerLock on the canvas.
  await page.mouse.click(640, 400);
  const locked = await page
    .waitForFunction(() => document.pointerLockElement !== null, { timeout: 2_500 })
    .then(() => true).catch(() => false);
  if (!locked) {
    record('throw', 'SKIPPED', 'pointer lock unavailable in headless Chrome — weapons gate on input.locked');
    return;
  }
  // Spear throw = aim (KeyF or RMB) + LMB release; spear windupS is 0.
  const pipsOn = (): Promise<number> =>
    page.evaluate(() => document.querySelectorAll('.ph-hud-pip.is-on').length);
  const before = await pipsOn();
  await page.keyboard.down('KeyF'); // aim
  await sleep(300);
  await page.mouse.down();
  await sleep(400);
  await page.mouse.up(); // release = throw
  await page.keyboard.up('KeyF');
  await sleep(1_500);
  const after = await pipsOn();
  record('throw', after < before ? 'PASS' : 'FAIL',
    `spear pips ${before}→${after} (aim+LMB; HUD pips mirror session.spears)`);
}

// ---- 7: evolution mode (only if the lobby card landed) ----

async function testEvolutionMode(browser: Browser): Promise<void> {
  const page = await browser.newPage();
  await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
  const texts = await buttonTexts(page);
  const evo = texts.find((t) => /EVOL/i.test(t));
  if (!evo) {
    record('evolution', 'SKIPPED', 'no EVOLUTION card in lobby yet (integrator-3 wiring concurrently)');
    await page.close();
    return;
  }
  await clickButton(page, evo); // select the EVOLUTION mode card
  // Selecting the card re-renders the primary button as "BEGIN EVOLUTION".
  await page.waitForFunction(
    () => [...document.querySelectorAll('button')].some((b) => /BEGIN EVOLUTION/i.test(b.textContent ?? '')),
    { timeout: 5_000 },
  ).catch(() => {});
  await clickButton(page, 'BEGIN EVOLUTION');
  const booted = await waitForWorld(page, 15_000).then(() => true).catch(() => false);
  if (!booted) {
    record('evolution', 'FAIL', `clicked "${evo}" — __ph never appeared`);
    await page.close();
    return;
  }
  await sleep(3_000);
  const probe = await page.evaluate(() => {
    const ph = (window as any).__ph;
    const b = ph.bots ?? ph.evolution?.bots;
    const states = b?.state?.() ?? b ?? [];
    let nearest = Infinity;
    for (const bot of states) {
      if (typeof bot?.x !== 'number' || typeof bot?.z !== 'number') continue;
      nearest = Math.min(nearest, Math.hypot(bot.x - 0, bot.z - 8));
    }
    const locked = ph.locked?.() === true;
    const evoLockVisible = !!document.querySelector('.ph-evo-lock:not(.is-hidden)');
    const oldIntroVisible = !!document.querySelector('#intro:not(.hidden)');
    return { bots: states.length ?? -1, nearest, locked, evoLockVisible, oldIntroVisible };
  });
  record('evolution',
    probe.bots >= 11 && probe.nearest <= 40 && (probe.locked || probe.evoLockVisible) && !probe.oldIntroVisible
      ? 'PASS'
      : 'FAIL',
    probe.bots === -1
      ? 'booted but no bots field on __ph (request: expose bots)'
      : `bots=${probe.bots}/≥11 nearestOpening=${Number.isFinite(probe.nearest) ? probe.nearest.toFixed(1) : 'n/a'}m/≤40m lock=${probe.locked ? 'locked' : probe.evoLockVisible ? 'evo-prompt' : 'missing'} oldIntro=${probe.oldIntroVisible}`);
  const firstBlood = await page.evaluate(async () => {
    const ph = (window as any).__ph;
    ph.evo?.update?.(999); // leave warmup; registerKill is live-phase only.
    const death = ph.evoDebug?.localDeathBy?.();
    await new Promise((r) => requestAnimationFrame(r));
    const out = {
      death,
      kicker: document.querySelector('.ph-evo-kicker')?.textContent ?? '',
      title: document.querySelector('.ph-evo-title')?.textContent ?? '',
      clip: document.querySelector('.ph-evo-clip.is-on')?.textContent ?? '',
    };
    ph.evoDebug?.clearRevenge?.();
    ph.evo?.update?.(999); // respawn self before the local kill-progress checks.
    return out;
  });
  record('evolution-first-blood',
    firstBlood.death?.killer
      && firstBlood.kicker === 'FIRST BLOOD'
      && firstBlood.title === String(firstBlood.death.name ?? '').toUpperCase()
      && /CLIP MOMENT|FIRST BLOOD|ladder wakes/i.test(firstBlood.clip)
      ? 'PASS' : 'FAIL',
    `killer=${firstBlood.death?.name ?? 'n/a'} banner=${firstBlood.kicker} ${firstBlood.title} clip=${/FIRST BLOOD|ladder wakes/i.test(firstBlood.clip)}`);
  const killProgress = await page.evaluate(async () => {
    const ph = (window as any).__ph;
    ph.evo?.update?.(999); // leave warmup; registerKill is live-phase only.
    const firstStanding = ph.evoDebug?.localKill?.();
    await new Promise((r) => requestAnimationFrame(r));
    const first = {
      standing: firstStanding,
      kicker: document.querySelector('.ph-evo-kicker')?.textContent ?? '',
      title: document.querySelector('.ph-evo-title')?.textContent ?? '',
      clip: document.querySelector('.ph-evo-clip.is-on')?.textContent ?? '',
    };
    const secondStanding = ph.evoDebug?.localKill?.();
    await new Promise((r) => requestAnimationFrame(r));
    const second = {
      standing: secondStanding,
      kicker: document.querySelector('.ph-evo-kicker')?.textContent ?? '',
      title: document.querySelector('.ph-evo-title')?.textContent ?? '',
      clip: document.querySelector('.ph-evo-clip.is-on')?.textContent ?? '',
    };
    return { first, second };
  });
  const killProgressOk = killProgress.first.kicker === 'RUNG KILL'
    && killProgress.first.title === '1/2'
    && killProgress.first.standing?.rungKills === 1
    && killProgress.second.kicker === 'EVOLVED'
    && /HOMO ERECTUS/i.test(killProgress.second.title)
    && killProgress.second.standing?.rung === 2
    && /CLIP MOMENT|EVOLVED|HOMO ERECTUS|unlocked/i.test(killProgress.second.clip);
  record('evolution-kill-progress',
    killProgressOk ? 'PASS' : 'FAIL',
    `first=${killProgress.first.kicker} ${killProgress.first.title} rungKills=${killProgress.first.standing?.rungKills ?? 'n/a'}; second=${killProgress.second.kicker} ${killProgress.second.title} rung=${killProgress.second.standing?.rung ?? 'n/a'} clip=${/EVOLVED|HOMO ERECTUS|unlocked/i.test(killProgress.second.clip)}`);
  const revenge = await page.evaluate(async () => {
    const ph = (window as any).__ph;
    ph.evo?.update?.(999); // clear evolve invulnerability before forcing a death.
    const death = ph.evoDebug?.localDeathBy?.();
    await new Promise((r) => requestAnimationFrame(r));
    if (!death?.killer) return { death, kicker: '', title: '' };
    ph.evoDebug?.localKill?.(death.killer);
    await new Promise((r) => requestAnimationFrame(r));
    return {
      death,
      kicker: document.querySelector('.ph-evo-kicker')?.textContent ?? '',
      title: document.querySelector('.ph-evo-title')?.textContent ?? '',
      clip: document.querySelector('.ph-evo-clip.is-on')?.textContent ?? '',
    };
  });
  record('evolution-revenge',
    revenge.death?.killer
      && revenge.kicker === 'REVENGE'
      && revenge.title === String(revenge.death.name ?? '').toUpperCase()
      && /CLIP MOMENT|REVENGE|rivalry/i.test(revenge.clip)
      ? 'PASS' : 'FAIL',
    `killer=${revenge.death?.name ?? 'n/a'} target=${revenge.death?.revengeTarget ?? 'n/a'} banner=${revenge.kicker} ${revenge.title} clip=${/REVENGE|rivalry/i.test(revenge.clip)}`);
  await page.close();
}

// ---- 7b: one-click party URLs (lobby-only, no relay peers required) ----

async function testOneClickPartyUrls(browser: Browser): Promise<void> {
  const encodedDuel = encodeURIComponent(new URLSearchParams({
    winner: 'Gabe',
    kills: '9',
    rung: '5',
    rival: 'Zed',
    rivalRung: '4',
  }).toString());
  const cases = [
    { name: 'one-click-party-url', url: '?party=ABCD', mode: null },
    { name: 'one-click-party-url-hunt', url: '?mode=hunt&party=ABCD&world=pine-basin-v001', mode: 'hunt', world: 'pine-basin-v001' },
    { name: 'one-click-join-url-evolution', url: '?mode=evolution&join=ABCD', mode: 'evolution' },
    {
      name: 'one-click-party-url-evolution-challenge',
      url: `?mode=evolution&party=ABCD&challenge=${encodedDuel}`,
      mode: 'evolution',
      challenge: true,
    },
  ];

  for (const c of cases) {
    const page = await browser.newPage();
    const errors = collectErrors(page);
    try {
      await page.goto(`${URL_ROOT}${c.url}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForSelector('.ph-code-letter', { timeout: 8_000 }).catch(() => {});
      const probe = await page.evaluate(() => {
        const visible = (el: Element): boolean => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        };
        const strings = [...document.querySelectorAll('a, input, textarea, button, [data-invite-url]')]
          .filter(visible)
          .flatMap((el) => {
            const html = el as HTMLInputElement | HTMLAnchorElement | HTMLElement;
            return [
              html.textContent ?? '',
              'value' in html ? html.value : '',
              html instanceof HTMLAnchorElement ? html.href : '',
              html.getAttribute('data-invite-url') ?? '',
            ];
          })
          .map((s) => s.trim())
          .filter(Boolean);
        const invite = strings.find((s) => /[?&]party=ABCD\b/.test(s) || /\bparty=ABCD\b/.test(s)) ?? '';
        const url = invite && /^https?:\/\//.test(invite) ? new URL(invite) : null;
        return {
          code: [...document.querySelectorAll('.ph-code-letter')].map((e) => e.textContent ?? '').join(''),
          titleActions: [...document.querySelectorAll('button')]
            .filter(visible)
            .map((b) => b.textContent?.trim() ?? '')
            .filter((text) => /^(HUNT ALONE|CREATE PARTY|JOIN PARTY)$/.test(text)),
          startText: document.querySelector('.ph-start')?.textContent?.trim() ?? '',
          invite,
          inviteMode: url?.searchParams.get('mode') ?? '',
          inviteWorld: url?.searchParams.get('world') ?? '',
          inviteChallenge: url?.searchParams.get('challenge') ?? '',
          allInviteText: strings.join(' | '),
        };
      });
      const errorsClean = errors.filter((e) => !/Audio|user gesture/i.test(e));
      const ok = probe.code === 'ABCD'
        && probe.titleActions.length === 0
        && /\bparty=ABCD\b/.test(probe.invite)
        && (!c.mode || probe.inviteMode === c.mode)
        && (!('world' in c) || probe.inviteWorld === c.world)
        && (c.mode !== 'hunt' || probe.startText === 'BEGIN HUNT')
        && (c.mode !== 'evolution' || probe.startText === 'BEGIN EVOLUTION')
        && (!('challenge' in c) || decodeURIComponent(probe.inviteChallenge).includes('winner=Gabe'))
        && errorsClean.length === 0;
      record(c.name, ok ? 'PASS' : 'FAIL',
        `code=${probe.code || 'missing'} titleActions=[${probe.titleActions.join(',')}] start="${probe.startText}" `
        + `invite=${probe.invite || 'missing'}${c.mode ? ` mode=${c.mode}-required` : ''}`
        + `${'world' in c ? ` world=${probe.inviteWorld || 'missing'}` : ''}`
        + `${'challenge' in c ? ` challenge=${probe.inviteChallenge || 'missing'}` : ''}`
        + `${errorsClean.length ? ` errors=${errorsClean.slice(0, 2).join(' | ')}` : ''}`
        + `${!probe.invite && probe.allInviteText ? ` visible=${probe.allInviteText.slice(0, 160)}` : ''}`);
    } catch (e) {
      record(c.name, 'FAIL', (e as Error).message);
    } finally {
      await page.close().catch(() => {});
    }
  }
}

// ---- 6: multiplayer (trystero nostr — internet required, FLAKY-tolerant) ----

async function testMultiplayer(browser: Browser): Promise<void> {
  let lastDetail = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await tryMultiplayer(browser);
    if (r.ok) {
      record('multiplayer', 'PASS', `${r.detail}${attempt > 1 ? ` (attempt ${attempt} — FLAKY)` : ''}`);
      return;
    }
    lastDetail = r.detail;
    log(`  multiplayer attempt ${attempt}/3 failed: ${r.detail}`);
  }
  record('multiplayer', 'FAIL', `${lastDetail} (after 3 attempts; nostr relays need internet)`);
}

/** Force the persisted lobby mode to 'hunt' (CREATE/JOIN PARTY gate on it). */
async function resetLobbyMode(page: Page): Promise<void> {
  await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.evaluate(() => {
    const raw = localStorage.getItem('ph-look-v1');
    const look = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    look.mode = 'hunt';
    localStorage.setItem('ph-look-v1', JSON.stringify(look));
  });
}

async function tryMultiplayer(browser: Browser): Promise<{ ok: boolean; detail: string }> {
  const a = await browser.newPage();
  const b = await browser.newPage();
  try {
    // localStorage is shared across pages in one browser; the evolution test persists
    // mode:evolution into ph-look-v1, which gates CREATE/JOIN PARTY. Reset to hunt so
    // this test is independent of run order.
    await resetLobbyMode(a);
    await resetLobbyMode(b);
    await a.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await a.waitForSelector('.ph-lobby', { timeout: 10_000 });
    await clickButton(a, 'CREATE PARTY');
    await a.waitForSelector('.ph-code-letter', { timeout: 5_000 });
    const code = await a.$$eval('.ph-code-letter', (els) => els.map((e) => e.textContent).join(''));
    if (code.length !== 4) return { ok: false, detail: `bad party code "${code}"` };

    await b.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await b.waitForSelector('.ph-code-input', { timeout: 10_000 });
    await b.type('.ph-code-input', code);
    await clickButton(b, 'JOIN PARTY');

    const roster = (p: Page): Promise<boolean> =>
      p.waitForFunction(() => document.querySelectorAll('.ph-member').length >= 2, { timeout: 20_000 })
        .then(() => true).catch(() => false);
    const [ra, rb] = await Promise.all([roster(a), roster(b)]);
    if (!ra || !rb) return { ok: false, detail: `roster 2/2 not reached in 20s (A=${ra} B=${rb})` };

    // Host = lexicographically smallest peer id; BEGIN HUNT only shows there.
    const isHost = (p: Page): Promise<boolean> =>
      p.evaluate(() => {
        const s = document.querySelector<HTMLElement>('.ph-start');
        return !!s && s.style.display !== 'none';
      });
    const hostPage = (await isHost(a)) ? a : (await isHost(b)) ? b : null;
    if (!hostPage) return { ok: false, detail: 'no page shows BEGIN HUNT (host election failed?)' };
    await hostPage.evaluate(() => document.querySelector<HTMLButtonElement>('.ph-start')?.click());

    await Promise.all([waitForWorld(a, 25_000), waitForWorld(b, 25_000)])
      .catch(() => { throw new Error('one page never reached the world after BEGIN HUNT'); });
    await sleep(4_000); // let host snapshots flow (10Hz)

	  const [ha, hb] = await Promise.all([herdState(a), herdState(b)]);
	  const [fa, fb] = await Promise.all([faunaState(a), faunaState(b)]);
	  const aliveB = hb.filter((m) => m.hp > 0).length;
	  const m0Div = dist2d(ha[0], hb[0]); // herds spawn deterministically — divergence only
	  const hostAnimals = animalCounts(ha, fa);
	  const guestAnimals = animalCounts(hb, fb);
	  const faunaKinds = new Set(fb.filter((x) => x.hp > 0).map((x) => x.kind));
	  // proves sync once the host loop is actually running, so require live fps too.
	  const counts = await Promise.all([a, b].map((p) =>
	    p.evaluate(() => ({ n: (window as any).__ph.net?.playerCount ?? 0, fps: (window as any).__ph.engine.fps as number }))));
	  const faunaSynced = animalRosterOk(hostAnimals) && animalRosterOk(guestAnimals)
	    && [1, 2, 3, 4, 5].every((k) => faunaKinds.has(k));
	  const ok = aliveB >= 6 && m0Div < 30 && faunaSynced
	    && counts.every((c) => c.n === 2) && counts.some((c) => c.fps > 0);
	  return {
	    ok,
	    detail: `code=${code} host=${hostPage === a ? 'A' : 'B'} B-mammoths=${aliveB}/≥6 ` +
	      `m0-divergence=${m0Div.toFixed(1)}m/<30m ` +
	      `host-fauna=[${animalCountsDetail(hostAnimals)}] guest-fauna=[${animalCountsDetail(guestAnimals)}] ` +
	      `guest-kinds=${[...faunaKinds].sort().join(',')} playerCount=${counts.map((c) => c.n).join('/')} fps=${counts.map((c) => c.fps).join('/')}`,
	  };
  } catch (e) {
    return { ok: false, detail: (e as Error).message };
  } finally {
    await a.close().catch(() => {});
    await b.close().catch(() => {});
  }
}

// ---- 8: evolution PARTY (humans + bots fill to 12, host-authoritative) ----

/** Force persisted lobby mode to 'evolution' (so the host's start msg carries it). */
async function setEvolutionMode(page: Page): Promise<void> {
  await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.evaluate(() => {
    const raw = localStorage.getItem('ph-look-v1');
    const look = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    look.mode = 'evolution';
    localStorage.setItem('ph-look-v1', JSON.stringify(look));
  });
}

async function testEvolutionParty(browser: Browser): Promise<void> {
  let lastDetail = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await tryEvolutionParty(browser);
    if (r.ok) {
      record('evo-party', 'PASS', `${r.detail}${attempt > 1 ? ` (attempt ${attempt} — FLAKY)` : ''}`);
      return;
    }
    lastDetail = r.detail;
    log(`  evo-party attempt ${attempt}/3 failed: ${r.detail}`);
  }
  // FLAKY-tolerant like multiplayer: trystero nostr relays can genuinely block.
  record('evo-party', 'FAIL', `${lastDetail} (after 3 attempts; nostr relays need internet — FLAKY)`);
}

async function tryEvolutionParty(browser: Browser): Promise<{ ok: boolean; detail: string }> {
  const a = await browser.newPage();
  const b = await browser.newPage();
  try {
    await setEvolutionMode(a);
    await setEvolutionMode(b);
    await a.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await a.waitForSelector('.ph-lobby', { timeout: 10_000 });
    // Gate is removed for evolution — CREATE PARTY works directly.
    await clickButton(a, 'CREATE PARTY');
    await a.waitForSelector('.ph-code-letter', { timeout: 5_000 });
    const code = await a.$$eval('.ph-code-letter', (els) => els.map((e) => e.textContent).join(''));
    if (code.length !== 4) return { ok: false, detail: `bad party code "${code}"` };

    await b.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await b.waitForSelector('.ph-code-input', { timeout: 10_000 });
    await b.type('.ph-code-input', code);
    await clickButton(b, 'JOIN PARTY');

    const roster = (p: Page): Promise<boolean> =>
      p.waitForFunction(() => document.querySelectorAll('.ph-member').length >= 2, { timeout: 20_000 })
        .then(() => true).catch(() => false);
    const [ra, rb] = await Promise.all([roster(a), roster(b)]);
    if (!ra || !rb) return { ok: false, detail: `roster 2/2 not reached in 20s (A=${ra} B=${rb})` };

    // Host shows BEGIN EVOLUTION (lexicographic election — not always A).
    const isHost = (p: Page): Promise<boolean> =>
      p.evaluate(() => {
        const s = document.querySelector<HTMLElement>('.ph-start');
        return !!s && s.style.display !== 'none';
      });
    const hostPage = (await isHost(a)) ? a : (await isHost(b)) ? b : null;
    if (!hostPage) return { ok: false, detail: 'no page shows BEGIN EVOLUTION (host election failed?)' };
    const guestPage = hostPage === a ? b : a;
    await hostPage.evaluate(() => document.querySelector<HTMLButtonElement>('.ph-start')?.click());

    await Promise.all([waitForWorld(a, 25_000), waitForWorld(b, 25_000)])
      .catch(() => { throw new Error('one page never reached the world after BEGIN EVOLUTION'); });
    await sleep(5_000); // warmup is frozen ~10s; let host snapshots + standings flow

    // Host runs EvolutionMode (exposes __ph.evo); guest mirrors it (no evo object).
    const hostHasEvo = await hostPage.evaluate(() => !!(window as any).__ph.evo);
    // Guest must SEE ≥11 other bodies (bots filling to 12 + the host) via snapshots/pstate.
    const guestSeen = await guestPage.evaluate(() => {
      const ph = (window as any).__ph;
      return ph.bots?.state?.()?.length ?? -1;
    });
    // Standings ladder DOM present on BOTH (host from evo.update, guest from 1Hz msg).
    const ladder = (p: Page): Promise<boolean> =>
      p.evaluate(() => !!document.querySelector('.ph-evo-ladder') || !!document.querySelector('.ph-evo'));
    const [la, lb] = await Promise.all([ladder(a), ladder(b)]);
    const counts = await Promise.all([a, b].map((p) =>
      p.evaluate(() => ({ n: (window as any).__ph.net?.playerCount ?? 0, fps: (window as any).__ph.engine.fps as number }))));
    await hostPage.evaluate(() => (window as any).__ph.evo?.update?.(999)); // leave warmup; host rejects PvP while frozen.
    const guestProgressSent = await guestPage.evaluate(async () => {
      const ph = (window as any).__ph;
      const bot = ph.bots?.state?.().find((s: any) => /^bot-/.test(String(s.id)));
      if (!bot?.id) return { ok: false, reason: 'no bot visible' };
      ph.evoGuestDebug?.hit?.(bot.id, 'head');
      await new Promise((r) => setTimeout(r, 180));
      ph.evoGuestDebug?.hit?.(bot.id, 'head');
      return { ok: true, bot: bot.id };
    });
    const guestProgressSeen = await guestPage.waitForFunction(() => {
      const ph = (window as any).__ph;
      const st = ph.evoGuestDebug?.localStanding?.();
      return st?.rungKills === 1
        && document.querySelector('.ph-evo-kicker')?.textContent === 'RUNG KILL'
        && document.querySelector('.ph-evo-title')?.textContent === '1/2';
    }, { timeout: 4_000 }).then(() => true).catch(() => false);
    const guestProgress = await guestPage.evaluate(() => {
      const st = (window as any).__ph.evoGuestDebug?.localStanding?.();
      return {
        rungKills: st?.rungKills ?? -1,
        rung: st?.rung ?? -1,
        kicker: document.querySelector('.ph-evo-kicker')?.textContent ?? '',
        title: document.querySelector('.ph-evo-title')?.textContent ?? '',
      };
    });

    const ok = hostHasEvo && guestSeen >= 11 && la && lb && counts.every((c) => c.n === 2)
      && guestProgressSent.ok && guestProgressSeen;
    return {
      ok,
      detail: `code=${code} host=${hostPage === a ? 'A' : 'B'} host.evo=${hostHasEvo} ` +
        `guest-sees=${guestSeen}/≥11 standings=${la && lb} playerCount=${counts.map((c) => c.n).join('/')} ` +
        `guestHit=${guestProgressSent.ok ? guestProgressSent.bot : guestProgressSent.reason} ` +
        `guestBanner=${guestProgress.kicker} ${guestProgress.title} ` +
        `guestRungKills=${guestProgress.rungKills} fps=${counts.map((c) => c.fps).join('/')}`,
    };
  } catch (e) {
    return { ok: false, detail: (e as Error).message };
  } finally {
    await a.close().catch(() => {});
    await b.close().catch(() => {});
  }
}

process.exit(await main());
