// Build a contact sheet from the hunt-arsenal screenshots so the visual
// distinctness of each weapon's FP read is provable at a glance.
// `bun tests/make-contact-sheet.ts` → verification/hunt-arsenal/CONTACT-SHEET.png

import { writeFileSync } from 'node:fs';
import { launchBrowser } from './helpers';

const DIR = new URL('../verification/hunt-arsenal/', import.meta.url).pathname;
const TILES = [
  ['spear', 'SPEAR — HEAVY · TRUE', '2-aim'],
  ['atlatl', 'ATLATL — LEVER · FAST', '2-aim'],
  ['sling', 'SLING — SWIFT · ENDLESS', '2-aim'],
  ['club', 'CLUB — CLOSE · BRUTAL', '1-idle'],
  ['torch', 'TORCH — DRIVE · FEAR', '1-idle'],
  ['rock', 'ROCK — QUICK · CRUDE', '2-aim'],
  ['throwingStick', 'KYLIE — CURVE · MID', '2-aim'],
  ['woodenSpear', 'WOOD SPEAR — THRUST · JAB', '2-aim'],
  ['bow', 'BOW — DRAWN · DEADLY', '2b-draw'],
  ['bolas', 'BOLAS — SNARE · SETUP', '2-aim'],
];

const cell = ([kind, label, frame]: string[]): string => `
  <div class="cell">
    <img src="${kind}-${frame}.png" />
    <div class="cap">${label}</div>
  </div>`;

const html = `<!doctype html><html><head><style>
  *{margin:0;box-sizing:border-box}
  body{background:#14181d;font-family:'Arial Narrow',sans-serif}
  .sheet{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:14px;width:1720px}
  .cell{position:relative;border:1px solid #3a4149}
  .cell img{width:100%;display:block}
  .cap{position:absolute;left:0;bottom:0;right:0;padding:6px 10px;background:rgba(10,12,15,.82);
    color:#e0a35c;font-size:15px;font-weight:700;letter-spacing:.18em}
  .title{color:#ece4d2;font-size:20px;letter-spacing:.3em;padding:10px 14px 0}
</style></head><body>
  <div class="title">PRIMAL HUNT — HUNT ARSENAL · TEN TOOLS AT A GLANCE</div>
  <div class="sheet">${TILES.map(cell).join('')}</div>
</body></html>`;

writeFileSync(`${DIR}_sheet.html`, html);
const browser = await launchBrowser();
const page = await browser.newPage();
await page.setViewport({ width: 1720, height: 1000 });
await page.goto(`file://${DIR}_sheet.html`, { waitUntil: 'networkidle0' });
const sheet = await page.$('.sheet');
await (sheet ?? page).screenshot({ path: `${DIR}CONTACT-SHEET.png` });
await browser.close();
console.log(`contact sheet → ${DIR}CONTACT-SHEET.png`);
