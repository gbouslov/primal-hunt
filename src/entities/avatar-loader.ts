import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { Species } from '../net/protocol';
import type { CavemanAppearance, Gender } from './caveman-parts';

// Loading + caching for Ready Player Me avatar bodies and animation clips.
// Bodies were salvaged from RPM's public GitHub repos (service shut down
// 2026-01-31, see ASSETS.md §6); clips are the official RPM animation library.
// All rigs share the same Mixamo-style bone names, so clips bind directly.

const BASE = '/assets/avatars';
const loader = new GLTFLoader();

export type LocoAnim = 'idle' | 'walk' | 'run';

interface BodyDef {
  url: string;
  /** Approx mid albedo of the body texture — skin tints are relative to this. */
  baseSkin: string;
}

// Three salvaged full-body avatars; skinTone/species pick + tint stretch them
// into the 2 species x 2 genders x 5 tones appearance space.
const BODIES: Record<string, BodyDef> = {
  m_a: { url: `${BASE}/bodies/sapiens_m_a.glb`, baseSkin: '#d9a886' },
  m_b: { url: `${BASE}/bodies/sapiens_m_b.glb`, baseSkin: '#d9a886' },
  f_a: { url: `${BASE}/bodies/sapiens_f_a.glb`, baseSkin: '#d9a886' },
};

const CLIPS: Record<Gender, Record<LocoAnim, string>> = {
  male: {
    idle: `${BASE}/anims/M_Standing_Idle_001.glb`,
    walk: `${BASE}/anims/M_Walk_001.glb`,
    run: `${BASE}/anims/M_Run_001.glb`,
  },
  female: {
    idle: `${BASE}/anims/F_Standing_Idle_001.glb`,
    walk: `${BASE}/anims/F_Walk_002.glb`,
    run: `${BASE}/anims/F_Run_001.glb`,
  },
};

// Mirrors src/ui/char-preview.ts SKIN_RAMPS so lobby chips match the mesh.
// Five hominins — early rungs run darker/earthier (full fur, deep stoop), the
// modern rungs lean lighter. Tones echo species-morph PRESETS skin anchors.
const SKIN_RAMPS: Record<Species, readonly string[]> = {
  afarensis: ['#a07a56', '#8a6a4c', '#765a40', '#624a35', '#4d3a29'],
  erectus: ['#b08560', '#996f4f', '#855f43', '#6e4e37', '#583e2c'],
  heidelbergensis: ['#bd9168', '#a87c58', '#8e684a', '#74543c', '#5c422f'],
  neanderthal: ['#d09a78', '#b78566', '#9d6f54', '#845a42', '#6b4530'],
  sapiens: ['#d9a886', '#b98c6d', '#997155', '#7a553c', '#5a3a24'],
};

// Mirrors caveman-parts HAIR hexes.
const HAIR_HEX: Record<string, string> = {
  black: '#241a12', brown: '#4a3322', red: '#7a4326', grey: '#8a8378',
};

const gltfCache = new Map<string, Promise<GLTF>>();

const loadGltf = (url: string): Promise<GLTF> => {
  let p = gltfCache.get(url);
  if (!p) {
    p = loader.loadAsync(url);
    gltfCache.set(url, p);
  }
  return p;
};

export interface BodyPick { def: BodyDef; key: string; }

// Stockier/archaic hominins read better off the heavier m_b base; the slender
// rungs use m_a. (Only three salvaged RPM bodies exist — species breadth/stature
// comes from SpeciesMorph + per-species rig scale, not from distinct GLBs.)
const HEAVY_BODY: ReadonlySet<Species> = new Set<Species>(['afarensis', 'erectus', 'neanderthal']);

/** Female -> f_a; male heavy/archaic species or dark tones -> m_b; else m_a. */
export const pickBody = (a: Required<CavemanAppearance>): BodyPick => {
  const key = a.gender === 'female' ? 'f_a'
    : HEAVY_BODY.has(a.species) || a.skinTone >= 3 ? 'm_b' : 'm_a';
  return { def: BODIES[key], key };
};

export const loadBody = (a: Required<CavemanAppearance>): Promise<GLTF> =>
  loadGltf(pickBody(a).def.url);

const clipCache = new Map<Gender, Promise<Record<LocoAnim, THREE.AnimationClip>>>();

export const loadClipSet = (g: Gender): Promise<Record<LocoAnim, THREE.AnimationClip>> => {
  let p = clipCache.get(g);
  if (!p) {
    const names: LocoAnim[] = ['idle', 'walk', 'run'];
    p = Promise.all(names.map((n) => loadGltf(CLIPS[g][n]))).then((gltfs) => {
      const out = {} as Record<LocoAnim, THREE.AnimationClip>;
      names.forEach((n, i) => {
        const clip = gltfs[i].animations[0].clone();
        // RPM locomotion clips carry root motion in the Hips position track —
        // strip all position tracks so clips play in place (game moves the group).
        clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.position'));
        out[n] = clip;
      });
      return out;
    });
    clipCache.set(g, p);
  }
  return p;
};

/**
 * Multiplicative tint that maps the body texture's base skin to the ramp tone.
 * Applied via material.color (texture * color), so darker tones come free and
 * lighter tones are capped to avoid blowing out the albedo.
 */
export const skinTint = (a: Required<CavemanAppearance>): THREE.Color => {
  const target = new THREE.Color(SKIN_RAMPS[a.species][a.skinTone]);
  const base = new THREE.Color(pickBody(a).def.baseSkin);
  return new THREE.Color(
    Math.min(1.15, target.r / Math.max(base.r, 0.01)),
    Math.min(1.15, target.g / Math.max(base.g, 0.01)),
    Math.min(1.15, target.b / Math.max(base.b, 0.01)),
  );
};

export const hairTint = (a: Required<CavemanAppearance>): THREE.Color =>
  new THREE.Color(HAIR_HEX[a.hairColor] ?? HAIR_HEX.black);
