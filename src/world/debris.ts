import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';

const ROOT = '/assets/textures';
const loader = new THREE.TextureLoader();

function tex(folder: string, map: string, srgb = false): THREE.Texture {
  const t = loader.load(`${ROOT}/${folder}/${folder}_${map}_2k.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Spot {
  x: number;
  z: number;
  h: number;
  s: number;
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const QR = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

function compose(x: number, y: number, z: number, e: THREE.Euler, sc: number | THREE.Vector3): THREE.Matrix4 {
  return M.compose(P.set(x, y, z), Q.setFromEuler(e), typeof sc === 'number' ? S.setScalar(sc) : sc);
}

/**
 * Scattered realism props — fallen logs, branch litter, half-buried boulders,
 * rock outcrops on slopes, bones + ribcages near the wolf den {80,380}, antler
 * sheds near the deer grounds {-260,140}. ~790 instances, all deterministic
 * (mulberry32(WORLD_SEED+7)) so every peer sees the identical world. Static.
 */
export class Debris {
  group = new THREE.Group();
  private rng = mulberry32(WORLD_SEED + 7);

  constructor(scene: THREE.Scene, private terrain: Terrain) {
    const bark = new THREE.MeshStandardMaterial({
      map: tex('knotted_pine_bark', 'diff', true),
      normalMap: tex('knotted_pine_bark', 'nor_gl'),
      roughness: 0.95,
    });
    const rock = new THREE.MeshStandardMaterial({
      map: tex('rock_face_03', 'diff', true),
      normalMap: tex('rock_face_03', 'nor_gl'),
      roughness: 0.92,
      color: 0x9cc0f0, // hue-corrects the warm red-brown rock texture to cold granite
    });
    const bone = new THREE.MeshStandardMaterial({ color: 0xd6cfbe, roughness: 0.8 });

    this.logs(bark);
    this.branches();
    this.boulders(rock);
    this.outcrops(rock);
    this.bones(bone);
    this.ribcages(bone);
    this.antlers();
    scene.add(this.group);
  }

  /** Rejection-sample a placement spot; null after 24 misses keeps counts bounded. */
  private spot(rMax: number, sMax: number, hMax = 999, cx = 0, cz = 0): Spot | null {
    for (let i = 0; i < 24; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * rMax;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (Math.hypot(x, z - 8) < 16) continue; // keep the camp clearing open
      const h = this.terrain.height(x, z);
      const s = this.terrain.slope(x, z);
      if (h > hMax || s > sMax) continue;
      return { x, z, h, s };
    }
    return null;
  }

  private inst(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow = true): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  private logs(bark: THREE.MeshStandardMaterial): void {
    const geo = new THREE.CylinderGeometry(0.32, 0.45, 6, 9);
    const mesh = this.inst(geo, bark, 55);
    for (let i = 0; i < 55; i++) {
      const p = this.spot(440, 0.3, 34) ?? { x: 60 + i * 3, z: -40, h: this.terrain.height(60 + i * 3, -40), s: 0 };
      const yaw = this.rng() * Math.PI * 2;
      Q.setFromEuler(E.set(0, yaw, 0)).multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (this.rng() - 0.5) * 0.12)));
      const sc = 0.7 + this.rng() * 0.7;
      mesh.setMatrixAt(i, M.compose(P.set(p.x, p.h + 0.26 * sc, p.z), Q, S.set(sc, sc, sc)));
    }
  }

  private branches(): void {
    const geo = new THREE.CylinderGeometry(0.045, 0.075, 1.8, 5);
    const mat = new THREE.MeshStandardMaterial({ color: 0x564433, roughness: 1 });
    const mesh = this.inst(geo, mat, 280, false);
    for (let i = 0; i < 280; i++) {
      const p = this.spot(460, 0.45, 40);
      if (!p) continue;
      Q.setFromEuler(E.set(0, this.rng() * Math.PI * 2, 0)).multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (this.rng() - 0.5) * 0.3)));
      const sc = 0.5 + this.rng() * 0.9;
      mesh.setMatrixAt(i, M.compose(P.set(p.x, p.h + 0.05, p.z), Q, S.set(sc, sc, sc)));
    }
  }

  private boulders(rock: THREE.MeshStandardMaterial): void {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const jr = mulberry32(WORLD_SEED + 17);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, pos.getX(i) * (0.8 + jr() * 0.4), pos.getY(i) * (0.7 + jr() * 0.4), pos.getZ(i) * (0.8 + jr() * 0.4));
    }
    geo.computeVertexNormals();
    const mat = rock.clone();
    const mesh = this.inst(geo, mat, 160);
    const gray = new THREE.Color(0xa8aeb6); // cool grey (was warm 0xb3aea4)
    const moss = new THREE.Color(0x67753f);
    const c = new THREE.Color();
    for (let i = 0; i < 160; i++) {
      const p = this.spot(470, 0.55) ?? { x: 200, z: 200, h: this.terrain.height(200, 200), s: 0 };
      const sc = 0.45 + this.rng() * 1.7;
      E.set(this.rng() * Math.PI, this.rng() * Math.PI, this.rng() * Math.PI);
      mesh.setMatrixAt(i, compose(p.x, p.h + sc * 0.42, p.z, E, sc)); // ~40% buried
      const mossy = p.h < 20 && p.s < 0.3 ? this.rng() * 0.55 : this.rng() * 0.15;
      mesh.setColorAt(i, c.copy(gray).lerp(moss, mossy));
    }
  }

  /** Stacked jittered slabs reading as bedrock breaking the surface on slopes. */
  private outcrops(rock: THREE.MeshStandardMaterial): void {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mesh = this.inst(geo, rock, 190);
    let i = 0;
    for (let cl = 0; cl < 46 && i < 190; cl++) {
      const p = this.spot(520, 0.8);
      if (!p || p.s < 0.22) continue;
      const yaw = this.rng() * Math.PI;
      const n = 3 + Math.floor(this.rng() * 2.5);
      for (let k = 0; k < n && i < 190; k++) {
        const ox = (this.rng() - 0.5) * 3;
        const oz = (this.rng() - 0.5) * 3;
        const h = this.terrain.height(p.x + ox, p.z + oz);
        S.set(2 + this.rng() * 2.6, 0.8 + this.rng() * 1.3, 1.4 + this.rng() * 2);
        E.set((this.rng() - 0.5) * 0.3, yaw + (this.rng() - 0.5) * 0.7, (this.rng() - 0.5) * 0.25);
        mesh.setMatrixAt(i++, M.compose(P.set(p.x + ox, h + S.y * 0.1 + k * 0.25, p.z + oz), Q.setFromEuler(E), S));
      }
    }
    mesh.count = i;
  }

  private bones(bone: THREE.MeshStandardMaterial): void {
    const geo = new THREE.CapsuleGeometry(0.07, 0.62, 3, 6);
    const mesh = this.inst(geo, bone, 90, false);
    for (let i = 0; i < 90; i++) {
      // 55 around the wolf den kill zone, the rest scattered across the valley.
      const p = i < 55 ? this.spot(42, 0.5, 999, 80, 380) : this.spot(430, 0.4, 35);
      if (!p) continue;
      Q.setFromEuler(E.set(0, this.rng() * Math.PI * 2, 0)).multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)));
      const sc = 0.6 + this.rng() * 0.9;
      mesh.setMatrixAt(i, M.compose(P.set(p.x, p.h + 0.07, p.z), Q, S.set(sc, sc, sc)));
    }
  }

  /** Two weathered ribcages near the wolf den — half arcs along a buried spine. */
  private ribcages(bone: THREE.MeshStandardMaterial): void {
    const geo = new THREE.TorusGeometry(0.72, 0.045, 5, 12, Math.PI);
    const mesh = this.inst(geo, bone, 20);
    let i = 0;
    for (const [bx, bz] of [
      [72, 369],
      [95, 391],
    ]) {
      const yaw = this.rng() * Math.PI * 2;
      const dirX = Math.sin(yaw);
      const dirZ = Math.cos(yaw);
      for (let r = 0; r < 10; r++) {
        const t = r / 9;
        const x = bx + dirX * (t * 2.6 - 1.3);
        const z = bz + dirZ * (t * 2.6 - 1.3);
        const h = this.terrain.height(x, z);
        const sc = 0.55 + 0.6 * Math.sin(Math.PI * (0.15 + 0.7 * t));
        E.set((this.rng() - 0.5) * 0.15, yaw, (this.rng() - 0.5) * 0.2);
        mesh.setMatrixAt(i++, compose(x, h - 0.1, z, E, sc));
      }
    }
  }

  /** Shed antlers near the deer grounds {-260,140}: beam + three tines, merged. */
  private antlers(): void {
    const parts: THREE.BufferGeometry[] = [];
    const beam = new THREE.CylinderGeometry(0.022, 0.042, 0.95, 6);
    beam.translate(0, 0.475, 0);
    beam.rotateZ(-0.5);
    parts.push(beam);
    for (const [y, ang, len] of [
      [0.3, 0.85, 0.34],
      [0.55, 1.15, 0.3],
      [0.78, 1.5, 0.26],
    ]) {
      const tine = new THREE.CylinderGeometry(0.01, 0.022, len, 5);
      tine.translate(0, len / 2 + (0.02 as number), 0);
      tine.rotateZ(ang);
      tine.translate(Math.sin(0.5) * y, Math.cos(0.5) * y, 0);
      parts.push(tine);
    }
    const geo = mergeGeometries(parts)!;
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9bda8, roughness: 0.75 });
    const mesh = this.inst(geo, mat, 10, false);
    for (let i = 0; i < 10; i++) {
      const p = this.spot(38, 0.4, 999, -260, 140);
      if (!p) continue;
      E.set(Math.PI / 2 + (this.rng() - 0.5) * 0.5, this.rng() * Math.PI * 2, 0, 'YXZ');
      mesh.setMatrixAt(i, compose(p.x, p.h + 0.08, p.z, E, 0.9 + this.rng() * 0.5));
    }
  }
}
