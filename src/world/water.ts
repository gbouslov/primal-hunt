import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';

/**
 * Frozen lakes. Basins were probed offline against the FROZEN Terrain.height()
 * (grid scan + flood fill, see INTEGRATION-terrain.md) — hardcoding is safe
 * because height() is deterministic and may not change. Ice sits slightly
 * above the basin floor (max wade ~1.2 m); collision stays terrain-based, so
 * the player wades visually through shallow ice. Acceptable v1, documented.
 */
interface Basin {
  cx: number;
  cz: number;
  sx: number;
  sz: number;
  level: number; // world y of the ice sheet
}

const BASINS: Basin[] = [
  { cx: -36, cz: 322, sx: 126, sz: 66, level: 0.43 }, // floor -0.77, ~3400 m², near wolf den
  { cx: 294, cz: 46, sx: 74, sz: 138, level: 4.68 }, // floor 3.88, ~4900 m²
];

/** R = crack streaks, G = wind-blown snow blobs. Deterministic. */
function crackSnowTexture(): THREE.CanvasTexture {
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d')!;
  const rng = mulberry32(WORLD_SEED + 13);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, s, s);
  ctx.lineCap = 'round';
  // Pressure cracks: jagged polylines, a faint wide halo under a sharp core.
  for (let c = 0; c < 46; c++) {
    let x = rng() * s;
    let y = rng() * s;
    let ang = rng() * Math.PI * 2;
    const segs = 6 + Math.floor(rng() * 10);
    const pts: [number, number][] = [[x, y]];
    for (let i = 0; i < segs; i++) {
      ang += (rng() - 0.5) * 1.1;
      x += Math.cos(ang) * (8 + rng() * 26);
      y += Math.sin(ang) * (8 + rng() * 26);
      pts.push([x, y]);
    }
    for (const [w, a] of [
      [5 + rng() * 4, 0.16],
      [1 + rng() * 1.4, 0.55 + rng() * 0.4],
    ] as const) {
      ctx.strokeStyle = `rgba(255,0,0,${a})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts) ctx.lineTo(p[0], p[1]);
      ctx.stroke();
    }
  }
  // Snow drifts: soft green radial blobs.
  for (let b = 0; b < 26; b++) {
    const x = rng() * s;
    const y = rng() * s;
    const r = 20 + rng() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,255,0,${0.35 + rng() * 0.45})`);
    g.addColorStop(1, 'rgba(0,255,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Tiny PMREM of the sky for glossy ice reflections. Sun/sky params mirror
 * SkySystem (sky.ts) — if the atmosphere agent retunes the sky, update here.
 */
function skyEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const sky = new Sky();
  sky.scale.setScalar(1000);
  const u = sky.material.uniforms;
  u.turbidity.value = 5.5;
  u.rayleigh.value = 1.8;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.85;
  u.sunPosition.value.setFromSphericalCoords(
    1,
    Math.PI / 2 - THREE.MathUtils.degToRad(14),
    THREE.MathUtils.degToRad(205),
  );
  const scene = new THREE.Scene();
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.03);
  pmrem.dispose();
  return rt.texture;
}

const FRAG_MAP = /* glsl */ `
vec2 phUv = vWPos.xz * 0.05;
vec4 phT = texture2D( crackTex, phUv );
vec4 phT2 = texture2D( crackTex, phUv * 0.29 + 0.47 );
float phCrack = max( phT.r, phT2.r * 0.8 );
float phSnow = smoothstep( 0.4, 0.8, phT2.g + phT.g * 0.45 );
vec3 phIce = mix( vec3( 0.30, 0.44, 0.46 ), vec3( 0.012, 0.055, 0.065 ), smoothstep( 0.0, 1.5, vDepth ) );
phIce = mix( phIce, vec3( 0.72, 0.81, 0.85 ), phCrack * 0.55 );
phIce = mix( phIce, vec3( 0.85, 0.88, 0.92 ), phSnow );
diffuseColor.rgb = phIce;
`;

const FRAG_ROUGH = /* glsl */ `
float roughnessFactor = roughness;
roughnessFactor = mix( roughnessFactor, 0.5, phCrack * 0.6 );
roughnessFactor = mix( roughnessFactor, 0.9, phSnow );
`;

function iceMaterial(renderer: THREE.WebGLRenderer): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.07,
    metalness: 0,
    envMap: skyEnv(renderer),
    envMapIntensity: 0.85,
  });
  const crackTex = crackSnowTexture();
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.crackTex = { value: crackTex };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float depth;\nvarying float vDepth;\nvarying vec3 vWPos;',
      )
      .replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\nvDepth = depth;\nvWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vDepth;\nvarying vec3 vWPos;\nuniform sampler2D crackTex;',
      )
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH);
  };
  return mat;
}

/** Two frozen lakes in probed basins of the existing heightfield. Static — no update(). */
export class IceWater {
  group = new THREE.Group();

  constructor(scene: THREE.Scene, terrain: Terrain, renderer: THREE.WebGLRenderer) {
    const mat = iceMaterial(renderer);
    for (const b of BASINS) {
      const segX = Math.round(b.sx / 3);
      const segZ = Math.round(b.sz / 3);
      const geo = new THREE.PlaneGeometry(b.sx, b.sz, segX, segZ);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const depth = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        const h = terrain.height(b.cx + pos.getX(i), b.cz + pos.getZ(i));
        depth[i] = Math.max(b.level - h, 0);
      }
      geo.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(b.cx, b.level, b.cz);
      mesh.receiveShadow = true;
      mesh.name = 'iceWater';
      this.group.add(mesh);
    }
    scene.add(this.group);
  }
}
