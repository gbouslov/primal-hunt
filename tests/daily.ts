import type { Browser } from 'puppeteer-core';
import {
  URL_ROOT, clickButton, collectErrors, launchBrowser, record, sleep, startDevServer,
  summarize, waitForWorld,
} from './helpers';
import { dailySeed } from '../src/core/rng';
import { todayUTC } from '../src/game/daily-state';

async function pickDaily(page: Awaited<ReturnType<Browser['newPage']>>): Promise<boolean> {
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLButtonElement>('.ph-card')];
    const daily = cards.find((b) => b.querySelector('.ph-card-title')?.textContent?.trim() === 'DAILY HUNT');
    daily?.click();
    return !!daily;
  });
}

const challengeUrl = (date: string): string =>
  `${URL_ROOT}?mode=daily&challenge=1&target=54&date=${date}&meat=54`;

async function main(): Promise<number> {
  const server = await startDevServer();
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage();
    const errors = collectErrors(page);
    await page.goto(URL_ROOT, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.evaluate(() => localStorage.removeItem('ph-daily-v1'));
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 });

    const picked = await pickDaily(page);
    const started = await clickButton(page, "HUNT TODAY'S STEPPE");
    await waitForWorld(page, 10_000);
    await sleep(1200);

    const date = todayUTC();
    const expectedSeed = dailySeed(date);
    const state = await page.evaluate(() => {
      const ph = (window as any).__ph;
      const snap = ph.session.snapshot();
      return {
        daily: ph.daily,
        mode: snap.mode,
        timeLeft: snap.timeLeft,
        netIsNull: ph.net === null,
      };
    });
    record('daily boots solo seeded run',
      picked && started
      && state.netIsNull
      && state.mode === 'daily'
      && state.daily?.date === date
      && state.daily?.seed === expectedSeed
      && state.daily?.practice === false
      && state.timeLeft <= 600
      && state.timeLeft > 590
      && errors.length === 0
        ? 'PASS' : 'FAIL',
      `picked=${picked} started=${started} mode=${state.mode} date=${state.daily?.date} seed=${state.daily?.seed} netNull=${state.netIsNull} t=${state.timeLeft.toFixed?.(1) ?? state.timeLeft} errors=${errors.slice(0, 2).join(' | ')}`);

    const saved = await page.evaluate(() => {
      (window as any).__ph.session.update(999);
      const raw = localStorage.getItem('ph-daily-v1');
      return raw ? JSON.parse(raw) : null;
    });
    record('daily first result saves locally',
      saved?.date === date && typeof saved.score === 'number' && saved.saga?.feast !== undefined
        ? 'PASS' : 'FAIL',
      saved ? `date=${saved.date} score=${saved.score} feast=${saved.saga?.feast}` : 'no record');

    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 });
    await pickDaily(page);
    const replayLabel = await page.evaluate(() =>
      [...document.querySelectorAll('.ph-card-perk')].map((n) => n.textContent ?? '').find((t) => t.includes('PRACTICE')) ?? '');
    record('daily replay is marked practice in lobby',
      replayLabel.includes('PRACTICE OPEN') ? 'PASS' : 'FAIL',
      replayLabel || 'missing practice label');

    const challengeHref = await page.evaluate(() =>
      document.querySelector<HTMLAnchorElement>('.ph-daily-link[href*="/api/share-challenge"]')?.href ?? '');
    record('daily saved result exposes challenge link',
      challengeHref.includes('/api/share-challenge')
      && challengeHref.includes(`date=${date}`)
      && challengeHref.includes('meat=0')
      && challengeHref.includes('hares=0')
      && challengeHref.includes('bison=0')
      && challengeHref.includes('routs=0')
      && challengeHref.includes('tribe=0')
        ? 'PASS' : 'FAIL',
      challengeHref || 'missing challenge link');

    await page.evaluate(() => localStorage.removeItem('ph-daily-v1'));
    await page.goto(challengeUrl(date), { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 });
    const challengeLobby = await page.evaluate(() => {
      const pickedTitle = document
        .querySelector('.ph-card.is-picked .ph-card-title')
        ?.textContent?.trim() ?? '';
      const startText = [...document.querySelectorAll('button')]
        .map((b) => b.textContent?.trim() ?? '')
        .find((t) => t === "HUNT TODAY'S STEPPE" || /^BEAT 54 MEAT$/.test(t)) ?? '';
      const text = document.body.innerText;
      const challengeCue = text.split('\n').find((line) =>
        /\b(beat|target|challenge)\b/i.test(line) && /\b54\b/.test(line)) ?? '';
      return { pickedTitle, startText, challengeCue, text: text.replace(/\s+/g, ' ').slice(0, 220) };
    });
    record('daily challenge URL auto-selects Daily in lobby',
      challengeLobby.pickedTitle === 'DAILY HUNT' && /^BEAT 54 MEAT$/.test(challengeLobby.startText)
        ? 'PASS' : 'FAIL',
      `picked=${challengeLobby.pickedTitle || 'none'} start=${challengeLobby.startText || 'none'}`);
    record('daily challenge URL shows beat target cue',
      challengeLobby.challengeCue.includes('54') ? 'PASS' : 'FAIL',
      challengeLobby.challengeCue || `missing cue in lobby text: ${challengeLobby.text}`);

    const challengeStarted = await clickButton(page, 'BEAT 54 MEAT');
    await waitForWorld(page, 10_000);
    await sleep(500);
    const accepted = await page.evaluate(() => {
      const ph = (window as any).__ph;
      return {
        daily: ph.daily,
        mode: ph.session.snapshot().mode,
        netIsNull: ph.net === null,
      };
    });
    record('daily challenge start exposes accepted target',
      challengeStarted
      && accepted.mode === 'daily'
      && accepted.netIsNull
      && accepted.daily?.challenge?.targetMeat === 54
        ? 'PASS' : 'FAIL',
      `started=${challengeStarted} mode=${accepted.mode} netNull=${accepted.netIsNull} daily=${JSON.stringify(accepted.daily)}`);

    await page.goto(`${URL_ROOT}share/challenge.html?meat=54&mammoths=1&best=42&style=iceTrap&date=${date}`,
      { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const playHref = await page.evaluate(() =>
      document.querySelector<HTMLAnchorElement>('#play-link')?.href ?? '');
    record('share challenge static card links to daily challenge',
      playHref.startsWith(URL_ROOT)
      && playHref.includes('mode=daily')
      && playHref.includes('challenge=1')
      && playHref.includes('target=54')
      && playHref.includes(`date=${date}`)
      && playHref.includes('meat=54')
        ? 'PASS' : 'FAIL',
      playHref || 'missing play link');

    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
  return summarize().exitCode;
}

process.exit(await main());
