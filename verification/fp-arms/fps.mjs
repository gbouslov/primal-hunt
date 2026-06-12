// Measures sustained rAF fps of the FP-arm demo (real FPRig). vite up on :5381.
import puppeteer from 'puppeteer-core';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  defaultViewport: { width: 1280, height: 800 },
  args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--window-size=1280,800'],
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5381/fparms.html', { waitUntil: 'networkidle2', timeout: 30000 });
await page.waitForFunction(() => '__fparms' in window, { timeout: 10000 });
const fps = await page.evaluate(() => new Promise((resolve) => {
  let frames = 0; const t0 = performance.now();
  function tick() { frames++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick);
    else resolve(Math.round((frames * 1000) / (performance.now() - t0))); }
  requestAnimationFrame(tick);
}));
console.log(`fps: ${fps}`);
await browser.close();
