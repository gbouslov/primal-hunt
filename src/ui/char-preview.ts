// Live 3D character preview for the lobby — its OWN tiny WebGL renderer
// (never the game engine). Stone dais, flickering firelight, cool moon rim,
// slow turntable, party lineup with HTML name labels. dispose() fully tears
// down (cancelAnimationFrame + GPU resources) when the lobby closes.
//
// Character source: src/entities/caveman.ts when present (runtime dynamic
// import, see INTEGRATION-lobby2.md), else a built-in mannequin fallback.

import * as THREE from 'three';
import { Caveman } from '../entities/caveman';
import type { CavemanAppearance, Species } from '../net/protocol';
import { rungOfSpecies, type SpeciesId } from '../game/species-ladder';
import { SpeciesMorph } from '../entities/species-morph';

/** RealisticAvatar shape SpeciesMorph needs (a subset, kept structural so the
 *  mannequin/Caveman fallbacks — which lack `ready` — are simply skipped). */
interface Morphable { group: THREE.Group; ready?: Promise<void>; }

/** Apply per-species stature/fur/skull morph once a rigged avatar is loaded.
 *  No-op for the procedural Caveman / mannequin (no `ready`) — their geometry
 *  already encodes species proportions via caveman-parts BASE_CFG. */
async function applySpeciesMorph(fig: object, species: Species): Promise<void> {
  const m = fig as Morphable;
  if (!m.ready) return; // Caveman/mannequin — species baked into their geometry
  try {
    await m.ready;
    SpeciesMorph.apply(m as never, rungOfSpecies(species as SpeciesId));
  } catch { /* avatar dropped or morph unavailable — keep the base body */ }
}

// ---- appearance palettes (single source for UI swatches AND meshes) ----

// 5-step samples of caveman-parts.ts SKIN_RAMP lerps — swatch == rendered skin.
// Five hominins (mirrors src/entities/avatar-loader.ts SKIN_RAMPS exactly so the
// lobby chip == rigged-avatar skin for every species).
export const SKIN_RAMPS: Record<Species, readonly string[]> = {
  afarensis: ['#a07a56', '#8a6a4c', '#765a40', '#624a35', '#4d3a29'],
  erectus: ['#b08560', '#996f4f', '#855f43', '#6e4e37', '#583e2c'],
  heidelbergensis: ['#bd9168', '#a87c58', '#8e684a', '#74543c', '#5c422f'],
  neanderthal: ['#d09a78', '#b78566', '#9d6f54', '#845a42', '#6b4530'],
  sapiens: ['#d9a886', '#b98c6d', '#997155', '#7a553c', '#5a3a24'],
};
// Hexes mirror caveman-parts.ts HAIR (so chips match the mesh).
export const HAIR_DEFS: readonly { id: 'black' | 'brown' | 'red' | 'grey'; hex: string }[] = [
  { id: 'black', hex: '#241a12' },
  { id: 'brown', hex: '#4a3322' },
  { id: 'red', hex: '#7a4326' },
  { id: 'grey', hex: '#8a8378' },
];
export const WARPAINTS: readonly { id: 'none' | 'ochre' | 'ash'; label: string; color: string | null }[] = [
  { id: 'none', label: 'NONE', color: null },
  { id: 'ochre', label: 'OCHRE', color: '#b4562b' },
  { id: 'ash', label: 'ASH', color: '#c9c2b6' },
];

// ---- avatar factory (swappable) ----
// All character sources share one interface: realistic-avatar (RPM GLBs,
// preferred, probed via runtime dynamic import so its absence never breaks
// tsc/build) → procedural Caveman (static import, always available) →
// built-in mannequin if a ctor throws. An integrator can also inject a ctor
// directly with setAvatarCtor().

interface AvatarLike {
  group: THREE.Group;
  update(dt: number, time: number, anim: string, speed01: number): void;
}
type AvatarCtor = new (appearance: CavemanAppearance) => AvatarLike;

