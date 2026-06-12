import * as THREE from 'three';

// Sculpted first-person arm in a power grip. The held weapon's shaft runs along
// hand-local Z (weapon-meshes builds shafts with rotateX(-PI/2)), so the FIST is
// built around that axis: each finger curls in an XY plane (perpendicular to the
// shaft), its three phalanges placed TANGENTIALLY on the grip circle — the wrap
// is exact by construction. Fingers stack along Z (index toward the tip, pinky
// toward the wrist); the palm pad sits under the shaft; the thumb crosses over
// the index/middle distal segments on the near (-X) side. Smooth-shaded throughout.

const RADIAL = 24; // forearm lathe segments — smooth even foreshortened at release range
export const FOREARM_LEN = 0.42;
const SHAFT = new THREE.Vector2(0, 0.012); // grip-circle centre in hand XY (shaft along Z)
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Forearm as a closed lathe profile: rounded elbow cap, a gentle muscle swell,
 *  a narrowing wrist, and a rounded wrist cap. No flat ends → soft silhouette. */
function buildForearm(mat: THREE.Material): THREE.Mesh {
  const L = FOREARM_LEN;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0001, -0.025), // rounded elbow cap starts on-axis
    new THREE.Vector2(0.03, -0.014),
    new THREE.Vector2(0.048, 0.0), // elbow girth
    new THREE.Vector2(0.05, L * 0.24), // brachioradialis swell — widest point
    new THREE.Vector2(0.045, L * 0.5),
    new THREE.Vector2(0.037, L * 0.76), // taper toward the wrist
    new THREE.Vector2(0.032, L * 0.92), // wrist girth
    new THREE.Vector2(0.028, L * 0.99),
    new THREE.Vector2(0.0001, L + 0.01), // rounded wrist cap on-axis
  ];
  const g = new THREE.LatheGeometry(pts, RADIAL);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

/** Capsule spanning two points (caps overlap the endpoints to weld joints). */
function capsuleBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.004, dir.length() - r), 3, 8), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(Y_AXIS, dir.normalize());
  return m;
}

/** One phalanx lying tangentially on the grip circle (radius R about SHAFT),
 *  spanning angles a0..a1 (rad, CCW from +X) in the local XY plane. */
function arcPhalanx(R: number, a0: number, a1: number, r: number, mat: THREE.Material): THREE.Mesh {
  const mid = (a0 + a1) / 2;
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.004, R * (a1 - a0) - r * 0.8), 3, 8), mat);
  m.position.set(SHAFT.x + R * Math.cos(mid), SHAFT.y + R * Math.sin(mid), 0);
  m.rotation.z = mid; // capsule +Y → circle tangent at mid
  return m;
}

/** Subtle joint bump on the grip circle — knuckle definition, not a lump. */
function jointBump(R: number, ang: number, r: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat);
  m.position.set(SHAFT.x + R * Math.cos(ang), SHAFT.y + R * Math.sin(ang), 0);
  return m;
}

/** One finger wrapping the shaft: 3 chained phalanges (~70-80° bend each) on the
 *  grip circle, from the knuckle row (low +X side) up over the top and down the
 *  -X side, fingertip heading back toward the palm heel. r tapers 0.011→0.008. */
function buildFinger(R: number, end: number, r: number, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const a0 = -0.65, a1 = 0.55, a2 = end - 0.75; // joint angles along the wrap
  g.add(arcPhalanx(R, a0, a1, r, mat));
  g.add(arcPhalanx(R, a1, a2, r * 0.88, mat));
  g.add(arcPhalanx(R, a2, end, r * 0.74, mat));
  g.add(jointBump(R, a0, r * 1.12, mat)); // metacarpal knuckle
  g.add(jointBump(R, a1, r * 1.0, mat));
  g.add(jointBump(R, a2, r * 0.85, mat));
  return g;
}

/** The fist. Shaft passes through it along Z at SHAFT; palm pad below (the shaft
 *  rests on it), four fingers wrap around, opposed thumb crosses over the
 *  index/middle distal segments on the near (-X) side — a power grip. */
function buildHand(mat: THREE.Material): THREE.Group {
  const hand = new THREE.Group();
  // Palm: a flattened pad under the shaft (top surface at y ~ 0.002, shaft
  // bottom at ~0.004 — the shaft rests on the palm skin).
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), mat);
  palm.scale.set(0.42, 0.36, 0.95);
  palm.position.set(0.012, -0.016, -0.006);
  hand.add(palm);
  const heel = new THREE.Mesh(new THREE.SphereGeometry(0.04, 14, 10), mat); // -X side, toward wrist
  heel.scale.set(0.5, 0.42, 0.7);
  heel.position.set(-0.01, -0.016, 0.022);
  hand.add(heel);

  // Four fingers stacked along the shaft (index toward the tip = -Z).
  // Varied grip radius, wrap extent, and thickness — index..pinky.
  const zs = [-0.046, -0.02, 0.006, 0.031];
  const Rs = [0.0195, 0.02, 0.019, 0.0165];
  const rs = [0.011, 0.0112, 0.0105, 0.0092];
  const ends = [3.15, 3.25, 3.1, 2.85]; // wrap end angle — fingertips near the heel
  for (let i = 0; i < 4; i++) {
    const f = buildFinger(Rs[i], ends[i], rs[i], mat);
    f.position.z = zs[i];
    hand.add(f);
  }

  // Opposed thumb: thenar mass at the heel, then two capsules crossing
  // diagonally over the index/middle distal segments on the -X side.
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), mat);
  thenar.scale.set(0.9, 0.7, 1.2);
  thenar.position.set(-0.014, -0.014, 0.03);
  hand.add(thenar);
  const tRoot = new THREE.Vector3(-0.02, -0.008, 0.03);
  const tMid = new THREE.Vector3(-0.026, 0.012, 0.0);
  const tTip = new THREE.Vector3(-0.016, 0.026, -0.03);
  hand.add(capsuleBetween(tRoot, tMid, 0.0115, mat));
  hand.add(capsuleBetween(tMid, tTip, 0.009, mat));
  const tJoint = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), mat);
  tJoint.position.copy(tMid);
  hand.add(tJoint);
  return hand;
}

/** Result of buildArmMesh — the rig wires fur bands + wrist laces onto `forearm`. */
export interface ArmParts {
  group: THREE.Group;
  forearm: THREE.Mesh; // lathe, local +Y = wrist (length FOREARM_LEN)
}

/**
 * Builds one sculpted arm in its own group. The group origin is the hand/weapon
 * attach point; the fist closes around the weapon shaft (local Z through SHAFT);
 * the forearm recedes down-back toward an off-screen elbow.
 */
export function buildArmMesh(skin: THREE.Material): ArmParts {
  const group = new THREE.Group();
  const forearm = buildForearm(skin);
  forearm.position.set(0.012, -0.02, 0.02); // wrist cap meets the palm heel
  forearm.rotation.set(-1.32, 0, -0.16); // recede down-back, length in view
  forearm.translateY(-FOREARM_LEN); // wrist end (local y=L) lands at the position
  group.add(forearm);
  group.add(buildHand(skin));
  return { group, forearm };
}
