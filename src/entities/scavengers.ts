import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from '../world/terrain';
import type { AnimalWire } from '../net/protocol';

// Ravens — the steppe's signposting. A loose unkindness wheels over the biggest
// concentration of meat: a fresh carcass, failing that the densest live herd.
// They ARE the minimap — "birds mean something's there."
//
// Visual targets: wedge tail + fingered wingtips + heavy bill silhouette, glide-
// flap-flap-glide rhythm, banking into the circle, near-black with cool blue-grey
// sheen (never pure black per ART-DIRECTION). ~1 draw call via InstancedMesh.

const RAVEN_COUNT = 5;
const SPAWN_RANGE = 400;  // only wheel over a focus within this of the player
const RING_R      = 11;   // horizontal circling radius
const RING_R_VAR  = 5;
const ALT         = 26;   // mean height above the focus point
const ALT_VAR     = 7;
const SPEED       = 0.55; // rad/s base orbit rate
const CAW_RANGE   = 60;   // audible caw radius
const CAW_MIN_GAP = 1.4;  // seconds between caws (whole flock)

// Glide-flap rhythm: GLIDE for ~GLIDE_DUR seconds, then FLAP_BEATS fast flaps.
const GLIDE_DUR   = 1.9;  // seconds per glide phase
const FLAP_BEATS  = 2;    // number of fast flaps per burst
const FLAP_PERIOD = 0.22; // seconds per single flap (full cycle down+up)
const BURST_DUR   = FLAP_BEATS * FLAP_PERIOD;

// Dive-and-rise: when over a carcass, occasional shallow stoop.
const DIVE_CHANCE_PER_S = 0.018; // per-bird, per-second probability of starting a dive
const DIVE_DOWN   = 4.2;  // metres to descend
const DIVE_SPEED  = 0.4;  // fraction of total alt per-second (fast)
const RISE_SPEED  = 0.12; // slower recovery

// Ground-hop: 1–2 ravens land near an old carcass and hop/fly off on approach.
const HOP_COUNT   = 2;
const HOP_PLAYER_FLUSH = 8.0; // metres, player this close → land ravens flush off

interface Focus { x: number; z: number; isCarcass: boolean }

// Per-raven flight state — deterministic seed, mutable during update.
interface Bird {
  ring:     number;  // orbit radius
  alt:      number;  // base altitude offset from focus
  phase:    number;  // orbit angle (radians)
  rate:     number;  // orbit rate (rad/s, signed for direction)
  // Glide-flap cycle
  cycleT:   number;  // time within current phase [0..glide_dur or 0..burst_dur]
  inGlide:  boolean; // true = gliding, false = flapping
  flapAng:  number;  // current wing-dihedral angle (radians, 0 = level)
  // Altitude wander
  altPhase: number;  // low-freq sine phase
  altAmp:   number;  // wander amplitude
  // Dive state
  diveT:    number;  // seconds since dive started, -1 = not diving
  diveAlt:  number;  // altitude at dive start
  // Ground-hop (only for indices 0..HOP_COUNT-1 when focus is a carcass)
  hopping:  boolean;
  hopT:     number;  // hop animation timer
  hopPhase: number;  // which hop in the sequence
}

export class Scavengers {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private birds: Bird[] = [];
  private dummy = new THREE.Object3D();
  private focus    = new THREE.Vector3();
  private haveFocus = false;
  private cawT  = 0;
  private terrain: Terrain;

  /** Set by the orchestrator to play a positional caw. No-op until wired. */
  onCaw: ((x: number, z: number) => void) | null = null;

