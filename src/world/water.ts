import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';
import { WorldQuality } from './world-quality';

/**
 * Frozen lakes. Basins probed offline against FROZEN Terrain.height()
 * (grid scan + flood fill). Hardcoding is safe — height() is deterministic.
 */
export interface Basin { cx:number; cz:number; sx:number; sz:number; level:number }

const BASINS: Basin[] = [
  { cx: -36, cz: 322, sx: 126, sz:  66, level: 0.43 },
  { cx: 294, cz:  46, sx:  74, sz: 138, level: 4.68 },
];

/** Read-only view of the hardcoded lake basins — consumed by gameplay/terrain systems. */
export const ICE_BASINS: readonly Basin[] = BASINS;

const WIND_ANGLE = 0.38; // ~22° — sastrugi streak direction, world-consistent
const ENV_INTENSITY_HI = 0.96;
const ENV_INTENSITY_LO = 0.50;

// ── Procedural crack / snow blob texture (R=cracks, G=snow blobs) ─────────
function crackSnowTexture(): THREE.CanvasTexture {
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d')!;
  const rng = mulberry32(WORLD_SEED + 13);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, s, s);
  ctx.lineCap = 'round';
  for (let c = 0; c < 46; c++) {
    let x = rng() * s, y = rng() * s, ang = rng() * Math.PI * 2;
    const pts: [number,number][] = [[x,y]];
    for (let i = 0; i < 6 + Math.floor(rng() * 10); i++) {
      ang += (rng() - 0.5) * 1.1;
      x += Math.cos(ang) * (8 + rng() * 26);
      y += Math.sin(ang) * (8 + rng() * 26);
      pts.push([x,y]);
    }
    for (const [w, a] of [[5+rng()*4,0.16],[1+rng()*1.4,0.55+rng()*0.4]] as const) {
      ctx.strokeStyle = `rgba(255,0,0,${a})`; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(pts[0][0],pts[0][1]);
      for (const p of pts) ctx.lineTo(p[0],p[1]); ctx.stroke();
    }
  }
  for (let b = 0; b < 26; b++) {
    const bx=rng()*s, by=rng()*s, r=20+rng()*60;
    const g = ctx.createRadialGradient(bx,by,0,bx,by,r);
    g.addColorStop(0,`rgba(0,255,0,${0.35+rng()*0.45})`); g.addColorStop(1,'rgba(0,255,0,0)');
    ctx.fillStyle=g; ctx.fillRect(bx-r,by-r,r*2,r*2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ── Tiny PMREM sky for glossy reflections ─────────────────────────────────
function skyEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const sky = new Sky(); sky.scale.setScalar(1000);
  const u = sky.material.uniforms;
  u.turbidity.value=5.5; u.rayleigh.value=1.8;
  u.mieCoefficient.value=0.004; u.mieDirectionalG.value=0.85;
  u.sunPosition.value.setFromSphericalCoords(
    1, Math.PI/2-THREE.MathUtils.degToRad(14), THREE.MathUtils.degToRad(205));
  const scene=new THREE.Scene(); scene.add(sky);
  const pmrem=new THREE.PMREMGenerator(renderer);
  const rt=pmrem.fromScene(scene,0.03); pmrem.dispose();
  return rt.texture;
}

// ── Shader chunks — vParallax: view-dir XZ × depth for fake sub-surface offset ─

const VERT_PARS = /* glsl */`
attribute float depth;
attribute float shoreT;
varying float vDepth;
varying float vShoreT;
varying vec3 vWPos;
varying vec3 vWNormal;
varying vec2 vParallax;`;

const VERT_END = /* glsl */`
vDepth  = depth;
vShoreT = shoreT;
vWPos   = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNormal = normalize(mat3(modelMatrix) * objectNormal);
// Camera-to-fragment in world XZ, scaled by depth for parallax offset.
// cameraPosition is a built-in Three.js vertex-shader uniform.
vec3 toFrag = normalize(vWPos - cameraPosition);
vParallax = toFrag.xz * clamp(depth * 0.018, 0.0, 0.06);`;

const FRAG_PARS = /* glsl */`
varying float vDepth; varying float vShoreT; varying vec3 vWPos; varying vec3 vWNormal; varying vec2 vParallax;
uniform sampler2D crackTex; uniform sampler2D snowDiffTex; uniform sampler2D snowNorTex;
uniform sampler2D ice001Color; uniform sampler2D ice001Nor; uniform sampler2D ice001Rough;
uniform sampler2D ice004Nor;   uniform sampler2D ice004Rough;
uniform float windAngle; uniform float uDetail;`;

// uDetail multiplies the sastrugi mask so the layering disappears at 0
const FRAG_MAP = /* glsl */`
vec2 wUv1=vWPos.xz*0.038; vec2 wUv1b=vWPos.xz*0.022+vParallax; vec2 wUv2=vWPos.xz*0.055+vec2(0.31,0.17);
float cosW=cos(windAngle); float sinW=sin(windAngle);
vec2 wd=vec2(cosW,sinW); vec2 wp=vWPos.xz*0.018;
vec2 sasUv=vec2(dot(wp,wd)*0.34, dot(wp,vec2(-sinW,cosW)));
vec2 crUv=vWPos.xz*0.05; vec2 crUv2=vWPos.xz*0.029+vec2(0.47,0.19);
vec4 ice1Col=texture2D(ice001Color,wUv1); vec4 ice1ColB=texture2D(ice001Color,wUv1b);
vec4 ice1Rough=texture2D(ice001Rough,wUv1); vec4 ice4Rough=texture2D(ice004Rough,wUv2);
vec4 snowD=texture2D(snowDiffTex,sasUv); vec4 phT=texture2D(crackTex,crUv); vec4 phT2=texture2D(crackTex,crUv2);
// Depth / shore masks — compress shallow depth so 0.3m reads as "deep"
float depthNorm=smoothstep(0.0,0.55,vDepth); float centerMask=vShoreT;
float rimFrost=1.0-smoothstep(0.0,0.12,vShoreT);
float procCrack=max(phT.r,phT2.r*0.8);
float sastrugiMask=(smoothstep(0.50,0.80,snowD.r)*0.8+smoothstep(0.35,0.70,phT.g+phT2.g*0.5)*0.2)*0.90*uDetail;
float frostWeight=ice1Rough.r*0.50+ice4Rough.r*0.50;
// Colour palette: midnight-teal deep → teal-blue mid → blue-grey shallow
vec3 iceDeep=vec3(0.005,0.018,0.042); vec3 iceMid=vec3(0.04,0.12,0.22); vec3 iceShallow=vec3(0.20,0.32,0.40);
vec3 photoIce=ice1Col.rgb*vec3(0.55,0.78,1.0);        // photo tinted cyan
vec3 underIce=vec3(0.02,0.055,0.10)+ice1ColB.rgb*vec3(0.08,0.22,0.40)*0.20; // parallax sub-surface
float depthBase=depthNorm*centerMask;
vec3 phIce=mix(iceShallow,iceDeep,pow(depthBase,0.70));
phIce=mix(phIce,iceMid,smoothstep(0.08,0.55,depthBase)*(1.0-depthBase*0.70));
phIce=mix(phIce,underIce,depthBase*0.55);
phIce=mix(phIce,photoIce,clamp((1.0-depthBase)*0.32+frostWeight*0.12,0.0,0.38));
phIce=mix(phIce,vec3(0.38,0.56,0.70),frostWeight*0.42);
float photoLum=dot(ice1Col.rgb,vec3(0.299,0.587,0.114));
phIce=mix(phIce,vec3(0.55,0.74,0.88),clamp(max(procCrack*0.70,(photoLum-0.45)*0.80),0.0,1.0));
phIce=mix(phIce,vec3(0.72,0.82,0.90),sastrugiMask*0.70);
phIce=mix(phIce,vec3(0.82,0.89,0.93),rimFrost*0.88);
diffuseColor.rgb=phIce;`;

// ── Roughness pass — glassy deep centre, frosted edges, rough sastrugi ────
const FRAG_ROUGH = /* glsl */`
float roughnessFactor=roughness;
float glassyZone=depthNorm*centerMask;
roughnessFactor=mix(roughnessFactor,0.04,glassyZone*0.85);
roughnessFactor=mix(roughnessFactor,ice1Rough.r*0.55+0.05,0.50);
roughnessFactor=mix(roughnessFactor,roughnessFactor*0.75+ice4Rough.r*0.25,0.40);
roughnessFactor=mix(roughnessFactor,0.12,procCrack*0.60);
// cosW/sinW declared in FRAG_MAP scope above
vec2 windDir2=vec2(cosW,sinW);
roughnessFactor=mix(roughnessFactor,0.06,abs(dot(normalize(vWPos.xz),windDir2))*glassyZone*0.35);
roughnessFactor=mix(roughnessFactor,0.65,sastrugiMask*0.75);
roughnessFactor=mix(roughnessFactor,0.75,rimFrost*0.85);
roughnessFactor=clamp(roughnessFactor,0.03,1.0);`;

// ── Normal pass — ice001 surface cracks + ice004 detail + sastrugi ────────
const FRAG_NORMAL = /* glsl */`
#ifdef USE_NORMALMAP
  vec3 mapN=texture2D(normalMap,vNormalMapUv).xyz*2.0-1.0; mapN.xy*=normalScale; normal=normalize(tbn*mapN);
#endif
vec3 iceSurfN=texture2D(ice001Nor,wUv1).xyz*2.0-1.0; iceSurfN.xy*=0.70; iceSurfN=normalize(iceSurfN);
vec3 iceDetN=texture2D(ice004Nor,wUv2).xyz*2.0-1.0;  iceDetN.xy*=0.35;  iceDetN=normalize(iceDetN);
vec3 iceN=normalize(iceSurfN+iceDetN*0.40);
vec3 iceWorld=normalize(vWNormal+iceN.x*vec3(1.0,0.0,0.0)+iceN.y*vec3(0.0,0.0,1.0));
vec3 sn=texture2D(snowNorTex,sasUv*1.6).xyz*2.0-1.0; sn.xy*=0.55; sn=normalize(sn);
vec3 snWorld=normalize(vWNormal+sn.x*vec3(1.0,0.0,0.0)+sn.y*vec3(0.0,0.0,1.0));
normal=normalize(mix(normal,iceWorld,0.75));
normal=normalize(mix(normal,snWorld,(sastrugiMask*0.55+rimFrost*0.20)*uDetail));`;

// ── Texture loader ────────────────────────────────────────────────────────
function loadTex(path: string, linear=false): THREE.Texture {
  const t = new THREE.TextureLoader().load(path);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = linear ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
  return t;
}

// ── Material ───────────────────────────────────────────────────────────────

interface IceMaterialResult {
  mat: THREE.MeshStandardMaterial;
  /** Live reference to the compiled shader's uniform set; null until first compile. */
  shaderRef: { uniforms: Record<string, THREE.IUniform> | null };
}

function iceMaterial(renderer: THREE.WebGLRenderer): IceMaterialResult {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.07, metalness: 0,
    envMap: skyEnv(renderer), envMapIntensity: ENV_INTENSITY_HI,
  });
  const crackTex    = crackSnowTexture();
  const snowDiffTex = loadTex('/assets/textures/snow_02/snow_02_diff_2k.jpg');
  const snowNorTex  = loadTex('/assets/textures/snow_02/snow_02_nor_gl_2k.jpg', true);
  // ambientCG Ice001 — clear ice slab with large cracks and trapped air
  const ice001Color = loadTex('/assets/textures/wave2/ice001/Ice001_1K_Color.jpg');
  const ice001Nor   = loadTex('/assets/textures/wave2/ice001/Ice001_1K_NormalGL.jpg', true);
  const ice001Rough = loadTex('/assets/textures/wave2/ice001/Ice001_1K_Roughness.jpg', true);
  // ambientCG Ice004 — milky granular ice, adds detail breakup
  const ice004Nor   = loadTex('/assets/textures/wave2/ice004/Ice004_1K_NormalGL.jpg', true);
  const ice004Rough = loadTex('/assets/textures/wave2/ice004/Ice004_1K_Roughness.jpg', true);

  const ref: IceMaterialResult['shaderRef'] = { uniforms: null };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.crackTex    = { value: crackTex    };
    shader.uniforms.snowDiffTex = { value: snowDiffTex };
    shader.uniforms.snowNorTex  = { value: snowNorTex  };
    shader.uniforms.ice001Color = { value: ice001Color };
    shader.uniforms.ice001Nor   = { value: ice001Nor   };
    shader.uniforms.ice001Rough = { value: ice001Rough };
    shader.uniforms.ice004Nor   = { value: ice004Nor   };
    shader.uniforms.ice004Rough = { value: ice004Rough };
    shader.uniforms.windAngle   = { value: WIND_ANGLE  };
    shader.uniforms.uDetail     = { value: 1.0         };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',     `#include <common>\n${VERT_PARS}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${VERT_END}`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>',              `#include <common>\n${FRAG_PARS}`)
      .replace('#include <map_fragment>',         FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>',  FRAG_NORMAL);

    ref.uniforms = shader.uniforms as Record<string, THREE.IUniform>;
  };

  return { mat, shaderRef: ref };
}

