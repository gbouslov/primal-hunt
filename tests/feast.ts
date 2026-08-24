// FEAST-loop harness — `bun tests/feast.ts`. Owns port 5395 + its own temp Chrome
// profile (never 5199/5377/5378/5379). Asserts the FEAST FLIP logic in the real
// /src/game/session.ts (imported as raw ESM via vite dev), then mounts the real
// /src/ui/saga.ts SagaCard with mock stats and screenshots it to
// verification/feast-loop/. Verifies the flip: feast fills (no drain), feastTier
// celebrations fire at 25/50/75/100, WELL-FED grants 60s/meat, no starvation death,
// saga stats accumulate, and sundown ends the round as a harvest.

import { spawn, type Subprocess } from 'bun';
import { mkdir } from 'node:fs/promises';
import puppeteer, { type Browser } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5395; // FEAST-harness-owned. NEVER 5199/5377/5378/5379.
const ROOT = new URL('..', import.meta.url).pathname;
const URL_ROOT = `http://127.0.0.1:${PORT}/`;
const PROFILE = `${ROOT}.feast-chrome-profile`;
const SHOTS = `${ROOT}verification/feast-loop`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = ''): void => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

async function startDevServer(): Promise<Subprocess> {
  spawn(['bash', '-c', `lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`], { cwd: ROOT });
  await sleep(300);
  const proc = spawn(
    ['bunx', 'vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' },
  );
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    try { if ((await fetch(URL_ROOT)).ok) return proc; } catch { /* not up yet */ }
  }
  throw new Error(`vite dev never came up on :${PORT}`);
}

