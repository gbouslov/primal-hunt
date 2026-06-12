import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, WORLD_SEED } from '../core/rng';

/** Cross-section of a lofted body part: ellipse (rx, ry) centred at (0, y, z). */
export interface Station {
  z: number;
  y: number;
  rx: number;
  ry: number;
}

const skinNoise = createNoise2D(mulberry32(WORLD_SEED + 4101));

/** Catmull-Rom resample of station list to `n` smooth stations (uniform param). */
function resample(stations: Station[], n: number): Station[] {
  const c1 = new THREE.CatmullRomCurve3(
    stations.map((s) => new THREE.Vector3(s.y, s.rx, s.z)), false, 'catmullrom', 0.5,
  );
  const c2 = new THREE.CatmullRomCurve3(
    stations.map((s) => new THREE.Vector3(s.ry, 0, 0)), false, 'catmullrom', 0.5,
  );
  const out: Station[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    c1.getPoint(t, a);
    c2.getPoint(t, b);
    out.push({ z: a.z, y: a.x, rx: Math.max(a.y, 0.01), ry: Math.max(b.x, 0.01) });
  }
  return out;
}

/**
 * Smooth closed hull swept along +Z through elliptical cross-sections, with
 * pole caps and a subtle organic noise displacement. Stations ordered front
 * (max z) to rear. UVs: u wraps the girth, v runs front-to-rear.
 */
export function loft(
  stations: Station[], rings: number, radial: number,
  uScale: number, vScale: number, bump = 0.018,
): THREE.BufferGeometry {
  const st = resample(stations, rings);
  const cols = radial + 1;
  const count = rings * cols + 2; // + front/rear pole
  const pos = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);

  for (let i = 0; i < rings; i++) {
    const { z, y, rx, ry } = st[i];
    const v = i / (rings - 1);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      const sx = Math.sin(th);
      const cy = Math.cos(th);
      const n = 1 + bump * skinNoise(sx * 1.8 + v * 5.0, cy * 1.8 - v * 4.0);
      const k = i * cols + j;
      pos[k * 3] = sx * rx * n;
      pos[k * 3 + 1] = y + cy * ry * n;
      pos[k * 3 + 2] = z;
      uv[k * 2] = (j / radial) * uScale;
      uv[k * 2 + 1] = v * vScale;
    }
  }
  const pF = rings * cols; // front pole
  const pR = pF + 1; // rear pole
  const f0 = st[0];
  const fL = st[rings - 1];
  pos[pF * 3] = 0; pos[pF * 3 + 1] = f0.y; pos[pF * 3 + 2] = f0.z + f0.ry * 0.4;
  pos[pR * 3] = 0; pos[pR * 3 + 1] = fL.y; pos[pR * 3 + 2] = fL.z - fL.ry * 0.4;
  uv[pF * 2] = 0.5; uv[pR * 2] = 0.5; uv[pR * 2 + 1] = vScale;

  const idx: number[] = [];
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * cols + j;
      const c = a + cols;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  for (let j = 0; j < radial; j++) {
    idx.push(pF, j + 1, j); // front cap faces +z
    const r0 = (rings - 1) * cols;
    idx.push(pR, r0 + j, r0 + j + 1); // rear cap faces -z
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  weldSeamNormals(geo, rings, cols);
  return geo;
}

/** Average the duplicated uv-seam vertex normals so lighting has no vertical line. */
function weldSeamNormals(geo: THREE.BufferGeometry, rings: number, cols: number): void {
  const n = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < rings; i++) {
    const a = i * cols;
    const b = a + cols - 1;
    const x = (n.getX(a) + n.getX(b)) / 2;
    const y = (n.getY(a) + n.getY(b)) / 2;
    const z = (n.getZ(a) + n.getZ(b)) / 2;
    n.setXYZ(a, x, y, z);
    n.setXYZ(b, x, y, z);
  }
  n.needsUpdate = true;
}

/**
 * Allocates an indexed tube (rings x radial + tip pole) whose positions are
 * (re)written by updateTube — used for tusks (once) and the trunk (per frame).
 */
