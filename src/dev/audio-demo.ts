import { GameAudio, type Pos2, type SoundName } from '../core/audio';

/** Isolated audition page: /audio.html — every synthesized sound on a button. */
const app = document.getElementById('app')!;
const audio = GameAudio.get();
audio.attachGestureInit();
audio.setListener(0, 0, 0); // origin, facing -Z

function section(title: string): HTMLDivElement {
  const h = document.createElement('h2');
  h.textContent = title;
  app.appendChild(h);
  const grid = document.createElement('div');
  grid.className = 'grid';
  app.appendChild(grid);
  return grid;
}

function btn(grid: HTMLElement, label: string, fn: (el: HTMLButtonElement) => void): void {
  const b = document.createElement('button');
  b.textContent = label;
  b.addEventListener('click', () => { audio.init(); fn(b); });
  grid.appendChild(b);
}

// ---- one-shots ----
const shots = section('One-shots');
const names: SoundName[] = [
  'whoosh', 'thunk', 'fleshHit', 'trumpet', 'stomp', 'hurt',
  'death', 'squelch', 'pickup', 'uiClick', 'win', 'lose',
];
for (const n of names) btn(shots, n, () => audio.play(n));

// ---- footsteps ----
const feet = section('Footsteps (rate-limited; click rapidly to hear limiter)');
btn(feet, 'grass', () => audio.footstep('grass'));
btn(feet, 'snow', () => audio.footstep('snow'));
let walker: ReturnType<typeof setInterval> | null = null;
btn(feet, 'walk grass 3s', () => {
  if (walker) clearInterval(walker);
  audio.footstep('grass');
  walker = setInterval(() => audio.footstep('grass'), 380);
  setTimeout(() => { if (walker) clearInterval(walker); walker = null; }, 3000);
});

// ---- positional ----
const posGrid = section('Positional (listener at origin facing -Z)');
const spots: [string, Pos2][] = [
  ['trumpet L 40m', { x: -40, z: 0 }],
  ['trumpet R 40m', { x: 40, z: 0 }],
  ['trumpet ahead 150m', { x: 0, z: -150 }],
  ['trumpet behind 210m', { x: 0, z: 210 }],
  ['thunk L 15m', { x: -15, z: -5 }],
  ['thunk R 50m (near edge)', { x: 50, z: 0 }],
];
for (const [label, p] of spots) {
  const name: SoundName = label.startsWith('trumpet') ? 'trumpet' : 'thunk';
  btn(posGrid, label, () => audio.play(name, p));
}

// ---- loops ----
const loops = section('Loops');
let ambient = false;
btn(loops, 'ambient wind + chirps', (el) => {
  ambient = !ambient;
  if (ambient) audio.startAmbient(); else audio.stopAmbient();
  el.classList.toggle('on', ambient);
});
let charging = false;
let chargeTick: ReturnType<typeof setInterval> | null = null;
btn(loops, 'mammoth charge (approaches from 55m R)', (el) => {
  charging = !charging;
  el.classList.toggle('on', charging);
  if (chargeTick) { clearInterval(chargeTick); chargeTick = null; }
  if (charging) {
    let d = 55;
    chargeTick = setInterval(() => {
      d = Math.max(4, d - 0.9); // ~9 m/s closing
      audio.chargeLoop(true, { x: d * 0.7, z: -d * 0.7 });
    }, 100);
  } else {
    audio.chargeLoop(false);
  }
});
