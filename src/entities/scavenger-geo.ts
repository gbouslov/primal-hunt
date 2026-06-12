import * as THREE from 'three';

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

export function buildRavenGeo(): THREE.BufferGeometry {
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
    // Station [span, chordLE, chordTE, dihedral] in local wing coords.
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
  const tipIdx2 = tailVerts.length / 3 - 1;
  const midOff = tailFans + 1;
  // Root → mid quads.
  for (let f = 0; f < tailFans; f++) {
    tailIdx.push(f, f + 1, midOff + f + 1,  f, midOff + f + 1, midOff + f);
  }
  // Mid → tip triangles.
  for (let f = 0; f < tailFans; f++) {
    tailIdx.push(midOff + f, midOff + f + 1, tipIdx2);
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

export function buildRavenMaterial(): THREE.MeshStandardMaterial {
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

export function mergeBuffers(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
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
