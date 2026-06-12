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
  // strokes (not dots) give the anisotropic combed-hair read. We want CLUMPED
  // strands with GAPS between them (sky shows through the coat fringe) — that
  // gap-and-clump structure is what reads as long hair instead of tinted hide.
  const ac = document.createElement('canvas');
  ac.width = ac.height = S;
  const actx = ac.getContext('2d')!;
  actx.fillStyle = '#000';
  actx.fillRect(0, 0, S, S);
  actx.lineCap = 'round';
  // tapered guard strands: bright thick root falling to thin pale tip. Higher
  // value = survives to taller shells = the long hairs that break the silhouette.
  for (let i = 0; i < 9000; i++) {
    const x = rng() * S, y = rng() * S;
    const len = 14 + rng() * 30;               // long guard hairs
    const drift = (rng() - 0.5) * 7;
    const v = 0.45 + 0.55 * Math.pow(rng(), 0.5); // a few reach the tallest shells
    const g = Math.floor(v * 255);
    actx.strokeStyle = `rgb(${g},${g},${g})`;
    actx.lineWidth = 1.7;                        // thick root
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(x + drift, y + len);            // downward strand flow (+y = down/back)
    actx.stroke();
  }
  // mid under-fuzz: short dense strands keep the inner shells solid (no bald skin)
  for (let i = 0; i < 16000; i++) {
    const v = 0.30 + 0.45 * rng();
    const g = Math.floor(v * 255);
    actx.strokeStyle = `rgb(${g},${g},${g})`;
    actx.lineWidth = 1;
    const x = rng() * S, y = rng() * S;
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(x + (rng() - 0.5) * 4, y + 5 + rng() * 11);
    actx.stroke();
  }
  for (let i = 0; i < 7000; i++) { // fine speckle fills the very inner shells solid
    const g = Math.floor((55 + 70 * rng()));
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
          'uniform float uTime;\nuniform float uWind;\nuniform float uShell;\nuniform float uLenJit;\nuniform vec3 uCam;\nattribute float furLen;\nvarying float vCamDist;\nvarying float vShellH;\nvarying vec3 vWNormal;\nvarying vec3 vWPos;\n' +
          shader.vertexShader
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
            // outer shells reach further (non-linear) so the longest guard hairs
            // feather PAST the smooth hull and break the egg silhouette.
            float reach = 1.0 + uShell * 0.85;
            float fOff = uShell * furLen * uLenJit * reach;
            transformed += normal * fOff;
            transformed.y -= 0.38 * fOff * uShell; // gravity droop on long guard hair
            float w = fOff * uShell * uWind;
            transformed.x += sin(uTime * 2.0 + position.y * 1.9 + position.z * 2.7) * 0.16 * w;
            transformed.z += cos(uTime * 1.5 + position.x * 3.1 + position.y * 1.3) * 0.11 * w;
            vShellH = uShell;`,
            )
            .replace(
              '#include <project_vertex>',
              `#include <project_vertex>
            vec4 wp = modelMatrix * vec4(transformed, 1.0);
            vWPos = wp.xyz;
            vWNormal = normalize(mat3(modelMatrix) * normal);
            vCamDist = length(wp.xz - uCam.xz);`,
            );
        // Fragment lighting additions, near→far:
        //  1. value-band depth: under-wool darker, guard-hair tips warmer+lighter,
        //     so the coat reads as layered hair rather than a flat tint.
        //  2. anisotropic strand highlight: a sharp specular streak across the
        //     downward strand-flow direction — the "combed silk" guard-hair sheen.
        //  3. fresnel backlit fringe: where the sun is behind the coat edge, the
        //     thin guard hairs glow warm (sun rims THROUGH the fur).
        //  4. existing distance silhouette darkening (must keep working at 170m).
        shader.fragmentShader =
          'uniform vec3 uCam;\nvarying float vCamDist;\nvarying float vShellH;\nvarying vec3 vWNormal;\nvarying vec3 vWPos;\n' +
          shader.fragmentShader.replace(
            '#include <dithering_fragment>',
            `#include <dithering_fragment>
            vec3 V = normalize(uCam - vWPos);
            vec3 N = normalize(vWNormal);
            // sun roughly matches the demo key (35,50,25) — warm low winter sun.
            vec3 Ld = normalize(vec3(0.55, 0.72, 0.42));
            // 1. depth value band: deepen the roots, warm + lift the guard tips.
            float depth = mix(0.78, 1.16, vShellH);          // under-wool 0.78 → tips 1.16
            gl_FragColor.rgb *= depth;
            gl_FragColor.rgb += vec3(0.05, 0.028, 0.0) * smoothstep(0.55, 1.0, vShellH); // warm guard tips
            // 2. anisotropic strand sheen: strands flow down/back (worldDown-ish);
            //    highlight peaks when half-vector aligns across that flow axis.
            vec3 T = normalize(vec3(0.0, -1.0, -0.35) - N * dot(N, vec3(0.0, -1.0, -0.35)));
            vec3 H = normalize(Ld + V);
            float tdh = dot(T, H);
            float aniso = sqrt(max(0.0, 1.0 - tdh * tdh));    // Kajiya-Kay strand spec
            float sheen = pow(aniso, 36.0) * smoothstep(0.35, 1.0, vShellH);
            gl_FragColor.rgb += vec3(0.42, 0.34, 0.22) * sheen; // warm silk highlight
            // 3. fresnel backlit fringe: rim where view grazes + sun is behind.
            float fres = pow(1.0 - max(0.0, dot(N, V)), 3.2);
            float backlit = max(0.0, dot(-N, Ld)) * 0.5 + 0.5; // glows on the away-from-sun edge
            float fringe = fres * backlit * smoothstep(0.2, 1.0, vShellH);
            gl_FragColor.rgb += vec3(1.0, 0.66, 0.32) * fringe * 1.5; // amber sun-through-coat rim
            // 3b. snow-dust accumulation on up-facing guard hair (world-up mask).
            //     subtle cool-white frosting that settles on the back/shoulders only.
            float up = max(0.0, N.y);
            float snow = smoothstep(0.55, 1.0, up) * smoothstep(0.5, 1.0, vShellH) * 0.22;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.86, 0.90, 0.97), snow);
            // 4. distance silhouette (unchanged behaviour) — darken+cool past ~45m.
            float farK = smoothstep(45.0, 150.0, vCamDist);
            vec3 lum = vec3(dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)));
            vec3 sil = mix(gl_FragColor.rgb, lum, 0.5) * 0.34;
            sil = mix(sil, sil * vec3(0.82, 0.88, 1.0), 0.45);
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

// Tusk + wound detail materials live in a sibling module (file-size limit);
// re-exported here so mammoth.ts's existing import path stays unchanged.
export { makeIvoryMaterial, makeWoundMaterial } from './mammoth-fur-detail';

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

