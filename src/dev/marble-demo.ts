import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Isolated Marble / World Labs preview: /marble.html?view=spawn|ridge|ice|collider
 *
 * Static asset layout:
 * public/assets/worlds/marble/ice-valley-v001/
 * - manifest.json: world id, content hash, and future World Labs file names.
 * - anchors.json: named camera anchors for repeatable visual checks.
 * - splat.ksplat: future Gaussian splat export, intentionally absent today.
 * - pano.webp: future panorama/environment export, intentionally absent today.
 * - collider.glb: future collision proxy, intentionally absent today.
 *
 * This harness never imports production gameplay. Missing real assets are reported
 * in the overlay and console, while procedural placeholders keep the page usable.
 */

type Vec3Tuple = [number, number, number];

interface MarbleManifest {
  worldId: string;
  contentHash: string;
  expectedAssets?: Record<string, string>;
}

interface AnchorView {
  eye: Vec3Tuple;
  look: Vec3Tuple;
  label?: string;
}

interface AnchorBundle {
  worldId: string;
  views: Record<string, AnchorView>;
}

interface AssetStatus {
  key: string;
  url: string;
  ok: boolean;
}

interface MarbleApi {
  worldId: string;
  contentHash: string;
  fps: () => number;
  heightHash: () => string;
  sampleHeight: (x: number, z: number) => number;
  applyView: (name: string) => boolean;
  toggleSplat: (on: boolean) => boolean;
  toggleCollider: (on: boolean) => boolean;
}

const WORLD_ID = 'ice-valley-v001';
const ASSET_ROOT = `/assets/worlds/marble/${WORLD_ID}`;
const DEFAULT_MANIFEST: MarbleManifest = {
  worldId: WORLD_ID,
  contentHash: 'placeholder-no-worldlabs-assets-v001',
  expectedAssets: {
    splat: 'splat.ksplat',
    pano: 'pano.webp',
    collider: 'collider.glb',
  },
};
const DEFAULT_ANCHORS: AnchorBundle = {
  worldId: WORLD_ID,
  views: {
    spawn: { eye: [-18, 7, 28], look: [0, 2, 0], label: 'Valley floor placeholder' },
    ridge: { eye: [-52, 28, -42], look: [-8, 7, -4], label: 'Ridge asset framing' },
    ice: { eye: [34, 9, 46], look: [9, 1, 12], label: 'Frozen basin check' },
    collider: { eye: [0, 42, 72], look: [0, 0, 0], label: 'Top-down collider proxy' },
  },
};

const app = document.getElementById('app');
const info = document.getElementById('info');
if (!app || !info) throw new Error('marble.html is missing #app or #info');
const appEl = app;
const infoEl = info;

let fpsValue = 0;
let currentViewName = new URLSearchParams(location.search).get('view') ?? 'spawn';
let splatVisible = true;
let colliderVisible = false;

function proceduralHeight(x: number, z: number): number {
  const ridge = Math.sin(x * 0.035) * 4.2 + Math.cos(z * 0.028) * 3.8;
  const folded = Math.sin((x + z) * 0.055) * Math.cos((x - z) * 0.032) * 2.4;
  const valley = -9.5 * Math.exp(-((x * x) / 2300 + (z * z) / 1500));
  const basin = -2.8 * Math.exp(-(((x - 16) ** 2) / 820 + ((z - 18) ** 2) / 600));
  return ridge + folded + valley + basin;
}

function heightColor(height: number): THREE.Color {
  if (height < -5.6) return new THREE.Color(0x7f9fb2);
  if (height < -2.0) return new THREE.Color(0x9fb3b6);
  if (height < 2.5) return new THREE.Color(0x7f875f);
  if (height < 7.5) return new THREE.Color(0x778278);
  return new THREE.Color(0xd7ddd4);
}

function makeTerrain(size: number, segments: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  const colors: number[] = [];
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const y = proceduralHeight(x, z);
    const color = heightColor(y);
    positions.setY(i, y);
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function makeSplatProxy(baseGeometry: THREE.BufferGeometry): THREE.Mesh {
  const geometry = baseGeometry.clone();
  const positions = geometry.attributes.position;
  const colors: number[] = [];
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const y = positions.getY(i);
    positions.setY(i, y + 0.035);
    const cold = 0.5 + 0.5 * Math.sin(x * 0.12 + z * 0.05);
    const mineral = 0.5 + 0.5 * Math.cos(x * 0.04 - z * 0.11);
    colors.push(0.38 + cold * 0.26, 0.55 + mineral * 0.18, 0.68 + cold * 0.22);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Marble missing-splat color proxy';
  return mesh;
}

function makeHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function heightHash(): string {
  const samples: string[] = [];
  for (let z = -64; z <= 64; z += 16) {
    for (let x = -64; x <= 64; x += 16) {
      samples.push(proceduralHeight(x, z).toFixed(3));
    }
  }
  return makeHash(samples.join('|'));
}

async function fetchJson<T>(url: string, fallback: T): Promise<T> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return (await response.json()) as T;
  } catch (error) {
    console.warn(`[marble] using fallback for ${url}`, error);
    return fallback;
  }
}

