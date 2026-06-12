import * as THREE from 'three';
import { shadowed, weaponMats } from './weapon-meshes';

// Evolution-ladder meshes: sharp stone, club, kylie, fire-hardened + heavy spears,
// bow + arrow, bare hands. Same conventions as weapon-meshes.ts: projectiles fly
// along local -Z with the tip at -TIP_OFFSET[kind]; geometry/materials are module
// singletons and never disposed. (Runtime-only circular import with weapon-meshes
// — every cross-call happens inside a function body, so evaluation order is safe.)

/** Knapped-flint look: position-hashed vertex jitter (same offset for duplicated verts —
 *  no cracks) + recomputed normals. flatShading turns the irregularity into facets. */
export function knap<G extends THREE.BufferGeometry>(geo: G, amp: number): G {
  const p = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.abs(Math.sin(x * 91.7 + y * 47.3 + z * 73.1) * 43758.5453);
    const r = (n: number) => ((h * n) % 1) - 0.5;
    p.setXYZ(i, x + r(1.3) * amp, y + r(2.7) * amp, z + r(5.3) * amp);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Criss-cross sinew lashing: n thin tendon rings marching -Z from z, alternating tilt. */
export function sinewWrap(z: number, n: number, scale = 1): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const ring = new THREE.Mesh(e().sinewRing, e().sinew);
    ring.position.z = z - i * 0.02 * scale;
    ring.rotation.set((i % 2 ? 1 : -1) * 0.14, 0, i * 1.1);
    ring.scale.setScalar(scale);
    g.add(ring);
  }
  return g;
}

interface EvoAssets {
  sharpStone: THREE.BufferGeometry;
  stickArm: THREE.BufferGeometry;
  wsShaft: THREE.BufferGeometry;
  wsTip: THREE.BufferGeometry;
  hsShaft: THREE.BufferGeometry;
  hsHead: THREE.BufferGeometry;
  arrowShaft: THREE.BufferGeometry;
  arrowHead: THREE.BufferGeometry;
  arrowFletch: THREE.BufferGeometry;
  clubHandle: THREE.BufferGeometry;
  clubHead: THREE.BufferGeometry;
  stave: THREE.BufferGeometry;
  bowString: THREE.BufferGeometry;
  bowGrip: THREE.BufferGeometry;
  torchWrap: THREE.BufferGeometry;
  torchFlame: THREE.BufferGeometry;
  bolaWeight: THREE.BufferGeometry;
  bolaCord: THREE.BufferGeometry;
  lash: THREE.BufferGeometry;
  sinewRing: THREE.BufferGeometry;
  charred: THREE.MeshStandardMaterial;
  ember: THREE.MeshStandardMaterial;
  flame: THREE.MeshBasicMaterial;
  sinew: THREE.MeshStandardMaterial;
}

let evo: EvoAssets | null = null;

