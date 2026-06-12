import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RealisticAvatar } from '../entities/realistic-avatar';
import { SpeciesMorph } from '../entities/species-morph';
import { rungData, RUNG_COUNT } from '../game/species-ladder';

/** Isolated preview: /morph.html — four hominin rungs walking side-by-side,
 *  morphed from one base avatar so the evolution is visible at a glance. */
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
scene.background = new THREE.Color(0x121a26);
scene.fog = new THREE.Fog(0x121a26, 40, 140);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(0, 1.7, 7.4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.0, 0);
controls.enableDamping = true;
controls.maxDistance = 60;
controls.update();

// firelit dais
scene.add(new THREE.HemisphereLight(0x506080, 0x32261a, 0.8));
const moon = new THREE.DirectionalLight(0x9fb8e8, 1.1);
moon.position.set(-6, 9, -8);
scene.add(moon);
const fire = new THREE.PointLight(0xff9a3c, 26, 36, 1.9);
fire.position.set(0, 0.7, 3.4);
fire.castShadow = true;
fire.shadow.mapSize.set(1024, 1024);
fire.shadow.bias = -0.002;
scene.add(fire);
const fill = new THREE.DirectionalLight(0xffd9b0, 0.7);
fill.position.set(3, 4, 6);
scene.add(fill);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(80, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x4a4438, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);
const dais = new THREE.Mesh(
  new THREE.CylinderGeometry(5.2, 5.5, 0.12, 48),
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

function makeLabel(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 72;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(10,14,18,0.72)';
  ctx.fillRect(0, 0, 320, 72);
  ctx.strokeStyle = '#caa66a';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 318, 70);
  ctx.fillStyle = '#f0e8d6';
  ctx.font = 'bold 24px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 160, 36);
  const tex = new THREE.CanvasTexture(c);
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  spr.scale.set(1.55, 0.35, 1);
  return spr;
}

// One lineage, all five rungs — same base body, SpeciesMorph does the divergence.
const RUNGS = [1, 2, 3, 4, 5];
const SPREAD = 1.7;

interface Stand { av: RealisticAvatar; rung: number; label: THREE.Sprite; x: number; }

const stands: Stand[] = RUNGS.map((rung, i) => {
  const x = (i - (RUNGS.length - 1) / 2) * SPREAD;
  const av = new RealisticAvatar({ species: 'sapiens', gender: 'male', skinTone: 2 });
  av.group.position.set(x, 0.12, 0);
  scene.add(av.group);
  const label = makeLabel(`${rung}. ${rungData(rung as 1).species}`);
  label.position.set(x, 2.4, 0);
  scene.add(label);
  void av.ready.then(() => SpeciesMorph.apply(av, rung));
  return { av, rung, label, x };
});

// controls -----------------------------------------------------------------
let anim: 'idle' | 'walk' | 'run' = 'walk';
let speed = 0.6;
let lookSway = true;

function refreshInfo(): void {
  info.textContent =
    `species-morph lineup — drag orbit / wheel zoom\n` +
    `rungs: ${stands.map((s) => `${s.rung} ${rungData(s.rung as 1).species}`).join('  |  ')}\n` +
    `anim: ${anim}  speed01: ${speed.toFixed(2)}\n` +
    `1 idle / 2 walk / 3 run / L look-sway: ${lookSway} / Space evolve+1 / R reset`;
}
refreshInfo();

function relabel(s: Stand): void {
  s.label.material.map?.dispose();
  const next = makeLabel(`${s.rung}. ${rungData(s.rung as 1).species}`);
  s.label.material.map = next.material.map;
  s.label.material.needsUpdate = true;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Digit1') { anim = 'idle'; speed = 0; }
  if (e.code === 'Digit2') { anim = 'walk'; speed = 0.6; }
  if (e.code === 'Digit3') { anim = 'run'; speed = 1; }
  if (e.code === 'KeyL') lookSway = !lookSway;
  if (e.code === 'Space') { // evolve every stand up one rung, tweened
    for (const s of stands) {
      const next = (s.rung % RUNG_COUNT) + 1;
      SpeciesMorph.transition(s.av, s.rung, next, 1.2);
      s.rung = next;
      relabel(s);
    }
  }
  if (e.code === 'KeyR') {
    stands.forEach((s, i) => {
      s.rung = RUNGS[i];
      SpeciesMorph.transition(s.av, s.rung, RUNGS[i], 1.0);
      relabel(s);
    });
  }
  refreshInfo();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

Object.assign(window as unknown as Record<string, unknown>, { __cam: camera, __controls: controls, __stands: stands });

let last = performance.now();
let time = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;

  fire.intensity = 24 + Math.sin(time * 9.1) * 2.4 + Math.sin(time * 23.7) * 1.3;

  for (const s of stands) {
    if (lookSway) s.av.setLook(Math.sin(time * 0.5 + s.x) * 0.4, Math.sin(time * 0.33) * 0.25);
    else s.av.setLook(0, 0);
    s.av.update(dt, time, anim, speed);
  }
  controls.update();
  renderer.render(scene, camera);
});