  constructor(scene: THREE.Object3D, terrain: Terrain, seed = WORLD_SEED + 9100) {
    this.terrain = terrain;
    const geo = buildRavenGeo();
    const mat = buildRavenMaterial();
    this.mesh = new THREE.InstancedMesh(geo, mat, RAVEN_COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0; // hidden until a focus appears
    this.group.add(this.mesh);
    scene.add(this.group);

    const rng = mulberry32(seed);
    for (let i = 0; i < RAVEN_COUNT; i++) {
      this.birds.push({
        ring:     RING_R + (rng() - 0.5) * 2 * RING_R_VAR,
        alt:      ALT + (rng() - 0.5) * 2 * ALT_VAR,
        phase:    rng() * Math.PI * 2,
        rate:     SPEED * (0.8 + rng() * 0.4) * (rng() < 0.5 ? 1 : -1),
        cycleT:   rng() * GLIDE_DUR,   // stagger cycle starts
        inGlide:  true,
        flapAng:  0,
        altPhase: rng() * Math.PI * 2,
        altAmp:   1.2 + rng() * 1.8,
        diveT:    -1,
        diveAlt:  0,
        hopping:  false,
        hopT:     rng() * 0.5,
        hopPhase: 0,
      });
    }
  }

  /**
   * @param dt  frame delta seconds
   * @param time wall-clock seconds
   * @param player listener position (range-gates the caw + chooses near foci)
   * @param herd mammoth AnimalWires (densest live cluster = a focus if no carcass)
   * @param carcasses world positions of fresh carcasses (highest-priority focus)
   */
  update(
    dt: number, time: number, player: THREE.Vector3,
    herd: AnimalWire[], carcasses: THREE.Vector3[],
  ): void {
    const target = this.pickFocus(player, herd, carcasses);
    if (!target) { this.mesh.count = 0; this.haveFocus = false; return; }

    // Ease wheel center toward focus so the flock drifts, never teleports.
    if (!this.haveFocus) {
      this.focus.set(target.x, 0, target.z);
      this.haveFocus = true;
    }
    this.focus.x += (target.x - this.focus.x) * Math.min(1, dt * 0.4);
    this.focus.z += (target.z - this.focus.z) * Math.min(1, dt * 0.4);

    const isCarcass = target.isCarcass;
    const baseY = player.y;
    const playerDist = Math.hypot(this.focus.x - player.x, this.focus.z - player.z);

    this.mesh.count = RAVEN_COUNT;

    for (let i = 0; i < RAVEN_COUNT; i++) {
      const b = this.birds[i];

      // --- Ground-hop for first HOP_COUNT birds near a carcass ---
      const canHop = i < HOP_COUNT && isCarcass;
      if (canHop && playerDist > HOP_PLAYER_FLUSH * 2.5 && !b.hopping) {
        // Land this bird: freeze its orbit phase, drop to ground level.
        b.hopping = true;
        b.hopPhase = 0;
        b.hopT = 0;
      } else if (b.hopping && playerDist < HOP_PLAYER_FLUSH) {
        // Flush off: return to orbit.
        b.hopping = false;
      }

      if (b.hopping) {
        this.poseGroundBird(i, b, dt, time, baseY);
        continue;
      }

      // --- Advance orbit ---
      b.phase += dt * b.rate;

      // --- Glide-flap cycle ---
      b.cycleT += dt;
      if (b.inGlide) {
        // Damp wing angle back to glide dihedral (slight up) during glide.
        b.flapAng += (0.08 - b.flapAng) * Math.min(1, dt * 6);
        if (b.cycleT >= GLIDE_DUR) {
          b.inGlide = false;
          b.cycleT = 0;
        }
      } else {
        // Flapping: drive a sharp sinusoidal wing beat.
        const tInFlap = b.cycleT % FLAP_PERIOD;
        // Down-stroke is faster (0..0.55 of period), up-stroke slower.
        const downFrac = 0.55;
        if (tInFlap < FLAP_PERIOD * downFrac) {
          const t01 = tInFlap / (FLAP_PERIOD * downFrac);
          b.flapAng = 0.08 + (1 - t01) * (-0.52 - 0.08); // level → −30°
        } else {
          const t01 = (tInFlap - FLAP_PERIOD * downFrac) / (FLAP_PERIOD * (1 - downFrac));
          b.flapAng = -0.52 + t01 * (0.22 + 0.52); // −30° → +13° (slight overshoot)
        }
        if (b.cycleT >= BURST_DUR) {
          b.inGlide = true;
          b.cycleT = 0;
        }
      }

      // --- Altitude wander ---
      b.altPhase += dt * 0.31;
      const altWander = Math.sin(b.altPhase) * b.altAmp;

      // --- Dive-and-rise near a carcass ---
      let diveOffset = 0;
      if (isCarcass) {
        if (b.diveT < 0) {
          // Random chance to start a dive each frame.
          if (Math.random() < DIVE_CHANCE_PER_S * dt) {
            b.diveT = 0;
            b.diveAlt = b.alt + altWander;
          }
        } else {
          b.diveT += dt;
          const diveFrac = Math.min(1, b.diveT * DIVE_SPEED);
          if (diveFrac < 1) {
            // Descending — smooth easing.
            const ease = diveFrac * diveFrac * (3 - 2 * diveFrac);
            diveOffset = -DIVE_DOWN * ease;
          } else {
            // Rising back.
            const riseT = b.diveT - 1 / DIVE_SPEED;
            const riseFrac = Math.min(1, riseT * RISE_SPEED);
            const easeR = riseFrac * riseFrac * (3 - 2 * riseFrac);
            diveOffset = -DIVE_DOWN * (1 - easeR);
            if (riseFrac >= 1) b.diveT = -1; // done
          }
        }
      } else {
        b.diveT = -1; // reset if focus changes to herd
      }

      // --- World position ---
      const cx = this.focus.x + Math.cos(b.phase) * b.ring;
      const cz = this.focus.z + Math.sin(b.phase) * b.ring;
      const cy = baseY + b.alt + altWander + diveOffset;

      this.dummy.position.set(cx, cy, cz);

      // --- Heading = orbit tangent ---
      const heading = b.phase + (b.rate > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.dummy.rotation.order = 'YXZ';
      this.dummy.rotation.y = heading;

      // --- Bank into the turn: roll proportional to centripetal acceleration ---
      // For circular orbit: a_c = v² / r ≈ (rate * ring)² / ring = rate² * ring.
      // Bank angle ≈ atan(a_c / g), clamped to ±35°.
      const aCentripetal = b.rate * b.rate * b.ring;
      const bankTarget = Math.atan2(aCentripetal, 9.8) * (b.rate > 0 ? 1 : -1);
      const bankAng = Math.max(-0.62, Math.min(0.62, bankTarget));

      // Pitch: slight nose-down in glide, nose-up on flap upstroke.
      const pitchAng = b.inGlide ? -0.04 : b.flapAng * 0.15;

      this.dummy.rotation.x = pitchAng;
      this.dummy.rotation.z = bankAng + b.flapAng * 0.06; // flapAng adds subtle roll flutter

      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    // Caw when flock is overhead and within earshot.
    this.cawT -= dt;
    if (playerDist < CAW_RANGE && this.cawT <= 0) {
      this.cawT = CAW_MIN_GAP + Math.random() * 1.2;
      this.onCaw?.(this.focus.x, this.focus.z);
    }

  }

  /** Pose a landed, hopping raven near the carcass. */
  private poseGroundBird(i: number, b: Bird, dt: number, _time: number, _baseY: number): void {
    b.hopT += dt;
    // Hop period: 0.5s per hop. Bird bobs +0.15m and back.
    const hopY = Math.abs(Math.sin(b.hopT * Math.PI * 2)) * 0.18;
    // Wander slightly around the focus.
    const offset = i * Math.PI; // two birds on opposite sides
    const gx = this.focus.x + Math.cos(offset) * 1.2;
    const gz = this.focus.z + Math.sin(offset) * 1.2;
    const groundY = this.terrain.height(gx, gz);
    this.dummy.position.set(gx, groundY + hopY, gz);
    // Face inward toward the carcass.
    const fy = Math.atan2(this.focus.x - gx, this.focus.z - gz);
    this.dummy.rotation.order = 'YXZ';
    this.dummy.rotation.set(0, fy, 0);
    // Wings folded: strong negative flapAng gives a standing-bird silhouette.
    b.flapAng += (-0.65 - b.flapAng) * Math.min(1, dt * 8);
    this.dummy.rotation.z = b.flapAng * 0.3;
    this.dummy.scale.setScalar(1);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
  }

  /** Carcass (nearest) beats herd (densest live cluster). null = nothing in range. */
  private pickFocus(
    player: THREE.Vector3, herd: AnimalWire[], carcasses: THREE.Vector3[],
  ): Focus | null {
    let best: Focus | null = null;
    let bestScore = -Infinity;
    for (const c of carcasses) {
      const d = Math.hypot(c.x - player.x, c.z - player.z);
      if (d > SPAWN_RANGE) continue;
      const score = 1000 - d;
      if (score > bestScore) { bestScore = score; best = { x: c.x, z: c.z, isCarcass: true }; }
    }
    if (best) return best;
    let cx = 0, cz = 0, n = 0;
    for (const w of herd) {
      if (w[6] <= 0) continue; // skip dead
      const d = Math.hypot(w[2] - player.x, w[3] - player.z);
      if (d > SPAWN_RANGE) continue;
      cx += w[2]; cz += w[3]; n++;
    }
    if (n >= 3) return { x: cx / n, z: cz / n, isCarcass: false };
    return null;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}

// ---------------------------------------------------------------------------
// Geometry — a single raven in ~165 triangles.
//
// Orientation: +Z = forward (bill tip), ±X = wing span, Y = up.
// The mesh sits centered at the body origin (between the wings).
//
// Structure:
//   Body: flattened hexagonal prism, length 0.38m
//   Bill: triangle stub protruding forward
//   Each wing: 6 quads (base strip) + 5 "primary feather" triangles on trailing edge
//   Tail: 3-triangle fan spread to a blunt wedge point
// ---------------------------------------------------------------------------

function buildRavenGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // --- Body ---
  // Flattened elongated hexagon cross-section, 0.38m long.
  // Profile (in YX): 6 verts forming a squashed ellipse.
  const bW = 0.055, bH = 0.038; // half-width, half-height
  // Cross-section at nose (z=+0.18), mid (z=0), tail (z=−0.20).
  const bodyZ   = [ 0.18,  0.05, -0.08, -0.20] as const;
  const bodyScl = [ 0.45,  1.00,  0.80,  0.30] as const; // scale the profile
  // 6 verts per ring.
  const bp: [number, number][] = [
    [0, bH], [bW * 0.85, bH * 0.45], [bW, -bH * 0.3],
    [0, -bH * 0.9], [-bW, -bH * 0.3], [-bW * 0.85, bH * 0.45],
  ];
  const bodyVerts: number[] = [];
  const bodyIdx:  number[] = [];
  const rings = bodyZ.length;
  for (let r = 0; r < rings; r++) {
    const s = bodyScl[r];
    for (const [px, py] of bp) bodyVerts.push(px * s, py * s, bodyZ[r]);
  }
  // Quad strips between rings.
  for (let r = 0; r < rings - 1; r++) {
    for (let v = 0; v < 6; v++) {
      const a = r * 6 + v, b = r * 6 + (v + 1) % 6;
      const c = (r + 1) * 6 + v, d = (r + 1) * 6 + (v + 1) % 6;
      bodyIdx.push(a, b, d, a, d, c);
    }
  }
  // Nose cap (ring 0) and tail cap (last ring).
  const noseCtr = bodyVerts.length / 3;
  bodyVerts.push(0, 0, bodyZ[0] + 0.025);
  for (let v = 0; v < 6; v++) bodyIdx.push(noseCtr, (v + 1) % 6, v);
  const tailCtr = bodyVerts.length / 3;
  const tOff = (rings - 1) * 6;
  bodyVerts.push(0, 0, bodyZ[rings - 1] - 0.012);
  for (let v = 0; v < 6; v++) bodyIdx.push(tailCtr, tOff + v, tOff + (v + 1) % 6);

  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bodyVerts), 3));
  bodyGeo.setIndex(bodyIdx);
  parts.push(bodyGeo);

