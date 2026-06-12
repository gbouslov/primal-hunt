import * as THREE from 'three';
import { Terrain } from '../world/terrain';
import { SkySystem } from '../world/sky';
import { Fauna, type FaunaThreat } from '../entities/fauna';
import { MammothHerd } from '../entities/herd';

/**
 * World-stories verification: /stories.html — real Terrain + SkySystem + Fauna
 * FSM + a mammoth herd staged ON the wolf den so the pack scavenges a fresh
 * carcass. Forces the aurora on. Exposes window.__stories for puppeteer:
 *   killMammoth()  — drop the nearest mammoth (stage a carcass)
 *   setPlayer(x,z,yaw) — move the "player" threat (defend / leave the kill)
 *   wolfModes()    — read each wolf's FSM mode + hasMeat (steal evidence)
 *   look(view)     — preset camera framings for the 4 story screenshots
 */
const app = document.getElementById('app')!;
const info = document.getElementById('info')!;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const terrain = new Terrain();
scene.add(terrain.mesh);
const sky = new SkySystem(scene, renderer);
sky.enableAurora(0, { force: true }); // verification: always show the curtain

const DEN = { x: 80, z: 380 };
// A distant herd (raven focus when no carcass); kept well clear of the steal staging.
const herd = new MammothHerd(scene, terrain, { count: 3, spawnCenter: { x: 130, z: -100 }, seed: 11 });
const fauna = new Fauna(scene, terrain);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 4000);

// A movable "player" threat the pack reacts to (defend the kill / walk away).
const player: FaunaThreat = { x: DEN.x - 30, z: DEN.z, id: 'self', yaw: 0, hp: 100 };

let killed = false;
function carcassPos(): THREE.Vector3 {
  const fc = fauna.carcassPosition(0); // deer[0] when staged dead
  if (fc) return fc;
  const mc = herd.carcassPosition(0);
  return mc ?? new THREE.Vector3(DEN.x, terrain.height(DEN.x, DEN.z), DEN.z);
}
const _aim = new THREE.Vector3();
function look(view: string): void {
  const t = carcassPos();
  if (view === 'aurora') {
    // Low, looking -Z + up so the horizon band fills the upper frame.
    const cx = DEN.x, cz = DEN.z + 60, cy = terrain.height(cx, cz) + 4;
    camera.position.set(cx, cy, cz);
    camera.fov = 62; _aim.set(cx, 220, cz - 700);
  } else if (view === 'ravens') {
    // Below + back from the carcass, looking up so the wheeling flock crosses the sky.
    camera.position.set(t.x + 4, t.y + 1.6, t.z + 24);
    camera.fov = 66; _aim.set(t.x, t.y + 22, t.z);
  } else { // converge / steal — low + near so carcass + ringing wolves both read
    camera.position.set(t.x + 7, t.y + 2.6, t.z + 7);
    camera.fov = 60; _aim.copy(t).add(new THREE.Vector3(0, 0.3, 0));
  }
  camera.updateProjectionMatrix();
  camera.lookAt(_aim);
}
look('converge');

