import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Terrain } from '../world/terrain';
import { Camp } from '../world/camp';
import { MammothHerd } from '../entities/herd';
import { TribeMates, type TribeThreat } from '../game/tribe';

/** Isolated preview: /tribe.html — solo-hunt tribe-mates (tribe.ts) following a
 *  scripted player stub against a real MammothHerd. The main.ts wiring isn't
 *  applied here (it's documented in INTEGRATION-tribe.md); this harness constructs
 *  the systems directly and drives the four behaviours for verification shots.
 *    ?scene=follow|flank|panic|campfire   ?cam=iso|top|chase   ?run=1 (animate)
 *  Scripted player path is deterministic so screenshots reproduce. */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;
const Q = new URLSearchParams(location.search);
const SCENE = Q.get('scene') ?? 'follow';
const RUN = Q.get('run') === '1';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc4d6ea);
scene.fog = new THREE.Fog(0xc4d6ea, 120, 520);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 1200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxDistance = 400;

scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6b6053, 0.85));
const sun = new THREE.DirectionalLight(0xfff0da, 2.4);
sun.position.set(-35, 60, 25);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -60;
sun.shadow.camera.right = sun.shadow.camera.top = 60;
sun.shadow.camera.far = 220;
scene.add(sun);

const terrain = new Terrain();
scene.add(terrain.mesh);
new Camp(scene, terrain);

// Herd spawned near the camp so the scripted player can hunt it inside HUNT_RANGE.
const HERD_CENTER = { x: 8, z: -42 };
const herd = new MammothHerd(scene, terrain, { count: 5, spawnCenter: HERD_CENTER, seed: 7 });

// ---- player stub: a marker + scripted pose; the only state tribe.ts reads. ----
const player = {
  x: 3, z: 8, yaw: 0, crouched: false, engaged: false,
};
const marker = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.35, 1.0, 6, 12),
  new THREE.MeshStandardMaterial({ color: 0xffcf5e, emissive: 0x664400, emissiveIntensity: 0.4 }),
);
scene.add(marker);

const tribe = new TribeMates(scene, terrain, 'sapiens', { seed: 7, names: ['ZUMA', 'KETA'] });
const toasts: string[] = [];
tribe.onEvent((e) => {
  const line = e.type === 'shout' ? `${e.name}: ${e.line}` : `${e.name} ${e.type.toUpperCase()}`;
  toasts.unshift(line);
  toasts.length = Math.min(toasts.length, 5);
});

// scene setup — place the player where each behaviour reads clearly.
function setupScene(): void {
  if (SCENE === 'follow') { player.x = 20; player.z = 20; player.yaw = Math.PI; player.engaged = false; }
  else if (SCENE === 'flank') { player.x = 10; player.z = 18; player.yaw = 0; player.engaged = true; }
  else if (SCENE === 'panic') { player.x = 8; player.z = -38; player.yaw = 0; player.engaged = true; }
  else if (SCENE === 'campfire') { player.x = 3; player.z = 9; player.yaw = 0; player.engaged = false; }
}
setupScene();
// Warm follow: let the mates close into the 8-15m band before the orbit starts.
const FOLLOW_SETTLE = 4; // s of standing still so the band is readable in the shot

// For panic: drive member 0 into a CHARGE near the player by repeatedly damaging
// + crowding it. The herd's charger() reports it; mates scatter. Trample mate 0.
let panicArmed = false;

function camFor(): { pos: [number, number, number]; tgt: [number, number, number] } {
  // frame the player + mates tightly (avatars read), with the herd in the back.
  const cx = player.x, cz = player.z;
  const key = Q.get('cam') ?? 'iso';
  if (key === 'top') {
    // for flank, center on the player↔herd midpoint + pull high to read the fan-out.
    const mx = (player.x + HERD_CENTER.x) / 2, mz = (player.z + HERD_CENTER.z) / 2;
    return { pos: [mx, 78, mz + 1], tgt: [mx, 0, mz] };
  }
  if (key === 'chase') return { pos: [player.x, 4, player.z + 14], tgt: [player.x, 1.5, player.z - 10] };
  return { pos: [cx - 14, 16, cz + 18], tgt: [cx - 4, 1.0, cz - 6] }; // iso, steep human-scale
}
const cam = camFor();
camera.position.set(...cam.pos);
controls.target.set(...cam.tgt);
controls.update();