  // --- Bill ---
  // Short stout triangle stub: base is a small rect at z=+0.18, tip at z=+0.30.
  // Slightly decurved = tip dropped 0.01m below base.
  const billGeo = new THREE.BufferGeometry();
  billGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    // Base quad (two triangles)
    -0.018,  0.022,  0.17,
     0.018,  0.022,  0.17,
     0.018, -0.010,  0.17,
    -0.018, -0.010,  0.17,
    // Tip
     0.000, -0.005,  0.30,
  ]), 3));
  billGeo.setIndex([
    0, 1, 4,  // top-left → top-right → tip
    1, 2, 4,  // top-right → bot-right → tip
    2, 3, 4,  // bot-right → bot-left → tip
    3, 0, 4,  // bot-left → top-left → tip
    0, 3, 2,  0, 2, 1, // base cap
  ]);
  parts.push(billGeo);

  // --- Wings ---
  // Each wing: base cambered strip (3 spanwise sections) + 5 primary-feather quills.
  // Metrics: span 0.68m half, chord root 0.22m tapering to 0.08m at tip.
  for (const side of [1, -1] as const) {
    const wVerts: number[] = [];
    const wIdx:   number[] = [];

    // Spanwise sections (4 stations from root to tip).
    // Station [span, chordLE, chordTE, dihedral, sweep] in local wing coords.
    // LE = leading edge z, TE = trailing edge z (both relative to body center).
    // Dihedral = height above/below body centerline.
    const stations: Array<[number, number, number, number]> = [
      // [x_span, z_leading, z_trailing, y_dihedral]
      [0.04 * side, 0.14,  -0.06,  0.000],  // root  (attaches to body)
      [0.24 * side, 0.10,  -0.16,  0.012],  // inner
      [0.46 * side, 0.04,  -0.24,  0.024],  // mid
      [0.68 * side, -0.04, -0.30,  0.032],  // tip
    ];
    // Each station: 2 verts (LE, TE).
    for (const [sx, zLE, zTE, sy] of stations) {
      wVerts.push(sx, sy, zLE);  // leading edge
      wVerts.push(sx, sy - 0.008, zTE); // trailing edge (slightly below for camber)
    }
    // Quads between consecutive stations.
    for (let s = 0; s < stations.length - 1; s++) {
      const a = s * 2, b = s * 2 + 1;       // LE/TE at s
      const c = (s + 1) * 2, d = (s + 1) * 2 + 1; // LE/TE at s+1
      if (side > 0) { wIdx.push(a, c, d,  a, d, b); }
      else          { wIdx.push(a, d, c,  a, b, d); }
    }

    // Primary feathers: 5 tapering triangles off the TE of the outer half.
    // They give the "fingered wingtip" silhouette characteristic of ravens/crows.
    const featherCount = 5;
    const tipSt = stations[2]; // mid station start
    const tipEnd = stations[3]; // tip end
    for (let f = 0; f < featherCount; f++) {
      const t0 = f / featherCount;
      const t1 = (f + 1) / featherCount;
      const tm = (t0 + t1) * 0.5;
      // Interpolate along the TE from mid to tip.
      const x0  = tipSt[0] + (tipEnd[0] - tipSt[0]) * t0;
      const z0  = tipSt[2] + (tipEnd[2] - tipSt[2]) * t0;  // TE z at inner feather base
      const x1  = tipSt[0] + (tipEnd[0] - tipSt[0]) * t1;
      const z1  = tipSt[2] + (tipEnd[2] - tipSt[2]) * t1;  // TE z at outer feather base
      const y01 = tipSt[3] + (tipEnd[3] - tipSt[3]) * tm - 0.008;
      // Feather tip: extend outboard + rearward.
      const xt  = tipSt[0] + (tipEnd[0] - tipSt[0]) * (tm + 0.18 / featherCount);
      const zt  = z0 - 0.04 - f * 0.012; // cascading length
      const yt  = y01 - 0.004;
      const base = wVerts.length / 3;
      wVerts.push(x0, y01, z0, x1, y01, z1, xt, yt, zt);
      if (side > 0) wIdx.push(base, base + 1, base + 2);
      else          wIdx.push(base, base + 2, base + 1);
    }

    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wVerts), 3));
    wingGeo.setIndex(wIdx);
    parts.push(wingGeo);
  }

  // --- Tail ---
  // Wedge / diamond fan: characteristic raven pointed tail, slightly spread.
  // 4 feather panels fanning out from the body tail (z≈−0.20) to a point.
  const tailVerts: number[] = [];
  const tailIdx:   number[] = [];
  const tailFans = 4;
  const fanSpread = 0.10;  // half-width of fan spread
  const tailLen   = 0.22;  // total tail length
  const tailRoot  = -0.20;
  // Root strip (4 verts in a row at z = tailRoot).
  for (let f = 0; f <= tailFans; f++) {
    const t = f / tailFans;
    tailVerts.push((t - 0.5) * 2 * fanSpread, -0.016, tailRoot);
  }
  // Mid section.
  const midZ = tailRoot - tailLen * 0.55;
  for (let f = 0; f <= tailFans; f++) {
    const t = f / tailFans;
    tailVerts.push((t - 0.5) * 2 * fanSpread * 0.72, -0.020, midZ);
  }
  // Tip point.
  tailVerts.push(0, -0.022, tailRoot - tailLen);
  const tipIdx = tailVerts.length / 3 - 1;
  const midOff = tailFans + 1;
  // Root → mid quads.
  for (let f = 0; f < tailFans; f++) {
    tailIdx.push(f, f + 1, midOff + f + 1,  f, midOff + f + 1, midOff + f);
  }
  // Mid → tip triangles.
  for (let f = 0; f < tailFans; f++) {
    tailIdx.push(midOff + f, midOff + f + 1, tipIdx);
  }
  const tailGeo = new THREE.BufferGeometry();
  tailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tailVerts), 3));
  tailGeo.setIndex(tailIdx);
  parts.push(tailGeo);

  const merged = mergeBuffers(parts);
  merged.computeVertexNormals();
  return merged;
}