let avatarCtor: AvatarCtor | null | undefined; // undefined = not probed yet

/** Inject the preferred avatar class explicitly (e.g. from main.ts). */
export function setAvatarCtor(ctor: AvatarCtor): void { avatarCtor = ctor; }

async function probeAvatar(): Promise<AvatarCtor | null> {
  if (avatarCtor !== undefined) return avatarCtor;
  try {
    // variable specifier keeps tsc/Vite from resolving at build time
    const spec = '../entities/realistic-avatar.ts';
    const mod = (await import(/* @vite-ignore */ `${spec}`)) as Record<string, unknown>;
    const found = ['RealisticAvatar', 'Avatar', 'default']
      .map((n) => mod[n]).find((v) => typeof v === 'function');
    avatarCtor = (found as AvatarCtor | undefined) ?? null;
  } catch { avatarCtor = null; /* module absent — Caveman remains the source */ }
  return avatarCtor;
}

// ---- mannequin fallback ----

const std = (color: string, rough = 0.85): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });

function limb(mat: THREE.Material, r: number, len: number, x: number, y: number, tiltZ = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), mat);
  m.position.set(x, y, 0);
  m.rotation.z = tiltZ;
  m.castShadow = true;
  return m;
}

function buildMannequin(a: CavemanAppearance): AvatarLike {
  const g = new THREE.Group();
  const skin = std(SKIN_RAMPS[a.species][Math.min(4, Math.max(0, a.skinTone | 0))] ?? '#b67e52');
  const stocky = a.species === 'neanderthal';
  g.add(limb(skin, 0.085, 0.5, -0.11, 0.47), limb(skin, 0.085, 0.5, 0.11, 0.47)); // legs
  g.add(limb(skin, stocky ? 0.21 : 0.18, 0.46, 0, 1.08)); // torso
  g.add(limb(skin, 0.06, 0.46, -0.27, 1.04, 0.14), limb(skin, 0.06, 0.46, 0.27, 1.04, -0.14)); // arms
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), skin);
  head.position.y = 1.6;
  head.castShadow = true;
  const hairHex = HAIR_DEFS.find((h) => h.id === a.hairColor)?.hex ?? HAIR_DEFS[0].hex;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 10), std(hairHex, 0.95));
  hair.position.y = 1.65;
  hair.scale.set(1, 0.78, 1);
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.24), std('#574531', 0.95));
  cloth.position.y = 0.78;
  g.add(head, hair, cloth);
  const paint = WARPAINTS.find((w) => w.id === a.warpaint)?.color;
  if (paint) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.045, 0.02), std(paint, 0.7));
    band.position.set(0, 1.22, stocky ? 0.2 : 0.175);
    band.rotation.z = 0.18;
    g.add(band);
  }
  g.scale.setScalar(a.gender === 'female' ? 0.94 : 1);
  if (stocky) g.scale.x *= 1.14, g.scale.y *= 0.95;
  const phase = Math.random() * Math.PI * 2;
  return {
    group: g,
    update: (_dt, time) => {
      g.position.y = Math.sin(time * 1.5 + phase) * 0.012; // breathing bob
      g.rotation.x = Math.sin(time * 0.7 + phase) * 0.01;
    },
  };
}

// ---- the preview pane ----

export type PreviewMember = { id: string; name: string; you?: boolean; appearance: CavemanAppearance };

type Slot = { fig: AvatarLike; key: string; label: HTMLDivElement; base: THREE.Vector3 };

