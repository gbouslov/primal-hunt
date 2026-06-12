import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';

/** Woolly mammoth coat: warm dark-umber guard hair over deep-brown under-wool.
 *  Up close it shows rich combed-fur texture + warmth; the DISTANCE silhouette
 *  darkening (fur shader, past ~60m) takes it to a near-black mass against the
 *  snow so the herd reads at 200m (ART-DIRECTION "Silhouette first"). The two
 *  jobs are split: palette = near detail, shader = far silhouette. */
const PALETTE = ['#5a3a22', '#503320', '#634428', '#6e4d2e', '#43291a', '#5c3d25', '#7a5536'];
const BASE_COAT = '#574029';
// Layered color story: deep-brown under-wool, warm umber body hair, sun-touched
// guard-hair tips on the outer shells (rim-light catches these).
const UNDER_WOOL = '#33241a';
const MID_COAT = '#543923';
const GUARD_TIP = '#7a5536';
const BASE_LIN = new THREE.Color(BASE_COAT);

/** Per-shell tint = (target layer color / base map color) + slight hue jitter. */
function shellTint(r: number, i: number): THREE.Color {
  const c = new THREE.Color(UNDER_WOOL);
  if (r < 0.6) c.lerp(new THREE.Color(MID_COAT), r / 0.6);
  else c.set(MID_COAT).lerp(new THREE.Color(GUARD_TIP), (r - 0.6) / 0.4);
  c.r = (c.r / BASE_LIN.r) * (1 + 0.04 * Math.sin(i * 12.9898));
  c.g = (c.g / BASE_LIN.g) * (1 + 0.03 * Math.sin(i * 7.233 + 1.7));
  c.b /= BASE_LIN.b;
  return c;
}

interface FurTextures {
  color: THREE.CanvasTexture;
  alpha: THREE.CanvasTexture;
}

let cached: FurTextures | null = null;

/** Deterministic strand-noise textures shared by every mammoth instance. */
export function furTextures(): FurTextures {
  if (cached) return cached;
  const S = 512;
  const rng = mulberry32(WORLD_SEED + 777);

  // alpha = strand reach: shell i discards texels below its height ratio, so
  // strand density thins naturally toward the outer shells. Long slanted
  // strokes (not dots) give the anisotropic combed-hair read.
  const ac = document.createElement('canvas');
  ac.width = ac.height = S;
  const actx = ac.getContext('2d')!;
  actx.fillStyle = '#000';
  actx.fillRect(0, 0, S, S);
  actx.lineWidth = 1;
  for (let i = 0; i < 15000; i++) {
    const v = 0.26 + 0.74 * Math.pow(rng(), 0.6);
    const g = Math.floor(v * 255);
    actx.strokeStyle = `rgb(${g},${g},${g})`;
    const x = rng() * S, y = rng() * S;
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(x + (rng() - 0.5) * 5, y + 7 + rng() * 17); // directional strand
    actx.stroke();
  }
  for (let i = 0; i < 9000; i++) { // fine under-fuzz fills gaps on inner shells
    const g = Math.floor((50 + 65 * rng()));
    actx.fillStyle = `rgb(${g},${g},${g})`;
    actx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, 1);
  }

  const cc = document.createElement('canvas');
  cc.width = cc.height = S;
  const cctx = cc.getContext('2d')!;
  cctx.fillStyle = BASE_COAT;
  cctx.fillRect(0, 0, S, S);
  cctx.globalAlpha = 0.07; // low-frequency mottling
  for (let i = 0; i < 380; i++) {
    cctx.fillStyle = PALETTE[Math.floor(rng() * PALETTE.length)];
    cctx.beginPath();
    cctx.arc(rng() * S, rng() * S, 8 + rng() * 30, 0, Math.PI * 2);
    cctx.fill();
  }
  cctx.globalAlpha = 0.34; // directional per-strand hue streaks
  cctx.lineWidth = 1;
  for (let i = 0; i < 12000; i++) {
    cctx.strokeStyle = PALETTE[Math.floor(rng() * PALETTE.length)];
    const x = rng() * S, y = rng() * S;
    cctx.beginPath();
    cctx.moveTo(x, y);
    cctx.lineTo(x + (rng() - 0.5) * 5, y + 6 + rng() * 14);
    cctx.stroke();
  }
  cctx.globalAlpha = 0.45; // short-hair speckle
  for (let i = 0; i < 9000; i++) {
    cctx.fillStyle = PALETTE[Math.floor(rng() * PALETTE.length)];
    cctx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, rng() < 0.3 ? 3 : 1);
  }
  cctx.globalAlpha = 1;

  const color = new THREE.CanvasTexture(cc);
  color.wrapS = color.wrapT = THREE.RepeatWrapping;
  color.colorSpace = THREE.SRGBColorSpace;
  const alpha = new THREE.CanvasTexture(ac);
  alpha.wrapS = alpha.wrapT = THREE.RepeatWrapping;
  cached = { color, alpha };
  return cached;
}

/**
 * One MeshStandardMaterial per shell layer (shared across all body parts and
 * all mammoths — geometry carries a per-vertex `furLen` attribute). The vertex
 * shader extrudes along the normal, droops long hair, and wind-jitters the
 * outer layers. All shells share one shader program (same cache key).
 */
