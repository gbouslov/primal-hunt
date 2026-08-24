import * as THREE from 'three';
import { WorldQuality } from './world-quality';

// ---- Tunables (documented in INTEGRATION-terrain.md) ----------------------
const UV_METERS = 6; // world meters per texture tile (primary scale)
const SCALE2 = 0.23; // secondary anti-tiling UV scale multiplier (~26 m tile)
const SCALE2_OFFSET = 0.37; // UV offset for the secondary scale (decorrelates)
const SCALE_MIX_FREQ = 0.021; // 1/m — noise frequency driving the 2-scale mix
const MACRO_TINT = 0.55; // vertex-color macro tint influence (0..1) — darkens/cools the pale withered_grass albedo
const MACRO_NORM = 1.8; // vertex-color normalizer (palette mid-gray ≈ 0.5)
const NORMAL_SCALE = 1.05; // normal map strength — lowered to kill grazing-angle crosshatch glitter
const ANISOTROPY = 8;
const DUAL_SCALE_NORMALS = true; // false → 16 samples/fragment instead of 20
const MACRO_VAR_FREQ = 0.013; // 1/m — per-layer two-tint variation (~75 m patches)
const BLEND_DELTA = 0.2; // height-blend transition width (lower = sharper edges)
const MICRO_REPEAT = 42.0; // world-meter repeats for micro-detail normal (~15 cm features)
const MICRO_FADE_NEAR = 25.0; // m — full micro-normal below this distance
const MICRO_FADE_FAR = 45.0; // m — faded to zero above this distance
const MACRO_BAND_FREQ = 0.004; // 1/m — ~250 m color-value bands (snow-drift/straw/dark-soil). Tint ±10% value.
// ── Round 2 ground-read tunables ────────────────────────────────────────────
// Sparkle params are inlined as literals in FRAG_COLOR (density=30/tile, strength=0.28, sharpness=6)
const DRIFT_EDGE_FREQ = 0.038;  // 1/m — noise freq for wind-scoured hard splat edges
const DRIFT_SHARPNESS = 14.0;   // smoothstep width divisor — higher = harder cut
const PATH_DARK = 0.82;         // darkening on compacted path tint (0=black, 1=none)
const PATH_WIDTH = 28.0;        // path half-width in meters
const PATH_FEATHER = 0.55;      // 0..1 soft vs hard edge on path
const SCOUR_DARK = 0.88;        // slope-scour darkening strength
const SCOUR_SLOPE_MIN = 0.35;   // slope at which scour starts

const ROOT = '/assets/textures';
const loader = new THREE.TextureLoader();
const f = (n: number) => n.toFixed(6);

interface SplatSet {
  diff: THREE.Texture;
  nor: THREE.Texture;
  ra: THREE.Texture; // packed: R = AO, G = roughness (three's ARM convention)
}

