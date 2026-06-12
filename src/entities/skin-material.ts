import * as THREE from 'three';

// Skin SSS upgrade (REALISM-PLAN Wave-1A). Turns the flat RPM body/head skin
// into believable flesh: procedural pore+wrinkle normal map, broken-up
// roughness, and a cheap subsurface-scattering approximation injected via
// onBeforeCompile (wrap-light + warm back-scatter, ref mattdesl translucency
// gist). ONE shared material per skin tone (cached) — perf-safe across rigs.
//
// PROCEDURAL vs Poly Haven: fully procedural (canvas). Skin micro-detail is
// noise + faint creases, which canvas nails cheaply at 256² with ZERO network
// dependency — a 4K hide photo would be overkill and add a fetch. Decision
// noted per task: procedural wins here.

const SKIN = /Wolf3D_Body|Wolf3D_Skin|Wolf3D_Head/;

// One material per tone hex — many rigs of the same tone share it. The grime/
// scar WEATHERING (Wave-3) is BAKED into this per-tone albedo map (seeded by the
// tone hex) so the same tone is byte-consistent and STILL shares ONE material —
// no per-instance materials, perf stays flat. Variety across the lineup comes
// from each species resolving to a different tone hex (different bake seed).
const matCache = new Map<string, THREE.MeshPhysicalMaterial>();
let poreNormal: THREE.CanvasTexture | null = null;
let roughBreakup: THREE.CanvasTexture | null = null;

