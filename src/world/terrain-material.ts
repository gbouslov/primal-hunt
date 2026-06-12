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
	0.5 + 0.3 * phNoise( vWorldPos.xz * 0.31 ),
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
float phBandRaw = phNoise( vWorldPos.xz * ${f(MACRO_BAND_FREQ)} + vec2( 3.71, 5.29 ) )
                + phNoise( vWorldPos.xz * ${f(MACRO_BAND_FREQ * 1.8)} + vec2( 1.13, 8.47 ) ) * 0.5;
phBandRaw /= 1.5; // normalise to 0..1
float phSnowMask = 1.0 - phW.z; // don't affect snow layer
// tint ranges from -10% cool-grey to +10% warm-straw
vec3 phBandTint = mix( vec3( 0.90, 0.90, 0.92 ), vec3( 1.10, 1.08, 1.05 ), phBandRaw );
diffuseColor.rgb *= mix( vec3( 1.0 ), phBandTint, phSnowMask );
`;

const FRAG_COLOR = /* glsl */ `
diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb * ${f(MACRO_NORM)}, ${f(MACRO_TINT)} ); // vColor is vec4 in r184
`;

const FRAG_ROUGH = /* glsl */ `
float roughnessFactor = roughness;
vec4 phRa0 = texture2D( roughnessMap, vRoughnessMapUv );
vec4 phRa1 = texture2D( rockRA, vRoughnessMapUv );
vec4 phRa2 = texture2D( snowRA, vRoughnessMapUv );
vec4 phRa3 = texture2D( mudRA, vRoughnessMapUv );
roughnessFactor *= dot( vec4( phRa0.g, phRa1.g, phRa2.g, phRa3.g ), phW );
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
  return mat;
}
