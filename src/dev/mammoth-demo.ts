import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Mammoth } from '../entities/mammoth';
import { FurMaterialSet, makeWoundMaterial } from '../entities/mammoth-fur';
import { FootfallPuffs, BreathVapor } from '../entities/mammoth-gait';
import { foldDeath, makeDeathState } from '../entities/mammoth-death';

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
  death: { pos: [-9, 3.2, 7], tgt: [0, 1.2, -0.3] }, // 3/4 front, low — frames the whole collapse
  wound: { pos: [4.5, 2.6, 3.5], tgt: [0.95, 2.1, -0.3] }, // right flank — blood-matted patch
  backlit: { pos: [-6, 2.4, -7], tgt: [0, 2.4, 0] }, // sun (35,50,25) behind subject — rim fringe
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

// DEMO-ONLY wound-material preview (?woundmat=new): swaps the wound mesh material
// for makeWoundMaterial() so this verifier can judge the blood-matted look before
// mammoth.ts adopts it (see makeWoundMaterial ATTACHMENT ASK in mammoth-fur.ts).
if (Q.get('woundmat') === 'new') {
  mammoth.group.traverse((o) => {
    const m = o as THREE.Mesh;
    const mat = m.material as THREE.MeshStandardMaterial | undefined;
    if (mat && mat.transparent && mat.depthWrite === false && mat.color?.getHex() === 0x1a0c08) {
      m.material = makeWoundMaterial();
    }
  });
}
const puffs = new FootfallPuffs(scene);
const vapor = new BreathVapor(scene);
mammoth.onFootfall((f) => puffs.burst(f.x, f.y, f.z, pose === 'charge'));

// pose presets
type Pose = 'walk' | 'charge' | 'wounded' | 'alert' | 'graze' | 'death';
let pose = (Q.get('pose') as Pose) ?? 'walk';
let speed = Q.has('speed') ? Number(Q.get('speed')) : 0.4;
let curl = 0;
let breathT = 0.8;
const _tip = new THREE.Vector3();

// DEATH staging: deadT either scrubs to a fixed ?t= (deterministic frame capture)
// or advances live. Beats logged to window for the verifier to assert determinism.
const deathState = makeDeathState(1);
let deadT = Q.has('t') ? Number(Q.get('t')) : 0;
const fixedT = Q.has('t');
const deathMoving = Q.get('moving') !== '0';
const groundY = 0;
type WinAny = typeof window & { __deathBeats?: string[] };
(window as WinAny).__deathBeats = [];
function tickDeath(dt: number): void {
  if (!fixedT) deadT += dt;
  foldDeath(mammoth, deathState, deadT, 0, 0, groundY, deathMoving, (kind, x, y, z) => {
    (window as WinAny).__deathBeats!.push(`${kind}@${deadT.toFixed(2)}:${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)}`);
    if (kind === 'impact') for (let b = -1; b <= 1; b++) puffs.burst(x + b * 1.6, y + 0.1, z, true);
  });
}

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
  const poses: Pose[] = ['walk', 'charge', 'wounded', 'alert', 'graze', 'death'];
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

// rolling perf telemetry — exposed for verification screenshots (window.__perf)
const perf = { fps: 0, calls: 0, tris: 0 };
(window as unknown as { __perf: typeof perf }).__perf = perf;
let fpsAccum = 0;
let fpsFrames = 0;

let last = performance.now();
let time = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;
  fpsAccum += dt;
  if (++fpsFrames >= 30) {
    perf.fps = Math.round(fpsFrames / fpsAccum);
    perf.calls = renderer.info.render.calls;
    perf.tris = renderer.info.render.triangles;
    fpsAccum = 0;
    fpsFrames = 0;
  }
  fur.setCamera(camera.position);
  if (pose === 'death') {
    tickDeath(dt);
    mammoth.update(dt, time, 0); // fur time only (dead flag freezes gait)
    puffs.update(dt);
    controls.update();
    renderer.render(scene, camera);
    return;
  }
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
