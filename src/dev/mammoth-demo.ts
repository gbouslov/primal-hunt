import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Mammoth } from '../entities/mammoth';

/** Isolated preview: /mammoth.html — mammoth walking in place on a flat pad. */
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
scene.background = new THREE.Color(0xb8cfe6); // cold steppe sky
scene.fog = new THREE.Fog(0xb8cfe6, 60, 220);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(6.5, 3.4, 8.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.9, 0);
controls.enableDamping = true;
controls.maxDistance = 60;
controls.update();

scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x6b6053, 0.85));
const sun = new THREE.DirectionalLight(0xfff0da, 2.4);
sun.position.set(35, 50, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -9;
sun.shadow.camera.right = sun.shadow.camera.top = 9;
sun.shadow.camera.far = 120;
sun.shadow.bias = -0.0006;
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(120, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x77705a, roughness: 1 }),
);
ground.receiveShadow = true;
scene.add(ground);

const mammoth = new Mammoth();
scene.add(mammoth.group);

let speed = 0.35;
let curl = 0;
window.addEventListener('keydown', (e) => {
  if (e.code === 'ArrowUp') speed = Math.min(1, speed + 0.1);
  if (e.code === 'ArrowDown') speed = Math.max(0, speed - 0.1);
  if (e.code === 'KeyC') curl = curl > 0.5 ? 0 : 1;
  refreshInfo();
});

function refreshInfo(): void {
  info.textContent =
    `mammoth preview — drag orbit / wheel zoom\n` +
    `ArrowUp/Down speed01: ${speed.toFixed(2)} (0 idle, 0.35 walk, 1 charge)\n` +
    `C toggle trunk curl: ${curl}`;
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
  mammoth.update(dt, time, speed, curl);
  controls.update();
  renderer.render(scene, camera);
});
