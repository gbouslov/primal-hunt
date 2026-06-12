import * as THREE from 'three';

// Procedural canvas textures + materials for the caveman garment pass. Split out
// of garments.ts to keep that file under the 300-line budget. All textures are
// cached/singletons — never mutated after creation, so sharing across rigs is safe.
//
// REALISM Wave-1B: garments now ship REAL normal + roughness maps so hide / fur /
// leather read as grimy worn material with depth, not flat brown paint. Fully
// procedural (canvas) — zero network dependency; Poly Haven was unnecessary at
// the grain scale these garments need.

const buckskinCache = new Map<string, THREE.CanvasTexture>();

/** Sobel a greyscale canvas into a tangent-space normal map. strength tunes relief. */
const heightToNormal = (src: HTMLCanvasElement, strength: number): THREE.CanvasTexture => {
  const N = src.width;
  const sctx = src.getContext('2d')!;
  const h = sctx.getImageData(0, 0, N, N).data;
  const lum = (x: number, y: number): number => {
    const o = (((y + N) % N) * N + ((x + N) % N)) * 4;
    return (h[o] * 0.299 + h[o + 1] * 0.587 + h[o + 2] * 0.114) / 255;
  };
  const out = document.createElement('canvas');
  out.width = out.height = N;
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(N, N);
  const d = img.data;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const gx = (lum(x - 1, y) - lum(x + 1, y)) * strength;
      const gy = (lum(x, y - 1) - lum(x, y + 1)) * strength;
      const inv = 1 / Math.hypot(gx, gy, 1);
      const o = (y * N + x) * 4;
      d[o] = (gx * inv * 0.5 + 0.5) * 255;
      d[o + 1] = (gy * inv * 0.5 + 0.5) * 255;
      d[o + 2] = (inv * 0.5 + 0.5) * 255;
      d[o + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(out);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
};

/**
 * Mottled tan-brown buckskin: blotchy hide albedo with darker stitch seam lines,
 * plus a derived normal + roughness map so the hide catches light as worn,
 * pitted leather instead of flat tan fabric.
 */
export const buckskinTexture = (base: string, seam: string): THREE.CanvasTexture => {
  const cacheKey = `${base}|${seam}`;
  const hit = buckskinCache.get(cacheKey);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  const bc = new THREE.Color(base);
  for (let i = 0; i < 320; i++) {
    const lighten = Math.random() < 0.5;
    const k = 0.74 + Math.random() * 0.4;
    const col = bc.clone().multiplyScalar(lighten ? Math.min(1.3, k + 0.15) : k);
    ctx.fillStyle = `rgba(${(col.r * 255) | 0},${(col.g * 255) | 0},${(col.b * 255) | 0},0.22)`;
    const r = 5 + Math.random() * 26;
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // fine cracks / grain pitting for the normal map to pick up
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 22, y + (Math.random() - 0.5) * 22);
    ctx.stroke();
  }
  ctx.strokeStyle = seam;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 6]);
  for (const seg of [[40, 0, 64, 256], [200, 0, 176, 256], [0, 96, 256, 120]]) {
    ctx.beginPath();
    ctx.moveTo(seg[0], seg[1]);
    ctx.lineTo(seg[2], seg[3]);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  // attach derived maps so garments.ts can read them off the albedo texture
  (tex as { phNormal?: THREE.Texture }).phNormal = heightToNormal(c, 2.2);
  (tex as { phRough?: THREE.Texture }).phRough = buildLeatherRough();
  buckskinCache.set(cacheKey, tex);
  return tex;
};

let leatherRough: THREE.CanvasTexture | null = null;
/** Blotchy roughness for worn hide — some patches buffed shiny, most matte/grimy. */
const buildLeatherRough = (): THREE.CanvasTexture => {
  if (leatherRough) return leatherRough;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#c8c8c8'; // ~0.78 base roughness
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 180; i++) {
    const v = 120 + ((Math.random() * 110) | 0);
    ctx.fillStyle = `rgba(${v},${v},${v},0.2)`;
    ctx.beginPath();
    ctx.arc(Math.random() * 128, Math.random() * 128, 6 + Math.random() * 20, 0, Math.PI * 2);
    ctx.fill();
  }
  leatherRough = new THREE.CanvasTexture(c);
  leatherRough.wrapS = leatherRough.wrapT = THREE.RepeatWrapping;
  leatherRough.colorSpace = THREE.NoColorSpace;
  return leatherRough;
};

let furTex: THREE.CanvasTexture | null = null;
let furNormal: THREE.CanvasTexture | null = null;
let furRough: THREE.CanvasTexture | null = null;

/** Greyscale DIRECTIONAL fur-streak noise; tinted per garment via material.color. */
const furSource = (): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7a7a7a';
  ctx.fillRect(0, 0, 128, 128);
  // long downward strands — directional so fur reads as combed pelt, not static
  for (let i = 0; i < 3200; i++) {
    const v = 70 + Math.floor(Math.random() * 130);
    ctx.strokeStyle = `rgb(${v},${v - 6},${v - 14})`;
    ctx.lineWidth = Math.random() < 0.3 ? 1.4 : 1;
    const x = Math.random() * 128;
    const y = Math.random() * 128;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 2.5, y + 6 + Math.random() * 13);
    ctx.stroke();
  }
  return c;
};

const furTexture = (): THREE.CanvasTexture => {
  if (furTex) return furTex;
  const c = furSource();
  furTex = new THREE.CanvasTexture(c);
  furTex.wrapS = furTex.wrapT = THREE.RepeatWrapping;
  // strong directional normal: clumps + strands catch grazing light
  furNormal = heightToNormal(c, 3.0);
  furNormal.repeat.set(1, 1);
  furRough = buildFurRough();
  return furTex;
};