export class CharPreview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  private readonly turntable = new THREE.Group();
  private readonly labels: HTMLDivElement;
  private readonly slots = new Map<string, Slot>();
  private members: PreviewMember[] = [];
  private readonly fire: THREE.PointLight;
  private readonly embers: THREE.Points;
  private readonly ro: ResizeObserver;
  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private userYaw = 0; // drag-applied rotation, decays back toward sway
  private spinVel = 0; // rad/s from drag release (inertia)
  private dragging = false;
  private lastDragT = 0; // last interaction, ms — sway resumes 2s after

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.domElement.className = 'ph-pv-canvas';
    this.labels = document.createElement('div');
    this.labels.className = 'ph-pv-labels';
    host.append(this.renderer.domElement, this.labels);

    // Drag-to-spin: horizontal pointer drag rotates the dais with inertia.
    const cv = this.renderer.domElement;
    cv.style.cursor = 'grab';
    cv.style.touchAction = 'pan-y'; // keep vertical page scroll on mobile
    let prevX = 0;
    cv.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.spinVel = 0;
      prevX = e.clientX;
      this.lastDragT = performance.now();
      cv.setPointerCapture(e.pointerId);
      cv.style.cursor = 'grabbing';
    });
    cv.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - prevX;
      prevX = e.clientX;
      this.userYaw += dx * 0.011;
      this.spinVel = dx * 0.011 * 60; // latest velocity wins (rad/s at 60fps scale)
      this.lastDragT = performance.now();
    });
    const endDrag = () => {
      this.dragging = false;
      cv.style.cursor = 'grab';
    };
    cv.addEventListener('pointerup', endDrag);
    cv.addEventListener('pointercancel', endDrag);

    this.camera.position.set(0, 1.65, 5.1);
    this.camera.lookAt(0, 1.0, 0);
    this.scene.add(this.turntable);
    // Initial orientation — start from zero so the sway loop governs facing.
    this.turntable.rotation.y = 0;

    // stone dais + buried ring
    const dais = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 2.75, 0.34, 26, 1),
      std('#3a3f45', 0.95),
    );
    dais.position.y = -0.17;
    dais.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.3, 0.16, 26), std('#23262b', 1));
    ring.position.y = -0.3;
    this.turntable.add(dais, ring);

    // warm firelight key (flickers) + visible coals + cool moon rim
    this.fire = new THREE.PointLight('#ff9a4a', 11, 0, 1.8);
    this.fire.position.set(1.7, 0.85, 1.9);
    this.fire.castShadow = true;
    this.fire.shadow.mapSize.set(512, 512);
    const coals = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshStandardMaterial({ color: '#1a0c04', emissive: '#c96f2e', emissiveIntensity: 2.4 }),
    );
    coals.position.set(1.7, 0.06, 1.9);
    coals.scale.y = 0.45;
    const moon = new THREE.DirectionalLight('#9fb8c8', 2.8);
    moon.position.set(-3.5, 4.5, -3.5);
    const fill = new THREE.HemisphereLight('#2b3a48', '#10100c', 0.9);
    this.scene.add(this.fire, coals, moon, fill);

    // drifting embers above the coals
    const n = 26;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.seedEmber(pos, i);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.embers = new THREE.Points(geo, new THREE.PointsMaterial({
      color: '#ffb066', size: 0.035, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.scene.add(this.embers);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    void probeAvatar().then((ctor) => {
      // upgrade mannequins to real avatars once a character module is available
      if (ctor && !this.disposed) this.rebuildAll();
    });
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Full lineup, self first; lobby calls this on every roster/appearance change. */
  setParty(members: PreviewMember[]): void {
    this.members = members.slice(0, 8);
    const live = new Set(this.members.map((m) => m.id));
    for (const [id, s] of this.slots) if (!live.has(id)) this.dropSlot(id, s);
    this.members.forEach((m, i) => {
      const key = JSON.stringify(m.appearance) + m.name;
      let s = this.slots.get(m.id);
      if (s && s.key !== key) { this.dropSlot(m.id, s); s = undefined; }
      if (!s) {
        const fig = this.makeFigure(m.appearance);
        fig.group.traverse((o) => { o.castShadow = true; });
        const label = document.createElement('div');
        label.className = `ph-pv-name${m.you ? ' is-you' : ''}`;
        label.textContent = m.you ? `${m.name} · YOU` : m.name;
        this.labels.append(label);
        this.turntable.add(fig.group);
        s = { fig, key, label, base: new THREE.Vector3() };
        this.slots.set(m.id, s);
      }
      // lineup: self centered, others alternating left/right along a shallow arc
      const x = i === 0 ? 0 : (i % 2 ? -1 : 1) * 0.72 * Math.ceil(i / 2);
      s.base.set(x, 0, -0.18 * x * x * 0.45);
      s.fig.group.position.copy(s.base);
      s.fig.group.rotation.y = -x * 0.13; // face gently inward
    });
    // pull the camera back as the tribe grows
    const span = Math.ceil((this.members.length - 1) / 2) * 0.72;
    this.camera.position.set(0, 1.65, 5.1 + span * 0.95);
    this.camera.lookAt(0, 1.0, 0);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.remove();
  }

  // ---- internals ----

  private makeFigure(a: CavemanAppearance): AvatarLike {
    const Ctor: AvatarCtor = avatarCtor ?? Caveman;
    try {
      const fig = new Ctor(a);
      void applySpeciesMorph(fig, a.species); // per-species stature/fur/skull on RPM bodies
      return fig;
    } catch { return buildMannequin(a); }
  }

  private rebuildAll(): void {
    for (const [id, s] of this.slots) this.dropSlot(id, s);
    this.setParty(this.members);
  }

  private dropSlot(id: string, s: Slot): void {
    this.turntable.remove(s.fig.group);
    s.fig.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    s.label.remove();
    this.slots.delete(id);
  }

  private seedEmber(pos: Float32Array, i: number): void {
    pos[i * 3] = 1.7 + (Math.random() - 0.5) * 0.3;
    pos[i * 3 + 1] = Math.random() * 1.6;
    pos[i * 3 + 2] = 1.9 + (Math.random() - 0.5) * 0.3;
  }

  private readonly frame = (): void => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const t = now / 1000;

    // Drag inertia: velocity carries after release, friction bleeds it off.
    if (!this.dragging && Math.abs(this.spinVel) > 0.001) {
      this.userYaw += this.spinVel * dt;
      this.spinVel *= Math.exp(-dt * 3.2);
    }
    const sinceDrag = (now - this.lastDragT) / 1000;
    // Idle sway resumes 2s after the last touch; userYaw relaxes home with it.
    const swayIn = this.lastDragT === 0 ? 1 : Math.min(1, Math.max(0, (sinceDrag - 2) / 1.5));
    if (swayIn > 0 && !this.dragging) this.userYaw *= Math.exp(-dt * 1.6 * swayIn);
    const sway = this.members.length <= 1 ? Math.sin(t * 0.35) * 0.17 : Math.sin(t * 0.22) * 0.14;
    this.turntable.rotation.y = sway * swayIn + this.userYaw;

    this.fire.intensity = 11 * (0.82 + 0.18 * Math.sin(t * 11) * Math.sin(t * 5.3) + 0.1 * Math.sin(t * 23));
    const pos = this.embers.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let y = pos.getY(i) + dt * (0.35 + (i % 5) * 0.07);
      if (y > 1.7) { this.seedEmber(pos.array as Float32Array, i); y = 0.05; }
      pos.setY(i, y);
      pos.setX(i, pos.getX(i) + Math.sin(t * 2 + i) * dt * 0.05);
    }
    pos.needsUpdate = true;

    for (const s of this.slots.values()) s.fig.update(dt, t, 'idle', 0);
    this.placeLabels();
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.frame);
  };

  private readonly v = new THREE.Vector3();
  private placeLabels(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    for (const s of this.slots.values()) {
      s.fig.group.getWorldPosition(this.v);
      this.v.y += 2.05;
      this.v.project(this.camera);
      const x = (this.v.x * 0.5 + 0.5) * w, y = (-this.v.y * 0.5 + 0.5) * h;
      s.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      s.label.style.opacity = this.v.z < 1 ? '1' : '0';
    }
  }

  private resize(): void {
    const w = Math.max(2, this.host.clientWidth), h = Math.max(2, this.host.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }
}
