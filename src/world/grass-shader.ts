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
 *  MirroredRepeatWrapping hides the tiling seam without periodic noise. */
export function makeGustTexture(): THREE.DataTexture {
  const s = 128;
  const noise = createNoise2D(mulberry32(WORLD_SEED + 11));
  const data = new Uint8Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const broad = noise(x * 0.055, y * 0.055) * 0.5 + 0.5;
      const fine = (noise(x * 0.17 + 41, y * 0.17 + 41) * 0.5 + 0.5) * 0.45;
      data[y * s + x] = Math.min(255, ((broad + fine) / 1.45) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, s, s, THREE.RedFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const VERT = /* glsl */ `
uniform float uTime;
uniform sampler2D uGust;
uniform vec2 uWindDir;
uniform float uWindStrength;
uniform vec2 uFade; // start, end (m from camera)
attribute vec3 aOffset; // world-space blade root
attribute vec4 aParams; // height, halfWidth, yaw, phase
attribute vec4 aMisc;   // leanX, leanZ, curve, colorVar
varying float vT;
varying float vVar;
varying float vGust;
varying vec3 vNormal;
varying vec3 vWorldPos;
#include <fog_pars_vertex>

void main() {
  float t = position.y;    // 0 root .. 1 tip
  float side = position.x; // -1 .. +1 across the blade

  // scale to zero between fade start/end so the ring edge is invisible
  float fade = 1.0 - smoothstep(uFade.x, uFade.y, distance(aOffset.xz, cameraPosition.xz));
  float hgt = aParams.x * fade;
  float halfW = aParams.y * (1.0 - 0.8 * t) * fade; // tapered strip

  vec2 widthDir = vec2(cos(aParams.z), sin(aParams.z));
  vec2 bendDir = vec2(-widthDir.y, widthDir.x);

  // gust field scrolling downwind over world xz
  float gust = texture2D(uGust, aOffset.xz * 0.013 + uWindDir * (uTime * 0.06)).r;
  vGust = gust;

  float phase = aParams.w;
  float sway = sin(uTime * 1.9 + phase + dot(aOffset.xz, uWindDir) * 0.25) * 0.6
             + sin(uTime * 4.3 + phase * 1.7) * 0.25
             + sin(uTime * 7.9 + phase * 2.3) * 0.10;
  float wind = uWindStrength * (0.25 + 1.6 * gust * gust) * (0.55 + 0.45 * sway);

  vec2 disp = bendDir * aMisc.z + aMisc.xy                          // static curve + slope lean
            + uWindDir * wind
            + bendDir * (wind * 0.18 * sin(uTime * 3.1 + phase));   // cross flutter
  float tt = t * t; // stiff root, soft tip

  vec3 wp;
  wp.xz = aOffset.xz + widthDir * (side * halfW) + disp * (tt * hgt);
  float droop = length(disp) * tt;
  wp.y = aOffset.y + t * hgt * (1.0 - 0.3 * droop * droop);

  // rounded-blade normal (face normal tilted toward the edges + a little up)
  vec3 faceN = normalize(vec3(bendDir.x, 0.4, bendDir.y));
  vec3 sideN = normalize(vec3(widthDir.x * side, 0.3, widthDir.y * side));
  vNormal = normalize(mix(faceN, sideN, 0.4));

  vT = t;
  vVar = aMisc.w;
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
varying float vT;
varying float vVar;
varying float vGust;
varying vec3 vNormal;
varying vec3 vWorldPos;
#include <fog_pars_fragment>

void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;

  vec3 albedo = mix(uRoot, uTip, pow(vT, 1.35));
  albedo *= mix(vec3(0.72, 0.84, 0.70), vec3(1.06, 1.0, 0.84), vVar); // cold sage<->frosted dry per blade

  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float wrap = clamp((dot(n, uSunDir) + 0.4) / 1.4, 0.0, 1.0);          // soft wrap diffuse
  float back = pow(clamp(dot(viewDir, -uSunDir), 0.0, 1.0), 3.0) * 0.25 * vT; // translucency
  vec3 amb = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  float ao = mix(0.5, 1.0, vT); // roots sit in shadow of the canopy

  vec3 col = albedo * (amb + uSunColor * (wrap * 0.9 + back)) * ao;
  vec3 h = normalize(uSunDir + viewDir);
  col += uSunColor * pow(clamp(dot(n, h), 0.0, 1.0), 28.0) * (0.05 + 0.12 * vGust) * vT * vT;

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
      uWindDir: { value: opts.windDir.clone() },
      uWindStrength: { value: opts.windStrength },
      uFade: { value: new THREE.Vector2(opts.fadeStart, opts.fadeEnd) },
      uRoot: { value: new THREE.Color(0.12, 0.14, 0.1) }, // blends into cold terrain sage
      uTip: { value: new THREE.Color(0.33, 0.32, 0.23) }, // frosted steppe straw (cold, muted)
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(0xfff0dd).multiplyScalar(1.35) },
      uSkyAmb: { value: new THREE.Color(0xb9c9e2).multiplyScalar(0.55) },
      uGroundAmb: { value: new THREE.Color(0x57503f).multiplyScalar(0.55) },
    },
  ]);
  uniforms.uGust.value = makeGustTexture(); // assigned post-merge (merge clones values)

  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    side: THREE.DoubleSide,
    fog: true,
  });
}
