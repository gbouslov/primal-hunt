import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';

/** Detail materials for the mammoth: aged-ivory tusks + blood-matted wound.
 *  Split out of mammoth-fur.ts to keep each file under the 300-line limit.
 *  Re-exported from mammoth-fur.ts, so mammoth.ts's existing import path is
 *  unchanged.  Each is a self-contained MeshStandardMaterial factory (no shared
 *  state), with its own program cache key where it patches the shader. */

/**
 * Blood-matted wound patch — replaces the flat near-black decal.  Wet
 * dark red-brown clotted fur with a sharper, glossier center (fresh blood
 * sheen) fading to matted dried edges.  Built `transparent` + `opacity:0` so
 * mammoth.ts can fade it in by `limp` exactly like the old material.
 *
 * ATTACHMENT ASK (mammoth.ts): swap the inline wound material at mammoth.ts
 * ~L124 for `makeWoundMaterial()`.  The opacity/limp drive code already in
 * mammoth.ts works unchanged (still a MeshStandardMaterial with .opacity).
 */
export function makeWoundMaterial(): THREE.MeshStandardMaterial {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const rng = mulberry32(WORLD_SEED + 313);
  // matted dried-blood base (dark red-brown), darker than the old grey decal.
  ctx.fillStyle = '#3a140c';
  ctx.fillRect(0, 0, S, S);
  // clotted blood blotches, redder toward the wet center — irregular, not a disc.
  // jitter the center so the wet patch is off-round and asymmetric.
  const wetX = S / 2 + (rng() - 0.5) * 22;
  const wetY = S / 2 + (rng() - 0.5) * 22;
  for (let i = 0; i < 300; i++) {
    const cx = rng() * S, cy = rng() * S;
    const d = Math.hypot(cx - wetX, cy - wetY) / (S * 0.5);
    const wet = Math.pow(Math.max(0, 1 - d), 1.5);
    // dried clot is deep maroon; only the very wet core leans bright crimson.
    const r = 55 + (70 * wet) | 0;
    const g = (10 + 16 * wet) | 0;
    ctx.fillStyle = `rgb(${r},${g},${(7 + 5 * wet) | 0})`;
    ctx.globalAlpha = 0.42;
    ctx.beginPath();
    ctx.arc(cx, cy, 3 + rng() * 15, 0, Math.PI * 2);
    ctx.fill();
  }
  // matted fur clumps streaking down out of the wound (gravity-pulled blood).
  ctx.globalAlpha = 0.4;
  ctx.strokeStyle = '#220a06';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 200; i++) {
    const x = rng() * S, y = rng() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 4, y + 8 + rng() * 16);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  // roughness map: glossy wet center (low rough), matted dry edges (high rough).
  const rc = document.createElement('canvas');
  rc.width = rc.height = S;
  const rctx = rc.getContext('2d')!;
  const grad = rctx.createRadialGradient(wetX, wetY, 2, wetX, wetY, S * 0.42);
  grad.addColorStop(0, '#454545'); // wet sheen center (rough ~0.27)
  grad.addColorStop(1, '#ededed'); // matted dry edge (rough ~0.93)
  rctx.fillStyle = grad;
  rctx.fillRect(0, 0, S, S);
  const rough = new THREE.CanvasTexture(rc);
  return new THREE.MeshStandardMaterial({
    map, roughnessMap: rough, color: 0xffffff,
    roughness: 1, metalness: 0,
    transparent: true, opacity: 0, depthWrite: false,
  });
}

/**
 * Aged ivory: warm cream body, darker amber root rings at the base (V→0),
 * bleached worn-smooth tips (V→1). The color map carries the staining and the
 * roughness map carries the root-rough → tip-polished gradient. A cheap fresnel
 * adds subsurface warmth in rim light (ivory glows faintly amber on grazing
 * angles — see ART-DIRECTION rim light).  Tusk UV V runs 0=root → 1=tip.
 */
