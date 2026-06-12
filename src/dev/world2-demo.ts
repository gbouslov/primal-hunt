import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Terrain } from '../world/terrain';
import { SkySystem } from '../world/sky';
import { IceWater } from '../world/water';
import { Debris } from '../world/debris';
import { Camp } from '../world/camp';

/**
 * Isolated preview: /world2.html?view=spawn|river|debris|camp
 * Terrain splat material + frozen lakes + debris props + home camp, viewed
 * from static first-person-height cameras. Keys 1-4 switch views.
 */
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
const terrain = new Terrain();
scene.add(terrain.mesh);
const sky = new SkySystem(scene, renderer);
const water = new IceWater(scene, terrain, renderer);
const debris = new Debris(scene, terrain);
const camp = new Camp(scene, terrain);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 2400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

interface View {
  eye: [number, number]; // x,z — eye y = terrain height + eyeH
  look: [number, number]; // x,z — look y = terrain height + lookH (or lookAbs)
  eyeH: number;
  lookH?: number;
  lookAbs?: number; // absolute world y for the target (e.g. ice sheet level)
}
const VIEWS: Record<string, View> = {
  spawn: { eye: [-9, 16], look: [3, 8], eyeH: 1.7, lookH: 0.8 }, // camp from the meadow
  river: { eye: [-30, 291], look: [-40, 320], eyeH: 1.7, lookAbs: 0.43 }, // frozen lake, south shore
  debris: { eye: [64, 361], look: [76, 374], eyeH: 1.7, lookH: 0.0 }, // wolf-den bone field
  camp: { eye: [-4.5, 0.5], look: [2.8, 9.8], eyeH: 1.55, lookH: 1.0 }, // fire + tents + rack
};

let viewName = new URLSearchParams(location.search).get('view') ?? 'spawn';
if (!VIEWS[viewName]) viewName = 'spawn';

function applyView(name: string): void {
  viewName = name;
  const v = VIEWS[name];
  camera.position.set(v.eye[0], terrain.height(v.eye[0], v.eye[1]) + v.eyeH, v.eye[1]);
  const ly = v.lookAbs ?? terrain.height(v.look[0], v.look[1]) + (v.lookH ?? 0);
  controls.target.set(v.look[0], ly, v.look[1]);
  controls.update();
  sky.update(camera.position);
}
applyView(viewName);

window.addEventListener('keydown', (e) => {
  const k: Record<string, string> = { Digit1: 'spawn', Digit2: 'river', Digit3: 'debris', Digit4: 'camp' };
  if (k[e.code]) applyView(k[e.code]);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Rolling fps over ~1 s, exposed for the verifier.
let last = performance.now();
let acc = 0;
let frames = 0;
let fps = 0;
const state = { terrain, water, debris, camp, fps: () => fps, applyView };
(window as unknown as Record<string, unknown>).__world2 = state;

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  acc += dt;
  frames++;
  if (acc >= 1) {
    fps = Math.round(frames / acc);
    acc = 0;
    frames = 0;
    info.textContent =
      `world2 preview — view: ${viewName} (1 spawn / 2 river / 3 debris / 4 camp)\n` +
      `fps ${fps} | drag orbit / wheel zoom`;
  }
  camp.update(dt);
  controls.update();
  renderer.render(scene, camera);
});
