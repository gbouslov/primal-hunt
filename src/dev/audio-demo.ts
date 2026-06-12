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

// ---- polish one-shots ----
const polish = section('Polish one-shots (wolves / deer / ice / bow / melee)');
const polishNames: SoundName[] = [
  'wolfGrowl', 'wolfBark', 'biteSnap', 'deerSnort', 'iceCreak', 'iceCrack',
  'bowDraw', 'bowLoose', 'arrowWhoosh', 'meleeWhoosh', 'clubThud', 'punch', 'boneCrunch',
  'corvidCaw',
];
for (const n of polishNames) btn(polish, n, () => audio.play(n));
// bow draw → loose, the way the weapon will actually fire them
btn(polish, 'bow draw→loose combo', () => {
  audio.play('bowDraw');
  setTimeout(() => { audio.play('bowLoose'); audio.play('arrowWhoosh'); }, 550);
});

// ---- species feel ----
const species = section('Species feel (evolution mode)');
btn(species, 'grunt ape (0)', () => audio.grunt(0));
btn(species, 'grunt mid (0.5)', () => audio.grunt(0.5));
btn(species, 'grunt human (1)', () => audio.grunt(1));
btn(species, 'evolve sting + choir', () => audio.evolveSting());
btn(species, 'demote sting', () => audio.demoteSting());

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
let gallopTick: ReturnType<typeof setInterval> | null = null;
btn(loops, 'deer gallop (crosses L→R 25m ahead)', (el) => {
  const on = !gallopTick;
  el.classList.toggle('on', on);
  if (gallopTick) { clearInterval(gallopTick); gallopTick = null; }
  if (on) {
    let gx = -60;
    gallopTick = setInterval(() => {
      gx += 1.1; if (gx > 60) gx = -60;
      audio.gallopLoop(true, { x: gx, z: -25 });
    }, 100);
  } else {
    audio.gallopLoop(false);
  }
});
let idleOn = false;
btn(loops, 'mammoth idle bed (12m ahead, <30m only)', (el) => {
  idleOn = !idleOn;
  el.classList.toggle('on', idleOn);
  audio.mammothIdleLoop(idleOn, { x: 0, z: -12 });
});
let iceOn = false;
btn(loops, 'ice ambient (random creaks 2-7s apart)', (el) => {
  iceOn = !iceOn;
  el.classList.toggle('on', iceOn);
  audio.iceAmbient(iceOn);
});