async function checkAsset(key: string, relativePath: string): Promise<AssetStatus> {
  const url = `${ASSET_ROOT}/${relativePath}`;
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Range: 'bytes=0-0' },
    });
    const contentType = response.headers.get('content-type') ?? '';
    return { key, url, ok: response.ok && !contentType.includes('text/html') };
  } catch (error) {
    console.warn(`[marble] asset check failed for ${url}`, error);
    return { key, url, ok: false };
  }
}

function missingAssetReport(statuses: AssetStatus[]): string {
  const missing = statuses.filter((status) => !status.ok);
  if (missing.length === 0) return 'real asset checks: all expected files found';
  return `real asset checks: missing ${missing.map((status) => status.key).join(', ')}; using placeholders`;
}

function applyAnchor(camera: THREE.PerspectiveCamera, controls: OrbitControls, anchors: AnchorBundle, name: string): boolean {
  const view = anchors.views[name];
  if (!view) {
    console.warn(`[marble] unknown view "${name}"`);
    return false;
  }
  currentViewName = name;
  camera.position.set(...view.eye);
  controls.target.set(...view.look);
  controls.update();
  return true;
}

async function boot(): Promise<void> {
  const [manifest, anchors] = await Promise.all([
    fetchJson<MarbleManifest>(`${ASSET_ROOT}/manifest.json`, DEFAULT_MANIFEST),
    fetchJson<AnchorBundle>(`${ASSET_ROOT}/anchors.json`, DEFAULT_ANCHORS),
  ]);
  const expectedAssets = manifest.expectedAssets ?? DEFAULT_MANIFEST.expectedAssets ?? {};
  const statuses = await Promise.all(Object.entries(expectedAssets).map(([key, path]) => checkAsset(key, path)));

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  appEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fb7c3);
  scene.fog = new THREE.Fog(0x9fb7c3, 90, 310);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxDistance = 180;

  const sun = new THREE.DirectionalLight(0xfff0d0, 2.7);
  sun.position.set(-80, 120, 60);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xe6f6ff, 0x263124, 1.5));

  const terrainGeometry = makeTerrain(160, 128);
  const terrainMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  const terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
  terrain.name = 'Marble procedural height placeholder';
  scene.add(terrain);

  const splatProxy = makeSplatProxy(terrainGeometry);
  splatProxy.visible = splatVisible;
  scene.add(splatProxy);

  const colliderProxy = new THREE.LineSegments(
    new THREE.WireframeGeometry(terrainGeometry),
    new THREE.LineBasicMaterial({ color: 0x1d2932, transparent: true, opacity: 0.38 }),
  );
  colliderProxy.name = 'Marble missing-collider wire proxy';
  colliderProxy.visible = colliderVisible;
  scene.add(colliderProxy);

  const iceGeometry = new THREE.CircleGeometry(22, 96);
  iceGeometry.rotateX(-Math.PI / 2);
  const ice = new THREE.Mesh(
    iceGeometry,
    new THREE.MeshStandardMaterial({ color: 0x9ec8d6, roughness: 0.3, metalness: 0.0, transparent: true, opacity: 0.72 }),
  );
  ice.position.set(14, proceduralHeight(14, 14) + 0.04, 14);
  scene.add(ice);

  const viewNames = Object.keys(anchors.views);
  if (!applyAnchor(camera, controls, anchors, currentViewName)) {
    applyAnchor(camera, controls, anchors, 'spawn');
  }

  const api: MarbleApi = {
    worldId: manifest.worldId,
    contentHash: manifest.contentHash,
    fps: () => fpsValue,
    heightHash,
    sampleHeight: proceduralHeight,
    applyView: (name: string) => applyAnchor(camera, controls, anchors, name),
    toggleSplat: (on: boolean) => {
      splatVisible = on;
      splatProxy.visible = on;
      return splatProxy.visible;
    },
    toggleCollider: (on: boolean) => {
      colliderVisible = on;
      colliderProxy.visible = on;
      return colliderProxy.visible;
    },
  };
  (window as unknown as { __marble: MarbleApi }).__marble = api;

  window.addEventListener('keydown', (event) => {
    const numericView = viewNames[Number(event.key) - 1];
    if (numericView) api.applyView(numericView);
    if (event.key.toLowerCase() === 's') api.toggleSplat(!splatVisible);
    if (event.key.toLowerCase() === 'c') api.toggleCollider(!colliderVisible);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let last = performance.now();
  let acc = 0;
  let frames = 0;
  const report = missingAssetReport(statuses);
  if (statuses.some((status) => !status.ok)) console.info(`[marble] ${report}`, statuses);

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    acc += dt;
    frames++;
    if (acc >= 1) {
      fpsValue = Math.round(frames / acc);
      acc = 0;
      frames = 0;
    }
    controls.update();
    infoEl.textContent =
      `marble dev harness - ${api.worldId} @ ${api.contentHash}\n` +
      `${report}\n` +
      `asset root: ${ASSET_ROOT}/\n` +
      `view: ${currentViewName} (${viewNames.map((name, index) => `${index + 1} ${name}`).join(' / ')})\n` +
      `fps ${fpsValue} | heightHash ${api.heightHash()}\n` +
      `S splat proxy ${splatVisible ? 'on' : 'off'} | C collider proxy ${colliderVisible ? 'on' : 'off'} | drag orbit / wheel zoom\n` +
      `window.__marble: worldId, contentHash, fps(), heightHash(), sampleHeight(x,z), applyView(name), toggleSplat(on), toggleCollider(on)`;
    renderer.render(scene, camera);
  });
}

void boot();
