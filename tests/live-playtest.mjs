import puppeteer from 'puppeteer-core';
const URL = 'https://primal-hunt-bslv.vercel.app';
const OUT = 'verification/loop/';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await puppeteer.launch({ headless: true, executablePath: CHROME, args: ['--window-size=1296,860'] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 800 });
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise(r => setTimeout(r, 2500));
await p.screenshot({ path: OUT + 'live3-lobby.png' });
// boot hunt
await p.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent.includes('HUNT ALONE'))?.click());
await p.waitForFunction(() => window.__ph, { timeout: 30000 });
await new Promise(r => setTimeout(r, 4000));
await p.evaluate(() => { document.getElementById('intro')?.classList.add('hidden'); });
await new Promise(r => setTimeout(r, 800));
await p.screenshot({ path: OUT + 'live3-spawn.png' });
// weapon switch sweep: keys 4 (club?) and 6 — capture two
await p.keyboard.press('Digit5'); await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: OUT + 'live3-weapon5.png' });
await p.keyboard.press('Digit8'); await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: OUT + 'live3-weapon8.png' });
const state = await p.evaluate(() => ({
  fps: window.__ph?.engine?.fps, weapon: window.__ph?.weapons?.currentWeapon ?? 'n/a',
  consoleErrs: window.__errCount ?? 0
}));
console.log(JSON.stringify(state));
await b.close();