interface Stories {
  killMammoth(): void;
  stageDeerKill(): void;
  setPlayer(x: number, z: number, yaw?: number): void;
  wolfModes(): { mode: string; hasMeat: boolean; x: number; z: number }[];
  look(view: string): void;
  lookWolf(idx: number): void;
  carcass(): { x: number; y: number; z: number } | null;
  ravenCount(): number;
  pause(on: boolean): void;
}
(window as unknown as { __stories: Stories }).__stories = {
  killMammoth() {
    herd.takeDamage(0, 9999, { x: 1, z: 0 });
    killed = true;
  },
  stageDeerKill() {
    // Drop deer[0] at the staging spot (a wolf-scale carcass that reads at frame
    // size) and ring the pack around it so the steal beat plays out fast + on-camera.
    const f = fauna as unknown as {
      deerM: { x: number; z: number; mode: string; deadT: number; hp: number; deer: { group: THREE.Object3D } }[];
      wolfM: { x: number; z: number; mode: string; cd: number; modeT: number; hasMeat: boolean; wolf: { group: THREE.Object3D } }[];
    };
    const sx = DEN.x, sz = DEN.z - 30; // off the world edge a touch
    f.deerM.forEach((dd, i) => { // clear live deer out of frame; deer[0] is the carcass
      if (i === 0) return;
      dd.x = -400; dd.z = -400; dd.mode = 'GRAZE';
      dd.deer.group.position.set(-400, terrain.height(-400, -400), -400);
    });
    const d = f.deerM[0];
    d.x = sx; d.z = sz; d.hp = 0; d.mode = 'DEAD'; d.deadT = 2; // already toppled (reads as a carcass)
    d.deer.group.position.set(sx, terrain.height(sx, sz), sz);
    f.wolfM.forEach((w, i) => { // ring them ~26 m out so the converge run is on camera
      const a = (i / f.wolfM.length) * Math.PI * 2;
      w.x = sx + Math.cos(a) * 26; w.z = sz + Math.sin(a) * 26;
      w.mode = 'ROAM'; w.cd = 0; w.modeT = 0; w.hasMeat = false;
      w.wolf.group.position.set(w.x, terrain.height(w.x, w.z), w.z);
    });
    killed = true;
  },
  setPlayer(x, z, yaw = 0) { player.x = x; player.z = z; player.yaw = yaw; },
  wolfModes() {
    // Read FSM state straight off the wire + private members via a tiny probe.
    const f = fauna as unknown as { wolfM: { mode: string; hasMeat: boolean; x: number; z: number }[] };
    return f.wolfM.map((w) => ({ mode: w.mode, hasMeat: w.hasMeat, x: w.x, z: w.z }));
  },
  look,
  lookWolf(idx) {
    const f = fauna as unknown as { wolfM: { x: number; z: number; yaw: number }[] };
    const w = f.wolfM[idx];
    if (!w) return;
    const y = terrain.height(w.x, w.z);
    const fx = Math.sin(w.yaw), fz = Math.cos(w.yaw);
    const rx = fz, rz = -fx; // wolf's right
    // The chunk rides at group-local (0, 0.62, 0.55) — its world point is the subject.
    const chunkX = w.x + fx * 0.55, chunkY = y + 0.62, chunkZ = w.z + fz * 0.55;
    // Stand off 4.2 m to the front-right, eye level, so the whole wolf + chunk read.
    camera.position.set(chunkX + rx * 3.4 + fx * 2.4, y + 0.9, chunkZ + rz * 3.4 + fz * 2.4);
    camera.fov = 42; camera.updateProjectionMatrix();
    camera.lookAt(chunkX, chunkY, chunkZ);
  },
  carcass() {
    const c = carcassPos();
    return { x: c.x, y: c.y, z: c.z };
  },
  ravenCount() {
    const s = fauna.scavengers as unknown as { mesh: { count: number } };
    return s.mesh.count;
  },
  pause(on) { paused = on; },
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();
let time = 0;
let paused = false;
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = paused ? 0 : Math.min((now - last) / 1000, 0.05);
  last = now;
  time += dt;
  const threats: FaunaThreat[] = [player];
  herd.update(dt, time, threats);
  fauna.update(dt, time, threats, herd.state());
  sky.update(camera.position);
  sky.updateAurora(time);
  // camera is fully scripted via look()/lookWolf() (camera.lookAt) — no controls.update()
  const modes = (window as unknown as { __stories: Stories }).__stories.wolfModes();
  const stealing = modes.filter((m) => m.mode === 'STEAL').length;
  const carrying = modes.filter((m) => m.hasMeat).length;
  info.textContent =
    `world-stories preview — kill staged: ${killed}\n` +
    `wolves: ${modes.map((m) => m.mode).join(', ')}\n` +
    `STEAL=${stealing} CARRY=${carrying} | aurora=${sky.auroraActive}`;
  renderer.render(scene, camera);
});