// ---------------------------------------------------------------------------
// Material — near-black with a cool blue-grey sheen on top surfaces.
//
// ART-DIRECTION: "pure black anything outdoors" is an instant fail.
// Real ravens have iridescent blue-violet highlights on the dorsal feathers.
// We approximate this with a custom onBeforeCompile patch:
//   - Base color: very dark warm-charcoal #111318
//   - Top-surface sheen: mix toward #2f3f52 (cool steel-blue) by N·Up
//   - Rim light: fresnel term adds #384060 (blue-grey) rim at grazing angles
// ---------------------------------------------------------------------------

function buildRavenMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color:            0x111318, // near-black warm base
    roughness:        0.78,
    metalness:        0.08,     // slight specular hints
    emissive:         new THREE.Color(0x080a10),
    emissiveIntensity: 0.12,
    side:             THREE.DoubleSide,
  });

  // Patch the fragment shader to add dorsal iridescence + rim response.
  mat.onBeforeCompile = (shader) => {
    // Inject uniforms.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
// Raven iridescence + rim
uniform vec3  uSheenColor;   // top-surface sheen color
uniform float uSheenStrength;
uniform vec3  uRimColor;
uniform float uRimStrength;
`,
    );
    // Inject before the final output (after PBR lighting is computed).
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `// Dorsal sheen: faces pointing up get a cool blue-grey tint.
// vNormal in view-space points toward the camera for visible faces.
// Use geometryNormal (world-space) via the normal map output:
float dorsalT = max(0.0, dot(normal, vec3(0.0, 1.0, 0.0)));
dorsalT = pow(dorsalT, 1.6) * uSheenStrength;
gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb + uSheenColor, dorsalT);