let furRoughCache: THREE.CanvasTexture | null = null;
/** Fur roughness: fur is matte (high) but tips/clumps catch slightly oilier light. */
const buildFurRough = (): THREE.CanvasTexture => {
  if (furRoughCache) return furRoughCache;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e0e0e0'; // ~0.88 base
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 60; i++) {
    const v = 170 + ((Math.random() * 70) | 0);
    ctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
    ctx.beginPath();
    ctx.arc(Math.random() * 64, Math.random() * 64, 4 + Math.random() * 10, 0, Math.PI * 2);
    ctx.fill();
  }
  furRoughCache = new THREE.CanvasTexture(c);
  furRoughCache.wrapS = furRoughCache.wrapT = THREE.RepeatWrapping;
  furRoughCache.colorSpace = THREE.NoColorSpace;
  return furRoughCache;
};

/** Soft fur material — hide garments + pelt mantles. Now with real normal +
 *  roughness maps so fur has directional depth instead of flat brown paint. */
export const furMat = (hex: string): THREE.MeshStandardMaterial => {
  const map = furTexture();
  return new THREE.MeshStandardMaterial({
    color: hex, map, normalMap: furNormal!, normalScale: new THREE.Vector2(0.9, 1.4),
    roughnessMap: furRough!, roughness: 0.95, metalness: 0, side: THREE.DoubleSide,
  });
};

let hairTex: THREE.CanvasTexture | null = null;
let hairNormal: THREE.CanvasTexture | null = null;
let hairRough: THREE.CanvasTexture | null = null;

/**
 * Coarse MATTED-HAIR source: thick vertical greasy strands bundled into irregular
 * clumps with dark gaps between them. Strongly DIRECTIONAL (long-axis vertical) so
 * the derived normal gives locks an anisotropic-ish sheen down their length, and
 * the clump gaps read as separated matted dreads, not a uniform shell.
 */
const hairSource = (): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4a4a4a'; // dark base so gaps between clumps read as shadow
  ctx.fillRect(0, 0, 128, 128);
  // a few wide bright clump-bands (the lit faces of fat matted locks)
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * 128;
    const w = 6 + Math.random() * 12;
    const g = ctx.createLinearGradient(x - w, 0, x + w, 0);
    g.addColorStop(0, 'rgba(40,40,40,0)');
    g.addColorStop(0.5, `rgba(${150 + (Math.random() * 60 | 0)},${145},${135},0.55)`);
    g.addColorStop(1, 'rgba(40,40,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - w, 0, w * 2, 128);
  }
  // long greasy strands running top→bottom, varied brightness for matted grain
  for (let i = 0; i < 2600; i++) {
    const v = 55 + Math.floor(Math.random() * 150);
    ctx.strokeStyle = `rgba(${v},${v - 5},${v - 12},0.6)`;
    ctx.lineWidth = Math.random() < 0.22 ? 1.8 : 1;
    const x = Math.random() * 128;
    ctx.beginPath();
    ctx.moveTo(x, Math.random() * 30);
    ctx.lineTo(x + (Math.random() - 0.5) * 6, 98 + Math.random() * 30);
    ctx.stroke();
  }
  return c;
};

const hairTexture = (): THREE.CanvasTexture => {
  if (hairTex) return hairTex;
  const c = hairSource();
  hairTex = new THREE.CanvasTexture(c);
  hairTex.wrapS = hairTex.wrapT = THREE.RepeatWrapping;
  hairTex.repeat.set(1, 2.2); // stretch strands along the lock long-axis
  hairNormal = heightToNormal(c, 3.6); // hard directional relief
  hairNormal.wrapS = hairNormal.wrapT = THREE.RepeatWrapping;
  hairNormal.repeat.set(1, 2.2);
  hairRough = buildFurRough();
  return hairTex;
};

/** Matted-hair material: coarse directional clump texture + hard normal so locks
 *  catch an anisotropic-ish sheen down their length and read as greasy dreads, not
 *  a soft uniform shell. */
export const hairMat = (hex: string): THREE.MeshStandardMaterial => {
  const map = hairTexture();
  return new THREE.MeshStandardMaterial({
    color: hex, map, normalMap: hairNormal!, normalScale: new THREE.Vector2(1.3, 2.0),
    roughnessMap: hairRough!, roughness: 0.96, metalness: 0,
    side: THREE.DoubleSide, flatShading: true,
  });
};

/**
 * Bold ASYMMETRIC tribal warpaint: a thick smear band across the eyes plus three
 * vertical slashes biased to one cheek and a single brow slash on the other side.
 * Transparent elsewhere. ochre = ruddy red-brown, ash = pale bone-grey.
 */
export const warpaintTexture = (kind: 'ochre' | 'ash'): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const col = kind === 'ochre' ? '181,72,32' : '198,196,188';
  ctx.fillStyle = `rgba(${col},0.92)`;
  ctx.beginPath();
  ctx.moveTo(0, 54); ctx.lineTo(128, 48); ctx.lineTo(128, 80); ctx.lineTo(0, 86);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = `rgba(${col},0.95)`;
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  for (const x of [20, 40, 60]) {
    ctx.beginPath();
    ctx.moveTo(x, 88);
    ctx.lineTo(x + 6, 124);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(102, 8); ctx.lineTo(96, 44); ctx.stroke();
  return new THREE.CanvasTexture(c);
};
