import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RealisticAvatar, type CavemanAppearance } from '../entities/realistic-avatar';
import type { Anim } from '../net/protocol';

/** Isolated preview: /avatar.html — rigged RPM avatars on a firelit dais. */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x121a26); // dusk
scene.fog = new THREE.Fog(0x121a26, 40, 140);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(2.4, 1.7, 4.8);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.05, 0);
controls.enableDamping = true;
controls.maxDistance = 60;
controls.update();

// firelit dais: warm key (fire), cool moon rim, soft ambient
scene.add(new THREE.HemisphereLight(0x506080, 0x32261a, 0.8));
const moon = new THREE.DirectionalLight(0x9fb8e8, 1.1); // cool rim from behind
moon.position.set(-6, 9, -8);
scene.add(moon);
const fire = new THREE.PointLight(0xff9a3c, 26, 30, 1.9);
fire.position.set(0, 0.7, 2.6);
fire.castShadow = true;
fire.shadow.mapSize.set(1024, 1024);
fire.shadow.bias = -0.002;
scene.add(fire);
const fill = new THREE.DirectionalLight(0xffd9b0, 1.05); // soft warm front fill
fill.position.set(3, 4, 6);
scene.add(fill);
const faceFill = new THREE.DirectionalLight(0xfff0dc, 0.5); // gentle eye-level fill so faces read
faceFill.position.set(0, 1.6, 8);
scene.add(faceFill);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(80, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x4a4438, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);
const dais = new THREE.Mesh(
  new THREE.CylinderGeometry(3.4, 3.7, 0.12, 40),
  new THREE.MeshStandardMaterial({ color: 0x59503f, roughness: 0.95 }),
);
dais.position.y = 0.06;
dais.receiveShadow = true;
scene.add(dais);
const embers = new THREE.Mesh(
  new THREE.SphereGeometry(0.16, 10, 8),
  new THREE.MeshBasicMaterial({ color: 0xffb24d }),
);
embers.position.copy(fire.position).setY(0.12);
scene.add(embers);

const VARIANTS: { label: string; app: Partial<CavemanAppearance>; x: number }[] = [
  { label: 'sapiens M light', app: { species: 'sapiens', skinTone: 1, warpaint: 'ochre' }, x: -2.4 },
  { label: 'sapiens F med', app: { species: 'sapiens', gender: 'female', skinTone: 2, hairColor: 'brown' }, x: -0.8 },
  { label: 'sapiens M dark', app: { species: 'sapiens', skinTone: 4 }, x: 0.8 },
  { label: 'neander M', app: { species: 'neanderthal', skinTone: 3, warpaint: 'ash' }, x: 2.4 },
];

const avatars = VARIANTS.map((v) => {
  const av = new RealisticAvatar(v.app);
  av.group.position.set(v.x, 0.12, 0);
  scene.add(av.group);
  void av.ready.then(refreshInfo);
  return av;
});

// anim sequencing (mirrors caveman-demo controls) ---------------------------
const SEQ: { anim: Anim; speed: number; dur: number }[] = [
  { anim: 'idle', speed: 0, dur: 3 },
  { anim: 'walk', speed: 0.6, dur: 3 },
  { anim: 'run', speed: 1, dur: 3 },
  { anim: 'idle', speed: 0, dur: 1.2 },
  { anim: 'throw', speed: 0, dur: 0.9 },
];
let auto = true;
let seqIdx = 0;
let seqT = 0;
let anim: Anim = 'idle';
let speed = 0;
let lookSway = true;
let throwBack = -1;

window.addEventListener('keydown', (e) => {
  const set = (a: Anim, s: number): void => { auto = false; anim = a; speed = s; };
  if (e.code === 'Digit1') set('idle', 0);
  if (e.code === 'Digit2') set('walk', 0.6);
  if (e.code === 'Digit3') set('run', 1);
  if (e.code === 'KeyT') { auto = false; throwBack = 0.55; anim = 'throw'; }
  if (e.code === 'ArrowUp') speed = Math.min(1, speed + 0.1);
  if (e.code === 'ArrowDown') speed = Math.max(0, speed - 0.1);
  if (e.code === 'KeyA') { auto = !auto; seqT = 0; }
  if (e.code === 'KeyL') lookSway = !lookSway;
  if (e.code === 'KeyM') camera.position.set(0, 1.7, 30);
  refreshInfo();
});

function refreshInfo(): void {
  info.textContent =
    `realistic avatar preview — drag orbit / wheel zoom (${VARIANTS.map((v) => v.label).join(', ')})\n` +
    `[A]uto-cycle: ${auto}  anim: ${anim}  speed01: ${speed.toFixed(2)}\n` +
    `1 idle / 2 walk / 3 run / T throw / Up,Down speed / L look-sway: ${lookSway} / M 30m view`;
}
refreshInfo();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

Object.assign(window as unknown as Record<string, unknown>, { __cam: camera, __controls: controls, __avatars: avatars });

let last = performance.now();
let time = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;

  // screenshot driver override (tests/shoot-avatar.ts): hold a fixed pose
  const forced = (window as unknown as Record<string, string>).__shootAnim;
  if (forced) { auto = false; anim = forced as Anim; speed = Number((window as unknown as Record<string, number>).__shootSpeed ?? 0); lookSway = false; }

  if (auto) {
    seqT += dt;
    if (seqT >= SEQ[seqIdx].dur) {
      seqT = 0;
      seqIdx = (seqIdx + 1) % SEQ.length;
      refreshInfo();
    }
    anim = SEQ[seqIdx].anim;
    speed = SEQ[seqIdx].speed;
  } else if (throwBack > 0) {
    throwBack -= dt;
    if (throwBack <= 0) { anim = 'idle'; refreshInfo(); }
  }

  fire.intensity = 24 + Math.sin(time * 9.1) * 2.4 + Math.sin(time * 23.7) * 1.3; // flicker

  for (const av of avatars) {
    if (lookSway) av.setLook(Math.sin(time * 0.5) * 0.5, Math.sin(time * 0.33) * 0.3);
    else av.setLook(0, 0);
    av.update(dt, time, anim, speed);
  }
  controls.update();
  renderer.render(scene, camera);
});
