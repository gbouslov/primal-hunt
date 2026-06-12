import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Caveman, type CavemanAppearance } from '../entities/caveman';
import type { Anim } from '../net/protocol';

/** Isolated preview: /caveman.html — appearance variants cycling anim states. */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8cfe6);
scene.fog = new THREE.Fog(0xb8cfe6, 60, 220);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(2.6, 1.9, 4.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.1, 0);
controls.enableDamping = true;
controls.maxDistance = 80;
controls.update();

scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6b6053, 0.85));
const sun = new THREE.DirectionalLight(0xfff0da, 2.4);
sun.position.set(35, 50, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -6;
sun.shadow.camera.right = sun.shadow.camera.top = 6;
sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0006;
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(120, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x77705a, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

const VARIANTS: { label: string; app: Partial<CavemanAppearance>; x: number }[] = [
  { label: 'sapiens M', app: { species: 'sapiens', warpaint: 'ochre' }, x: -2.4 },
  { label: 'sapiens F', app: { species: 'sapiens', gender: 'female', skinTone: 1, hairColor: 'brown' }, x: -0.8 },
  { label: 'neander M', app: { species: 'neanderthal', skinTone: 3 }, x: 0.8 },
  { label: 'neander F', app: { species: 'neanderthal', gender: 'female', warpaint: 'ash' }, x: 2.4 },
];

const tris = (o: THREE.Object3D): number => {
  let n = 0;
  o.traverse((child) => {
    const g = (child as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(n);
};

const men = VARIANTS.map((v) => {
  const man = new Caveman(v.app);
  man.group.position.x = v.x;
  scene.add(man.group);
  return man;
});

// anim sequencing -----------------------------------------------------------
const SEQ: { anim: Anim; speed: number; dur: number }[] = [
  { anim: 'idle', speed: 0, dur: 2.5 },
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
let throwBack = -1; // manual throw: time left until reverting anim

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
  if (e.code === 'KeyM') camera.position.set(0, 1.7, 30); // 30 m silhouette check
  refreshInfo();
});

function refreshInfo(): void {
  const counts = VARIANTS.map((v, i) => `${v.label} ${tris(men[i].group)} tris`).join(' | ');
  info.textContent =
    `caveman preview — drag orbit / wheel zoom (left→right: ${VARIANTS.map((v) => v.label).join(', ')})\n` +
    `${counts}\n` +
    `[A]uto-cycle: ${auto}  anim: ${anim}  speed01: ${speed.toFixed(2)}\n` +
    `1 idle / 2 walk / 3 run / T throw / Up,Down speed / L look-sway: ${lookSway} / M 30m view`;
}
refreshInfo();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// debug hook for screenshot tooling
Object.assign(window as unknown as Record<string, unknown>, { __cam: camera, __controls: controls });

let last = performance.now();
let time = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;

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

  for (const man of men) {
    if (lookSway) man.setLook(Math.sin(time * 0.5) * 0.5, Math.sin(time * 0.33) * 0.3);
    else man.setLook(0, 0);
    man.update(dt, time, anim, speed);
  }
  controls.update();
  renderer.render(scene, camera);
});