export class FurMaterialSet {
  readonly materials: THREE.MeshStandardMaterial[] = [];
  private timeU = { value: 0 };
  private windU = { value: 1 };
  private camU = { value: new THREE.Vector3() };

  constructor(shells = 10) {
    const { color, alpha } = furTextures();
    for (let i = 1; i <= shells; i++) {
      const r = i / shells;
      const m = new THREE.MeshStandardMaterial({
        map: color,
        alphaMap: alpha,
        alphaTest: 0.03 + 0.93 * r,
        roughness: 0.93 - 0.07 * r, // outer guard hair slightly silkier
        metalness: 0,
        vertexColors: true, // dorsal stripe / belly AO baked per vertex
        color: shellTint(r, i), // under-wool -> mid coat -> bleached tips
      });
      const timeU = this.timeU;
      const windU = this.windU;
      const camU = this.camU;
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = timeU;
        shader.uniforms.uWind = windU;
        shader.uniforms.uCam = camU;
        shader.uniforms.uShell = { value: r };
        shader.uniforms.uLenJit = { value: 1 + 0.07 * Math.sin(i * 7.31) }; // per-shell length variation
        shader.vertexShader =
          'uniform float uTime;\nuniform float uWind;\nuniform float uShell;\nuniform float uLenJit;\nuniform vec3 uCam;\nattribute float furLen;\nvarying float vCamDist;\n' +
          shader.vertexShader
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
            float fOff = uShell * furLen * uLenJit;
            transformed += normal * fOff;
            transformed.y -= 0.38 * fOff * uShell; // gravity droop on long guard hair
            float w = fOff * uShell * uWind;
            transformed.x += sin(uTime * 2.0 + position.y * 1.9 + position.z * 2.7) * 0.16 * w;
            transformed.z += cos(uTime * 1.5 + position.x * 3.1 + position.y * 1.3) * 0.11 * w;`,
            )
            .replace(
              '#include <project_vertex>',
              `#include <project_vertex>
            vCamDist = length((modelMatrix * vec4(transformed, 1.0)).xz - uCam.xz);`,
            );
        // Fragment: past ~60m, darken+desaturate toward a cool steppe-silhouette so
        // the herd reads as a dark mass at distance instead of dissolving into fog.
        shader.fragmentShader =
          'uniform vec3 uCam;\nvarying float vCamDist;\n' +
          shader.fragmentShader.replace(
            '#include <dithering_fragment>',
            `#include <dithering_fragment>
            float farK = smoothstep(45.0, 150.0, vCamDist);
            vec3 lum = vec3(dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)));
            vec3 sil = mix(gl_FragColor.rgb, lum, 0.5) * 0.34; // desaturate + darken hard
            sil = mix(sil, sil * vec3(0.82, 0.88, 1.0), 0.45);  // cool the deep silhouette
            gl_FragColor.rgb = mix(gl_FragColor.rgb, sil, farK);`,
          );
      };
      m.customProgramCacheKey = () => 'mammothFur';
      this.materials.push(m);
    }
  }

  setTime(t: number): void {
    this.timeU.value = t;
  }

  /** 0 = dead calm, 1 = default breeze, >1 = storm. */
  setWind(strength: number): void {
    this.windU.value = strength;
  }

  /** Camera world position — drives the distance-silhouette darkening. */
  setCamera(p: THREE.Vector3): void {
    this.camU.value.copy(p);
  }
}

/**
 * Adds shell meshes as children of a fur-carrying base mesh (they inherit its
 * transform and articulation). stride 2/3 = fewer layers for cheap parts.
 */
export function addFurShells(mesh: THREE.Mesh, fur: FurMaterialSet, stride = 1): void {
  const geo = mesh.geometry;
  if (!geo.boundingSphere) {
    geo.computeBoundingSphere();
    geo.boundingSphere!.radius += 0.45; // shells extrude outward of base hull
  }
  for (let i = fur.materials.length - 1; i >= 0; i -= stride) {
    const shell = new THREE.Mesh(geo, fur.materials[i]);
    shell.castShadow = false;
    shell.receiveShadow = false;
    mesh.add(shell);
  }
}

/** Dark hide visible at trunk tip, eyes rim, and through thin fur. */
export function makeSkinMaterial(): THREE.MeshStandardMaterial {
  const { color } = furTextures();
  return new THREE.MeshStandardMaterial({
    map: color,
    color: 0x5c4632, // tints the fur map darker — reads as packed under-wool
    roughness: 1,
    metalness: 0,
    vertexColors: true, // shares the baked AO/marking tints with the shells
  });
}

/** Aged ivory with subtle roughness variation along the tusk. */
export function makeIvoryMaterial(): THREE.MeshStandardMaterial {
  const S = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const rng = mulberry32(WORLD_SEED + 991);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 110 + Math.floor(rng() * 70); // roughness 0.43..0.7 banding
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const rough = new THREE.CanvasTexture(cv);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.set(1, 6);
  return new THREE.MeshStandardMaterial({
    color: 0xe8dcc2,
    roughness: 0.55,
    roughnessMap: rough,
    metalness: 0,
  });
}
