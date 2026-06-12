import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Deer } from '../entities/deer';
import { Wolf } from '../entities/wolf';
import { SnowHare } from '../entities/hare';
import { SteppeBison } from '../entities/bison';
import { carcassFall, applyFlinch, startFlinch, LYING_DROP } from '../entities/quadruped-gait';
import { makeCritter } from '../entities/quadruped';

/**
 * /fauna.html — AAA life-and-death harness: deer · wolf · hare · bison in a row.
 * Auto-cycles idle→walk→trot→gallop. Keys drive species beats; window.__fauna
 * lets the verifier pose gait/flinch/death deterministically and step the clock.
 */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8cfe6);
scene.fog = new THREE.Fog(0xb8cfe6, 80, 260);

const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(1, 5.2, 16);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(1, 1.0, 0);
controls.enableDamping = true;
controls.maxDistance = 80;
controls.update();

scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6b6053, 0.85));
const sun = new THREE.DirectionalLight(0xfff0da, 2.6);
sun.position.set(28, 46, 22);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -16;
sun.shadow.camera.right = sun.shadow.camera.top = 16;
sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0006;
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(140, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x6e7a5c, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

// One driver per species: render obj + a Critter to carry phase/death/flinch state.
type Kind = 'deer' | 'wolf' | 'hare' | 'bison';
interface Spec {
  kind: Kind; obj: { group: THREE.Group; update: (dt: number, t: number, s: number, a?: number, g?: number) => void };
  c: ReturnType<typeof makeCritter>; x: number; dead: boolean; killSpeed: number; phaseT: number;
}
function mk(kind: Kind, x: number, yaw: number): Spec {
  const obj = kind === 'deer' ? new Deer(true)
    : kind === 'wolf' ? new Wolf()
    : kind === 'hare' ? new SnowHare()
    : new SteppeBison(8341);
  const c = makeCritter(x, 0, yaw, 30, Math.random() * 6.28, 'GRAZE');
  c.x = x; c.z = 0;
  obj.group.rotation.order = 'YXZ';
  obj.group.position.set(x, 0, 0);
  obj.group.rotation.y = yaw;
  scene.add(obj.group);
  return { kind, obj, c, x, dead: false, killSpeed: 1, phaseT: 0 };
}
const specs: Spec[] = [
  mk('deer', -4.5, 0.25),
  mk('wolf', -0.5, 0.0),
  mk('hare', 2.5, -0.2),
  mk('bison', 6.5, 0.15),
];

let auto = true;
let speed = 0.3;
let creep = 0;
let alert = 0;

function kill(s: Spec, killSpeed: number): void {
  s.dead = true;
  s.c.deadT = 0;
  s.c.deathMomentum = killSpeed;
  s.c.flinchT = 0;
}
function revive(s: Spec): void {
  s.dead = false;
  s.c.deadT = 0;
  s.obj.group.rotation.set(0, s.c.yaw, 0);
  s.obj.group.position.set(s.x, 0, 0);
}

const SPEC_X: Record<string, number> = { deer: -4.5, wolf: -0.5, hare: 2.5, bison: 6.5 };
const SPEC_CY: Record<string, number> = { deer: 1.5, wolf: 0.6, hare: 0.45, bison: 1.2 };
const SPEC_R: Record<string, number> = { deer: 6.0, wolf: 3.0, hare: 2.0, bison: 5.5 };

/** Verifier camera presets — frame one species hero/side/front or the whole lineup. */
function setCam(spec: string): void {
  auto = false;
  const [mode, kind] = spec.split(':');
  if (mode === 'lineup' || !kind) {
    camera.position.set(1, 5.2, 16); controls.target.set(1, 1.0, 0); controls.update(); return;
  }
  const x = SPEC_X[kind] ?? 0, cy = SPEC_CY[kind] ?? 1, r = SPEC_R[kind] ?? 4;
  controls.target.set(x, cy, 0);
  if (mode === 'hero') camera.position.set(x + r * 0.72, cy + r * 0.42, r * 1.05);
  else if (mode === 'side') camera.position.set(x + r * 1.25, cy + r * 0.12, 0.01);
  else camera.position.set(x, cy + r * 0.18, r * 1.35); // front
  controls.update();
}

// Verifier control surface — deterministic, frame-stepped.
(window as unknown as { __fauna: unknown }).__fauna = {
  setSpeed(v: number) { auto = false; speed = THREE.MathUtils.clamp(v, 0, 1); },
  setCreep(v: number) { creep = v; },
  setAlert(v: number) { alert = v; },
  cam(spec: string) { setCam(spec); },
  killAll(killSpeed = 1) { for (const s of specs) kill(s, killSpeed); },
  kill(kind: Kind, killSpeed = 1) { const s = specs.find((q) => q.kind === kind); if (s) kill(s, killSpeed); },
  flinchAll() { for (const s of specs) startFlinch(s.c); },
  reviveAll() { for (const s of specs) revive(s); },
  deadT(kind: Kind) { return specs.find((q) => q.kind === kind)?.c.deadT ?? -1; },
  tris() {
    const out: Record<string, number> = {};
    for (const s of specs) {
      let n = 0;
      s.obj.group.traverse((o) => {
        const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
        if (!g || !g.attributes?.position) return;
        n += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
      });
      out[s.kind] = Math.round(n);
    }
    return out;
  },
  dbg() {
    return specs.map((s) => ({
      kind: s.kind, dead: s.dead,
      pos: s.obj.group.position.toArray().map((v) => +v.toFixed(2)),
      rot: s.obj.group.rotation.toArray().slice(0, 3).map((v) => +(v as number).toFixed(2)),
    }));
  },
};

window.addEventListener('keydown', (e) => {
  if (e.code === 'ArrowUp') { auto = false; speed = Math.min(1, speed + 0.1); }
  if (e.code === 'ArrowDown') { auto = false; speed = Math.max(0, speed - 0.1); }
  if (e.code === 'KeyG') auto = !auto;
  if (e.code === 'KeyC') creep = creep > 0.5 ? 0 : 1;
  if (e.code === 'KeyA') alert = alert > 0.5 ? 0 : 1;
  if (e.code === 'KeyK') (window as unknown as { __fauna: { killAll(s: number): void } }).__fauna.killAll(speed);
  if (e.code === 'KeyF') (window as unknown as { __fauna: { flinchAll(): void } }).__fauna.flinchAll();
  if (e.code === 'KeyR') (window as unknown as { __fauna: { reviveAll(): void } }).__fauna.reviveAll();
});

function gait(s: number): string {
  if (s < 0.05) return 'idle';
  if (s < 0.22) return 'walk';
  if (s < 0.55) return 'trot/lope';
  return 'gallop/bound';
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();
let time = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;
  if (auto) speed = THREE.MathUtils.clamp(0.5 - 0.62 * Math.cos(time * (Math.PI * 2 / 16)), 0, 1);

  for (const s of specs) {
    if (s.dead) {
      carcassFall(s.c, s.obj.group, s.obj as never, dt, 0, LYING_DROP[s.kind], s.c.deathMomentum);
      continue;
    }
    if (s.kind === 'bison') s.obj.update(dt, time + s.phaseT, speed, alert, speed < 0.05 ? 1 : 0);
    else if (s.kind === 'wolf') s.obj.update(dt, time + s.phaseT, speed, creep);
    else s.obj.update(dt, time + s.phaseT, speed, alert);
    // additive flinch (impact from the animal's left for a visible jerk)
    if (s.c.flinchT > 0) applyFlinch(s.c, s.obj as never, dt, -1);
  }

  info.textContent =
    `FAUNA AAA harness — deer · wolf · hare · bison\n`
    + `G auto:${auto ? 'on' : 'off'} | ↑/↓ speed01=${speed.toFixed(2)} (${gait(speed)}) | C creep:${creep} A alert:${alert}\n`
    + `K kill-at-speed | F flinch | R revive | drag orbit / wheel zoom`;
  controls.update();
  renderer.render(scene, camera);
});
