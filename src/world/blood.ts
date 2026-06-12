import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import type { Terrain } from './terrain';

// ---- tunables ---------------------------------------------------------------
const BURSTS = 6; // concurrent spray bursts (oldest recycled)
const PER_BURST = 200; // particle slots per burst (intensity uses 80-200)
const SPRAY_LIFE_MIN = 0.6; // s
const SPRAY_LIFE_MAX = 1.1;
const GRAVITY = 12.5; // m/s^2 — blood droplets fall heavy
const DROP_SIZE = 0.05; // m at age 0
const DECAL_MAX = 40; // ground splats (oldest recycled)
const DECAL_LIFE = 90; // s fade-out
const TRAIL_MAX = 80; // wounded-trail drips
const TRAIL_LIFE = 45;
const SNOW_H = 52; // splat snow ramp start — vivid-on-snow heuristic (h > 52)
const FOV_DEG = 72; // engine camera fov (point-size attenuation, same as weather)
const TINT_GRASS = [0.27, 0.02, 0.025] as const; // dark soaked-in red
const TINT_SNOW = [0.62, 0.05, 0.06] as const; // vivid arterial on snow
// --------------------------------------------------------------------------------

const SPRAY_VERT = /* glsl */ `
uniform float uTime;
uniform float uScale;
attribute vec3 aVel;
attribute float aBirth;
attribute float aLife;
attribute float aSeed;
varying vec2 vTA; // x = normalized age, y = near-camera fade
void main() {
  float t = uTime - aBirth;
  if (aLife <= 0.0 || t < 0.0 || t >= aLife) {
    vTA = vec2(1.0, 0.0); gl_PointSize = 0.0; gl_Position = vec4(2e9, 2e9, 2e9, 1.0); return;
  }
  vTA.x = t / aLife;
  vec3 p = position + aVel * t;
  p.y -= ${(GRAVITY * 0.5).toFixed(2)} * t * t;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vTA.y = smoothstep(0.3, 1.0, -mv.z); // don't pop droplets through the camera
  gl_PointSize = uScale * ${DROP_SIZE.toFixed(3)} * (0.55 + 0.9 * aSeed)
               * (1.0 - 0.35 * vTA.x) / max(-mv.z, 0.2);
  gl_Position = projectionMatrix * mv;
}
`;

const SPRAY_FRAG = /* glsl */ `
varying vec2 vTA;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.5, 1.0, r)) * (1.0 - smoothstep(0.55, 1.0, vTA.x)) * vTA.y;
  if (a < 0.02) discard;
  vec3 c = mix(vec3(0.46, 0.03, 0.04), vec3(0.11, 0.005, 0.01), vTA.x); // arterial -> dark
  gl_FragColor = vec4(c, a * 0.92);
}
`;

const DECAL_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uCam;
attribute float aBirth;
attribute float aLife;
attribute vec3 aTint;
varying vec2 vUv;
varying vec3 vTint;
varying float vA;
void main() {
  vUv = uv; vTint = aTint;
  float t = uTime - aBirth;
  float a = (aLife > 0.0 && t >= 0.0 && t < aLife)
          ? 1.0 - smoothstep(aLife * 0.45, aLife, t) : 0.0;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  a *= 1.0 - smoothstep(150.0, 190.0, distance(wp.xyz, uCam));
  vA = a;
  gl_Position = a <= 0.002 ? vec4(2e9, 2e9, 2e9, 1.0) : projectionMatrix * viewMatrix * wp;
}
`;

const DECAL_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec3 vTint;
varying float vA;
void main() {
  float a = texture2D(uMap, vUv).r * vA;
  if (a < 0.03) discard;
  gl_FragColor = vec4(vTint, a);
}
`;

