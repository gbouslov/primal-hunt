import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RealisticAvatar } from '../entities/realistic-avatar';
import { ContactShadow } from '../entities/avatar-grounding';

/**
 * Isolated preview: /grounding.html — two identical avatars over a lit ground plane.
 * LEFT = no contact shadow (floats). RIGHT = ContactShadow under the feet (grounded).
 * Verifier shoots both halves to prove the grounding cue lands.
 */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x223040);
scene.fog = new THREE.Fog(0x223040, 60, 200);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(0, 1.9, 6.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.9, 0);
controls.enableDamping = true;
controls.update();

// Bright, slightly flat lighting so a soft directional shadow alone WOULD leave the
// feet ambiguous — exactly the case where a contact-shadow blob earns its keep.
// ?nosun strips the directional cast shadow entirely, isolating the contact cue (the
// in-game case where the shadow map is too soft/absent up close).
const noSun = new URLSearchParams(location.search).has('nosun');
scene.add(new THREE.HemisphereLight(0xcfe0f0, 0x46505a, 1.25));
const sun = new THREE.DirectionalLight(0xfff2dc, noSun ? 1.1 : 1.5);
sun.position.set(noSun ? 0 : 8, 16, noSun ? 0.1 : 6);
sun.castShadow = !noSun;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 40;
sun.shadow.camera.left = -8;
sun.shadow.camera.right = 8;
sun.shadow.camera.top = 8;
sun.shadow.camera.bottom = -8;
sun.shadow.bias = -0.0015;
scene.add(sun);

// Pale snowy ground — a bright floor is the hardest case for reading contact.
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

const GROUND_Y = 0;
const LEFT_X = -1.3;   // no shadow (floats)
const RIGHT_X = 1.3;   // with contact shadow (grounded)

const left = new RealisticAvatar({ species: 'sapiens', skinTone: 2 });
left.group.position.set(LEFT_X, GROUND_Y, 0);
scene.add(left.group);

const right = new RealisticAvatar({ species: 'sapiens', skinTone: 2 });
right.group.position.set(RIGHT_X, GROUND_Y, 0);
scene.add(right.group);

// Only the RIGHT avatar gets a contact shadow.
const shadow = new ContactShadow(scene);

// jump driver: lift the RIGHT avatar to prove the fade-on-air behaviour
let liftPhase = 0;
let doLift = false;
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyJ') doLift = !doLift;
});

function refreshInfo(): void {
  info.textContent =
    'contact-shadow grounding preview — LEFT: no shadow (floats)  RIGHT: ContactShadow (grounded)\n' +
    '[J] toggle jump on the RIGHT avatar (watch the shadow fade as it lifts)\n' +
    'drag orbit / wheel zoom';
}
refreshInfo();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

Object.assign(window as unknown as Record<string, unknown>, {
  __cam: camera,
  __controls: controls,
  __shadow: shadow,
  __setLift: (v: boolean) => { doLift = v; },
});

let last = performance.now();
let time = 0;
let fpsAcc = 0;
let fpsN = 0;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;
  if (dt > 0) { fpsAcc += 1 / dt; fpsN++; }

  liftPhase += dt;
  const lift = doLift ? Math.abs(Math.sin(liftPhase * 1.4)) * 1.1 : 0;
  right.group.position.y = GROUND_Y + lift;

  left.update(dt, time, 'idle', 0);
  right.update(dt, time, 'idle', 0);

  // Place the contact shadow under the RIGHT avatar's feet. feetY = actual body Y,
  // groundY = the terrain height under it — so it fades when the avatar jumps.
  shadow.place(RIGHT_X, GROUND_Y, 0, right.group.position.y);

  Object.assign(window as unknown as Record<string, number>, { __fps: fpsN ? fpsAcc / fpsN : 0 });

  controls.update();
  renderer.render(scene, camera);
});
