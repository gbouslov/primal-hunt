import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Deer } from '../entities/deer';
import { Wolf } from '../entities/wolf';

/** Isolated preview: /fauna.html — Megaloceros pair + wolves, gaits cycling. */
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
camera.position.set(7.5, 3.2, 9);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.4, 0);
controls.enableDamping = true;
controls.maxDistance = 60;
controls.update();

scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6b6053, 0.85));
const sun = new THREE.DirectionalLight(0xfff0da, 2.4);
sun.position.set(35, 50, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -12;
sun.shadow.camera.right = sun.shadow.camera.top = 12;
sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0006;
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(120, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x77705a, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

const stag = new Deer(true);
stag.group.position.set(-1.8, 0, 0);
scene.add(stag.group);
const hind = new Deer(false);
hind.group.position.set(-4.6, 0, 1.6);
hind.group.rotation.y = 0.4;
scene.add(hind.group);
const wolfA = new Wolf();
wolfA.group.position.set(2.6, 0, 0.6);
scene.add(wolfA.group);
const wolfB = new Wolf();
wolfB.group.position.set(4.2, 0, -1.2);
wolfB.group.rotation.y = -0.3;
scene.add(wolfB.group);

function triCount(root: THREE.Object3D): number {
  let tris = 0;
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const g = (o as THREE.Mesh).geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(tris);
}

let auto = true;
let speed = 0.3;
let creep = 0;
let alert = 0;
window.addEventListener('keydown', (e) => {
  if (e.code === 'ArrowUp') { auto = false; speed = Math.min(1, speed + 0.1); }
  if (e.code === 'ArrowDown') { auto = false; speed = Math.max(0, speed - 0.1); }
  if (e.code === 'KeyG') auto = !auto;
  if (e.code === 'KeyC') creep = creep > 0.5 ? 0 : 1;
  if (e.code === 'KeyA') alert = alert > 0.5 ? 0 : 1;
  refreshInfo();
});

function gaitName(s: number): string {
  if (s < 0.05) return 'idle';
  return s < 0.55 ? 'walk/trot' : 'gallop/run';
}

function refreshInfo(): void {
  info.textContent =
    `fauna preview — Megaloceros stag + hind, 2 wolves. drag orbit / wheel zoom\n` +
    `stag ${triCount(stag.group)} tris | hind ${triCount(hind.group)} tris | wolf ${triCount(wolfA.group)} tris\n` +
    `G auto-cycle gaits: ${auto ? 'on' : 'off'} | ArrowUp/Down manual speed01: ${speed.toFixed(2)} (${gaitName(speed)})\n` +
    `C wolf creep (stalk slink): ${creep} | A deer alert (head-up freeze): ${alert}`;
}
refreshInfo();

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
  if (auto) { // idle -> walk -> gallop -> back, ~14 s loop
    speed = THREE.MathUtils.clamp(0.5 - 0.62 * Math.cos(time * (Math.PI * 2 / 14)), 0, 1);
    if (Math.floor(time * 4) % 8 === 0) refreshInfo();
  }
  stag.update(dt, time, speed, alert);
  hind.update(dt, time + 1.7, speed, alert);
  wolfA.update(dt, time, speed, creep);
  wolfB.update(dt, time + 0.9, speed, creep);
  controls.update();
  renderer.render(scene, camera);
});
