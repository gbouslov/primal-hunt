import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Mammoth } from '../entities/mammoth';
import { FurMaterialSet } from '../entities/mammoth-fur';
import { FootfallPuffs, BreathVapor } from '../entities/mammoth-gait';

/** Isolated preview: /mammoth.html — mammoth walking in place on a flat pad, with
 *  the full presence layer (pose states, footfall puffs, breath vapor, distance
 *  silhouette). URL query drives deterministic verification shots:
 *    ?pose=walk|charge|wounded|alert   ?speed=0.4   ?cam=side|head|gait|far */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;
const Q = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc4d6ea); // cold steppe sky
scene.fog = new THREE.Fog(0xc4d6ea, 70, 280);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxDistance = 250;

// preset cameras for verification shots (sun is to the +X/+Z, so view from -X to front-light)
const CAMS: Record<string, { pos: [number, number, number]; tgt: [number, number, number] }> = {
  side: { pos: [-7, 3.0, 6], tgt: [0, 1.9, 0] },
  head: { pos: [-1.5, 2.9, 5.2], tgt: [0, 2.6, 1.4] }, // up at the head + trunk
  breath: { pos: [-2.6, 1.4, 5.2], tgt: [0, 0.8, 2.6] }, // frames the low trunk tip (vapor jets)
  gait: { pos: [-9, 2.6, 3], tgt: [0, 1.6, 0] },
  far: { pos: [-150, 4, 90], tgt: [0, 2.5, 0] }, // ~175m — distance silhouette read
};
const camKey = Q.get('cam') ?? 'side';
const cam = CAMS[camKey] ?? CAMS.side;
camera.position.set(...cam.pos);
controls.target.set(...cam.tgt);
controls.update();

scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6b6053, 0.8));
const sun = new THREE.DirectionalLight(0xfff0da, 2.6);
sun.position.set(35, 50, 25);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -9;
sun.shadow.camera.right = sun.shadow.camera.top = 9;
sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0006;
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(300, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x6e7360, roughness: 1 }), // steppe ground (darker — breath reads)
);
ground.receiveShadow = true;
scene.add(ground);

const fur = new FurMaterialSet(10);
const mammoth = new Mammoth(fur);
scene.add(mammoth.group);
const puffs = new FootfallPuffs(scene);
const vapor = new BreathVapor(scene);
mammoth.onFootfall((f) => puffs.burst(f.x, f.y, f.z, pose === 'charge'));

// pose presets
type Pose = 'walk' | 'charge' | 'wounded' | 'alert' | 'graze';
let pose = (Q.get('pose') as Pose) ?? 'walk';
let speed = Q.has('speed') ? Number(Q.get('speed')) : 0.4;
let curl = 0;
let breathT = 0.8;
const _tip = new THREE.Vector3();

function applyPose(): void {
  // [limp, aggro, alertLook, alertUp]
  if (pose === 'wounded') { mammoth.setPose(1, 0, 0, 0); speed = 0.35; }
  else if (pose === 'charge') { mammoth.setPose(0, 1, 0, 0); speed = 1; }
  else if (pose === 'alert') { mammoth.setPose(0, 0, 0.6, 1); speed = 0; }
  else if (pose === 'graze') { mammoth.setPose(0, 0, 0, 0); speed = 0.09; }
  else { mammoth.setPose(0, 0, 0, 0); speed = speed || 0.4; }
}
applyPose();

window.addEventListener('keydown', (e) => {
  if (e.code === 'ArrowUp') speed = Math.min(1, speed + 0.1);
  if (e.code === 'ArrowDown') speed = Math.max(0, speed - 0.1);
  if (e.code === 'KeyC') curl = curl > 0.5 ? 0 : 1;
  const poses: Pose[] = ['walk', 'charge', 'wounded', 'alert', 'graze'];
  if (e.code === 'KeyP') { pose = poses[(poses.indexOf(pose) + 1) % poses.length]; applyPose(); }
  refreshInfo();
});

function refreshInfo(): void {
  info.textContent =
    `mammoth preview — drag orbit / wheel zoom\n` +
    `P pose: ${pose} | ArrowUp/Down speed01: ${speed.toFixed(2)} | C curl: ${curl}\n` +
    `?pose=walk|charge|wounded|alert|graze  ?cam=side|head|gait|far`;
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
  fur.setCamera(camera.position);
  mammoth.update(dt, time, speed, curl);
  // breath vapor jets from the trunk tip
  const winded = pose === 'charge' || pose === 'wounded';
  breathT -= dt * (winded ? 2.5 : 1);
  if (breathT <= 0) {
    breathT = winded ? 0.6 : 2.2;
    mammoth.trunkTip(_tip);
    vapor.jet(_tip.x, _tip.y, _tip.z, 0, 1, winded ? 1.3 : 1);
  }
  puffs.update(dt);
  vapor.update(dt);
  controls.update();
  renderer.render(scene, camera);
});
