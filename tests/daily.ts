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
      document.querySelector<HTMLAnchorElement>('.ph-daily-link[href*="/share/challenge.html"]')?.href ?? '');
    record('daily saved result exposes challenge link',
      challengeHref.includes('/share/challenge.html')
      && challengeHref.includes(`date=${date}`)
      && challengeHref.includes('meat=0')
      && challengeHref.includes('hares=0')
      && challengeHref.includes('routs=0')
      && challengeHref.includes('tribe=0')
        ? 'PASS' : 'FAIL',
      challengeHref || 'missing challenge link');

    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server.kill();
  }
  return summarize().exitCode;
}

process.exit(await main());