async function main(): Promise<number> {
  await mkdir(SHOTS, { recursive: true });
  const server = await startDevServer();
  console.log(`vite up on ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      userDataDir: PROFILE,
      defaultViewport: { width: 1280, height: 800 },
      args: ['--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
    });
    const page = await browser.newPage();
    await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded' });

    // ---- 1: feast meter starts at 0 and only fills (no drain) ----
    const fill = await page.evaluate(async (base) => {
      const { HuntSession } = await import(`${base}src/game/session.ts`);
      const s = new HuntSession({ tribe: 'sapiens' });
      const start = s.getFeast();
      for (let i = 0; i < 600; i++) s.update(0.1); // 60s of idle — old build would drain
      const idle = s.getFeast();
      s.setSpears(3);
      // grant meat via butcher, then feed
      return { start, idle };
    }, URL_ROOT);
    check('feast starts at 0', fill.start === 0, `start=${fill.start}`);
    check('feast does NOT drain over 60s idle', fill.idle === 0, `after60s=${fill.idle}`);

    // ---- 2: feeding meat fills the feast + grants WELL-FED 60s ----
    const feast = await page.evaluate(async (base) => {
      const { HuntSession, FEAST_PER_MEAT, WELL_FED_S } = await import(`${base}src/game/session.ts`);
      const s = new HuntSession({ tribe: 'sapiens' });
      // self-grant meat by butchering a mammoth carcass (local role)
      for (let m = 0; m < 4; m++) s.butcherHold(0, 999); // overshoot hold → instant grant (caps at 3)
      const meatAfter = s.snapshot().meat;
      const before = s.getFeast();
      const ok = s.feed(); // eat one meat
      const after = s.getFeast();
      const snap = s.snapshot();
      return { FEAST_PER_MEAT, WELL_FED_S, meatAfter, before, after, ok,
        wellFed: snap.wellFed, wellFedT: snap.wellFedT };
    }, URL_ROOT);
    check('butcher grants meat (caps at 3 stages)', feast.meatAfter === 18, `meat=${feast.meatAfter}`);
    check('feed fills feast by FEAST_PER_MEAT', feast.ok && feast.after === feast.before + feast.FEAST_PER_MEAT,
      `${feast.before}→${feast.after} (+${feast.FEAST_PER_MEAT})`);
    check('feed grants WELL-FED ~60s', feast.wellFed && feast.wellFedT === feast.WELL_FED_S,
      `wellFed=${feast.wellFed} t=${feast.wellFedT}`);

    // ---- 3: WELL-FED counts down and expires ----
    const buff = await page.evaluate(async (base) => {
      const { HuntSession } = await import(`${base}src/game/session.ts`);
      const s = new HuntSession({ tribe: 'sapiens' });
      for (let m = 0; m < 3; m++) s.butcherHold(0, 999);
      s.feed();
      const att = s.snapshot().wellFedT;
      for (let i = 0; i < 100; i++) s.update(0.1); // 10s
      const mid = s.snapshot().wellFedT;
      for (let i = 0; i < 600; i++) s.update(0.1); // +60s → expired
      const end = s.snapshot().wellFed;
      return { att, mid, end };
    }, URL_ROOT);
    check('WELL-FED decays over time', buff.mid > 49 && buff.mid < 51, `60→${buff.mid.toFixed(1)} after 10s`);
    check('WELL-FED expires', buff.end === false, `wellFed=${buff.end}`);

    // ---- 4: feastTier celebrations fire at 25/50/75/100 ----
    const tiers = await page.evaluate(async (base) => {
      const { HuntSession } = await import(`${base}src/game/session.ts`);
      const s = new HuntSession({ tribe: 'sapiens' });
      const fired: number[] = [];
      const labels: string[] = [];
      s.on('feastTier', (t: { tier: number; label: string }) => { fired.push(t.tier); labels.push(t.label); });
      // drive the feast straight up via setFeast in steps across all thresholds
      for (const v of [10, 25, 40, 50, 60, 75, 90, 100]) s.setFeast(v);
      return { fired, labels };
    }, URL_ROOT);
    check('feastTier fires once per threshold (25/50/75/100)',
      tiers.fired.join(',') === '1,2,3,4', `tiers=[${tiers.fired.join(',')}]`);
    check('top tier is LEGENDARY FEAST', tiers.labels[3] === 'LEGENDARY FEAST', tiers.labels.join('|'));

    // ---- 5: no starvation death; sundown ends as a harvest with saga ----
    const roundEnd = await page.evaluate(async (base) => {
      const { HuntSession } = await import(`${base}src/game/session.ts`);
      const s = new HuntSession({ tribe: 'sapiens', roundSeconds: 5 });
      let ended: any = null;
      s.on('roundEnd', (r: any) => { ended = r; });
      // log some saga signals
      s.noteThrow(); s.noteThrow();
      s.noteHit(42); s.noteBolas(); s.noteKylie(); s.noteIceTrap(); s.noteStampede(); s.noteMigration(); s.noteWolfSteal(); s.noteWolfRout(); s.noteTribeDown();
      s.noteKill('mammoth'); s.noteKill('deer'); s.noteKill('hare'); s.noteKill('bison'); s.noteKill('reindeer');
      for (let m = 0; m < 3; m++) s.butcherHold(0, 999);
      s.feed(); s.feed(); // feast ~28 → GOOD FIRE
      for (let i = 0; i < 70; i++) s.update(0.1); // 7s > 5s round → sundown
      return ended && {
        starved: ended.starved, win: ended.win, tier: ended.feastTier.label,
        mammoths: ended.saga.mammoths, deer: ended.saga.deer, hares: ended.saga.hares, bison: ended.saga.bison, reindeer: ended.saga.reindeer,
        best: ended.saga.bestThrowM,
        ice: ended.saga.iceTraps, bolas: ended.saga.bolasSnared,
        kylie: ended.saga.kylieArcs,
        stampedes: ended.saga.stampedes, migrations: ended.saga.migrations, wolves: ended.saga.wolfSteals, routs: ended.saga.wolfRouts,
        tribe: ended.saga.tribeDowns,
        feast: ended.saga.feast,
      };
    }, URL_ROOT);
    check('sundown ends round (no starvation)', !!roundEnd && roundEnd.starved === false,
      roundEnd ? `starved=${roundEnd.starved} win=${roundEnd.win}` : 'no roundEnd fired');
    check('roundEnd carries feast tier + saga stats',
      !!roundEnd && roundEnd.tier === 'GOOD FIRE' && roundEnd.mammoths === 1 && roundEnd.best === 42
      && roundEnd.deer === 1 && roundEnd.hares === 1 && roundEnd.bison === 1 && roundEnd.reindeer === 1
      && roundEnd.ice === 1 && roundEnd.bolas === 1 && roundEnd.kylie === 1
      && roundEnd.stampedes === 1 && roundEnd.migrations === 1 && roundEnd.wolves === 1 && roundEnd.routs === 1 && roundEnd.tribe === 1,
      roundEnd ? `tier=${roundEnd.tier} mammoths=${roundEnd.mammoths} deer=${roundEnd.deer} hares=${roundEnd.hares} bison=${roundEnd.bison} reindeer=${roundEnd.reindeer} best=${roundEnd.best} ice=${roundEnd.ice} bolas=${roundEnd.bolas} kylie=${roundEnd.kylie} stampedes=${roundEnd.stampedes} migrations=${roundEnd.migrations} wolves=${roundEnd.wolves} routs=${roundEnd.routs} tribe=${roundEnd.tribe}` : '—');

    const challengeResult = await page.evaluate(async (base) => {
      const { HuntSession } = await import(`${base}src/game/session.ts`);
      const beat = new HuntSession({
        tribe: 'sapiens', roundSeconds: 1,
        challenge: { date: '2026-06-12', targetMeat: 54, mammoths: 1, hares: 0, bison: 0, reindeer: 0, deaths: 0,
          bestThrowM: 42, iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, migrations: 0,
          wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, style: 'longThrow' },
      });
      let beatEnd: any = null;
      beat.on('roundEnd', (r: any) => { beatEnd = r; });
      beat.setFeast(60);
      beat.update(2);
      const miss = new HuntSession({
        tribe: 'sapiens', roundSeconds: 1,
        challenge: { date: '2026-06-12', targetMeat: 54, mammoths: 1, hares: 0, bison: 0, reindeer: 0, deaths: 0,
          bestThrowM: 42, iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, migrations: 0,
          wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, style: 'longThrow' },
      });
      let missEnd: any = null;
      miss.on('roundEnd', (r: any) => { missEnd = r; });
      miss.setFeast(40);
      miss.update(2);
      return { beat: beatEnd?.challenge, miss: missEnd?.challenge };
    }, URL_ROOT);
    check('daily challenge roundEnd records beat/miss delta',
      challengeResult.beat?.state === 'beat' && challengeResult.beat?.delta === 6
      && challengeResult.miss?.state === 'missed' && challengeResult.miss?.delta === -14,
      `beat=${JSON.stringify(challengeResult.beat)} miss=${JSON.stringify(challengeResult.miss)}`);

    // ---- 6: HUD kill burst is the F2 celebration surface ----
    const burst = await page.evaluate(async (base) => {
      const { HUD } = await import(`${base}src/ui/hud.ts`);
      const hud = new HUD();
      hud.killBurst('MAMMOTH DOWN', 'THE TRIBE ROARS');
      await new Promise((r) => requestAnimationFrame(r));
      const el = document.querySelector('.ph-hud-burst');
      return { text: el?.textContent ?? '', shown: el?.classList.contains('is-in') ?? false };
    }, URL_ROOT);
    check('HUD renders kill celebration burst',
      burst.shown && burst.text.includes('MAMMOTH DOWN') && burst.text.includes('THE TRIBE ROARS'),
      `${burst.shown} "${burst.text}"`);

    // ---- 7: mount the real SagaCard with mock stats + screenshot ----
    // The lobby is torn down before the saga card mounts in real play. In this
    // harness the app is still sitting at the lobby, so clear the test surface
    // before mounting SagaCard or the screenshot/assertions can race the lobby.
    await page.evaluate(() => {
      document.body.querySelectorAll('.ph-lobby,.ph-saga').forEach((n) => n.remove());
    });
    await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: true, winner: null, starved: false,
        feastTier: { tier: 4, label: 'LEGENDARY FEAST' },
        scores: { sapiens: 36, neanderthal: 0 }, survivedS: 720,
        challenge: { target: { date: '2026-06-12', targetMeat: 54, mammoths: 1, hares: 0, bison: 0, reindeer: 0, deaths: 0,
          bestThrowM: 42, iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, migrations: 0,
          wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, style: 'longThrow' },
        finalMeat: 100, delta: 46, state: 'beat' },
        saga: { mammoths: 3, deer: 2, hares: 3, bison: 1, reindeer: 2, wolves: 1, throws: 14, hits: 9,
          deaths: 1, spearsLost: 5, bestThrowM: 47, longestChaseS: 18,
          iceTraps: 1, bolasSnared: 2, kylieArcs: 1, stampedes: 1, migrations: 1, wolfSteals: 1, wolfRouts: 1, tribeDowns: 1, feast: 100 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
    }, URL_ROOT);
    await sleep(1100); // fade-in
    await page.screenshot({ path: `${SHOTS}/saga-legendary.png` });
    const legendaryShown = await page.evaluate(
      () => document.querySelector('.ph-saga-tier')?.textContent ?? '');
    check('saga card renders LEGENDARY FEAST', legendaryShown === 'LEGENDARY FEAST', `"${legendaryShown}"`);
    const challengeBadge = await page.evaluate(
      () => document.querySelector('.ph-saga-challenge')?.textContent ?? '');
    check('saga card renders challenge result badge',
      challengeBadge === 'CHALLENGE BEAT +46 · TARGET 54 MEAT',
      `"${challengeBadge}"`);
    const shareActions = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.ph-saga-btn')]
        .map((b) => b.textContent?.trim() ?? '');
      const href = document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="challenge"]')?.href ?? '';
      const partyHref = document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="party="]')?.href ?? '';
      const party = partyHref ? new URL(partyHref) : null;
      return {
        labels, href, partyHref,
        partyCode: party?.searchParams.get('party') ?? '',
        partyMode: party?.searchParams.get('mode') ?? '',
      };
    });
    check('saga card exposes viral actions',
      shareActions.labels.includes('COPY SAGA')
      && shareActions.labels.includes('CHALLENGE')
      && shareActions.href.includes('/api/share-challenge')
      && shareActions.href.includes('meat=100')
      && shareActions.href.includes('mammoths=3')
      && shareActions.href.includes('deaths=1'),
      `${shareActions.labels.join('|')} href=${shareActions.href}`);
    check('saga card exposes direct party hunt invite',
      shareActions.labels.includes('PARTY HUNT')
      && shareActions.partyHref.startsWith(URL_ROOT)
      && /^[A-Z]{4}$/.test(shareActions.partyCode)
      && shareActions.partyMode === 'hunt'
      && !shareActions.partyHref.includes('/api/share-'),
      `${shareActions.labels.join('|')} party=${shareActions.partyHref}`);
    check('saga challenge URL preserves signature style',
      shareActions.href.includes('style=iceTrap')
      && shareActions.href.includes('hares=3')
      && shareActions.href.includes('bison=1')
      && shareActions.href.includes('reindeer=2')
      && shareActions.href.includes('ice=1')
      && shareActions.href.includes('bolas=2')
      && shareActions.href.includes('kylie=1')
      && shareActions.href.includes('stampedes=1')
      && shareActions.href.includes('migrations=1')
      && shareActions.href.includes('wolves=1')
      && shareActions.href.includes('routs=1')
      && shareActions.href.includes('tribe=1'),
      shareActions.href);

    await page.evaluate(() => document.querySelector('.ph-saga')?.remove());
    const migrationShare = await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: true, winner: null, starved: false,
        feastTier: { tier: 2, label: 'GREAT HUNT' },
        scores: { sapiens: 24, neanderthal: 0 }, survivedS: 720,
        saga: { mammoths: 0, deer: 0, hares: 0, bison: 0, reindeer: 3, wolves: 0, throws: 6, hits: 3,
          deaths: 0, spearsLost: 1, bestThrowM: 22, longestChaseS: 8,
          iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, migrations: 1, wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, feast: 24 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
      await new Promise((r) => requestAnimationFrame(r));
      return {
        href: document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="challenge"]')?.href ?? '',
        line: document.querySelector('.ph-saga-line')?.textContent ?? '',
      };
    }, URL_ROOT);
    check('saga challenge URL preserves migration style',
      migrationShare.href.includes('style=migration') && migrationShare.href.includes('reindeer=3')
      && migrationShare.href.includes('migrations=1') && /reindeer|river|hunt in two/i.test(migrationShare.line),
      `${migrationShare.href} line=${migrationShare.line}`);

    await page.evaluate(() => document.querySelector('.ph-saga')?.remove());
    const kylieShare = await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: true, winner: null, starved: false,
        feastTier: { tier: 1, label: 'GOOD FIRE' },
        scores: { sapiens: 18, neanderthal: 0 }, survivedS: 720,
        saga: { mammoths: 0, deer: 1, hares: 0, wolves: 0, throws: 3, hits: 1,
          deaths: 0, spearsLost: 0, bestThrowM: 19, longestChaseS: 4,
          iceTraps: 0, bolasSnared: 0, kylieArcs: 1, stampedes: 0, wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, feast: 18 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
      await new Promise((r) => requestAnimationFrame(r));
      return document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="challenge"]')?.href ?? '';
    }, URL_ROOT);
    check('saga challenge URL preserves kylie style',
      kylieShare.includes('style=kylieKill') && kylieShare.includes('kylie=1'),
      kylieShare);

    await page.evaluate(() => document.querySelector('.ph-saga')?.remove());
    const bisonShare = await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: true, winner: null, starved: false,
        feastTier: { tier: 2, label: 'GREAT HUNT' },
        scores: { sapiens: 20, neanderthal: 0 }, survivedS: 720,
        saga: { mammoths: 0, deer: 0, hares: 0, bison: 2, wolves: 0, throws: 5, hits: 2,
          deaths: 0, spearsLost: 1, bestThrowM: 21, longestChaseS: 7,
          iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, feast: 20 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
      await new Promise((r) => requestAnimationFrame(r));
      return {
        href: document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="challenge"]')?.href ?? '',
        line: document.querySelector('.ph-saga-line')?.textContent ?? '',
      };
    }, URL_ROOT);
    check('saga challenge URL preserves bison style',
      bisonShare.href.includes('style=bisonDown') && bisonShare.href.includes('bison=2')
      && /bison|thunder/i.test(bisonShare.line),
      `${bisonShare.href} line=${bisonShare.line}`);

    await page.evaluate(() => document.querySelector('.ph-saga')?.remove());
    const hareShare = await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: true, winner: null, starved: false,
        feastTier: { tier: 1, label: 'GOOD FIRE' },
        scores: { sapiens: 10, neanderthal: 0 }, survivedS: 720,
        saga: { mammoths: 0, deer: 0, hares: 4, wolves: 0, throws: 4, hits: 4,
          deaths: 0, spearsLost: 0, bestThrowM: 8, longestChaseS: 5,
          iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, feast: 10 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
      await new Promise((r) => requestAnimationFrame(r));
      return {
        href: document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="challenge"]')?.href ?? '',
        line: document.querySelector('.ph-saga-line')?.textContent ?? '',
      };
    }, URL_ROOT);
    check('saga challenge URL preserves hare style',
      hareShare.href.includes('style=harePoof') && hareShare.href.includes('hares=4')
      && /snow hare|poof/i.test(hareShare.line),
      `${hareShare.href} line=${hareShare.line}`);

    await page.evaluate(() => document.querySelector('.ph-saga')?.remove());
    const wolfRoutShare = await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: true, winner: null, starved: false,
        feastTier: { tier: 1, label: 'GOOD FIRE' },
        scores: { sapiens: 12, neanderthal: 0 }, survivedS: 720,
        saga: { mammoths: 0, deer: 0, hares: 0, wolves: 0, throws: 2, hits: 1,
          deaths: 0, spearsLost: 0, bestThrowM: 11, longestChaseS: 5,
          iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, wolfSteals: 0, wolfRouts: 2, tribeDowns: 0, feast: 12 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
      await new Promise((r) => requestAnimationFrame(r));
      return {
        href: document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="challenge"]')?.href ?? '',
        line: document.querySelector('.ph-saga-line')?.textContent ?? '',
      };
    }, URL_ROOT);
    check('saga challenge URL preserves wolf-rout style',
      wolfRoutShare.href.includes('style=wolfRout') && wolfRoutShare.href.includes('routs=2')
      && /wolf pack|broke|blood/i.test(wolfRoutShare.line),
      `${wolfRoutShare.href} line=${wolfRoutShare.line}`);

    await page.evaluate(() => document.querySelector('.ph-saga')?.remove());
    const tribeDownShare = await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: true, winner: null, starved: false,
        feastTier: { tier: 1, label: 'GOOD FIRE' },
        scores: { sapiens: 12, neanderthal: 0 }, survivedS: 720,
        saga: { mammoths: 0, deer: 0, hares: 0, wolves: 0, throws: 2, hits: 1,
          deaths: 0, spearsLost: 0, bestThrowM: 11, longestChaseS: 5,
          iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, wolfSteals: 0, wolfRouts: 0, tribeDowns: 2, feast: 12 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
      await new Promise((r) => requestAnimationFrame(r));
      return {
        href: document.querySelector<HTMLAnchorElement>('.ph-saga-btn[href*="challenge"]')?.href ?? '',
        line: document.querySelector('.ph-saga-line')?.textContent ?? '',
      };
    }, URL_ROOT);
    check('saga challenge URL preserves tribe-down style',
      tribeDownShare.href.includes('style=tribeDown') && tribeDownShare.href.includes('tribe=2')
      && /tribe-mate|flattened|crawled/i.test(tribeDownShare.line),
      `${tribeDownShare.href} line=${tribeDownShare.line}`);

    const staticShare = await browser!.newPage();
    await staticShare.goto(`${URL_ROOT}share/daily-card.html?meat=12&mammoths=0&hares=0&deaths=0&best=11&style=tribeDown&tribe=2`, { waitUntil: 'domcontentloaded' });
    const staticDaily = await staticShare.evaluate(() => ({
      style: document.querySelector('#style-line')?.textContent ?? '',
      line: document.querySelector('#line')?.textContent ?? '',
      challenge: document.querySelector<HTMLAnchorElement>('#challenge-link')?.href ?? '',
    }));
    check('static daily-card renders tribe-down style',
      /TRIBE-MATE DOWN/.test(staticDaily.style)
      && /2 TRIBE-MATES GOT FLATTENED/.test(staticDaily.line)
      && staticDaily.challenge.includes('style=tribeDown')
      && staticDaily.challenge.includes('tribe=2'),
      `${staticDaily.style} / ${staticDaily.line} / ${staticDaily.challenge}`);
    await staticShare.goto(`${URL_ROOT}share/challenge.html?meat=12&mammoths=0&hares=0&deaths=0&best=11&style=tribeDown&tribe=2`, { waitUntil: 'domcontentloaded' });
    const staticChallenge = await staticShare.evaluate(() => ({
      style: document.querySelector('#style')?.textContent ?? '',
      line: document.querySelector('#line')?.textContent ?? '',
    }));
    check('static challenge renders tribe-down style',
      staticChallenge.style === 'TRIBE' && /2 TRIBE-MATES GOT FLATTENED/.test(staticChallenge.line),
      `${staticChallenge.style} / ${staticChallenge.line}`);
    await staticShare.close();

    // Second screenshot: a lean night (sad path, on-palette)
    await page.evaluate(() => document.querySelector('.ph-saga')?.remove());
    await page.evaluate(async (base) => {
      const { SagaCard } = await import(`${base}src/ui/saga.ts`);
      const result = {
        mode: 'coop', win: false, winner: null, starved: false,
        feastTier: { tier: 0, label: 'LEAN NIGHT' },
        scores: { sapiens: 6, neanderthal: 0 }, survivedS: 720,
        saga: { mammoths: 0, deer: 1, hares: 1, wolves: 0, throws: 8, hits: 1,
          deaths: 2, spearsLost: 4, bestThrowM: 12, longestChaseS: 6,
          iceTraps: 0, bolasSnared: 1, kylieArcs: 1, stampedes: 1, wolfSteals: 1, wolfRouts: 1, tribeDowns: 1, feast: 14 },
      };
      new SagaCard({ result: result as any, onPlayAgain: () => {} });
    }, URL_ROOT);
    await sleep(1100);
    await page.screenshot({ path: `${SHOTS}/saga-lean.png` });

    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
    spawn(['bash', '-c', `lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`]);
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} feast checks passed`);
  console.log(`screenshots → ${SHOTS}/saga-legendary.png, saga-lean.png`);
  return passed === results.length ? 0 : 1;
}

process.exit(await main());