const clock = new THREE.Clock();
let t = 0;

function tickPlayer(dt: number): void {
  if (!RUN) return;
  t += dt;
  if (SCENE === 'follow') {
    // stand still first so mates settle into the band, then drift slowly so the
    // trailing read stays inside 8-15m (player slower than a mate's sprint).
    if (t > FOLLOW_SETTLE) {
      const tt = t - FOLLOW_SETTLE;
      player.x = 20 + Math.cos(tt * 0.25) * 10 - 10;
      player.z = 20 + Math.sin(tt * 0.25) * 10;
      player.yaw = tt * 0.25 + Math.PI / 2;
      player.crouched = Math.sin(tt * 0.6) > 0.5; // periodic crouch — mates mirror
    }
  }
}

function herdAccessors() {
  return {
    memberCount: () => 5,
    memberPos: (i: number) => {
      const w = herd.state()[i];
      return w ? { x: w[2], z: w[3] } : null;
    },
    isDead: (i: number) => herd.isDead(i),
    charger: (px: number, pz: number) => herd.charger(px, pz),
    takeDamage: (i: number, amt: number, dir: { x: number; z: number }) => herd.takeDamage(i, amt, dir),
  };
}

function frame(): void {
  const dt = Math.min(clock.getDelta(), 0.05);
  tickPlayer(dt);

  // player threat into the herd so it actually flees/charges (mirrors main.ts).
  const threats: TribeThreat[] = [{ x: player.x, z: player.z, id: 'self', fear01: player.engaged ? 0.6 : 0.2 }];
  for (const tt of tribe.herdThreats()) threats.push(tt);
  herd.setCamera(camera.position);
  herd.update(dt, t, threats);

  // panic scene: force a charge + trample once mates are in flank, for the shot.
  if (SCENE === 'panic' && RUN && t > 1.2 && !panicArmed) {
    panicArmed = true;
    tribe.trample(0); // KETA goes down (no permadeath)
  }

  tribe.update(dt, t, {
    px: player.x, pz: player.z, pyaw: player.yaw, playerCrouched: player.crouched,
    herd: herdAccessors(), celebrating: SCENE === 'campfire', playerEngaged: player.engaged,
  });
  if (SCENE === 'campfire' && RUN && Math.floor(t) % 3 === 0 && Math.floor(t) !== lastCheer) {
    lastCheer = Math.floor(t); tribe.cheer('FEAST!');
  }

  marker.position.set(player.x, terrain.height(player.x, player.z) + 1.0, player.z);
  // keep the iso/chase camera tracking the (moving) player so mates stay framed.
  const key = Q.get('cam') ?? 'iso';
  if (key === 'chase') {
    camera.position.set(player.x, terrain.height(player.x, player.z) + 4, player.z + 14);
    controls.target.set(player.x, 1.5, player.z - 10);
  } else if (key !== 'top' && RUN) {
    // aim at the centroid of player + mates so the whole group stays framed.
    const ms = tribe.playerStates();
    let gx = player.x, gz = player.z, n = 1;
    for (const s of ms) { gx += s.x; gz += s.z; n++; }
    gx /= n; gz /= n;
    camera.position.set(gx - 14, 16, gz + 18);
    controls.target.set(gx, 1.0, gz);
  }
  controls.update();
  renderer.render(scene, camera);

  const states = tribe.playerStates();
  info.textContent =
    `scene=${SCENE} run=${RUN ? 'on' : 'off'} t=${t.toFixed(1)}s\n` +
    `player (${player.x.toFixed(0)},${player.z.toFixed(0)}) crouch=${player.crouched} engaged=${player.engaged}\n` +
    states.map((s) => `${s.name}: (${s.x.toFixed(0)},${s.z.toFixed(0)}) anim=${s.anim}`).join('\n') +
    (toasts.length ? `\n--- toasts ---\n${toasts.join('\n')}` : '');
  requestAnimationFrame(frame);
}
let lastCheer = -1;

// warm a few frames so the herd settles + avatars resolve, then loop.
for (let i = 0; i < 5; i++) {
  herd.update(0.016, 0, [{ x: player.x, z: player.z, id: 'self', fear01: 0.2 }]);
}
frame();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

(window as unknown as Record<string, unknown>).__tribe = { tribe, herd, player };
