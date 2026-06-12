// Headless render + screenshot of base-mesh candidates. Serves repo root statically
// (so /node_modules /public /tests resolve), loads tests/candidate-render.html per
// candidate, confirms it loads + is rigged, screenshots to verification/realism/wave1-sourcing/.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const ROOT = new URL('..', import.meta.url).pathname;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5407;
const OUT = `${ROOT}verification/realism/wave1-sourcing`;
mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json', '.wasm': 'application/wasm' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/tests/candidate-render.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    res.writeHead(404); res.end('nf'); return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const CANDIDATES = [
  { file: 'candidates/Michelle.glb', tex: 1 },
  { file: 'candidates/Soldier.glb', tex: 1 },
  { file: 'candidates/Xbot.glb', tex: 0 },
  { file: 'candidates/CesiumMan.glb', tex: 1 },
  // reference: the current shipped RPM body, neutral clay, same framing
  { file: 'bodies/sapiens_m_a.glb', tex: 1, label: 'CURRENT_sapiens_m_a' },
  { file: 'bodies/sapiens_m_a.glb', tex: 0, label: 'CURRENT_sapiens_m_a_clay' },
];

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
});

const results = [];
for (const c of CANDIDATES) {
  const page = await browser.newPage();
  const url = `http://127.0.0.1:${PORT}/tests/candidate-render.html?file=${c.file}&tex=${c.tex}`;
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction('window.__ready === true', { timeout: 30000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1500)); // let anim + frame settle
  const rig = await page.evaluate(() => window.__rig || { err: window.__err || 'no-ready' });
  const name = (c.label || c.file.split('/').pop().replace('.glb', '')) + (c.tex ? '' : '_clay');
  await page.screenshot({ path: `${OUT}/${name}.png` });
  results.push({ name, ...rig });
  console.log(JSON.stringify({ name, ...rig }));
  await page.close();
}

await browser.close();
server.close();
console.log('\nDONE — screenshots in', OUT);
