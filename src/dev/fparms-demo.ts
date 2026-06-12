import * as THREE from 'three';
import { FPRig, type RigState } from '../player/fp-rig';
import type { WeaponKind } from '../player/weapon-meshes';

// Isolated FP-arm preview: /fparms.html. Renders the real FPRig at the game's
// FOV-72 first-person framing so the arm geometry can be screenshot-verified
// without pointer lock / weapon-switch gating in the live game.
// window.__fparms.set('spear'|'atlatl'|'sling') swaps the held weapon.

const app = document.getElementById('app')!;
const info = document.getElementById('info')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NoToneMapping; // match engine.ts
renderer.toneMappingExposure = 0.78;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ab4d4); // steppe-sky blue, like the live shot

// FOV 72 / near 0.1 == the live first-person camera (engine.ts).
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 4000);
camera.position.set(0, 0, 0);

// Lighting tuned to the live world's late-afternoon sun + sky hemi (sky.ts values).
scene.add(new THREE.HemisphereLight(0xb9c9e2, 0x57503f, 1.0));
const sun = new THREE.DirectionalLight(0xfff0da, 2.2);
sun.position.set(-6, 5, 3); // raking from upper-left, like the live shot
scene.add(sun);

// A neutral ground plane far below so the arm reads against a real horizon.
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(200, 32).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x8a8472, roughness: 1 }),
);
ground.position.y = -2;
scene.add(ground);

const rig = new FPRig(camera, scene);
// Demo-only framing: lift + pull the rig group toward the camera so the WHOLE
// gripping arm (forearm + hand) sits in frame for inspection (applied per-frame
// in the loop; __fparms.setLift(false) restores the live-game framing).

let weapon: WeaponKind = 'spear';
let state: RigState = 'carry';
let lift = true; // demo framing lift (disable to match live-game framing)
const clock = new THREE.Clock();

function loop(): void {
  const dt = Math.min(clock.getDelta(), 0.05);
  rig.group.position.set(0, 0, 0);
  if (lift) rig.group.position.set(-0.06, 0.16, 0.12);
  rig.update(dt, state, 0, weapon, 0);
  info.textContent = `weapon: ${weapon} state: ${state}`;
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
loop();

(window as unknown as Record<string, unknown>).__fparms = {
  set(w: WeaponKind): void { weapon = w; },
  get(): WeaponKind { return weapon; },
  setState(s: RigState): void { state = s; },
  setLift(v: boolean): void { lift = v; },
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