function tex(folder: string, map: string, srgb = false): THREE.Texture {
  const t = loader.load(`${ROOT}/${folder}/${folder}_${map}_2k.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISOTROPY;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; // diffuse ONLY
  return t;
}

/**
 * Bake AO (→R) + roughness (→G) into one 1K canvas texture per set.
 * Without packing, 4 sets x 4 maps + shadow map = 17 samplers, over the
 * WebGL2 guaranteed minimum of 16 fragment texture units (macOS = exactly 16).
 */
function aoRoughTex(folder: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = 'rgb(255,235,0)'; // neutral until baked: AO=1, rough≈0.92
  ctx.fillRect(0, 0, 1, 1);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISOTROPY;
  const img = (m: string) =>
    new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = `${ROOT}/${folder}/${folder}_${m}_2k.jpg`;
    });
  Promise.all([img('ao'), img('rough')])
    .then(([ao, rough]) => {
      const s = 1024; // AO/rough are low-frequency; 1K saves memory
      cv.width = cv.height = s;
      ctx.drawImage(ao, 0, 0, s, s);
      const aoPx = ctx.getImageData(0, 0, s, s);
      ctx.drawImage(rough, 0, 0, s, s);
      const out = ctx.getImageData(0, 0, s, s); // grayscale → G is roughness
      for (let i = 0; i < out.data.length; i += 4) out.data[i] = aoPx.data[i];
      ctx.putImageData(out, 0, 0);
      t.needsUpdate = true;
    })
    .catch((e) => console.error(`terrain: ao/rough bake failed for ${folder}`, e));
  return t;
}

function loadSet(folder: string): SplatSet {
  return { diff: tex(folder, 'diff', true), nor: tex(folder, 'nor_gl'), ra: aoRoughTex(folder) };
}

// ---- GLSL ------------------------------------------------------------------

const VERT_DECL = /* glsl */ `
#include <common>
varying vec3 vWorldPos;
varying vec4 vSplat;
attribute vec4 splat;
`;

const VERT_MAIN = /* glsl */ `
#include <fog_vertex>
vWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
vSplat = splat;
// World-space UV — the mesh's stretched 0..1 plane UVs would smear 2K over 1200 m.
vec2 phSplatUv = vWorldPos.xz * ${f(1 / UV_METERS)};
vMapUv = phSplatUv;
vNormalMapUv = phSplatUv;
vRoughnessMapUv = phSplatUv;
vAoMapUv = phSplatUv;
`;

const FRAG_DECL = /* glsl */ `
#include <common>
varying vec3 vWorldPos;
varying vec4 vSplat;
uniform sampler2D rockDiff; uniform sampler2D rockNor; uniform sampler2D rockRA;
uniform sampler2D snowDiff; uniform sampler2D snowNor; uniform sampler2D snowRA;
uniform sampler2D mudDiff;  uniform sampler2D mudNor;  uniform sampler2D mudRA;
uniform sampler2D microNorTex;
uniform float uMicroDetail;
uniform vec3 uSunDir;   // normalized world-space sun direction (toward sun)
uniform float uBlueHour;
float phHash( vec2 p ) {
	vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
	p3 += dot( p3, p3.yzx + 33.33 );
	return fract( ( p3.x + p3.y ) * p3.z );
}
float phNoise( vec2 p ) {
	vec2 i = floor( p ); vec2 fr = fract( p );
	fr = fr * fr * ( 3.0 - 2.0 * fr );
	return mix(
		mix( phHash( i ), phHash( i + vec2( 1.0, 0.0 ) ), fr.x ),
		mix( phHash( i + vec2( 0.0, 1.0 ) ), phHash( i + vec2( 1.0, 1.0 ) ), fr.x ), fr.y );
}
vec2 phUv2( vec2 uv ) { return uv * ${f(SCALE2)} + vec2( ${f(SCALE2_OFFSET)} ); }
vec3 phDual( sampler2D t, vec2 uv, float k ) {
	return mix( texture2D( t, uv ).rgb, texture2D( t, phUv2( uv ) ).rgb, k );
}
vec3 phDualN( sampler2D t, vec2 uv, float k ) {
	vec3 a = texture2D( t, uv ).rgb * 2.0 - 1.0;
	${
    DUAL_SCALE_NORMALS
      ? 'vec3 b = texture2D( t, phUv2( uv ) ).rgb * 2.0 - 1.0; return mix( a, b, k );'
      : 'return a;'
  }
}
`;

// phW / phK / phAo are main()-scope locals shared with later chunk replacements.
// Height-based splat blending: albedo luminance acts as a height proxy, so rock
// detail juts raggedly through grass at band edges and snow pools into dark
// crevices instead of linearly cross-fading. phW is sharpened HERE and the
// later roughness/normal/AO chunks consume the sharpened weights for free.
const FRAG_MAP = /* glsl */ `
vec4 phW = vSplat / max( vSplat.x + vSplat.y + vSplat.z + vSplat.w, 1e-4 );
float phK = smoothstep( 0.25, 0.75, phNoise( vWorldPos.xz * ${f(SCALE_MIX_FREQ)} ) );
// ── Drift-edge hardening: wind-scoured patches get a crisp threshold applied
// to the snow splat weight, giving occasional hard snow-to-grass edges like
// exposed tundra. A second noise layer breaks up the pattern asymmetrically.
// Two noise layers: primary ~26m patches, secondary ~13m breaks — max() preserves
// full 0..1 range (multiply compresses it, killing edge variety).
float phDriftNoise = phNoise( vWorldPos.xz * ${f(DRIFT_EDGE_FREQ)} + vec2( 13.7, 4.3 ) );
// Hard cut: ~35% of snow areas get a sharp wind-scoured edge
float phDriftEdge = smoothstep( 0.62, 0.62 + 1.0 / ${f(DRIFT_SHARPNESS)}, phDriftNoise );
// Only harden where we actually have snow (phW.z > 0.1), grass edges only
phW.z *= mix( 1.0, phDriftEdge, step( 0.1, phW.z ) * ( 1.0 - phW.y ) );
phW.x = 1.0 - phW.y - phW.z - phW.w; // rebalance grass after modifying snow
phW = max( phW, 0.0 );
phW /= max( dot( phW, vec4( 1.0 ) ), 1e-4 );
vec3 phA0 = phDual( map,      vMapUv, phK );
vec3 phA1 = phDual( rockDiff, vMapUv, phK );
vec3 phA2 = phDual( snowDiff, vMapUv, phK );
vec3 phA3 = phDual( mudDiff,  vMapUv, phK );
float phM = phNoise( vWorldPos.xz * ${f(MACRO_VAR_FREQ)} + vec2( 7.31, 2.17 ) );
// Hue-corrective tints: source textures are warm (grass 173/148/122, rock
// 131/105/81 sRGB means) — red is cut and blue boosted to land cold-steppe.
phA0 *= mix( vec3( 0.64, 0.83, 0.94 ), vec3( 0.42, 0.62, 0.74 ), phM ); // cold straw <-> sage-grey
phA1 *= mix( vec3( 0.58, 1.00, 1.85 ), vec3( 0.42, 0.75, 1.45 ), phM ); // granite <-> wet blue slate
phA2 *= mix( vec3( 1.03, 1.02, 1.00 ), vec3( 0.88, 0.92, 1.00 ), phM ); // sunlit <-> shadowed blue
phA3 *= mix( vec3( 0.72, 0.90, 1.26 ), vec3( 0.50, 0.66, 1.05 ), phM ); // cold earth <-> soaked grey
vec4 phH = vec4(
	dot( phA0, vec3( 0.3333 ) ),
	dot( phA1, vec3( 0.3333 ) ) * 1.3 + 0.1,
	0.62, // constant height proxy for snow (was noise — saves 1 noise call)
	dot( phA3, vec3( 0.3333 ) ) );
vec4 phB = phW * ( phH + 0.3 );
float phTop = max( max( phB.x, phB.y ), max( phB.z, phB.w ) );
phW = max( phB - phTop + ${f(BLEND_DELTA)}, 0.0 );
phW /= dot( phW, vec4( 1.0 ) );
diffuseColor.rgb *= phA0 * phW.x + phA1 * phW.y + phA2 * phW.z + phA3 * phW.w;
// ── Macro color-value bands: 250 m scale drifts tints between snow-drift /
// straw / dark-soil. Two octaves for soft organic shapes. ±10% value, slight
// hue shift toward warm-straw on bright, cool-grey on dark. Snow layer exempt
// (phW.z) so it stays bright regardless of band.
float phBandRaw = phNoise( vWorldPos.xz * ${f(MACRO_BAND_FREQ)} + vec2( 3.71, 5.29 ) );
float phSnowMask = 1.0 - phW.z; // don't affect snow layer
// tint ranges from -10% cool-grey to +10% warm-straw
vec3 phBandTint = mix( vec3( 0.90, 0.90, 0.92 ), vec3( 1.10, 1.08, 1.05 ), phBandRaw );
diffuseColor.rgb *= mix( vec3( 1.0 ), phBandTint, phSnowMask );
// ── Compacted-path tint: darker/cooler strip along spawn-to-herd corridor.
// Spawn is roughly world center (0,0); herd route is ~(200,180) direction.
// Using a deterministic signed-distance-to-line approach, no new uniforms.
vec2 phPathDir = normalize( vec2( 200.0, 180.0 ) ); // spawn→herd vector (xz)
float phPathPerp = abs( dot( vWorldPos.xz, vec2( -phPathDir.y, phPathDir.x ) ) );
float phPathAlong = dot( vWorldPos.xz, phPathDir );
// path exists in the outbound direction (away from center-camp), fade in at 30m
float phPathFade = smoothstep( -30.0, 30.0, phPathAlong );
float phPathT = ( 1.0 - smoothstep( ${f(PATH_WIDTH * (1.0 - PATH_FEATHER))}, ${f(PATH_WIDTH)}, phPathPerp ) )
                * phPathFade * ( 1.0 - phW.z ); // no path tint under deep snow
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( ${f(PATH_DARK)}, ${f(PATH_DARK * 0.97)}, ${f(PATH_DARK * 0.94)} ), phPathT * 0.75 );
// ── Slope-scour darkening: single-octave for perf. 0.019 ≈ 53 m patches.
float phSlopeNoise = phNoise( vWorldPos.xz * 0.019 + vec2( 2.3, 7.1 ) );
float phScourT = smoothstep( ${f(SCOUR_SLOPE_MIN)}, ${f(SCOUR_SLOPE_MIN + 0.3)}, phSlopeNoise )
                 * ( 1.0 - phW.z ) * ( 1.0 - phW.y ); // skip snow and rock
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( ${f(SCOUR_DARK)}, ${f(SCOUR_DARK)}, ${f(SCOUR_DARK * 0.97)} ), phScourT * 0.6 );
`;

const FRAG_COLOR = /* glsl */ `
diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb * ${f(MACRO_NORM)}, ${f(MACRO_TINT)} ); // vColor is vec4 in r184
// ── Sun-facing warmth: geometry-normal dot sun gives amber (sun side) / cool
// steel-blue (shadow side). Pure ALU — no new sampler. World-space geometric
// normal derived from screen-space derivatives of vWorldPos; reliable on terrain
// where the mesh is dense enough (no silhouette aliasing). color_fragment runs
// before normal_fragment_begin so the normal local is not yet declared; we use
// derivatives instead. Snow band gets warmth too — warm-lit snow is the golden-
// hour read. Existing cold-steppe hue tints are preserved (this multiplies over).
{
    // World-space geometric face normal (no new varying, no sampler — pure ALU).
    vec3 phWNormal = normalize( cross( dFdx( vWorldPos ), dFdy( vWorldPos ) ) );
    // Ensure upward-facing (terrain is single-sided from above).
    if ( phWNormal.y < 0.0 ) phWNormal = -phWNormal;
    // Sun-facing term: uSunDir is toward-sun, phWNormal is world up+slope.
    float phSunFacing = clamp( dot( phWNormal, uSunDir ), 0.0, 1.0 );
    // Anti-sun hemisphere: how much does the normal face AWAY from the sun?
    float phShadowFacing = clamp( -dot( phWNormal, uSunDir ), 0.0, 1.0 );
    // Warm amber multiply on sun-facing surfaces (strength 0.70 blend → tint cap).
    // vec3(1.15, 1.05, 0.84) = warm amber that pushes straw toward gold.
    vec3 phLitTarget = mix( vec3( 1.15, 1.05, 0.84 ), vec3( 0.90, 0.98, 1.18 ), uBlueHour );
    float phLitStrength = mix( 0.70, 0.46, uBlueHour );
    vec3 phWarmTint = mix( vec3( 1.0 ), phLitTarget, phSunFacing * phLitStrength );
    // Subtle cool pull on anti-sun hemisphere (shadow side steel-blue).
    // vec3(0.90, 0.95, 1.10) = muted blue-grey like open-sky ambient in shadow.
    vec3 phCoolTarget = mix( vec3( 0.90, 0.95, 1.10 ), vec3( 0.78, 0.88, 1.20 ), uBlueHour );
    float phCoolStrength = mix( 0.50, 0.34, uBlueHour );
    vec3 phCoolTint = mix( vec3( 1.0 ), phCoolTarget, phShadowFacing * phCoolStrength );
    // Apply both: warm side gets amber, shadow side gets cool, mid gets neither.
    diffuseColor.rgb *= phWarmTint * phCoolTint;
}
// ── Snow sparkle: crystalline glints visible when view direction approaches
// sun-reflect (half-vector with flat Y-up normal). Only on snow-dominant
// fragments; fades beyond 18m (sub-pixel at range = shimmer without pop).
// No new sampler — phHash on a fine world-space grid gives crisp point glints.
{
    vec3 phViewDir = normalize( cameraPosition - vWorldPos );
    vec3 phHalf = normalize( phViewDir + uSunDir );
    float phSunView = max( dot( phHalf, vec3( 0.0, 1.0, 0.0 ) ), 0.0 );
    vec2 phGlintUv = vWorldPos.xz * 30.000000; // 180.0 / UV_METERS(6)
    float phGlint = phHash( floor( phGlintUv ) );
    // Two scales of crystals: fine (top 13%) + coarser sparkle clusters (top 20%)
    float phGlintMask = smoothstep( 0.87, 0.95, phGlint ) * 0.6  // fine crystals
                      + smoothstep( 0.80, 0.87, phGlint ) * 0.25; // coarse glow
    float phSparkle = phGlintMask * pow( phSunView, 6.000000 ) * phW.z; // sharpness=6
    float phSparkDist = 1.0 - smoothstep( 8.0, 22.0, distance( vWorldPos, cameraPosition ) );
    vec3 phSparkCol = mix( vec3( 1.0, 0.97, 0.88 ), vec3( 0.70, 0.86, 1.0 ), uBlueHour );
    float phSparkStrength = mix( 0.320000, 0.090000, uBlueHour );
    diffuseColor.rgb += phSparkCol * phSparkle * phSparkDist * phSparkStrength; // strength
}
`;

const FRAG_ROUGH = /* glsl */ `
float roughnessFactor = roughness;
vec4 phRa0 = texture2D( roughnessMap, vRoughnessMapUv );
vec4 phRa1 = texture2D( rockRA, vRoughnessMapUv );
vec4 phRa2 = texture2D( snowRA, vRoughnessMapUv );
vec4 phRa3 = texture2D( mudRA, vRoughnessMapUv );
// ── Per-band roughness: snow iciness variation (0.25 glazed → 0.85 powdery).
// Mud and rock use constant roughness from texture to save 2 noise calls.
float phSnowRough = phRa2.g * mix( 0.25, 0.85, phNoise( vWorldPos.xz * 0.07 ) );
roughnessFactor *= dot( vec4( phRa0.g, phRa1.g, phSnowRough, phRa3.g ), phW );
float phAo = dot( vec4( phRa0.r, phRa1.r, phRa2.r, phRa3.r ), phW );
`;

const FRAG_NORMAL = /* glsl */ `
vec3 phMapN =
	  phDualN( normalMap, vNormalMapUv, phK ) * phW.x
	+ phDualN( rockNor,  vNormalMapUv, phK ) * phW.y
	+ phDualN( snowNor,  vNormalMapUv, phK ) * phW.z
	+ phDualN( mudNor,   vNormalMapUv, phK ) * phW.w;