/** value-noise helper: cheap per-pixel pseudo-random in [0,1). */
const rnd = (x: number, y: number, s: number): number => {
  const v = Math.sin(x * 12.9898 + y * 78.233 + s * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** Stable 0..1 seed from a tone hex so a given tone weathers identically. */
const seedFromHex = (hex: string): number => {
  let h = 2166136261;
  for (let i = 0; i < hex.length; i++) h = Math.imul(h ^ hex.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
};

/** Tiny seeded PRNG (mulberry32) — deterministic grime/scar layout per tone. */
const mulberry = (seed: number): (() => number) => {
  let a = (seed * 4294967296) >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/**
 * Procedural pore + fine-wrinkle NORMAL map. Tangent-space (mostly flat blue)
 * with a dense scatter of tiny dimples and a few longer crease strokes so skin
 * catches grazing light as micro-relief instead of reading as poured plastic.
 */
const buildPoreNormal = (): THREE.CanvasTexture => {
  if (poreNormal) return poreNormal;
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const d = img.data;
  // height field: fine pore noise + a couple low-freq undulations
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fine = rnd(x, y, 1) * 0.5;
      const med = rnd((x >> 2) << 2, (y >> 2) << 2, 2) * 0.35;
      const undu = Math.sin(x * 0.09) * Math.cos(y * 0.07) * 0.15;
      h[y * N + x] = fine + med + undu;
    }
  }
  // a few crease strokes (wrinkles) carved deeper into the height field
  for (let i = 0; i < 14; i++) {
    let x = Math.random() * N, y = Math.random() * N;
    const ang = Math.random() * Math.PI, len = 30 + Math.random() * 60;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    for (let s = 0; s < len; s++) {
      const px = ((x + dx * s) | 0) % N, py = ((y + dy * s) | 0) % N;
      h[((py + N) % N) * N + ((px + N) % N)] -= 0.35;
    }
    void x; void y;
  }
  // Sobel-ish gradient -> tangent normal
  const at = (x: number, y: number): number => h[((y + N) % N) * N + ((x + N) % N)];
  const STR = 1.7; // bump strength
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const gx = (at(x - 1, y) - at(x + 1, y)) * STR;
      const gy = (at(x, y - 1) - at(x, y + 1)) * STR;
      const nz = 1;
      const inv = 1 / Math.hypot(gx, gy, nz);
      const o = (y * N + x) * 4;
      d[o] = (gx * inv * 0.5 + 0.5) * 255;
      d[o + 1] = (gy * inv * 0.5 + 0.5) * 255;
      d[o + 2] = (nz * inv * 0.5 + 0.5) * 255;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  poreNormal = new THREE.CanvasTexture(c);
  poreNormal.wrapS = poreNormal.wrapT = THREE.RepeatWrapping;
  poreNormal.colorSpace = THREE.NoColorSpace;
  return poreNormal;
};

/**
 * Roughness break-up map: skin is never uniform gloss. Blotchy grey noise that
 * the material's roughnessMap multiplies, so some patches read oilier (sweat,
 * brow) and others drier (cheeks) — kills the single-spec-hotspot plastic tell.
 */
const buildRoughBreakup = (): THREE.CanvasTexture => {
  if (roughBreakup) return roughBreakup;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b8b8b8';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 220; i++) {
    const v = 150 + ((Math.random() * 90) | 0);
    ctx.fillStyle = `rgba(${v},${v},${v},0.18)`;
    ctx.beginPath();
    ctx.arc(Math.random() * 128, Math.random() * 128, 8 + Math.random() * 22, 0, Math.PI * 2);
    ctx.fill();
  }
  roughBreakup = new THREE.CanvasTexture(c);
  roughBreakup.wrapS = roughBreakup.wrapT = THREE.RepeatWrapping;
  roughBreakup.colorSpace = THREE.NoColorSpace;
  return roughBreakup;
};

/**
 * BAKED weathering ALBEDO (Wave-3): a tone-tinted skin base over-painted with
 *  1. GRIME — soft ash/dirt blotches, low-saturation + darker, denser in a few
 *     "crease" streaks, so the flesh reads lived-in instead of uniform.
 *  2. SUN/WIND — scattered ruddier, slightly darker exposed patches (the
 *     weather-beaten read; pairs with the existing roughness break-up).
 *  3. SCARS — a few faint, thin PALE linear strokes (a hunter's marks). Sparse.
 * Seeded by the tone hex → identical per tone → still ONE shared material/tone.
 * ClampToEdge (no RepeatWrapping): this is a single body-spanning decal, not a
 * tile; both Wolf3D_Head and Wolf3D_Body sample it through their own RPM UVs.
 */
const buildWeatheredAlbedo = (tone: THREE.Color, toneHex: string): THREE.CanvasTexture => {
  const rng = mulberry(seedFromHex(toneHex));
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `#${tone.getHexString()}`;
  ctx.fillRect(0, 0, N, N); // base flesh fill
  ctx.lineCap = 'round';

  // soft radial blob (used for both grime and sun/wind patches)
  const blob = (hex: string, n: number, rMin: number, rRange: number, aMin: number, aRange: number) => {
    for (let i = 0; i < n; i++) {
      const r = rMin + rng() * rRange, x = rng() * N, y = rng() * N;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `#${hex}`); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = aMin + rng() * aRange; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  };
  // wandering stroke (grime creases + scars)
  const stroke = (hex: string, lw: number, aMin: number, aRange: number, lMin: number, lRange: number, step: number, jit: number) => {
    let x = rng() * N, y = rng() * N;
    const ang = rng() * Math.PI * 2, dx = Math.cos(ang), dy = Math.sin(ang), len = lMin + rng() * lRange;
    ctx.strokeStyle = `#${hex}`; ctx.globalAlpha = aMin + rng() * aRange; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < len; s += step) {
      x += dx * step + (rng() - 0.5) * jit; y += dy * step + (rng() - 0.5) * jit;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  // 1. GRIME — ash/dirt: cool soot-grey blotches + heavier "crease" streaks.
  const soot = tone.clone().lerp(new THREE.Color(0.16, 0.15, 0.13), 0.72).getHexString();
  blob(soot, 90, 14, 60, 0.04, 0.12);
  for (let i = 0; i < 16; i++) stroke(soot, 3 + rng() * 6, 0.05, 0.07, 40, 130, 8, 6);

  // 2. SUN/WIND — ruddier weather-beaten patches (warm, slightly darker).
  const ruddy = tone.clone().lerp(new THREE.Color(0.55, 0.16, 0.11), 0.4).multiplyScalar(0.92).getHexString();
  blob(ruddy, 34, 24, 70, 0.05, 0.1);

  // 3. SCARS — sparse faint PALE strokes (healed tissue, low contrast).
  const scar = tone.clone().lerp(new THREE.Color(0.92, 0.84, 0.78), 0.55).getHexString();
  for (let i = 0, nS = 4 + Math.floor(rng() * 4); i < nS; i++) stroke(scar, 1 + rng() * 1.4, 0.18, 0.16, 18, 46, 5, 2.2);

  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

/** Warm subsurface color derived from the skin tone (ruddy, blood-under-skin). */
const sssColor = (tone: THREE.Color): THREE.Color =>
  tone.clone().lerp(new THREE.Color(0.85, 0.18, 0.12), 0.55);

/**
 * Inject a cheap translucency / back-scatter term (mattdesl gist technique):
 *  - wrap diffuse so light bleeds slightly past the terminator (softer falloff)
 *  - a back-scatter lobe: light coming roughly THROUGH the surface toward the
 *    camera (view-aligned with -L) glows in the warm SSS color, strongest at the
 *    grazing thin edges (ears, nostrils, fingers) — the "lit from within" read.
 * Runs per-light inside RE_Direct so it picks up the key light correctly.
 */
const injectSSS = (mat: THREE.MeshPhysicalMaterial, tone: THREE.Color): void => {
  const sss = sssColor(tone);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSSSColor = { value: sss };
    shader.uniforms.uSSSStrength = { value: 0.7 };
    shader.uniforms.uSSSWrap = { value: 0.5 };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <lights_physical_pars_fragment>',
        `#include <lights_physical_pars_fragment>
         uniform vec3 uSSSColor; uniform float uSSSStrength; uniform float uSSSWrap;`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        `#include <lights_fragment_begin>
         #if ( NUM_DIR_LIGHTS > 0 )
         {
           // back-scatter: light traveling through thin flesh toward the eye.
           DirectionalLight dl = directionalLights[ 0 ];
           vec3 L = dl.direction;
           // wrap term softens the terminator (translucent diffuse bleed)
           float wrapNL = max(0.0, (dot(geometryNormal, L) + uSSSWrap) / (1.0 + uSSSWrap));
           // transmission lobe: view aligned with the light's exit dir (-L)
           float back = pow(clamp(dot(geometryViewDir, -L), 0.0, 1.0), 3.0);
           // thin-edge boost: grazing silhouette transmits most
           float edge = pow(1.0 - max(0.0, dot(geometryNormal, geometryViewDir)), 1.5);
           float t = uSSSStrength * (back * 0.8 + wrapNL * 0.25 + edge * 0.35);
           reflectedLight.directDiffuse += dl.color * uSSSColor * diffuseColor.rgb * t;
         }
         #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'phskin-sss';
};

/** Build (or fetch cached) the shared physical skin material for a tone hex. */
const skinMaterial = (toneHex: string): THREE.MeshPhysicalMaterial => {
  const hit = matCache.get(toneHex);
  if (hit) return hit;
  const tone = new THREE.Color(toneHex);
  const mat = new THREE.MeshPhysicalMaterial({
    // tone is baked INTO the weathered albedo map, so color stays white (else
    // the tone would be applied twice and darken the skin).
    color: 0xffffff,
    map: buildWeatheredAlbedo(tone, toneHex),
    roughness: 0.62,
    roughnessMap: buildRoughBreakup(),
    metalness: 0,
    normalMap: buildPoreNormal(),
    normalScale: new THREE.Vector2(0.42, 0.42),
    // a faint clearcoat = the natural sheen of oily skin without going wet/plastic
    clearcoat: 0.18,
    clearcoatRoughness: 0.55,
    sheen: 0.25,
    sheenColor: sssColor(tone),
    sheenRoughness: 0.8,
  });
  injectSSS(mat, tone);
  matCache.set(toneHex, mat);
  return mat;
};

/**
 * Upgrade every skin mesh under `root` to the shared SSS physical material for
 * `opts.tone` (skin hex). Standalone-usable; can also be called right after the
 * garment retint pass (it overwrites the flat skin material in place).
 *
 * @param root  a built/cloned avatar rig (post dressAvatar is fine)
 * @param opts.tone  resolved skin hex (e.g. SKIN_RAMPS[species][skinTone])
 */
export const applySkin = (root: THREE.Object3D, opts: { tone: string }): void => {
  const mat = skinMaterial(opts.tone);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const cur = mesh.material as THREE.Material;
    const name = `${mesh.name}|${cur?.name ?? ''}`;
    if (SKIN.test(name)) mesh.material = mat;
  });
};
