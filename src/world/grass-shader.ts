import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { mulberry32, WORLD_SEED } from '../core/rng';

export interface GrassMaterialOpts {
  windStrength: number;
  windDir: THREE.Vector2;
  fadeStart: number;
  fadeEnd: number;
}

/** Simplex gust field the vertex shader scrolls downwind over world xz.
 *  Two octaves: broad slow (macro gusts) + fine fast (ripples in wind). */
export function makeGustTexture(): THREE.DataTexture {
  const s = 128;
  const noise = createNoise2D(mulberry32(WORLD_SEED + 11));
  const data = new Uint8Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      // Broad gust wave + fine ripple detail
      const broad = noise(x * 0.045, y * 0.045) * 0.5 + 0.5;
      const fine = (noise(x * 0.15 + 41, y * 0.15 + 41) * 0.5 + 0.5) * 0.4;
      data[y * s + x] = Math.min(255, ((broad * 0.7 + fine * 0.3) / 1.0) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, s, s, THREE.RedFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Patch color map: large (5–20m) clumps of straw / sage / frost.
 *  Sampled per world position in the fragment shader for clump coherence. */
export function makeColorPatchTexture(): THREE.DataTexture {
  const s = 256;
  const noise1 = createNoise2D(mulberry32(WORLD_SEED + 7));
  const noise2 = createNoise2D(mulberry32(WORLD_SEED + 17));
  const data = new Uint8Array(s * s * 2); // RG: R=patch01 (straw↔sage), G=patch12 (sage↔frost)
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      // Low-freq = ~15m patches; medium-freq = ~8m sub-patches
      const a = noise1(x * 0.07, y * 0.07) * 0.5 + 0.5;
      const b = noise2(x * 0.12 + 5.3, y * 0.12 + 5.3) * 0.5 + 0.5;
      const blended = a * 0.65 + b * 0.35;
      data[(y * s + x) * 2 + 0] = Math.min(255, blended * 255);
      data[(y * s + x) * 2 + 1] = Math.min(255, (1.0 - blended) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, s, s, THREE.RGFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter; // no mipmaps — DataTexture mipmap upload causes GL warnings
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
uniform float uTime;
uniform sampler2D uGust;
uniform vec2 uWindDir;
uniform float uWindStrength;
uniform vec2 uFade;        // start, end (m from camera)
uniform float uNearRadius; // within this = near-camera short/dense zone
attribute vec3 aOffset;    // world-space blade root
attribute vec4 aParams;    // height, halfWidth, yaw, phase
attribute vec4 aMisc;      // leanX, leanZ, curve, colorVar
varying float vT;
varying float vVar;
varying float vGust;
varying float vFade;
varying vec3 vNormal;
varying vec3 vWorldPos;
#include <fog_pars_vertex>

void main() {
  float t = position.y;    // 0 root .. 1 tip
  float side = position.x; // -1 .. +1 across the blade

  float dist = distance(aOffset.xz, cameraPosition.xz);

  // Near-camera zone: shorter blades (reads more like ground cover)
  float nearMul = mix(0.70, 1.0, smoothstep(0.0, uNearRadius, dist));

  // Distance fade: blades shrink THEN vanish so horizon is smooth not spiky
  float fadeMul = 1.0 - smoothstep(uFade.x, uFade.y, dist);
  float hgt = aParams.x * nearMul * fadeMul;
  float halfW = aParams.y * (1.0 - 0.8 * t) * fadeMul; // tapered strip

  vec2 widthDir = vec2(cos(aParams.z), sin(aParams.z));
  vec2 bendDir  = vec2(-widthDir.y, widthDir.x);

  // ---- WIND: traveling gust wave + per-blade sway ----
  // Primary gust texture scrolls downwind at two speeds — faster for visible travel
  vec2 gustUv1 = aOffset.xz * 0.010 + uWindDir * (uTime * 0.13); // broad wave, faster travel
  vec2 gustUv2 = aOffset.xz * 0.022 + uWindDir * (uTime * 0.30); // fine ripple, fast
  float gust1 = texture2D(uGust, gustUv1).r;
  float gust2 = texture2D(uGust, gustUv2).r;
  float gust = gust1 * 0.65 + gust2 * 0.35;
  vGust = gust;

  float phase = aParams.w;
  // Multi-frequency sway: base wobble + traveling wave component
  float wave = dot(aOffset.xz, uWindDir) * 0.30; // position along wind axis
  float sway = sin(uTime * 2.3 + phase + wave) * 0.80
             + sin(uTime * 5.1 + phase * 1.7 + wave * 0.6) * 0.35
             + sin(uTime * 9.0 + phase * 2.5) * 0.12;

  // Gust power: minimum 0.35 base + strong gust spikes (max ~2.7x)
  float gustPow = 0.35 + 2.3 * pow(gust, 1.2) * (0.55 + 0.45 * sway);
  float wind = uWindStrength * gustPow;

  // Primary bend toward wind + cross-flutter (wider motion arc)
  vec2 disp = bendDir * aMisc.z + aMisc.xy                             // static curve + slope lean
            + uWindDir * wind
            + bendDir * (wind * 0.35 * sin(uTime * 3.6 + phase))       // cross flutter
            + uWindDir * (0.12 * sin(uTime * 6.2 + phase * 0.8));      // tip shimmer

  float tt = t * t; // quadratic: visible mid-stem flex, dramatic tip

  vec3 wp;
  wp.xz = aOffset.xz + widthDir * (side * halfW) + disp * (tt * hgt);
  float droop = length(disp) * tt;
  wp.y = aOffset.y + t * hgt * (1.0 - 0.35 * droop * droop);

  // Rounded-blade normal
  vec3 faceN = normalize(vec3(bendDir.x, 0.4, bendDir.y));
  vec3 sideN = normalize(vec3(widthDir.x * side, 0.3, widthDir.y * side));
  vNormal = normalize(mix(faceN, sideN, 0.4));

  vT = t;
  vVar = aMisc.w;
  vFade = fadeMul;
  vWorldPos = wp;
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform vec3 uRoot;
uniform vec3 uTip;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmb;
uniform vec3 uGroundAmb;
uniform sampler2D uColorPatch; // RG: large-scale color patches
uniform float uColorPatchScale; // world units per tile (UV = worldXZ / scale)
// Palette: straw, sage-grey, frost-white (for distance fade into terrain tint)
uniform vec3 uColStraw;  // warm yellow-tan
uniform vec3 uColSage;   // cool grey-green
uniform vec3 uColFrost;  // near-white cold
varying float vT;
varying float vVar;
varying float vGust;
varying float vFade;
varying vec3 vNormal;
varying vec3 vWorldPos;
#include <fog_pars_fragment>

void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;

  // Per-clump color patch (world-space, 5–20m scale)
  vec2 patchUv = vWorldPos.xz / uColorPatchScale;
  vec2 patchSample = texture2D(uColorPatch, patchUv).rg;
  float p01 = patchSample.r; // 0=straw, 1=sage
  float p12 = patchSample.g; // 0=sage, 1=frost

  // Three-way blend: straw / sage-grey / frost-white
  vec3 patchColor;
  if (p01 > 0.5) {
    patchColor = mix(uColSage, uColStraw, (p01 - 0.5) * 2.0);
  } else {
    patchColor = mix(uColFrost, uColSage, p01 * 2.0);
  }
  // Per-blade fine variation (keeps adjacent blades from being identical)
  float bladeVar = vVar; // 0..1 random per blade
  patchColor *= mix(0.82, 1.08, bladeVar);

  // Height gradient: roots darker/cooler, tips pick up patch+frost
  vec3 albedo = mix(uRoot, uTip, pow(vT, 1.2));
  albedo = mix(albedo, patchColor, 0.65); // 65% patch color

  // Near-tip frost tint (cooler, lighter — frost crystals on tips)
  vec3 frostTip = vec3(0.85, 0.92, 0.98);
  albedo = mix(albedo, frostTip, pow(vT, 4.0) * 0.45);

  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float wrap = clamp((dot(n, uSunDir) + 0.4) / 1.4, 0.0, 1.0);
  float back = pow(clamp(dot(viewDir, -uSunDir), 0.0, 1.0), 3.0) * 0.28 * vT; // translucency
  vec3 amb = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  float ao = mix(0.45, 1.0, vT); // roots in shadow

  vec3 col = albedo * (amb + uSunColor * (wrap * 0.9 + back)) * ao;
  vec3 h = normalize(uSunDir + viewDir);
  col += uSunColor * pow(clamp(dot(n, h), 0.0, 1.0), 28.0) * (0.05 + 0.14 * vGust) * vT * vT;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** One shared ShaderMaterial for every grass tile (single uTime update per frame). */
export function createGrassMaterial(opts: GrassMaterialOpts): THREE.ShaderMaterial {
  // Matches SkySystem's late-afternoon sun (elevation 14deg, azimuth 205deg).
  const sunDir = new THREE.Vector3().setFromSphericalCoords(
    1,
    Math.PI / 2 - THREE.MathUtils.degToRad(14),
    THREE.MathUtils.degToRad(205),
  );
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uGust: { value: null },
      uColorPatch: { value: null },
      uColorPatchScale: { value: 80.0 }, // 80m per tile ~ 5-20m patch features
      uWindDir: { value: opts.windDir.clone() },
      uWindStrength: { value: opts.windStrength },
      uFade: { value: new THREE.Vector2(opts.fadeStart, opts.fadeEnd) },
      uNearRadius: { value: 9.0 }, // near-camera short zone radius in meters
      // Root/tip gradient colors
      uRoot: { value: new THREE.Color(0.14, 0.15, 0.11) }, // very dark soil-level
      uTip: { value: new THREE.Color(0.44, 0.41, 0.31) },  // frosted straw pale
      // Patch palette pushed apart for readable 5-20m patches (amber vs steel-blue canon)
      uColStraw: { value: new THREE.Color(0.62, 0.51, 0.26) }, // warm amber straw (key-light family)
      uColSage:  { value: new THREE.Color(0.25, 0.33, 0.30) }, // cool blue-green sage (shadow family)
      uColFrost: { value: new THREE.Color(0.72, 0.78, 0.80) }, // frost-bleached, cold blue cast
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(0xfff0dd).multiplyScalar(1.4) },
      uSkyAmb: { value: new THREE.Color(0xb9c9e2).multiplyScalar(0.58) },
      uGroundAmb: { value: new THREE.Color(0x57503f).multiplyScalar(0.52) },
    },
  ]);
  uniforms.uGust.value = makeGustTexture();
  uniforms.uColorPatch.value = makeColorPatchTexture();

  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    side: THREE.DoubleSide,
    fog: true,
  });
}