export function makeTube(
  tubular: number, radial: number, uScale: number, vScale: number,
): THREE.BufferGeometry {
  const cols = radial + 1;
  const count = (tubular + 1) * cols + 1;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const uv = new Float32Array(count * 2);
  for (let i = 0; i <= tubular; i++) {
    for (let j = 0; j <= radial; j++) {
      const k = i * cols + j;
      uv[k * 2] = (j / radial) * uScale;
      uv[k * 2 + 1] = (i / tubular) * vScale;
    }
  }
  uv[(count - 1) * 2] = 0.5;
  uv[(count - 1) * 2 + 1] = vScale;
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

  const idx: number[] = [];
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * cols + j;
      const c = a + cols;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const tip = count - 1;
  const last = tubular * cols;
  for (let j = 0; j < radial; j++) idx.push(tip, last + j, last + j + 1);
  geo.setIndex(idx);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4); // generous, never recomputed
  geo.userData.tube = { tubular, radial };
  return geo;
}

const tV = new THREE.Vector3();
const tT = new THREE.Vector3();
const tA = new THREE.Vector3();
const tB = new THREE.Vector3();
const REF_X = new THREE.Vector3(1, 0, 0);
const REF_Y = new THREE.Vector3(0, 1, 0);

/** Rewrites tube positions + analytic normals along `curve` with radius(t). */
export function updateTube(
  geo: THREE.BufferGeometry,
  curve: THREE.Curve<THREE.Vector3>,
  radius: (t: number) => number,
): void {
  const { tubular, radial } = geo.userData.tube as { tubular: number; radial: number };
  const cols = radial + 1;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPoint(t, tV);
    curve.getTangent(t, tT).normalize();
    const ref = Math.abs(tT.x) > 0.93 ? REF_Y : REF_X;
    tA.crossVectors(tT, ref).normalize();
    tB.crossVectors(tT, tA);
    const r = radius(t);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const dx = tA.x * c + tB.x * s;
      const dy = tA.y * c + tB.y * s;
      const dz = tA.z * c + tB.z * s;
      const k = i * cols + j;
      pos.setXYZ(k, tV.x + dx * r, tV.y + dy * r, tV.z + dz * r);
      nor.setXYZ(k, dx, dy, dz);
    }
  }
  const tip = (tubular + 1) * cols;
  curve.getPoint(1, tV);
  curve.getTangent(1, tT).normalize();
  const rEnd = radius(1);
  pos.setXYZ(tip, tV.x + tT.x * rEnd, tV.y + tT.y * rEnd, tV.z + tT.z * rEnd);
  nor.setXYZ(tip, tT.x, tT.y, tT.z);
  pos.needsUpdate = true;
  nor.needsUpdate = true;
}

/**
 * Pillar leg segment, pivot at local origin extending down -Y.
 * Upper segments end in a joint ball; lower segments end in a broad flat foot.
 */
export function legGeometry(
  rTop: number, rBot: number, len: number, foot: boolean,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (foot) {
    const footH = 0.26;
    const shaft = new THREE.CylinderGeometry(rTop, rBot, len - footH, 18, 4);
    shaft.translate(0, -(len - footH) / 2, 0);
    parts.push(shaft);
    const f = new THREE.CylinderGeometry(rBot + 0.03, rBot + 0.08, footH, 18, 1);
    f.translate(0, -(len - footH / 2), 0);
    parts.push(f);
  } else {
    const shaft = new THREE.CylinderGeometry(rTop, rBot, len, 18, 4);
    shaft.translate(0, -len / 2, 0);
    parts.push(shaft);
    const knee = new THREE.SphereGeometry(rBot * 1.05, 14, 10);
    knee.translate(0, -len, 0);
    parts.push(knee);
  }
  const merged = mergeGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

/** Multiplies existing UVs — lets all parts share one fur texture transform. */
export function scaleUV(geo: THREE.BufferGeometry, su: number, sv: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
}

/** Bakes per-vertex guard-hair length (meters) consumed by the fur shell shader. */
export function bakeFurLen(
  geo: THREE.BufferGeometry,
  fn: (x: number, y: number, z: number) => number,
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const arr = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) arr[i] = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
  geo.setAttribute('furLen', new THREE.BufferAttribute(arr, 1));
}

/**
 * Bakes per-vertex RGB multipliers (AO, dorsal stripes, belly cream, markings)
 * into a `color` attribute. `out` starts at white; mutate it in the callback.
 * Materials consuming it must set `vertexColors: true`.
 */
export function bakeTint(
  geo: THREE.BufferGeometry,
  fn: (x: number, y: number, z: number, out: THREE.Color) => void,
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const arr = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.setRGB(1, 1, 1);
    fn(pos.getX(i), pos.getY(i), pos.getZ(i), c);
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}
