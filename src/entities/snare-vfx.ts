import * as THREE from 'three';

const ropeMat = new THREE.MeshStandardMaterial({ color: 0xb69b72, roughness: 0.95 });
const knotMat = new THREE.MeshStandardMaterial({ color: 0x8b714e, roughness: 1, flatShading: true });

const cordGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 5);
const knotGeo = new THREE.DodecahedronGeometry(0.055, 0);
const yAxis = new THREE.Vector3(0, 1, 0);

const torus = new Map<string, THREE.TorusGeometry>();
function ringGeo(r: number): THREE.TorusGeometry {
  const key = r.toFixed(2);
  let g = torus.get(key);
  if (!g) {
    g = new THREE.TorusGeometry(r, Math.max(0.012, r * 0.035), 6, 28);
    g.rotateX(Math.PI / 2);
    torus.set(key, g);
  }
  return g;
}

function cordBetween(a: THREE.Vector3, b: THREE.Vector3): THREE.Mesh {
  const d = b.clone().sub(a);
  const c = new THREE.Mesh(cordGeo, ropeMat);
  c.scale.y = d.length();
  c.position.copy(a).add(b).multiplyScalar(0.5);
  c.quaternion.setFromUnitVectors(yAxis, d.normalize());
  return c;
}

export type SnareSize = 'mammoth' | 'deer' | 'hare' | 'wolf';

/** Readable bolas snare VFX: cheap static rope loops parented under the animal root. */
export function makeSnareVfx(size: SnareSize): THREE.Group {
  const cfg = size === 'mammoth'
    ? { y: 0.22, r: 0.46, pts: [[-0.55, -0.48], [0.55, -0.48], [-0.55, 0.5], [0.55, 0.5]] }
    : size === 'hare'
      ? { y: 0.045, r: 0.12, pts: [[-0.14, -0.1], [0.14, -0.1], [-0.1, 0.12], [0.1, 0.12]] }
      : size === 'wolf'
        ? { y: 0.11, r: 0.22, pts: [[-0.26, -0.22], [0.26, -0.22], [-0.24, 0.28], [0.24, 0.28]] }
        : { y: 0.12, r: 0.24, pts: [[-0.28, -0.24], [0.28, -0.24], [-0.22, 0.3], [0.22, 0.3]] };
  const g = new THREE.Group();
  g.name = 'bolasSnare';
  g.visible = false;
  const pts = cfg.pts.map(([x, z]) => new THREE.Vector3(x, cfg.y, z));
  for (const p of pts) {
    const ring = new THREE.Mesh(ringGeo(cfg.r), ropeMat);
    ring.position.copy(p);
    ring.scale.z = 0.42;
    const knot = new THREE.Mesh(knotGeo, knotMat);
    knot.position.copy(p).add(new THREE.Vector3(cfg.r * 0.72, 0.02, 0));
    g.add(ring, knot);
  }
  g.add(cordBetween(pts[0], pts[1]), cordBetween(pts[2], pts[3]), cordBetween(pts[0], pts[2]), cordBetween(pts[1], pts[3]));
  g.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  return g;
}