function e(): EvoAssets {
  if (evo) return evo;
  const sharpStone = knap(new THREE.OctahedronGeometry(0.075, 1), 0.018);
  sharpStone.scale(0.62, 0.45, 1.35); // knapped edge, elongated — tip ~0.10
  const wsShaft = new THREE.CylinderGeometry(0.017, 0.023, 2.0, 7);
  wsShaft.rotateX(-Math.PI / 2);
  const wsTip = new THREE.ConeGeometry(0.024, 0.26, 7);
  wsTip.rotateX(-Math.PI / 2); // apex toward -Z
  const hsShaft = new THREE.CylinderGeometry(0.024, 0.032, 2.5, 8);
  hsShaft.rotateX(-Math.PI / 2);
  const hsHead = knap(new THREE.OctahedronGeometry(0.14, 1), 0.02);
  hsHead.scale(0.6, 0.22, 1.75); // broad blade, half-length 0.245 -> tip -1.55
  const arrowShaft = new THREE.CylinderGeometry(0.0065, 0.0065, 0.78, 5); // tracer-thin
  arrowShaft.rotateX(-Math.PI / 2);
  const arrowHead = knap(new THREE.OctahedronGeometry(0.034, 1), 0.006);
  arrowHead.scale(0.5, 0.2, 1.5);
  // Stave: torus arc centred on +X, swung into the Y-Z plane (belly -Z), grip at origin.
  const stave = new THREE.TorusGeometry(0.55, 0.013, 6, 22, 2.4);
  stave.rotateZ(-1.2);
  stave.rotateY(Math.PI / 2);
  stave.translate(0, 0, 0.55); // tips land at (0, ±0.512, 0.351)
  evo = {
    sharpStone,
    stickArm: new THREE.BoxGeometry(0.034, 0.016, 0.46),
    wsShaft,
    wsTip,
    hsShaft,
    hsHead,
    arrowShaft,
    arrowHead,
    arrowFletch: new THREE.BoxGeometry(0.003, 0.042, 0.11),
    clubHandle: (() => {
      const g = new THREE.CylinderGeometry(0.022, 0.03, 0.5, 8);
      g.rotateX(-Math.PI / 2);
      return g;
    })(),
    clubHead: (() => {
      const g = knap(new THREE.DodecahedronGeometry(0.085, 1), 0.014); // gnarled burl, not a ball
      g.scale(1, 1, 1.5);
      return g;
    })(),
    stave,
    bowString: new THREE.CylinderGeometry(0.0045, 0.0045, 1.02, 4),
    bowGrip: new THREE.CylinderGeometry(0.021, 0.021, 0.13, 7),
    torchWrap: new THREE.CylinderGeometry(0.05, 0.04, 0.16, 7),
    torchFlame: new THREE.ConeGeometry(0.075, 0.22, 7),
    bolaWeight: knap(new THREE.DodecahedronGeometry(0.048, 1), 0.008),
    bolaCord: new THREE.CylinderGeometry(0.004, 0.004, 1, 4),
    lash: new THREE.TorusGeometry(0.028, 0.008, 5, 10),
    sinewRing: new THREE.TorusGeometry(0.026, 0.005, 4, 9),
    charred: new THREE.MeshStandardMaterial({ color: 0x33241a, roughness: 0.95, flatShading: true }),
    ember: new THREE.MeshStandardMaterial({ color: 0x1d1510, emissive: 0xff5a1f, emissiveIntensity: 0.9, roughness: 1 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffb33a, transparent: true, opacity: 0.72, depthWrite: false }),
    sinew: new THREE.MeshStandardMaterial({ color: 0xa89274, roughness: 0.9 }), // dried tendon
  };
  return evo;
}

/** Sharpened stone: knapped flint shard, tumbles in flight. Tip ~ -0.10. */
export function buildSharpStoneMesh(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(e().sharpStone, weaponMats().flint));
  return shadowed(g);
}

/** Throwing stick (kylie): shallow-V hardwood blade, spins rotor-flat in flight. */
export function buildStickMesh(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const armA = new THREE.Mesh(e().stickArm, m.wood);
  armA.position.set(-0.18, 0, -0.07);
  armA.rotation.y = 0.55; // V vertex toward -Z
  const armB = new THREE.Mesh(e().stickArm, m.wood);
  armB.position.set(0.18, 0, -0.07);
  armB.rotation.y = -0.55;
  g.add(armA, armB, sinewWrap(-0.14, 2, 0.9)); // tendon binding at the V vertex
  return shadowed(g);
}

/** Wooden spear: no stone head — fire-hardened charred point. Tip at -1.12. */
export function buildWoodenSpearMesh(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const shaft = new THREE.Mesh(e().wsShaft, m.wood);
  const tip = new THREE.Mesh(e().wsTip, e().charred);
  tip.position.z = -0.99; // apex at -1.12
  g.add(shaft, tip, sinewWrap(-0.8, 4)); // sinew keeps the fire-hardened point from splitting
  return shadowed(g);
}

/** Heavy spear: thick long shaft, broad flint blade, double lashing. Tip at -1.55. */
export function buildHeavySpearMesh(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const shaft = new THREE.Mesh(e().hsShaft, m.wood);
  const head = new THREE.Mesh(e().hsHead, m.flint);
  head.position.z = -1.31;
  const grip = new THREE.Mesh(e().lash, m.leather); // worn leather hand-stop
  grip.position.z = 0.1;
  grip.scale.setScalar(1.35);
  g.add(shaft, head, grip, sinewWrap(-0.96, 6, 1.3)); // heavy blade = heavy lashing
  return shadowed(g);
}

/** Arrow: slender shaft, flint point, 3 fletching vanes. Tip at -0.43, sticks. */
export function buildArrowMesh(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const shaft = new THREE.Mesh(e().arrowShaft, m.pale);
  const head = new THREE.Mesh(e().arrowHead, m.flint);
  head.position.z = -0.385;
  g.add(shaft, head, sinewWrap(-0.35, 2, 0.45)); // point binding
  for (let i = 0; i < 3; i++) {
    const vane = new THREE.Mesh(e().arrowFletch, m.leather);
    vane.position.z = 0.34;
    vane.rotation.z = (i * Math.PI * 2) / 3;
    g.add(vane);
  }
  return shadowed(g);
}

