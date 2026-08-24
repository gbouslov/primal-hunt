const IMAGE_PATH = '/share/daily-hunt-og.png';

export const worldLabel = (world) => ({
  'ice-valley-v001': 'Ice Valley',
  'pine-basin-v001': 'Pine Basin',
  'wind-steppe-v001': 'Wind Steppe',
  'bonefield-v001': 'Bonefield',
})[world] || 'Ice Valley';

export const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

export const intParam = (params, name, fallback = 0) => {
  const v = Number.parseInt(params.get(name) || '', 10);
  return Number.isFinite(v) ? Math.max(0, v) : fallback;
};

export const originFor = (req) => {
  const host = req.headers?.host || 'primal-hunt.vercel.app';
  const proto = req.headers?.['x-forwarded-proto'] || 'https';
  return `${proto}://${host}`;
};

export const styleLabel = (style) => ({
  tribeDown: 'tribe-mate down',
  iceTrap: 'ice trap legend',
  wolfRout: 'wolf-pack break',
  wolfSteal: 'wolf theft',
  migration: 'migration river',
  stampede: 'stampede run',
  bolas: 'bolas snare',
  longThrow: 'long throw',
  kylieKill: 'curved kill',
  multiKill: 'double feast',
  harePoof: 'hare poof',
  bisonDown: 'bison thunder',
})[style] || 'daily saga';

export const beatFor = (params) => {
  const beat = params.get('beat') || '';
  const kills = intParam(params, 'kills', 0);
  const deaths = intParam(params, 'deaths', 0);
  const rivalRung = intParam(params, 'rivalRung', 0);
  if (beat === 'clean' || (!beat && deaths === 0)) {
    return { key: 'clean', label: 'No-Death Ascent', line: 'Clip moment: no clubs, no respawn, just the climb.' };
  }
  if (beat === 'blood' || (!beat && kills >= 10)) {
    return { key: 'blood', label: 'Blood King', line: 'Clip moment: ten bodies fed the ladder.' };
  }
  if (beat === 'duel' || (!beat && rivalRung >= 4)) {
    return { key: 'duel', label: 'Final-Form Duel', line: 'Clip moment: the last rung had witnesses.' };
  }
  if (beat === 'comeback' || (!beat && deaths >= 3)) {
    return { key: 'comeback', label: 'Comeback Climb', line: 'Clip moment: clubbed back, climbed anyway.' };
  }
  return { key: 'survivor', label: 'Last One Standing', line: 'Clip moment: the ladder chose a survivor.' };
};

export const sendShareHtml = (req, res, {
  title,
  description,
  imageAlt,
  redirectPath,
}) => {
  const origin = originFor(req);
  const image = `${origin}${IMAGE_PATH}`;
  const url = `${origin}${req.url || redirectPath}`;
  const redirect = `${redirectPath}${(req.url || '').includes('?') ? `?${(req.url || '').split('?')[1]}` : ''}`;
  const safeTitle = escapeHtml(title);
  const safeDescription = escapeHtml(description);
  const safeAlt = escapeHtml(imageAlt);
  const safeRedirect = escapeHtml(redirect);
  const body = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <meta name="description" content="${safeDescription}" />
  <meta name="theme-color" content="#07090d" />
  <meta property="og:site_name" content="Primal Hunt" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeDescription}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(url)}" />
  <meta property="og:image" content="${escapeHtml(image)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(image)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="${safeAlt}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="${safeDescription}" />
  <meta name="twitter:image" content="${escapeHtml(image)}" />
  <meta name="twitter:image:alt" content="${safeAlt}" />
  <script>location.replace(${JSON.stringify(redirect)});</script>
</head>
<body><a href="${safeRedirect}">Open Primal Hunt share card</a></body>
</html>`;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400');
  res.end(body);
};
