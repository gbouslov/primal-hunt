import * as THREE from 'three';
import { ThirdPersonRig } from '../player/third-person';

/**
 * Standalone harness for ThirdPersonRig — /thirdperson.html.
 * A fake player walks a circle over flat ground; the chase camera should trail
 * the body from behind and the body should play 'walk'. No PlayerControls, no
 * net, no sim — proves the rig works as an isolated cosmetic layer.
 *   ?t=2.0   advance the fake clock to a fixed phase for a deterministic shot.
 *   ?aim=1   hold the aim state (cam eases in tight + over-shoulder) for framing shots.
 */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;
const Q = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc4d6ea);
scene.fog = new THREE.Fog(0xc4d6ea, 40, 220);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);

scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6b6053, 0.9));
const sun = new THREE.DirectionalLight(0xfff0da, 2.4);
sun.position.set(25, 40, 15);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -14;
sun.shadow.camera.right = sun.shadow.camera.top = 14;
sun.shadow.camera.far = 100;
sun.shadow.bias = -0.0006;
scene.add(sun);

// Flat ground at y=0 + a grid + one obstacle so collision has something to bite.
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(120, 120),
  new THREE.MeshStandardMaterial({ color: 0x6e7360, roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
scene.add(new THREE.GridHelper(120, 60, 0x445544, 0x334433));
const obstacle = new THREE.Mesh(
  new THREE.BoxGeometry(2, 4, 2),
  new THREE.MeshStandardMaterial({ color: 0x554433, roughness: 1 }),
);
obstacle.position.set(6, 2, -6);
obstacle.castShadow = true;
scene.add(obstacle);

const flatGround = (_x: number, _z: number): number => 0;
const rig = new ThirdPersonRig(camera, scene, flatGround, { species: 'sapiens', gender: 'male' });
rig.setColliders([ground, obstacle]);
const AIM = Q.get('aim') === '1';
rig.setAiming(AIM);

// Fake player: orbit a 5m circle. Position is EYE height (feet + 1.66 for sapiens).
const EYE = 1.66;
const RADIUS = 5;
const playerPos = new THREE.Vector3();
const fakePlayer = (t: number) => {
  const ang = t * 0.55; // ~9s per lap
  playerPos.set(Math.cos(ang) * RADIUS, EYE, Math.sin(ang) * RADIUS);
  // yaw = tangent direction of travel; forward in this engine = (-sin, -cos),
  // velocity dir = (-sin(ang), cos(ang)) → solve so the body faces where it walks.
  const yaw = Math.atan2(Math.cos(ang), -Math.sin(ang)) + Math.PI;
  return yaw;
};

let started = false;
const SPEED = 4.0; // m/s — lands in the 'walk' band
const clock = new THREE.Clock();
let simT = 0;

(window as unknown as Record<string, unknown>).__tp = { rig, camera, playerPos };

const frame = () => {
  const dt = Math.min(clock.getDelta(), 0.05);
  simT += dt;
  const yaw = fakePlayer(simT);
  if (!started) {
    rig.enter(playerPos, yaw);
    started = true;
  }
  rig.update(dt, playerPos, yaw, 0, SPEED, true);
  renderer.render(scene, camera);
  info.textContent =
    `THIRD-PERSON HARNESS${AIM ? '  [AIM]' : ''}\nt=${simT.toFixed(1)}s  speed=${SPEED}m/s (walk)\n` +
    `body=${rig.body ? 'spawned' : 'loading'}  camDist=${camera.position.distanceTo(playerPos).toFixed(2)}m\n` +
    `cam=(${camera.position.x.toFixed(1)},${camera.position.y.toFixed(1)},${camera.position.z.toFixed(1)})`;
  (window as unknown as Record<string, unknown>).__tpReady = !!rig.body;
  requestAnimationFrame(frame);
};

// Optional deterministic warm-start so a screenshot at a fixed phase is stable.
const t0 = Number(Q.get('t'));
if (t0 > 0) {
  rig.enter(playerPos, fakePlayer(t0));
  started = true;
  simT = t0;
  // pump a few frames so the GLB has a chance to load before the first paint
  for (let i = 0; i < 30; i++) rig.update(0.016, playerPos, fakePlayer(simT), 0, SPEED, true);
}
frame();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