/** Chunky wood club: grip at origin, mass forward along -Z. */
export function buildClubVm(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const handle = new THREE.Mesh(e().clubHandle, m.wood);
  handle.position.z = -0.18;
  const head = new THREE.Mesh(e().clubHead, m.wood);
  head.position.z = -0.46;
  const gripA = new THREE.Mesh(e().lash, m.leather); // worn leather grip rings
  gripA.position.z = -0.04;
  const gripB = new THREE.Mesh(e().lash, m.leather);
  gripB.position.z = -0.1;
  g.add(handle, head, gripA, gripB, sinewWrap(-0.3, 3, 1.25)); // binds head to handle
  return shadowed(g);
}

/**
 * Bow: grip at origin, limbs sweep back to tips at (0, ±0.512, 0.351) with a
 * vertical string between them. Child group named 'nock' carries the nocked
 * arrow — FPRig slides it +Z by drawPhase and hides it during 'release'.
 */
export function buildBowVm(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const stave = new THREE.Mesh(e().stave, m.wood);
  const string = new THREE.Mesh(e().bowString, m.pale);
  string.position.z = 0.351;
  const grip = new THREE.Mesh(e().bowGrip, m.leather);
  for (const y of [-0.055, 0, 0.055]) { // worn leather wrap rings above/below the grip
    const ring = new THREE.Mesh(e().lash, m.leather);
    ring.position.y = y;
    ring.rotation.x = Math.PI / 2;
    ring.scale.set(0.85, 0.85, 1);
    g.add(ring);
  }
  const nock = new THREE.Group();
  nock.name = 'nock';
  const arrow = buildArrowMesh();
  arrow.position.z = -0.039; // nock end (z +0.39) rests on the string plane
  nock.add(arrow);
  g.add(stave, string, grip, nock);
  return shadowed(g);
}

/** Burning torch: herd-driving light, not a thrown projectile. */
export function buildTorchVm(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const shaft = new THREE.Mesh(e().clubHandle, m.wood);
  shaft.position.z = -0.2;
  const wrap = new THREE.Mesh(e().torchWrap, e().ember);
  wrap.rotation.x = Math.PI / 2;
  wrap.position.z = -0.47;
  const lashA = new THREE.Mesh(e().lash, m.leather);
  lashA.position.z = -0.38;
  const lashB = new THREE.Mesh(e().lash, m.leather);
  lashB.position.z = -0.54;
  const flameOuter = new THREE.Mesh(e().torchFlame, e().flame);
  flameOuter.name = 'torchFlameOuter';
  flameOuter.rotation.x = -Math.PI / 2;
  flameOuter.position.z = -0.64;
  const flameInner = flameOuter.clone();
  flameInner.name = 'torchFlameInner';
  flameInner.material = new THREE.MeshBasicMaterial({
    color: 0xfff0a3, transparent: true, opacity: 0.62, depthWrite: false,
  });
  flameInner.scale.set(0.52, 0.52, 0.72);
  flameInner.position.z = -0.66;
  const light = new THREE.PointLight(0xff8a2a, 1.1, 3.2, 2);
  light.name = 'torchLight';
  light.position.set(0, 0.03, -0.6);
  g.add(shaft, wrap, lashA, lashB, flameOuter, flameInner, light);
  return shadowed(g);
}

/** Bolas: three stone weights on sinew cords. Thrown to entangle, not damage. */
export function buildBolasMesh(): THREE.Group {
  const g = new THREE.Group();
  const m = weaponMats();
  const pts = [
    new THREE.Vector3(0, 0.12, -0.18),
    new THREE.Vector3(-0.14, -0.09, -0.11),
    new THREE.Vector3(0.15, -0.08, -0.1),
  ];
  for (const p of pts) {
    const cord = new THREE.Mesh(e().bolaCord, e().sinew);
    const len = p.length();
    cord.scale.y = len;
    cord.position.copy(p).multiplyScalar(0.5);
    cord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().normalize());
    const w = new THREE.Mesh(e().bolaWeight, m.granite);
    w.position.copy(p);
    g.add(cord, w);
  }
  g.add(sinewWrap(0, 2, 0.55));
  return shadowed(g);
}

/** Bare hands: empty viewmodel — the FP arms ARE the weapon. */
export function buildBareHandsVm(): THREE.Group {
  return new THREE.Group();
}