// Rim: fresnel-like — surfaces edge-on to camera catch cool reflected sky.
// vViewPosition is view-space, so view direction is just normalize(-vViewPosition).
// normal is world-space; transform to view space via normalMatrix.
vec3 viewNorm = normalize(mat3(viewMatrix) * normal);
float rim = 1.0 - abs(dot(viewNorm, normalize(-vViewPosition)));
rim = pow(rim, 3.2) * uRimStrength;
gl_FragColor.rgb += uRimColor * rim;

#include <dithering_fragment>`,
    );
    // Set uniform values.
    shader.uniforms.uSheenColor   = { value: new THREE.Color(0x2f3f52) };
    shader.uniforms.uSheenStrength = { value: 0.55 };
    shader.uniforms.uRimColor     = { value: new THREE.Color(0x384060) };
    shader.uniforms.uRimStrength  = { value: 0.32 };
    // vViewPosition is available in MeshStandardMaterial (used by normalmap).
  };

  return mat;
}

// ---------------------------------------------------------------------------
// Geometry merge utility — avoids importing BufferGeometryUtils.
// ---------------------------------------------------------------------------

function mergeBuffers(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const verts: number[] = [];
  const idx:   number[] = [];
  let base = 0;
  for (const g of geos) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const index = g.index;
    for (let i = 0; i < pos.count; i++) verts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < pos.count; i++) idx.push(base + i);
    base += pos.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  out.setIndex(idx);
  return out;
}
