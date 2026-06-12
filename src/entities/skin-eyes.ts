import * as THREE from 'three';

// Eye realism for the RPM avatar (REALISM-PLAN face wave). Replaces the flat grey
// sclera (set in garments.ts) with a real eye: a procedural amber/brown iris
// canvas texture (radial fibres + dark limbal ring + black pupil + bright veined
// sclera) on a wet, clearcoated material so the cornea catches a small bright
// CATCHLIGHT — the single biggest "alive" tell on a face. emissive stays 0 so the
// sclera never glows at night (it only reflects light it receives).
//
// ONE shared iris texture + ONE shared eye material across every rig (the iris is
// identical for all) — perf-safe, no per-instance materials.

const EYE = /EyeLeft|EyeRight|Wolf3D_Eye/;
let irisTex: THREE.CanvasTexture | null = null;
let eyeMat: THREE.MeshPhysicalMaterial | null = null;

/**
 * Procedural IRIS albedo. RPM EyeLeft/EyeRight are spheres whose forward cap
 * samples the centre of this square map, so we paint one centred eye: veined
 * sclera → amber/brown radial-fibre iris → dark limbal ring → black pupil.
 */
const buildIris = (): THREE.CanvasTexture => {
  if (irisTex) return irisTex;
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const cx = N / 2, cy = N / 2;
  // sclera base — warm off-white, faintly veined so it isn't a flat disc
  ctx.fillStyle = '#e9e3d6';
  ctx.fillRect(0, 0, N, N);
  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle = `rgba(176,82,72,${0.05 + Math.random() * 0.07})`;
    ctx.lineWidth = 0.6 + Math.random();
    const a = Math.random() * Math.PI * 2, r0 = N * 0.34, r1 = N * (0.42 + Math.random() * 0.08);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  const irisR = N * 0.30, pupilR = N * 0.12;
  // iris body — radial amber→brown gradient
  const g = ctx.createRadialGradient(cx, cy, pupilR * 0.8, cx, cy, irisR);
  g.addColorStop(0, '#2a1608'); g.addColorStop(0.35, '#6b4218');
  g.addColorStop(0.7, '#9c6b2c'); g.addColorStop(1, '#5c3a14');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, irisR, 0, Math.PI * 2); ctx.fill();
  // radial crypt fibres for iris texture
  for (let i = 0; i < 130; i++) {
    const a = Math.random() * Math.PI * 2;
    ctx.strokeStyle = Math.random() < 0.5
      ? `rgba(205,160,90,${0.18 + Math.random() * 0.2})`
      : `rgba(40,22,8,${0.2 + Math.random() * 0.25})`;
    ctx.lineWidth = 0.7 + Math.random() * 1.1;
    const r0 = pupilR + Math.random() * 4, r1 = irisR * (0.82 + Math.random() * 0.16);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }
  // dark limbal ring — the realism cheat code
  ctx.strokeStyle = 'rgba(18,10,4,0.85)';
  ctx.lineWidth = N * 0.022;
  ctx.beginPath(); ctx.arc(cx, cy, irisR, 0, Math.PI * 2); ctx.stroke();
  // pupil — pure black
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(cx, cy, pupilR, 0, Math.PI * 2); ctx.fill();
  irisTex = new THREE.CanvasTexture(c);
  irisTex.colorSpace = THREE.SRGBColorSpace;
  irisTex.anisotropy = 4;
  return irisTex;
};

/** Shared wet eye material — iris map + tight clearcoat lobe for the catchlight. */
const eyeMaterial = (): THREE.MeshPhysicalMaterial => {
  if (eyeMat) return eyeMat;
  eyeMat = new THREE.MeshPhysicalMaterial({
    map: buildIris(),
    roughness: 0.18,          // wet cornea — sharp, small specular highlight
    metalness: 0,
    clearcoat: 1,             // glassy tear-film layer => crisp catchlight
    clearcoatRoughness: 0.06,
    emissive: 0x000000,       // never self-lit (no night glow)
  });
  return eyeMat;
};

/**
 * Upgrade EyeLeft/EyeRight to the shared realistic eye material. Called by
 * applySkin automatically (the eyes live under the same rig) and exported
 * standalone. Runs AFTER the garments.ts grey-sclera retint, overwriting it.
 */
export const applyEyes = (root: THREE.Object3D): void => {
  const mat = eyeMaterial();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const cur = mesh.material as THREE.Material;
    if (EYE.test(`${mesh.name}|${cur?.name ?? ''}`)) mesh.material = mat;
  });
};
