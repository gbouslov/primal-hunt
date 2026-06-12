import * as THREE from 'three';
import type { Station } from './mammoth-geo';

// Static rig data for the woolly mammoth body — pure constants, no runtime state.
// Silhouette: high shoulder hump, back sloping to lower hindquarters. +Z = forward.

export const TORSO: Station[] = [
  { z: 1.55, y: 2.40, rx: 0.30, ry: 0.38 },
  { z: 1.35, y: 2.38, rx: 0.62, ry: 0.80 },
  { z: 1.05, y: 2.32, rx: 0.88, ry: 1.06 },
  { z: 0.60, y: 2.30, rx: 1.00, ry: 1.16 }, // hump apex (top ~3.46 m)
  { z: 0.05, y: 2.20, rx: 1.05, ry: 1.04 },
  { z: -0.65, y: 2.14, rx: 1.00, ry: 1.00 },
  { z: -1.25, y: 2.08, rx: 0.86, ry: 0.86 },
  { z: -1.70, y: 2.02, rx: 0.62, ry: 0.66 },
  { z: -1.98, y: 1.98, rx: 0.30, ry: 0.34 },
];
// Head local (pivot = neck base): domed crown, face dropping to the trunk root.
export const HEAD: Station[] = [
  { z: -0.15, y: 0.10, rx: 0.22, ry: 0.26 },
  { z: 0.10, y: 0.22, rx: 0.46, ry: 0.55 },
  { z: 0.42, y: 0.28, rx: 0.52, ry: 0.56 }, // dome apex
  { z: 0.72, y: 0.18, rx: 0.46, ry: 0.50 },
  { z: 0.98, y: -0.02, rx: 0.37, ry: 0.42 },
  { z: 1.16, y: -0.24, rx: 0.30, ry: 0.32 },
  { z: 1.28, y: -0.42, rx: 0.22, ry: 0.24 },
  { z: 1.34, y: -0.52, rx: 0.12, ry: 0.13 },
];
export const HEAD_PIVOT = new THREE.Vector3(0, 2.62, 1.45);

export const TRUNK_REST = [
  new THREE.Vector3(0, -0.30, 1.10),
  new THREE.Vector3(0, -0.72, 1.38),
  new THREE.Vector3(0, -1.30, 1.50),
  new THREE.Vector3(0, -1.85, 1.42),
  new THREE.Vector3(0, -2.30, 1.18),
];
export const TRUNK_CURL = [
  TRUNK_REST[0],
  new THREE.Vector3(0, -0.70, 1.44),
  new THREE.Vector3(0, -1.10, 1.60),
  new THREE.Vector3(0, -0.95, 1.75),
  new THREE.Vector3(0, -0.95, 1.30), // tip tucked toward mouth
];
export const TRUNK_W = [0, 0.15, 0.55, 0.85, 1];
export const trunkRadius = (t: number): number =>
  THREE.MathUtils.lerp(0.28, 0.08, Math.pow(t, 0.85));

export const TUSK = [
  new THREE.Vector3(0.24, -0.42, 1.10),
  new THREE.Vector3(0.38, -0.92, 1.42),
  new THREE.Vector3(0.52, -1.30, 1.88),
  new THREE.Vector3(0.50, -1.10, 2.38), // out + down, then sweeping up
  new THREE.Vector3(0.34, -0.62, 2.62),
  new THREE.Vector3(0.20, -0.30, 2.60), // tips curl up and inward (spiral)
];
export const tuskRadius = (t: number): number => 0.13 * (1 - 0.8 * t);

export const TAIL = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, -0.35, -0.30),
  new THREE.Vector3(0, -0.85, -0.38),
  new THREE.Vector3(0, -1.25, -0.30),
];

export interface LegCfg { x: number; y: number; z: number; up: number; lo: number; hind: boolean; ph: number; }
// Lateral-sequence WALK (the heavy elephant gait): one foot lands at a time in the
// order LH, LF, RH, RF — evenly spaced a quarter-cycle apart. Reads far weightier
// than a diagonal trot. ph is in radians (fraction × 2π).
const TAU = Math.PI * 2;
export const LEGS: LegCfg[] = [
  { x: 0.55, y: 2.15, z: 1.05, up: 1.08, lo: 1.07, hind: false, ph: 0.25 * TAU }, // LF
  { x: -0.55, y: 2.15, z: 1.05, up: 1.08, lo: 1.07, hind: false, ph: 0.75 * TAU }, // RF
  { x: 0.52, y: 2.02, z: -1.30, up: 0.98, lo: 1.04, hind: true, ph: 0.0 * TAU }, // LH
  { x: -0.52, y: 2.02, z: -1.30, up: 0.98, lo: 1.04, hind: true, ph: 0.5 * TAU }, // RH
];