export function makeIvoryMaterial(): THREE.MeshStandardMaterial {
  const W = 32;
  const H = 256; // tall: V axis runs the length of the tusk
  const rng = mulberry32(WORLD_SEED + 991);

  // color map: cream→amber stain at root, bleached at tip, fine length streaks.
  const cc = document.createElement('canvas');
  cc.width = W; cc.height = H;
  const cctx = cc.getContext('2d')!;
  const base = new THREE.Color('#e8dcc2');
  const rootStain = new THREE.Color('#9c7a4e'); // earth-darkened root
  const wornTip = new THREE.Color('#f2ead6');   // bleached polished tip
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1); // 0 root → 1 tip
    const c = new THREE.Color();
    if (t < 0.32) c.copy(rootStain).lerp(base, t / 0.32);
    else c.copy(base).lerp(wornTip, (t - 0.32) / 0.68);
    // subtle growth rings clustered toward the root (low-contrast, irregular)
    const ringK = Math.pow(1 - t, 2.0);
    const ring = (Math.sin(t * 70 + Math.sin(t * 23) * 1.5) * 0.5 + 0.5) * ringK * 0.13;
    c.multiplyScalar(1 - ring);
    cctx.fillStyle = `rgb(${(c.r * 255) | 0},${(c.g * 255) | 0},${(c.b * 255) | 0})`;
    cctx.fillRect(0, y, W, 1);
  }
  // faint vertical hairline cracks / streaks along the ivory grain
  cctx.globalAlpha = 0.10;
  cctx.strokeStyle = '#7a5e3a';
  for (let i = 0; i < 24; i++) {
    const x = rng() * W;
    cctx.beginPath();
    cctx.moveTo(x, rng() * H * 0.4);
    cctx.lineTo(x + (rng() - 0.5) * 3, H);
    cctx.stroke();
  }
  cctx.globalAlpha = 1;
  const colorMap = new THREE.CanvasTexture(cc);
  colorMap.wrapS = colorMap.wrapT = THREE.RepeatWrapping;
  // tusk geometry UV V tiles 6× along the length; stretch our root→tip gradient
  // across all 6 so it reads as ONE continuous tusk, not 6 stacked zebra bands.
  colorMap.repeat.set(1, 1 / 6);
  colorMap.colorSpace = THREE.SRGBColorSpace;

  // roughness: rough porous root (V→0), polished worn tip (V→1).
  const rc = document.createElement('canvas');
  rc.width = W; rc.height = H;
  const rctx = rc.getContext('2d')!;
  const rimg = rctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const baseR = THREE.MathUtils.lerp(0.72, 0.32, t); // root rough → tip polished
    for (let x = 0; x < W; x++) {
      const v = Math.max(0, Math.min(255, ((baseR + (rng() - 0.5) * 0.08) * 255) | 0));
      const idx = (y * W + x) * 4;
      rimg.data[idx] = rimg.data[idx + 1] = rimg.data[idx + 2] = v;
      rimg.data[idx + 3] = 255;
    }
  }
  rctx.putImageData(rimg, 0, 0);
  const rough = new THREE.CanvasTexture(rc);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.set(1, 1 / 6); // match the color map's continuous root→tip stretch

  const mat = new THREE.MeshStandardMaterial({
    map: colorMap,
    color: 0xffffff,
    roughness: 0.5,
    roughnessMap: rough,
    metalness: 0,
  });
  // cheap subsurface rim warmth: amber fresnel glow on grazing angles.
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader =
      'varying vec3 vIvN;\nvarying vec3 vIvV;\n' +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        float ivF = pow(1.0 - max(0.0, dot(normalize(vIvN), normalize(vIvV))), 2.4);
        gl_FragColor.rgb += vec3(0.40, 0.26, 0.12) * ivF; // ivory rim subsurface warmth`,
      );
    shader.vertexShader =
      'varying vec3 vIvN;\nvarying vec3 vIvV;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 ivWp = modelMatrix * vec4(transformed, 1.0);
        vIvN = normalize(mat3(modelMatrix) * normal);
        vIvV = cameraPosition - ivWp.xyz;`,
      );
  };
  mat.customProgramCacheKey = () => 'mammothIvory';
  return mat;
}