// ── Micro-detail normal: high-frequency relief visible at eye level, fades
// out 25–45 m so it never shimmers at range. Uses rock_face_03_nor_gl at 42x
// repeat. Blended with 0.4 strength — kills the "flat blurry ground" read.
float phCamDist = distance( vWorldPos, cameraPosition );
float phMicroFade = 1.0 - smoothstep( ${f(MICRO_FADE_NEAR)}, ${f(MICRO_FADE_FAR)}, phCamDist );
vec2 phMicroUv = vWorldPos.xz * ${f(MICRO_REPEAT / UV_METERS)};
vec3 phMicroN = texture2D( microNorTex, phMicroUv ).rgb * 2.0 - 1.0;
phMicroN.xy *= 0.55; // soften — detail, not rock-face aggression
phMapN = normalize( phMapN + phMicroN * 0.40 * phMicroFade * uMicroDetail );
phMapN.xy *= normalScale;
normal = normalize( tbn * phMapN );
`;

const FRAG_AO = /* glsl */ `
float ambientOcclusion = ( phAo - 1.0 ) * aoMapIntensity + 1.0;
reflectedLight.indirectDiffuse *= ambientOcclusion;
#if defined( USE_ENVMAP ) && defined( STANDARD )
	float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
	reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
#endif
`;

/**
 * 4-way PBR splat material (withered_grass / rock_face_03 / snow_02 /
 * brown_mud_02) over MeshStandardMaterial via onBeforeCompile — lights,
 * shadows and fog keep working. Grass set rides the built-in map/normalMap/
 * roughnessMap/aoMap slots so all defines + varyings exist; the vertex shader
 * rewrites those UV varyings to world-space xz / UV_METERS, which also keeps
 * the derivative-based tangent frame (getTangentFrame on vNormalMapUv)
 * consistent with our sampling.
 */
export function createTerrainMaterial(): THREE.MeshStandardMaterial {
  const grass = loadSet('withered_grass');
  const rock = loadSet('rock_face_03');
  const snow = loadSet('snow_02');
  const mud = loadSet('brown_mud_02');
  // Micro-detail normal: high-frequency version of rock_face_03 normal reused
  // at MICRO_REPEAT (42×) scale. Same texture object is fine — separate UV.
  const microNor = tex('rock_face_03', 'nor_gl');
  const sunDir = new THREE.Vector3(-0.55, 0.57, -0.61).normalize();
  const blueHour = { value: 0 };

  const mat = new THREE.MeshStandardMaterial({
    map: grass.diff,
    normalMap: grass.nor,
    roughnessMap: grass.ra,
    aoMap: grass.ra,
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    normalScale: new THREE.Vector2(NORMAL_SCALE, NORMAL_SCALE),
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      rockDiff: { value: rock.diff },
      rockNor: { value: rock.nor },
      rockRA: { value: rock.ra },
      snowDiff: { value: snow.diff },
      snowNor: { value: snow.nor },
      snowRA: { value: snow.ra },
      mudDiff: { value: mud.diff },
      mudNor: { value: mud.nor },
      mudRA: { value: mud.ra },
      microNorTex: { value: microNor },
      uMicroDetail: { value: 1 },
      // Atmospheric key direction, updated by Terrain.setSunDirection().
      uSunDir: { value: sunDir },
      uBlueHour: blueHour,
    });
    WorldQuality.register({
      key: 'terrain.detail', label: 'Terrain Detail', kind: 'toggle', def: 1,
      get: () => shader.uniforms.uMicroDetail.value,
      set: (v) => { shader.uniforms.uMicroDetail.value = v; },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERT_DECL)
      .replace('#include <fog_vertex>', VERT_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAG_DECL)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <aomap_fragment>', FRAG_AO);
  };
  mat.userData.phSetSunDirection = (dir: THREE.Vector3) => sunDir.copy(dir).normalize();
  mat.userData.phSetBlueHour = (on: boolean) => { blueHour.value = on ? 1 : 0; };
  return mat;
}

export function setTerrainMaterialSunDirection(material: THREE.Material | THREE.Material[], dir: THREE.Vector3): void {
  const mats = Array.isArray(material) ? material : [material];
  for (const mat of mats) {
    (mat.userData.phSetSunDirection as ((d: THREE.Vector3) => void) | undefined)?.(dir);
  }
}

export function setTerrainMaterialBlueHour(material: THREE.Material | THREE.Material[], on: boolean): void {
  const mats = Array.isArray(material) ? material : [material];
  for (const mat of mats) {
    (mat.userData.phSetBlueHour as ((v: boolean) => void) | undefined)?.(on);
  }
}
