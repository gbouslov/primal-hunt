import * as THREE from 'three';

// Procedural canvas textures + materials for the caveman garment pass. Split out
// of garments.ts to keep that file under the 300-line budget. All textures are
// cached/singletons — never mutated after creation, so sharing across rigs is safe.

const buckskinCache = new Map<string, THREE.CanvasTexture>();

/**
 * Mottled tan-brown buckskin: blotchy hide albedo with darker stitch seam lines.
 * Cached per base+seam so both species share one canvas each. roughness 0.95.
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
  // mottling: soft overlapping blotches lighter + darker than base
  const bc = new THREE.Color(base);
  for (let i = 0; i < 260; i++) {
    const lighten = Math.random() < 0.5;
    const k = 0.78 + Math.random() * 0.34;
    const col = bc.clone().multiplyScalar(lighten ? Math.min(1.3, k + 0.15) : k);
    ctx.fillStyle = `rgba(${(col.r * 255) | 0},${(col.g * 255) | 0},${(col.b * 255) | 0},0.22)`;
    const r = 6 + Math.random() * 26;
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // stitch seams: a few dashed darker lines (hide panels sewn together)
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
  buckskinCache.set(cacheKey, tex);
  return tex;
};

let furTex: THREE.CanvasTexture | null = null;

/** Greyscale vertical-streak noise; tinted per garment via material.color. */
const furTexture = (): THREE.CanvasTexture => {
  if (furTex) return furTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8a8a8a';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2200; i++) {
    const v = 90 + Math.floor(Math.random() * 110);
    ctx.strokeStyle = `rgb(${v},${v - 8},${v - 16})`;
    ctx.lineWidth = 1;
    const x = Math.random() * 128;
    const y = Math.random() * 128;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 3, y + 4 + Math.random() * 9);
    ctx.stroke();
  }
  furTex = new THREE.CanvasTexture(c);
  furTex.wrapS = furTex.wrapT = THREE.RepeatWrapping;
  return furTex;
};

/** Soft fur material — hide garments + pelt mantles. */
export const furMat = (hex: string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
  color: hex, map: furTexture(), bumpMap: furTexture(), bumpScale: 0.6,
  roughness: 0.98, side: THREE.DoubleSide,
});

/** Matted-hair material: same noise, harder bump + flat shading so it reads as a
 *  coarse greasy mass (scalp hair / beard), not soft fur. */
export const hairMat = (hex: string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
  color: hex, map: furTexture(), bumpMap: furTexture(), bumpScale: 0.9,
  roughness: 1, side: THREE.DoubleSide, flatShading: true,
});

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