// ── shoreT attribute: 0=edge, 1=deepest centre ────────────────────────────
function computeShoreT(pos: THREE.BufferAttribute, hx: number, hz: number): Float32Array {
  const out = new Float32Array(pos.count);
  for (let i=0; i<pos.count; i++) {
    const dx = 1.0 - Math.abs(pos.getX(i)) / hx;
    const dz = 1.0 - Math.abs(pos.getZ(i)) / hz;
    out[i] = Math.min(dx, dz);
  }
  return out;
}

// ── Public class ───────────────────────────────────────────────────────────
/** Two frozen lakes in probed basins of the existing heightfield. Static — no update(). */
export class IceWater {
  group = new THREE.Group();
  private _mat: THREE.MeshStandardMaterial;
  private _shaderRef: IceMaterialResult['shaderRef'];
  private _detail = 1;

  constructor(scene: THREE.Scene, terrain: Terrain, renderer: THREE.WebGLRenderer) {
    const { mat, shaderRef } = iceMaterial(renderer);
    this._mat = mat;
    this._shaderRef = shaderRef;

    for (const b of BASINS) {
      const segX = Math.round(b.sx/3);
      const segZ = Math.round(b.sz/3);
      const geo  = new THREE.PlaneGeometry(b.sx, b.sz, segX, segZ);
      geo.rotateX(-Math.PI/2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const depth = new Float32Array(pos.count);
      for (let i=0; i<pos.count; i++) {
        depth[i] = Math.max(b.level - terrain.height(b.cx+pos.getX(i), b.cz+pos.getZ(i)), 0);
      }
      geo.setAttribute('depth',  new THREE.BufferAttribute(depth,  1));
      geo.setAttribute('shoreT', new THREE.BufferAttribute(computeShoreT(pos, b.sx*0.5, b.sz*0.5), 1));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(b.cx, b.level, b.cz);
      mesh.receiveShadow = true;
      mesh.name = 'iceWater';
      this.group.add(mesh);
    }
    scene.add(this.group);

    // Register quality control — uniform path avoids shader recompile on toggle
    WorldQuality.register({
      key: 'water.detail',
      label: 'Water Detail',
      kind: 'toggle',
      def: 1,
      set: (v: number) => {
        this._detail = v;
        if (this._shaderRef.uniforms) {
          this._shaderRef.uniforms['uDetail'].value = v;
        } else {
          const prev = this._mat.onBeforeCompile;
          this._mat.onBeforeCompile = (shader, renderer2) => {
            prev(shader, renderer2);
            if (this._shaderRef.uniforms) {
              this._shaderRef.uniforms['uDetail'].value = this._detail;
            }
          };
          this._mat.needsUpdate = true;
        }
        this._mat.envMapIntensity = v >= 0.5 ? ENV_INTENSITY_HI : ENV_INTENSITY_LO;
      },
      get: () => this._detail,
    });
  }
}