/** Irregular splat alpha mask: soft core + satellite blobs + outlying droplets. */
function makeSplatTexture(rng: () => number): THREE.CanvasTexture {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const cx = cv.getContext('2d')!;
  cx.fillStyle = '#000';
  cx.fillRect(0, 0, S, S);
  const blob = (x: number, y: number, r: number, a: number): void => {
    const g = cx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.65, `rgba(255,255,255,${a * 0.8})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = g;
    cx.beginPath();
    cx.arc(x, y, r, 0, Math.PI * 2);
    cx.fill();
  };
  blob(S / 2, S / 2, S * 0.27, 1);
  for (let i = 0; i < 18; i++) { // lumpy edge
    const ang = rng() * Math.PI * 2, d = S * (0.12 + rng() * 0.18);
    blob(S / 2 + Math.cos(ang) * d, S / 2 + Math.sin(ang) * d, S * (0.05 + rng() * 0.1), 0.85);
  }
  for (let i = 0; i < 14; i++) { // flung droplets
    const ang = rng() * Math.PI * 2, d = S * (0.3 + rng() * 0.17);
    blob(S / 2 + Math.cos(ang) * d, S / 2 + Math.sin(ang) * d, S * (0.012 + rng() * 0.03), 0.9);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

interface InstAttrs { birth: THREE.InstancedBufferAttribute; life: THREE.InstancedBufferAttribute; tint: THREE.InstancedBufferAttribute }

function addInstAttrs(geo: THREE.BufferGeometry, max: number): InstAttrs {
  const mk = (n: number): THREE.InstancedBufferAttribute =>
    new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  const a = { birth: mk(1), life: mk(1), tint: mk(3) };
  geo.setAttribute('aBirth', a.birth);
  geo.setAttribute('aLife', a.life);
  geo.setAttribute('aTint', a.tint);
  return a;
}

// module-scope scratch — zero allocs after construction
const UP = new THREE.Vector3(0, 1, 0);
const FLAT_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const sD = new THREE.Vector3(), sV = new THREE.Vector3(), sN = new THREE.Vector3();
const sP = new THREE.Vector3(), sS = new THREE.Vector3();
const sQ = new THREE.Quaternion(), sQ2 = new THREE.Quaternion();
const sM = new THREE.Matrix4();

/** Blood VFX: pooled GPU spray bursts, fading ground splats, and a wounded-prey
 *  drip trail. Stateless GPU particle sim (origin + vel*t + gravity) — update()
 *  only advances uniforms, so per-frame cost is constant and allocation-free. */
export class BloodVFX {
  private sprayMat: THREE.ShaderMaterial;
  private decalMat: THREE.ShaderMaterial;
  private sprayPos: THREE.BufferAttribute;
  private sprayVel: THREE.BufferAttribute;
  private sprayBirth: THREE.BufferAttribute;
  private sprayLife: THREE.BufferAttribute;
  private spraySeed: THREE.BufferAttribute;
  private decals: THREE.InstancedMesh;
  private decalAttrs: InstAttrs;
  private trail: THREE.InstancedMesh;
  private trailAttrs: InstAttrs;
  private burstCursor = 0;
  private decalCursor = 0;
  private trailCursor = 0;
  private time = 0;
  private reduced = false;
  private rng = mulberry32(0xb100d);

  constructor(scene: THREE.Scene, private terrain: Terrain) {
    // --- spray points: BURSTS*PER_BURST slots, all simulated in the vertex shader
    const n = BURSTS * PER_BURST;
    const mkAttr = (k: number): THREE.BufferAttribute =>
      new THREE.BufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', (this.sprayPos = mkAttr(3))); // burst origin per particle
    geo.setAttribute('aVel', (this.sprayVel = mkAttr(3)));
    geo.setAttribute('aBirth', (this.sprayBirth = mkAttr(1)));
    geo.setAttribute('aLife', (this.sprayLife = mkAttr(1))); // 0 = dead slot
    geo.setAttribute('aSeed', (this.spraySeed = mkAttr(1)));
    this.sprayMat = new THREE.ShaderMaterial({
      vertexShader: SPRAY_VERT,
      fragmentShader: SPRAY_FRAG,
      uniforms: { uTime: { value: 0 }, uScale: { value: 1 } },
      transparent: true,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, this.sprayMat);
    points.frustumCulled = false; // positions are shader-generated
    points.renderOrder = 2;
    scene.add(points);

    // --- decals + trail: instanced quads sharing one material + splat mask
    this.decalMat = new THREE.ShaderMaterial({
      vertexShader: DECAL_VERT,
      fragmentShader: DECAL_FRAG,
      uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uMap: { value: makeSplatTexture(this.rng) } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true, // no z-fighting with the terrain
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mkMesh = (max: number): [THREE.InstancedMesh, InstAttrs] => {
      const g = new THREE.PlaneGeometry(1, 1);
      const attrs = addInstAttrs(g, max);
      const m = new THREE.InstancedMesh(g, this.decalMat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0; // grows to high-water mark, then ring-recycles
      m.frustumCulled = false;
      m.renderOrder = 1;
      scene.add(m);
      return [m, attrs];
    };
    [this.decals, this.decalAttrs] = mkMesh(DECAL_MAX);
    [this.trail, this.trailAttrs] = mkMesh(TRAIL_MAX);
  }

  /** Impact burst at `point`, cone-biased along `dir`. intensity 0..1 scales
   *  count (80-200), speed and spread. snowy=true also stamps a vivid stain. */
  /** Settings toggle: halve spray particle counts + skip ground decals. */
  setReduceBlood(on: boolean): void { this.reduced = on; }

  spray(point: THREE.Vector3, dir: THREE.Vector3, intensity: number, snowy = false): void {
    const k = THREE.MathUtils.clamp(intensity, 0, 1);
    const base = (this.burstCursor++ % BURSTS) * PER_BURST; // recycle oldest burst
    const count = Math.round((80 + 120 * k) * (this.reduced ? 0.5 : 1));
    sD.copy(dir);
    if (sD.lengthSq() < 1e-6) sD.set(0, 1, 0); else sD.normalize();
    const r = this.rng;
    for (let i = 0; i < PER_BURST; i++) {
      const j = base + i;
      if (i >= count) { this.sprayLife.setX(j, 0); continue; }
      this.sprayPos.setXYZ(j,
        point.x + (r() - 0.5) * 0.12, point.y + (r() - 0.5) * 0.12, point.z + (r() - 0.5) * 0.12);
      const spread = 0.9 + 1.6 * k;
      sV.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(2 * spread);
      sV.addScaledVector(sD, (1.5 + 4.5 * k) * (0.35 + r())); // exit-wound cone
      sV.y += 0.4 + 0.9 * r(); // slight arterial kick before gravity wins
      this.sprayVel.setXYZ(j, sV.x, sV.y, sV.z);
      this.sprayBirth.setX(j, this.time);
      this.sprayLife.setX(j, SPRAY_LIFE_MIN + (SPRAY_LIFE_MAX - SPRAY_LIFE_MIN) * r());
      this.spraySeed.setX(j, r());
    }
    for (const a of [this.sprayPos, this.sprayVel, this.sprayBirth, this.sprayLife, this.spraySeed]) {
      a.addUpdateRange(base * a.itemSize, PER_BURST * a.itemSize);
      a.needsUpdate = true;
    }
    if (snowy && !this.reduced) this.decal(point.x + sD.x * 0.7, point.z + sD.z * 0.7, 0.35 + 0.85 * k, true);
  }

  /** Circular splat on the ground, fades over 90s. snowy picks the vivid tint
   *  (defaults to the h > 52 snowline heuristic when omitted). */
  decal(x: number, z: number, sizeM: number, snowy?: boolean): void {
    if (this.reduced) return; // settings: skip ground decals when blood reduced
    const i = this.decalCursor++ % DECAL_MAX;
    this.decals.count = Math.min(this.decalCursor, DECAL_MAX);
    this.stamp(this.decals, this.decalAttrs, i, x, z, sizeM, DECAL_LIFE, snowy);
  }

  /** Small drip behind a wounded animal — call every ~2m of travel. 45s fade. */
  trailDrip(x: number, z: number): void {
    const i = this.trailCursor++ % TRAIL_MAX;
    this.trail.count = Math.min(this.trailCursor, TRAIL_MAX);
    this.stamp(this.trail, this.trailAttrs, i, x, z, 0.1 + this.rng() * 0.15, TRAIL_LIFE);
  }

  /** Advance shader time + camera uniforms. Zero allocations, ~constant cost. */
  update(dt: number, camPos: THREE.Vector3): void {
    this.time += dt;
    this.sprayMat.uniforms.uTime.value = this.time;
    // px-per-metre at 1m (same derivation as weather.ts; tracks resizes for free)
    this.sprayMat.uniforms.uScale.value =
      window.innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2)));
    this.decalMat.uniforms.uTime.value = this.time;
    (this.decalMat.uniforms.uCam.value as THREE.Vector3).copy(camPos);
  }

  /** Place one instanced splat: terrain height + 0.02, slope-aligned past 0.4. */
  private stamp(mesh: THREE.InstancedMesh, attrs: InstAttrs, i: number,
    x: number, z: number, size: number, life: number, snowy?: boolean): void {
    const h = this.terrain.height(x, z);
    sQ.setFromAxisAngle(UP, this.rng() * Math.PI * 2).multiply(FLAT_Q); // random spin, laid flat
    if (this.terrain.slope(x, z) >= 0.4) {
      const e = 1.5;
      sN.set((this.terrain.height(x - e, z) - this.terrain.height(x + e, z)) / (2 * e), 1,
             (this.terrain.height(x, z - e) - this.terrain.height(x, z + e)) / (2 * e)).normalize();
      sQ.premultiply(sQ2.setFromUnitVectors(UP, sN));
    }
    sM.compose(sP.set(x, h + 0.02, z), sQ, sS.set(size, size, size));
    mesh.setMatrixAt(i, sM);
    mesh.instanceMatrix.needsUpdate = true;
    const t = (snowy ?? h > SNOW_H) ? TINT_SNOW : TINT_GRASS;
    attrs.tint.setXYZ(i, t[0], t[1], t[2]);
    attrs.birth.setX(i, this.time);
    attrs.life.setX(i, life);
    attrs.tint.needsUpdate = attrs.birth.needsUpdate = attrs.life.needsUpdate = true;
  }
}
