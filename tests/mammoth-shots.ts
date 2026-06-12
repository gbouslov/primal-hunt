// Mammoth fidelity screenshot harness. Captures the 5 canonical fidelity shots
// + reads window.__perf (fps / draw calls / tris). Usage:
//   bun tests/mammoth-shots.ts <outDir> [waitMs]
// Assumes a vite dev server already running on :5407.
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = 'http://localhost:5407/mammoth.html';
const outDir = process.argv[2] ?? 'verification/mammoth-look/tmp';
const waitMs = Number(process.argv[3] ?? 2500);

const SHOTS: { name: string; q: string }[] = [
  { name: 'a-closeup-side-sun', q: '?pose=graze&cam=side' },
  { name: 'b-backlit-rim', q: '?pose=graze&cam=backlit' },
  { name: 'c-threequarter-25m', q: '?pose=walk&cam=gait&speed=0.4' },
  { name: 'd-distance-170m', q: '?pose=walk&cam=far&speed=0.4' },
  { name: 'e-wounded-patch', q: '?pose=wounded&cam=wound&woundmat=new' },
  { name: 'f-tusk-closeup', q: '?pose=alert&cam=head' },
];

async function main() {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(outDir, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--window-size=1280,800'],
  });
  const results: Record<string, unknown> = {};
  for (const shot of SHOTS) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.goto(BASE + shot.q, { waitUntil: 'load' });
    await new Promise((r) => setTimeout(r, waitMs));
    const perf = await page.evaluate(() => (window as unknown as { __perf?: unknown }).__perf ?? null);
    await page.screenshot({ path: `${outDir}/${shot.name}.png` });
    results[shot.name] = perf;
    console.log(`${shot.name.padEnd(24)} ${JSON.stringify(perf)}`);
    await page.close();
  }
  await browser.close();
  console.log('\nPERF SUMMARY:', JSON.stringify(results, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
