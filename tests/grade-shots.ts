// Lighting/grading verification — boots the real game, hides intro, drives facing,
// screenshots the 4 signature shots, reads fps. `bun tests/grade-shots.ts [tag]`
import { spawn } from 'bun';
import puppeteer from 'puppeteer-core';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 5385;
const ROOT = new URL('..', import.meta.url).pathname;
const ADDR = `http://127.0.0.1:${PORT}/`;
const TAG = process.argv[2] ?? 'iter';
const OUT = `${ROOT}verification/art-grading`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  spawn(['sh', '-c', `lsof -ti :${PORT} | xargs kill 2>/dev/null; true`]);
  await sleep(500);
  const VITE = `${ROOT}node_modules/.bin/vite`;
  const build = spawn([VITE, 'build', '--outDir', 'dist-grade'], { cwd: ROOT, stdout: 'ignore', stderr: 'pipe' });
  if ((await build.exited) !== 0) throw new Error(`build failed: ${await new Response(build.stderr).text()}`);
  const srv = spawn([VITE, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', 'dist-grade'],
    { cwd: ROOT, stdout: 'ignore', stderr: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(ADDR)).ok) break; } catch {} await sleep(250); }

  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 800 },
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
      '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800'],
  });
  try {
    const page = await browser.newPage();
    await page.goto(ADDR, { waitUntil: 'networkidle2', timeout: 30_000 });
    await page.waitForSelector('.ph-lobby', { timeout: 10_000 }).catch(() => {});
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'HUNT ALONE');
      (b as HTMLButtonElement)?.click();
    });
    await page.waitForFunction(() => '__ph' in window, { timeout: 15_000 });
    await sleep(6_000); // settle: trees pop in, herd spreads, fog warms up
    await page.evaluate(() => document.getElementById('intro')?.classList.add('hidden'));

    const face = async (yaw: number, pitch = 0) => {
      await page.evaluate((y, p) => (window as any).__ph.player.setFacing(y, p), yaw, pitch);
      await sleep(900);
    };
    const shot = async (name: string) => {
      await page.screenshot({ path: `${OUT}/${TAG}-${name}.png` });
    };
    const fpsRead = async () => {
      let f = 0;
      for (let i = 0; i < 5; i++) { f = Math.max(f, await page.evaluate(() => (window as any).__ph.engine.fps)); await sleep(550); }
      return f;
    };

    await face(-0.88, -0.02); await shot('a-herd-vista');     // toward the herd
    await face(2.4, 0.05);    await shot('b-camp-fire');      // toward camp/fire
    await face(1.2, 0.04);    await shot('c-mountain-vista'); // long mountain band (sun off-frame)
    await face(0.55, 0.12);   await shot('d-into-sun');       // god rays + lit snow (sun in frame)
    const fps = await fpsRead();
    console.log(`FPS=${fps} TAG=${TAG} shots → ${OUT}`);
    await page.close();
  } finally {
    await browser.close().catch(() => {});
    srv.kill();
  }
}
await main();
