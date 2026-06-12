// Social preview metadata harness — `bun tests/social-preview.ts`.
// Checks crawler-visible static heads plus dynamic Vercel share wrappers.

import { readFileSync } from 'node:fs';
import shareDaily from '../api/share-daily.js';
import shareChallenge from '../api/share-challenge.js';
import shareEvolution from '../api/share-evolution.js';

const ROOT = new URL('..', import.meta.url).pathname;
const IMG = 'https://primal-hunt-bslv.vercel.app/share/daily-hunt-og.png';

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = ''): void => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`);
};

const html = (path: string): string => readFileSync(`${ROOT}/${path}`, 'utf8');

const attr = (s: string, tag: string, attrName: string): string => {
  const m = s.match(new RegExp(`<meta\\s+${tag}="${attrName}"\\s+content="([^"]+)"`));
  return m?.[1] ?? '';
};
const named = (s: string, name: string): string => attr(s, 'name', name);
const prop = (s: string, name: string): string => attr(s, 'property', name);

const assertStaticHead = (
  file: string, title: string, description: string, alt: string,
): void => {
  const s = html(file);
  const titleText = s.match(/<title>([^<]+)<\/title>/)?.[1] ?? '';
  const images = [prop(s, 'og:image'), named(s, 'twitter:image')];
  check(`static social head ${file}`,
    titleText.length > 0
    && named(s, 'description').length > 0
    && prop(s, 'og:site_name') === 'Primal Hunt'
    && prop(s, 'og:title') === title
    && prop(s, 'og:description') === description
    && prop(s, 'og:type') === 'website'
    && prop(s, 'og:image') === IMG
    && prop(s, 'og:image:secure_url') === IMG
    && prop(s, 'og:image:type') === 'image/png'
    && prop(s, 'og:image:width') === '1200'
    && prop(s, 'og:image:height') === '630'
    && prop(s, 'og:image:alt') === alt
    && named(s, 'twitter:card') === 'summary_large_image'
    && named(s, 'twitter:title') === title
    && named(s, 'twitter:description') === description
    && named(s, 'twitter:image') === IMG
    && named(s, 'twitter:image:alt') === alt
    && images.every((x) => /^https:\/\//.test(x)),
    `title=${titleText} og=${prop(s, 'og:title')} img=${prop(s, 'og:image')}`);
};

const invoke = async (
  handler: (req: any, res: any) => void | Promise<void>,
  url: string,
): Promise<{ status: number; body: string; headers: Record<string, string> }> => {
  const headers: Record<string, string> = {};
  let body = '';
  const res = {
    statusCode: 0,
    setHeader: (k: string, v: string) => { headers[k.toLowerCase()] = v; },
    end: (v: string) => { body = v; },
  };
  await handler({ url, headers: { host: 'primal-hunt-bslv.vercel.app', 'x-forwarded-proto': 'https' } }, res);
  return { status: res.statusCode, body, headers };
};

const png = readFileSync(`${ROOT}/public/share/daily-hunt-og.png`);
const width = png.readUInt32BE(16);
const height = png.readUInt32BE(20);
check('share og png is 1200x630', width === 1200 && height === 630, `${width}x${height}`);

assertStaticHead(
  'public/share/daily-card.html',
  'Primal Hunt Daily Saga',
  'Meat, mammoths, deaths, and best throw from a Daily Hunt run.',
  'Primal Hunt cave-painting mammoth hunt social preview',
);
assertStaticHead(
  'public/share/challenge.html',
  'Primal Hunt Daily Challenge',
  "Beat the target meat score on today's seeded steppe.",
  'Primal Hunt cave-painting mammoth hunt social preview',
);
assertStaticHead(
  'public/share/evolution.html',
  'Primal Hunt Evolution Challenge',
  'Kills, rung, closest rival, and match beat from an Evolution run.',
  'Primal Hunt Evolution cave-painting social preview',
);

const evo = await invoke(shareEvolution,
  '/api/share-evolution?winner=Gabe&kills=9&deaths=2&rung=5&rival=Og&rivalRung=4&beat=duel');
check('dynamic evolution share meta is personalized',
  evo.status === 200
  && /<title>Gabe Stands Alone - Final-Form Duel<\/title>/.test(evo.body)
  && /9 kills, rung 5\. The last rung had witnesses\. Closest rival: Og at rung 4\./.test(evo.body)
  && /property="og:url" content="https:\/\/primal-hunt-bslv\.vercel\.app\/api\/share-evolution/.test(evo.body)
  && /location\.replace\("\/share\/evolution\.html\?winner=Gabe/.test(evo.body),
  evo.body.match(/<title>[^<]+<\/title>/)?.[0] ?? 'no title');

const daily = await invoke(shareDaily,
  '/api/share-daily?meat=54&mammoths=1&bison=2&deaths=0&best=42&style=iceTrap');
check('dynamic daily share meta is personalized',
  daily.status === 200
  && /<title>54 Meat - Primal Hunt Daily Saga<\/title>/.test(daily.body)
  && /1 mammoths, 2 bison, 0 deaths, 42m best throw\. ice trap legend\./.test(daily.body)
  && /location\.replace\("\/share\/daily-card\.html\?meat=54/.test(daily.body),
  daily.body.match(/<title>[^<]+<\/title>/)?.[0] ?? 'no title');

const challenge = await invoke(shareChallenge,
  '/api/share-challenge?meat=54&mammoths=1&bison=2&best=42&style=iceTrap');
check('dynamic challenge share meta is personalized',
  challenge.status === 200
  && /<title>Beat 54 Meat - Primal Hunt Daily<\/title>/.test(challenge.body)
  && /Target 54 meat, 1 mammoths, 2 bison, 42m best throw, ice trap legend\./.test(challenge.body)
  && /location\.replace\("\/share\/challenge\.html\?meat=54/.test(challenge.body),
  challenge.body.match(/<title>[^<]+<\/title>/)?.[0] ?? 'no title');

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} social preview checks passed`);
process.exit(failed.length ? 1 : 0);
