// Evolution share harness — `bun tests/evo-share.ts`.
// Mounts the real EvoHUD win overlay and checks the static share card.

import { spawn, type Subprocess } from 'bun';
import puppeteer, { type Browser } from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5417;
const ROOT = new URL('..', import.meta.url).pathname;
const argRoot = process.argv.find((a) => /^https?:\/\//.test(a));
const URL_ROOT = argRoot ? new URL(argRoot.endsWith('/') ? argRoot : `${argRoot}/`).href : `http://127.0.0.1:${PORT}/`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const challengeParams = new URLSearchParams({
  winner: 'Gabe',
  kills: '9',
  rung: '5',
  rival: 'Zed',
  rivalRung: '4',
  rivalKills: '7',
  beat: '1',
});
const challengePath = `share/evolution.html?${challengeParams}`;

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = ''): void => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`);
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
  const server = argRoot ? null : await startDevServer();
  console.log(`${argRoot ? 'checking' : 'vite up on'} ${URL_ROOT}`);
  let browser: Browser | null = null;
  try {
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      defaultViewport: { width: 390, height: 760 },
      args: ['--autoplay-policy=no-user-gesture-required', '--window-size=390,760'],
    });
    const page = await browser.newPage();
    if (!argRoot) {
      await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded' });

      const overlay = await page.evaluate(async (base) => {
        const { EvoHUD } = await import(`${base}src/ui/evo-hud.ts`);
        const hud = new EvoHUD();
        hud.setLocalId('me');
        const standings = [
          { id: 'me', name: 'Gabe', isBot: false, rung: 5, kills: 9, deaths: 2, alive: true, rungKills: 2 },
          { id: 'bot-0', name: 'Og', isBot: true, rung: 4, kills: 5, deaths: 4, alive: true, rungKills: 1 },
          { id: 'bot-1', name: 'Asha', isBot: true, rung: 2, kills: 3, deaths: 5, alive: false, rungKills: 0 },
        ];
        hud.showWin('me', standings as any, () => {});
        await new Promise((r) => requestAnimationFrame(r));
        return {
          title: document.querySelector('.ph-evo-end .ph-evo-title')?.textContent ?? '',
          buttons: [...document.querySelectorAll('.ph-evo-end .ph-evo-btn')]
            .map((b) => b.textContent?.trim() ?? ''),
          href: document.querySelector<HTMLAnchorElement>('.ph-evo-end a[href*="/api/share-evolution"]')?.href ?? '',
          partyHref: document.querySelector<HTMLAnchorElement>('.ph-evo-end a[href*="party="]')?.href ?? '',
          awards: [...document.querySelectorAll('.ph-evo-award')]
            .map((n) => n.textContent?.trim() ?? ''),
          overflow: [...document.querySelectorAll('.ph-evo-end *')]
            .filter((el) => el.scrollWidth > el.clientWidth + 1).length,
        };
      }, URL_ROOT);
      check('evo win overlay exposes viral actions',
        /GABE STANDS ALONE/.test(overlay.title)
        && overlay.buttons.includes('COPY EVOLUTION')
        && overlay.buttons.includes('CHALLENGE')
        && overlay.buttons.includes('PARTY DUEL')
        && overlay.buttons.includes('EVOLVE AGAIN')
        && overlay.href.includes('/api/share-evolution')
        && overlay.href.includes('winner=Gabe')
        && overlay.href.includes('kills=9')
        && overlay.href.includes('top=Gabe')
        && overlay.href.includes('topKills=9')
        && overlay.href.includes('rival=Og')
        && overlay.href.includes('rivalRung=4')
        && overlay.href.includes('rivalKills=5')
        && overlay.href.includes('beat=duel')
        && overlay.partyHref.startsWith(URL_ROOT)
        && overlay.partyHref.includes('mode=evolution')
        && /[?&]party=[A-Z]{4}\b/.test(overlay.partyHref)
        && overlay.partyHref.includes('challenge=')
        && decodeURIComponent(new URL(overlay.partyHref).searchParams.get('challenge') ?? '').includes('winner=Gabe')
        && decodeURIComponent(new URL(overlay.partyHref).searchParams.get('challenge') ?? '').includes('rival=Og')
        && overlay.awards.some((a) => /APEX PREDATORGABE · 9 KILLS/.test(a))
        && overlay.awards.some((a) => /CLOSEST RIVALOG · RUNG 4 · 5 KILLS/.test(a))
        && overlay.awards.some((a) => /MATCH BEATFINAL-FORM DUEL/.test(a))
        && overlay.overflow === 0,
        `${overlay.title} buttons=${overlay.buttons.join('|')} awards=${overlay.awards.join('|')} href=${overlay.href} party=${overlay.partyHref} overflow=${overlay.overflow}`);
    }

    const duelPath = 'share/evolution-duel.html?winner=Gabe&kills=9&deaths=2&rung=5&me=Og&myKills=5&myRung=4&players=12&top=Gabe&topKills=9&rival=Og&rivalRung=4&rivalKills=5&beat=duel&date=2026-06-12';
    const rawDuel = await fetch(`${URL_ROOT}${duelPath}`).then((r) => r.text());
    check('raw evolution beat share page has crawler-visible meta',
      /<meta property="og:title" content="Final-Form Duel in Primal Hunt Evolution"/.test(rawDuel)
      && /<meta property="og:description" content="The last rung had witnesses\. Can you stand alone\?"/.test(rawDuel)
      && /<meta name="twitter:title" content="Final-Form Duel in Primal Hunt Evolution"/.test(rawDuel),
      rawDuel.match(/<title>[^<]+<\/title>/)?.[0] ?? 'no title');

    if (argRoot) {
      const rawApi = await fetch(`${URL_ROOT}api/share-evolution?winner=Gabe&kills=9&deaths=2&rung=5&me=Og&myKills=5&myRung=4&players=12&top=Gabe&topKills=9&rival=Og&rivalRung=4&rivalKills=5&beat=duel&date=2026-06-12`)
        .then((r) => r.text());
      check('live evolution api share page has personalized meta',
        /<title>Gabe Stands Alone - Final-Form Duel<\/title>/.test(rawApi)
        && /<meta property="og:description" content="9 kills, rung 5\. The last rung had witnesses\. Closest rival: Og at rung 4\."/.test(rawApi)
        && /location\.replace\("\/share\/evolution\.html\?winner=Gabe/.test(rawApi),
        rawApi.match(/<title>[^<]+<\/title>/)?.[0] ?? 'no title');
    }

    await page.goto(`${URL_ROOT}${duelPath}`, {
      waitUntil: 'networkidle0',
    });
    const card = await page.evaluate(() => ({
      title: document.querySelector('#winner')?.textContent ?? '',
      kills: document.querySelector('#kills')?.textContent ?? '',
      rung: document.querySelector('#rung')?.textContent ?? '',
      mine: document.querySelector('#mine')?.textContent ?? '',
      topAward: document.querySelector('#top-award')?.textContent ?? '',
      rivalAward: document.querySelector('#rival-award')?.textContent ?? '',
      beatAward: document.querySelector('#beat-award')?.textContent ?? '',
      line: document.querySelector('#beat-line')?.textContent ?? '',
      play: {
        text: document.querySelector<HTMLAnchorElement>('#play-link')?.textContent ?? '',
        href: document.querySelector<HTMLAnchorElement>('#play-link')?.href ?? '',
      },
      party: {
        text: document.querySelector<HTMLAnchorElement>('#party-link')?.textContent ?? '',
        href: document.querySelector<HTMLAnchorElement>('#party-link')?.href ?? '',
        code: new URL(document.querySelector<HTMLAnchorElement>('#party-link')?.href ?? location.href)
          .searchParams.get('party') ?? '',
        challenge: new URL(document.querySelector<HTMLAnchorElement>('#party-link')?.href ?? location.href)
          .searchParams.get('challenge') ?? '',
      },
      overflow: [...document.querySelectorAll('*')].filter((el) => el.scrollWidth > el.clientWidth + 1).length,
    }));
    check('static evolution share card renders mobile-safe',
      card.title === 'GABE STANDS ALONE'
      && card.kills === '9'
      && card.rung === '5'
      && /OG: 5 KILLS \/ RUNG 4/.test(card.mine)
      && card.topAward === 'GABE · 9 KILLS'
      && card.rivalAward === 'OG · RUNG 4 · 5 KILLS'
      && card.beatAward === 'FINAL-FORM DUEL'
      && /last rung had witnesses/i.test(card.line)
      && /^(PLAY EVOLUTION|ACCEPT DUEL)$/.test(card.play.text)
      && card.play.href.includes('/?mode=evolution')
      && card.play.href.includes('challenge=')
      && card.party.text === 'PARTY DUEL'
      && card.party.href.includes('/?mode=evolution')
      && /^[A-Z]{4}$/.test(card.party.code)
      && decodeURIComponent(card.party.challenge).includes('winner=Gabe')
      && decodeURIComponent(card.party.challenge).includes('rival=Og')
      && !card.play.href.includes('/daily/')
      && card.overflow === 0,
      `${JSON.stringify(card)}`);

    await page.goto(`${URL_ROOT}${challengePath}`, {
      waitUntil: 'networkidle0',
    });
    const challengeLink = await page.evaluate(() => {
      const href = document.querySelector<HTMLAnchorElement>('#play-link')?.href ?? '';
      const url = href ? new URL(href) : null;
      const encoded = url?.searchParams.get('challenge') ?? '';
      const decoded = new URLSearchParams(encoded);
      return {
        text: document.querySelector<HTMLAnchorElement>('#play-link')?.textContent ?? '',
        href,
        mode: url?.searchParams.get('mode') ?? '',
        encoded,
        winner: decoded.get('winner') ?? '',
        kills: decoded.get('kills') ?? '',
        rung: decoded.get('rung') ?? '',
        rival: decoded.get('rival') ?? '',
        rivalRung: decoded.get('rivalRung') ?? '',
        rivalKills: decoded.get('rivalKills') ?? '',
        beat: decoded.get('beat') ?? '',
      };
    });
    check('share evolution page links to encoded evolution challenge',
      /^(PLAY EVOLUTION|ACCEPT DUEL)$/.test(challengeLink.text)
      && challengeLink.href.startsWith(URL_ROOT)
      && challengeLink.mode === 'evolution'
      && challengeLink.encoded.length > 0
      && challengeLink.winner === 'Gabe'
      && challengeLink.kills === '9'
      && challengeLink.rung === '5'
      && challengeLink.rival === 'Zed'
      && challengeLink.rivalRung === '4'
      && challengeLink.rivalKills === '7'
      && challengeLink.beat === '1',
      JSON.stringify(challengeLink));

    await page.goto(challengeLink.href || `${URL_ROOT}?mode=evolution&challenge=${encodeURIComponent(challengeParams.toString())}`, {
      waitUntil: 'networkidle2',
      timeout: 30_000,
    });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
    const challengeLobby = await page.evaluate(() => {
      const pickedTitle = document
        .querySelector('.ph-card.is-picked .ph-card-title')
        ?.textContent?.trim() ?? '';
      const primary = document.querySelector('.ph-btn-primary')?.textContent?.trim() ?? '';
      const lines = document.body.innerText.split('\n').map((line) => line.trim()).filter(Boolean);
      const cue = lines.find((line) =>
        /\b(challenge|rival|gabe|zed|kills?|rung)\b/i.test(line)
        && (/\bGabe\b/i.test(line) || /\bZed\b/i.test(line))
        && (/\b9\b/.test(line) || /\b5\b/.test(line) || /\b7\b/.test(line) || /\b4\b/.test(line))) ?? '';
      return { pickedTitle, primary, cue, text: lines.join(' ').slice(0, 320) };
    });
    check('evolution challenge link lands on lobby with accepted rival cue',
      challengeLobby.pickedTitle === 'EVOLUTION'
      && /EVOLUTION/i.test(challengeLobby.primary)
      && /Gabe|Zed/i.test(challengeLobby.cue)
      && (/9|5/.test(challengeLobby.cue) || /7|4/.test(challengeLobby.cue)),
      challengeLobby.cue || `missing accepted challenge cue in lobby text: ${challengeLobby.text}`);

    const challengeStarted = await page.evaluate(() => {
      const button = document.querySelector<HTMLButtonElement>('.ph-btn-primary');
      button?.click();
      return !!button;
    });
    await page.waitForFunction(() => '__ph' in window, { timeout: 12_000 }).catch(() => {});
    const debugChallenge = await page.evaluate(() => {
      const ph = (window as any).__ph;
      const profiles = ph?.bots?.profiles?.() ?? [];
      return {
        started: !!ph,
        mode: ph?.mode ?? ph?.session?.snapshot?.()?.mode ?? '',
        challenge: ph?.evoChallenge ?? null,
        ghost: profiles.find((p: any) => /GABE'S GHOST/i.test(p.name)) ?? null,
      };
    });
    check('evolution challenge start exposes accepted ghost rival',
      challengeStarted
      && debugChallenge.mode === 'evolution'
      && debugChallenge.challenge?.winner === 'Gabe'
      && debugChallenge.challenge?.ghostName === "GABE'S GHOST"
      && debugChallenge.challenge?.kills === 9
      && debugChallenge.challenge?.rung === 5
      && debugChallenge.ghost?.name === "GABE'S GHOST",
      `started=${challengeStarted} mode=${debugChallenge.mode} challenge=${JSON.stringify(debugChallenge.challenge)} ghost=${JSON.stringify(debugChallenge.ghost)}`);

    await page.goto(`${URL_ROOT}?mode=evolution`, { waitUntil: 'domcontentloaded' });
    const deepLink = await page.evaluate(() => ({
      primary: document.querySelector('.ph-btn-primary')?.textContent ?? '',
      picked: [...document.querySelectorAll('.ph-card.is-picked')].map((n) => n.textContent ?? '').join(' '),
    }));
    check('mode=evolution deep link lands on evolution lobby',
      /BEGIN EVOLUTION/.test(deepLink.primary) && /EVOLUTION/.test(deepLink.picked),
      JSON.stringify(deepLink));

    await page.close();
  } finally {
    await browser?.close().catch(() => {});
    server?.kill();
    if (!argRoot) spawn(['bash', '-c', `lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`], { cwd: ROOT });
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} evolution share checks passed`);
  return failed.length ? 1 : 0;
}

process.exit(await main());
