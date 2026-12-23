import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { BoatSpec } from './specs';
import type { PhysicsState } from '../physics';
import { makeHullDecalTexture, makeSailTexture, makeSurfaceNoiseTexture } from './boatTextures';
import { Sailor, type SailorSeat } from './Sailor';

const SEG = 30;
const ACROSS = 15;

interface HullConfig {
  beamKeys: Array<[number, number]>;
  freeboard: [number, number, number]; // bow, midship, stern (above waterline)
  draft: number;
  section: { type: 'ilca' | 'round'; power: number };
  cockpit: { s0: number; s1: number; sideDeck: number; soleY: number };
  seat: { railX: number; seatZ: number };
  rudder: { bladeH: number; bladeC: number; tillerLen: number };
  board: { depth: number; chord: number };
}

const HULLS: Record<string, HullConfig> = {
  optimist: {
    // FAREAST / IODA Optimist: pram bow 0.72 m wide, hard bilge, full open
    // cockpit from just aft of the mast thwart to a narrow stern deck.
    beamKeys: [
      [0, 0.62],
      [0.04, 0.68],
      [0.14, 0.82],
      [0.36, 0.95],
      [0.62, 1.0],
      [0.84, 0.975],
      [1, 0.91],
    ],
    freeboard: [0.35, 0.265, 0.24],
    draft: 0.11,
    section: { type: 'round', power: 2.6 },
    cockpit: { s0: 0.205, s1: 0.972, sideDeck: 0.085, soleY: 0.105 },
    seat: { railX: 0.36, seatZ: 0.3 },
    rudder: { bladeH: 0.62, bladeC: 0.21, tillerLen: 0.86 },
    board: { depth: 0.62, chord: 0.42 },
  },
  topper: {
    beamKeys: [
      [0, 0.06],
      [0.1, 0.38],
      [0.25, 0.76],
      [0.45, 0.95],
      [0.65, 1.0],
      [0.82, 0.97],
      [1, 0.88],
    ],
    freeboard: [0.35, 0.275, 0.24],
    draft: 0.12,
    section: { type: 'round', power: 1.95 },
    cockpit: { s0: 0.19, s1: 0.82, sideDeck: 0.14, soleY: 0.068 },
    seat: { railX: 0.5, seatZ: 0.3 },
    rudder: { bladeH: 0.66, bladeC: 0.26, tillerLen: 0.98 },
    board: { depth: 0.68, chord: 0.46 },
  },
  ilca6: {
    beamKeys: [
      [0, 0.03],
      [0.12, 0.28],
      [0.3, 0.68],
      [0.5, 0.95],
      [0.68, 1.0],
      [0.85, 0.93],
      [1, 0.8],
    ],
    freeboard: [0.37, 0.275, 0.232],
    draft: 0.13,
    section: { type: 'ilca', power: 1.0 },
    cockpit: { s0: 0.24, s1: 0.76, sideDeck: 0.115, soleY: 0.07 },
    seat: { railX: 0.5, seatZ: 0.36 },
    rudder: { bladeH: 0.72, bladeC: 0.27, tillerLen: 1.05 },
    board: { depth: 0.74, chord: 0.44 },
  },
  ilca7: {
    beamKeys: [
      [0, 0.03],
      [0.12, 0.28],
      [0.3, 0.68],
      [0.5, 0.95],
      [0.68, 1.0],
      [0.85, 0.93],
      [1, 0.8],
    ],
    freeboard: [0.37, 0.275, 0.232],
    draft: 0.13,
    section: { type: 'ilca', power: 1.0 },
    cockpit: { s0: 0.24, s1: 0.76, sideDeck: 0.115, soleY: 0.07 },
    seat: { railX: 0.5, seatZ: 0.36 },
    rudder: { bladeH: 0.72, bladeC: 0.27, tillerLen: 1.05 },
    board: { depth: 0.74, chord: 0.44 },
  },
};

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Catmull-Rom style smooth interpolation over (s, value) keys. */
function sampleKeys(keys: Array<[number, number]>, s: number): number {
  const x = clamp(s, 0, 1);
  if (x <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (x >= last[0]) return last[1];
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
  const p0 = keys[Math.max(0, i - 1)];
  const p1 = keys[i];
  const p2 = keys[i + 1];
  const p3 = keys[Math.min(keys.length - 1, i + 2)];
  const t = (x - p1[0]) / Math.max(1e-6, p2[0] - p1[0]);
  const t2 = t * t;
  const t3 = t2 * t;
  // Hermite basis with finite-difference tangents scaled to the local interval.
  const m1 = ((p2[1] - p0[1]) / Math.max(1e-6, p2[0] - p0[0])) * (p2[0] - p1[0]);
  const m2 = ((p3[1] - p1[1]) / Math.max(1e-6, p3[0] - p1[0])) * (p2[0] - p1[0]);
  return (
    (2 * t3 - 3 * t2 + 1) * p1[1] +
    (t3 - 2 * t2 + t) * m1 +
    (-2 * t3 + 3 * t2) * p2[1] +
    (t3 - t2) * m2
  );
}

class MeshBuilder {
  positions: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];

  addQuad(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    uv?: [number, number][],
  ): void {
    const base = this.positions.length / 3;
    for (const p of [a, b, c, d]) this.positions.push(p.x, p.y, p.z);
    if (uv) {
      for (const u of uv) this.uvs.push(u[0], u[1]);
    } else {
      this.uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
    }
    // Winding chosen so the computed normal points up/outward for our station order.
    this.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }

  addTri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void {
    const base = this.positions.length / 3;
    for (const p of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z);
      this.uvs.push(0, 0);
    }
    this.indices.push(base, base + 1, base + 2);
  }

  build(material: THREE.Material, computeNormals = true): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setIndex(this.indices);
    if (computeNormals) geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

interface SailBuildParams {
  type: 'cat' | 'sprit';
  luff: number;
  foot: number;
  head: number;
  roach: number;
  camber: number;
  twist: number;
  /** Optimist sprit sail peak: height above the boom and distance aft of the mast. */
  peakY?: number;
  peakZ?: number;
}

/** Deformable cloth surface driven every frame by wind load and luffing. */
class SailSurface {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  private nu: number;
  private nv: number;
  private params: SailBuildParams;

  constructor(params: SailBuildParams, texture: THREE.Texture) {
    this.params = params;
    this.nu = 18;
    this.nv = 14;
    const count = (this.nu + 1) * (this.nv + 1);
    this.positions = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const indices: number[] = [];
    for (let iu = 0; iu <= this.nu; iu++) {
      for (let iv = 0; iv <= this.nv; iv++) {
        const idx = iu * (this.nv + 1) + iv;
        uvs[idx * 2] = iv / this.nv;
        uvs[idx * 2 + 1] = iu / this.nu;
      }
    }
    for (let iu = 0; iu < this.nu; iu++) {
      for (let iv = 0; iv < this.nv; iv++) {
        const a = iu * (this.nv + 1) + iv;
        const b = a + 1;
        const c = a + (this.nv + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setIndex(indices);
    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.42,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: texture,
      emissiveIntensity: 0.06,
    });
    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.update(0, 0, 1, 1);
  }

  update(time: number, luffing: number, signedBoom: number, power: number): void {
    const p = this.params;
    const side = signedBoom >= 0 ? 1 : -1;
    const pos = this.positions;
    const flat = clamp(power, 0.25, 1.35);
    const camber = p.camber * (0.72 + 0.28 * flat) * (1 - 0.55 * luffing);
    const twist = p.twist * flat;

    if (p.type === 'cat') {
      for (let iu = 0; iu <= this.nu; iu++) {
        const u = iu / this.nu;
        const chordBase = p.foot * (1 - u) + p.head * u;
        const chord = chordBase + p.roach * Math.sin(Math.PI * u) * (1 - 0.12 * u);
        const yBase = u * p.luff;
        for (let iv = 0; iv <= this.nv; iv++) {
          const v = iv / this.nv;
          const idx = (iu * (this.nv + 1) + iv) * 3;
          const profile = Math.sin(Math.PI * Math.pow(v, 0.9));
          const depth = camber * chordBase * profile * (1 - 0.3 * u);
          const twistOff = twist * Math.pow(u, 1.55) * Math.pow(v, 1.7);
          const flut =
            luffing *
            (0.12 * Math.sin(time * 11.7 + u * 19 + v * 5.5) + 0.055 * Math.sin(time * 17.9 + v * 9 - u * 7)) *
            (0.35 + 0.85 * u) *
            Math.pow(v, 0.7);
          pos[idx] = side * (depth + twistOff + flut);
          pos[idx + 1] = yBase + 0.045 * Math.sin(Math.PI * v) * (1 - 0.5 * u) * (p.foot / 2.6);
          pos[idx + 2] =
            0.052 +
            chord * v +
            luffing * 0.055 * Math.cos(time * 8.7 + u * 13 + v * 6) * v * (0.25 + u);
        }
      }
    } else {
      // Optimist sprit sail: a tall four-sided sail. The luff runs up the mast to
      // the throat; the sprit lifts the peak high above and aft of the masthead;
      // the leech comes down from that peak to the clew on the boom.
      // Texture u (0..1) spans from the foot (tack->clew) to the sprit edge
      // (throat->peak); texture v (0..1) runs from the luff to the leech.
      const tackY = 0.006;
      const tackZ = 0.04;
      const throatY = p.luff;
      const throatZ = 0.04;
      const clewY = 0.006;
      const clewZ = p.foot;
      const peakY = p.peakY ?? 2.554;
      const peakZ = p.peakZ ?? 0.93;
      for (let iu = 0; iu <= this.nu; iu++) {
        const u = iu / this.nu;
        const ly = lerp(tackY, throatY, u);
        const lz = lerp(tackZ, throatZ, u);
        const ry = lerp(clewY, peakY, u);
        const rz = lerp(clewZ, peakZ, u);
        const chord = Math.hypot(ry - ly, rz - lz);
        for (let iv = 0; iv <= this.nv; iv++) {
          const v = iv / this.nv;
          const idx = (iu * (this.nv + 1) + iv) * 3;
          const profile = Math.sin(Math.PI * Math.pow(v, 0.92));
          const depth = camber * chord * profile * (1 - 0.14 * u);
          const twistOff = twist * Math.pow(u, 1.5) * Math.pow(v, 1.6);
          const flut =
            luffing *
            (0.105 * Math.sin(time * 11.2 + u * 17 + v * 6) + 0.048 * Math.sin(time * 18.4 + u * 8 + v * 10)) *
            (0.38 + 0.8 * u) *
            Math.pow(v, 0.7);
          pos[idx] = side * (depth + twistOff + flut);
          pos[idx + 1] = lerp(ly, ry, v);
          pos[idx + 2] = lerp(lz, rz, v) + luffing * 0.02 * v * Math.cos(time * 9.1 + u * 12);
        }
      }
    }
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.geometry.computeVertexNormals();
  }
}

export class BoatModel {
  spec: BoatSpec;
  root = new THREE.Group();
  sailor: Sailor;
  seat: SailorSeat;
  hullCfg: HullConfig;

  private boomPivot = new THREE.Group();
  private tillerPivot = new THREE.Group();
  private sail!: SailSurface;
  private boomPivotY = 0;
  private boomFoot = 0;
  private sheetRopes: THREE.Mesh[] = [];
  private sheetBlock = new THREE.Vector3();
  private blockAnchor = new THREE.Vector3();
  private sheetClewLocal = new THREE.Vector3();
  private unitCylinder: THREE.CylinderGeometry;
  private mastTopY = 0;
  private quality: 'high' | 'low';

  private get isOp(): boolean {
    return this.spec.id === 'optimist';
  }

  constructor(spec: BoatSpec, quality: 'high' | 'low' = 'high') {
    this.spec = spec;
    this.quality = quality;
    this.hullCfg = HULLS[spec.id];
    this.unitCylinder = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    this.root.name = `boat-${spec.id}`;

    this.buildHull();
    this.buildDeckAndCockpit();
    this.buildFittings();
    this.buildRig();
    this.buildTiller();

    // Sailor seat.
    const cfg = this.hullCfg;
    const seatS = clamp((cfg.seat.seatZ + spec.length / 2) / spec.length, 0, 1);
    const seat: SailorSeat = {
      deckY: this.yDeck(seatS),
      soleY: cfg.cockpit.soleY,
      railX: cfg.seat.railX,
      seatZ: cfg.seat.seatZ,
    };
    this.seat = seat;
    this.sailor = new Sailor(spec);
    this.root.add(this.sailor.group);

    // Initial rig/sail mesh position.
    this.yDeckValue = 0;
  }

  private yDeckValue: number;

  // ---------- Hull geometry helpers ----------
  private profileKeys(): Array<[number, number]> {
    return this.hullCfg.beamKeys;
  }
  private halfBeam(s: number): number {
    return (this.spec.beam * 0.5) * sampleKeys(this.profileKeys(), s) + 0.0001;
  }
  private yDeck(s: number): number {
    const [bow, mid, stern] = this.hullCfg.freeboard;
    return mid + (bow - mid) * Math.pow(1 - s, 2.0) + (stern - mid) * Math.pow(s, 2.4);
  }
  private keelY(s: number): number {
    const d = this.hullCfg.draft;
    const wave = Math.sin(Math.PI * clamp(s, 0, 1));
    return -d * (0.5 + 0.5 * Math.pow(wave, 0.55));
  }
  private sectionPoint(s: number, t: number): THREE.Vector3 {
    const at = Math.abs(t);
    const b = this.halfBeam(s);
    const yTop = this.yDeck(s);
    const yBot = this.keelY(s);
    const sec = this.hullCfg.section;
    let yf: number;
    if (sec.type === 'ilca') {
      if (at < 0.76) yf = 0.54 * Math.pow(at / 0.76, 1.55);
      else yf = 0.54 + 0.46 * Math.pow((at - 0.76) / 0.24, 1.18);
    } else {
      yf = 1 - Math.pow(1 - at, sec.power);
    }
    return new THREE.Vector3(b * t, yBot + (yTop - yBot) * yf, -this.spec.length / 2 + s * this.spec.length);
  }
  /** Approximate half-beam of the outside hull at a given station and height. */
  private halfBeamAtHeight(s: number, y: number): number {
    const yTop = this.yDeck(s);
    const yBot = this.keelY(s);
    const f = clamp((y - yBot) / (yTop - yBot), 0.01, 0.99);
    const b = this.halfBeam(s);
    const sec = this.hullCfg.section;
    if (sec.type === 'ilca') {
      if (f < 0.54) return b * 0.76 * Math.pow(f / 0.54, 1 / 1.55);
      return b * (0.76 + 0.24 * Math.pow((f - 0.54) / 0.46, 1 / 1.18));
    }
    const at = 1 - Math.pow(1 - f, 1 / sec.power);
    return b * at;
  }
  private cockpitInner(s: number): number {
    const b = this.halfBeam(s);
    return Math.max(b * 0.34, b - this.hullCfg.cockpit.sideDeck);
  }

  private buildHull(): void {
    const pal = this.spec.palette;
    const cfg = this.hullCfg;
    const L = this.spec.length;
    const noise = makeSurfaceNoiseTexture(this.spec.id.length + 3);

    const hullMat =
      cfg.section.type === 'ilca'
        ? new THREE.MeshPhysicalMaterial({
            color: pal.hull,
            roughness: 0.24,
            metalness: 0.0,
            clearcoat: 0.85,
            clearcoatRoughness: 0.12,
            envMapIntensity: 0.95,
          })
        : this.isOp
          ? new THREE.MeshPhysicalMaterial({
              // White gelcoat GRP hull.
              color: pal.hull,
              roughness: 0.3,
              metalness: 0.0,
              clearcoat: 0.6,
              clearcoatRoughness: 0.22,
              envMapIntensity: 0.85,
            })
          : new THREE.MeshStandardMaterial({
              color: pal.hull,
              roughness: 0.44,
              metalness: 0.0,
              envMapIntensity: 0.75,
              bumpMap: noise,
              bumpScale: 0.012,
            });
    const accentMat = new THREE.MeshStandardMaterial({
      color: pal.hullAccent,
      roughness: 0.32,
      metalness: 0.05,
      envMapIntensity: 0.8,
    });

    const builder = new MeshBuilder();
    const stations: number[] = [];
    for (let i = 0; i <= SEG; i++) stations.push(i / SEG);
    const grid: THREE.Vector3[][] = [];
    for (let i = 0; i <= SEG; i++) {
      const row: THREE.Vector3[] = [];
      for (let j = 0; j < ACROSS; j++) {
        const t = -1 + (2 * j) / (ACROSS - 1);
        row.push(this.sectionPoint(stations[i], t));
      }
      grid.push(row);
    }
    for (let i = 0; i < SEG; i++) {
      for (let j = 0; j < ACROSS - 1; j++) {
        const a = grid[i][j];
        const b = grid[i][j + 1];
        const c = grid[i + 1][j];
        const d = grid[i + 1][j + 1];
        // Winding so the outer skin faces outward/down.
        builder.addQuad(c, d, a, b);
      }
    }
    const hullMesh = builder.build(hullMat);
    hullMesh.name = 'hull';
    this.root.add(hullMesh);

    // End caps (pram bow / transom).
    const capBuilder = new MeshBuilder();
    const addCap = (row: THREE.Vector3[], front: boolean) => {
      const centroid = new THREE.Vector3();
      for (const p of row) centroid.add(p);
      centroid.multiplyScalar(1 / row.length);
      for (let j = 0; j < row.length - 1; j++) {
        if (front) capBuilder.addTri(centroid, row[j + 1], row[j]);
        else capBuilder.addTri(centroid, row[j], row[j + 1]);
      }
    };
    addCap(grid[0], true);
    addCap(grid[SEG], false);
    const caps = capBuilder.build(hullMat, true);
    caps.name = 'hull-caps';
    this.root.add(caps);

    // Sheer stripe on both sides (the Optimist hull is plain white gelcoat).
    if (!this.isOp) {
      const stripeBuilder = new MeshBuilder();
      for (const side of [-1, 1]) {
        const top: THREE.Vector3[] = [];
        const bot: THREE.Vector3[] = [];
        for (let i = 0; i <= SEG; i++) {
          const s = stations[i];
          const z = -L / 2 + s * L;
          const yT = this.yDeck(s) - 0.05;
          const yB = this.yDeck(s) - 0.082;
          top.push(new THREE.Vector3(side * (this.halfBeamAtHeight(s, yT) + 0.006), yT, z));
          bot.push(new THREE.Vector3(side * (this.halfBeamAtHeight(s, yB) + 0.006), yB, z));
        }
        for (let i = 0; i < SEG; i++) {
          const a = bot[i];
          const b = top[i];
          const c = bot[i + 1];
          const d = top[i + 1];
          if (side > 0) stripeBuilder.addQuad(b, a, d, c);
          else stripeBuilder.addQuad(a, b, c, d);
        }
      }
      const stripes = stripeBuilder.build(accentMat, true);
      stripes.castShadow = false;
      this.root.add(stripes);
    }

    // Hull identification decals.
    const decalMat = new THREE.MeshStandardMaterial({
      map: makeHullDecalTexture(this.spec),
      transparent: true,
      roughness: 0.55,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const side of [-1, 1]) {
      const s = this.isOp ? 0.56 : 0.34;
      const y = this.yDeck(s) - (this.isOp ? 0.105 : 0.13);
      const x = this.halfBeamAtHeight(s, y) + 0.012;
      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(this.isOp ? 0.42 : 0.64, this.isOp ? 0.105 : 0.16),
        decalMat,
      );
      decal.position.set(side * x, y, -L / 2 + s * L);
      decal.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      this.root.add(decal);
    }
    // Transom class mark.
    const transomMat = new THREE.MeshStandardMaterial({
      map: makeHullDecalTexture(this.spec),
      transparent: true,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const transom = new THREE.Mesh(
      new THREE.PlaneGeometry(this.isOp ? 0.4 : 0.52, this.isOp ? 0.1 : 0.13),
      transomMat,
    );
    transom.position.set(0, this.yDeck(1) - (this.isOp ? 0.11 : 0.135), L / 2 + 0.008);
    this.root.add(transom);
  }

  private buildDeckAndCockpit(): void {
    const pal = this.spec.palette;
    const cfg = this.hullCfg;
    const L = this.spec.length;
    const deckMat = new THREE.MeshStandardMaterial({
      color: pal.deck,
      roughness: 0.74,
      metalness: 0.0,
      envMapIntensity: 0.55,
    });
    const interiorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(pal.deck).multiplyScalar(0.88),
      roughness: 0.68,
      metalness: 0.0,
      envMapIntensity: 0.45,
    });
    const soleMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(pal.deck).multiplyScalar(0.78),
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.35,
    });
    const gunwaleMat = new THREE.MeshStandardMaterial({
      color: pal.gunwale,
      roughness: 0.62,
      metalness: 0.05,
      envMapIntensity: 0.6,
    });
    const coamingMat = new THREE.MeshStandardMaterial({
      color: pal.deckAccent,
      roughness: 0.55,
      metalness: 0.05,
      envMapIntensity: 0.6,
    });

    const { s0, s1, soleY } = cfg.cockpit;
    const zAt = (s: number) => -L / 2 + s * L;

    // Full-width foredeck and aft deck.
    const deckBuilder = new MeshBuilder();
    const addFullDeck = (sa: number, sb: number, steps: number) => {
      const NJ = 8;
      for (let i = 0; i < steps; i++) {
        const sA = lerp(sa, sb, i / steps);
        const sB = lerp(sa, sb, (i + 1) / steps);
        for (let j = 0; j < NJ; j++) {
          const fA = -1 + (2 * j) / NJ;
          const fB = -1 + (2 * (j + 1)) / NJ;
          const pt = (s: number, f: number) => {
            const x = this.halfBeam(s) * f;
            const crown = 0.02 * (1 - f * f);
            return new THREE.Vector3(x, this.yDeck(s) + 0.004 + crown, zAt(s));
          };
          const a = pt(sA, fA);
          const b = pt(sA, fB);
          const c = pt(sB, fA);
          const d = pt(sB, fB);
          deckBuilder.addQuad(a, b, c, d);
        }
      }
    };
    addFullDeck(0, s0, 9);
    addFullDeck(s1, 1, 6);

    // Side decks.
    const sideSteps = 10;
    for (const side of [-1, 1]) {
      for (let i = 0; i < sideSteps; i++) {
        const sA = lerp(s0, s1, i / sideSteps);
        const sB = lerp(s0, s1, (i + 1) / sideSteps);
        const outerA = new THREE.Vector3(side * (this.halfBeam(sA) - 0.004), this.yDeck(sA) + 0.008, zAt(sA));
        const innerA = new THREE.Vector3(side * this.cockpitInner(sA), this.yDeck(sA) - 0.002, zAt(sA));
        const outerB = new THREE.Vector3(side * (this.halfBeam(sB) - 0.004), this.yDeck(sB) + 0.008, zAt(sB));
        const innerB = new THREE.Vector3(side * this.cockpitInner(sB), this.yDeck(sB) - 0.002, zAt(sB));
        if (side > 0) deckBuilder.addQuad(innerA, outerA, innerB, outerB);
        else deckBuilder.addQuad(outerA, innerA, outerB, innerB);
      }
    }
    const deck = deckBuilder.build(deckMat);
    deck.name = 'deck';
    this.root.add(deck);

    // Cockpit walls, bulkheads and sole.
    const wallBuilder = new MeshBuilder();
    const soleBuilder = new MeshBuilder();
    const stepC = 10;
    for (const side of [-1, 1]) {
      for (let i = 0; i < stepC; i++) {
        const sA = lerp(s0, s1, i / stepC);
        const sB = lerp(s0, s1, (i + 1) / stepC);
        const topA = new THREE.Vector3(side * this.cockpitInner(sA), this.yDeck(sA) - 0.01, zAt(sA));
        const topB = new THREE.Vector3(side * this.cockpitInner(sB), this.yDeck(sB) - 0.01, zAt(sB));
        const botA = new THREE.Vector3(side * this.cockpitInner(sA) * 0.84, soleY, zAt(sA));
        const botB = new THREE.Vector3(side * this.cockpitInner(sB) * 0.84, soleY, zAt(sB));
        // Walls: inward-facing normals, so reverse ordering relative to outer strips.
        wallBuilder.addQuad(topA, botA, topB, botB);
      }
    }
    // Forward and aft bulkheads.
    const bTopA = this.cockpitInner(s0) * 0.96;
    const bBotA = this.cockpitInner(s0) * 0.84;
    wallBuilder.addQuad(
      new THREE.Vector3(-bTopA, this.yDeck(s0) - 0.01, zAt(s0)),
      new THREE.Vector3(bTopA, this.yDeck(s0) - 0.01, zAt(s0)),
      new THREE.Vector3(-bBotA, soleY, zAt(s0)),
      new THREE.Vector3(bBotA, soleY, zAt(s0)),
    );
    const bTopB = this.cockpitInner(s1) * 0.96;
    const bBotB = this.cockpitInner(s1) * 0.84;
    wallBuilder.addQuad(
      new THREE.Vector3(bTopB, this.yDeck(s1) - 0.01, zAt(s1)),
      new THREE.Vector3(-bTopB, this.yDeck(s1) - 0.01, zAt(s1)),
      new THREE.Vector3(bBotB, soleY, zAt(s1)),
      new THREE.Vector3(-bBotB, soleY, zAt(s1)),
    );
    // Sole floor.
    for (let i = 0; i < stepC; i++) {
      const sA = lerp(s0, s1, i / stepC);
      const sB = lerp(s0, s1, (i + 1) / stepC);
      const wA = this.cockpitInner(sA) * 0.84;
      const wB = this.cockpitInner(sB) * 0.84;
      soleBuilder.addQuad(
        new THREE.Vector3(-wA, soleY, zAt(sA)),
        new THREE.Vector3(wA, soleY, zAt(sA)),
        new THREE.Vector3(-wB, soleY, zAt(sB)),
        new THREE.Vector3(wB, soleY, zAt(sB)),
      );
    }
    const walls = wallBuilder.build(interiorMat, true);
    (walls.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const sole = soleBuilder.build(soleMat, true);
    (sole.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    this.root.add(walls, sole);

    // Gunwale rubbing strake.
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 22; i++) {
        const s = i / 22;
        const z = zAt(s);
        const outward = 0.012;
        pts.push(new THREE.Vector3(side * (this.halfBeam(s) + outward), this.yDeck(s) + 0.004, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 64, this.spec.id === 'optimist' ? 0.032 : 0.028, 8, false),
        gunwaleMat,
      );
      tube.castShadow = true;
      this.root.add(tube);
    }
    // Bow bumper (pram / rounded bow joint).
    const bowPts: THREE.Vector3[] = [];
    const bowB = this.halfBeam(0.0);
    for (let k = 0; k <= 8; k++) {
      const f = -1 + (2 * k) / 8;
      bowPts.push(new THREE.Vector3(f * bowB, this.yDeck(0.005) + 0.01, zAt(0) - 0.008 - 0.025 * (1 - f * f)));
    }
    const bowCurve = new THREE.CatmullRomCurve3(bowPts);
    const bowBumper = new THREE.Mesh(
      new THREE.TubeGeometry(bowCurve, 16, this.spec.id === 'optimist' ? 0.04 : 0.03, 8, false),
      gunwaleMat,
    );
    this.root.add(bowBumper);

    // Cockpit coaming edge rails (white moulded rim on the Optimist, coloured
    // accent tubing on the other classes).
    if (!this.isOp) {
      for (const side of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 10; i++) {
          const s = lerp(s0, s1, i / 10);
          pts.push(new THREE.Vector3(side * (this.cockpitInner(s) - 0.005), this.yDeck(s) + 0.004, zAt(s)));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.017, 6, false), coamingMat);
        this.root.add(rail);
      }
    }

    if (this.isOp) {
      // Moulded mast thwart / partner on the foredeck where the mast passes through.
      const sMast = clamp((this.spec.rig.mastZ + L / 2) / L, 0.02, 0.98);
      const yM = this.yDeck(sMast);
      const thwart = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.085, 0.2, 4, 0.035), deckMat);
      thwart.position.set(0, yM + 0.018, this.spec.rig.mastZ);
      thwart.castShadow = true;
      thwart.receiveShadow = true;
      this.root.add(thwart);
      // Rolled white coaming lip around the cockpit opening.
      for (const side of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 12; i++) {
          const s = lerp(s0, s1, i / 12);
          pts.push(new THREE.Vector3(side * this.cockpitInner(s), this.yDeck(s) + 0.012, zAt(s)));
        }
        const lip = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.022, 8, false), deckMat);
        lip.castShadow = true;
        this.root.add(lip);
      }
    }
  }

  private buildFittings(): void {
    if (this.isOp) {
      this.buildOpFittings();
      return;
    }
    const cfg = this.hullCfg;
    const L = this.spec.length;
    const zAt = (s: number) => -L / 2 + s * L;
    const soleY = cfg.cockpit.soleY;
    const carbon = new THREE.MeshStandardMaterial({ color: '#272d33', roughness: 0.35, metalness: 0.2, envMapIntensity: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: '#12171c', roughness: 0.62, metalness: 0.08 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: '#d9d6c8', roughness: 0.78, metalness: 0.0 });

    // Centreboard / daggerboard trunk and blade.
    const trunkZ = 0.12;
    const trunk = new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.24, 0.92, 3, 0.025), carbon);
    trunk.position.set(0, soleY + 0.1, trunkZ);
    trunk.castShadow = true;
    this.root.add(trunk);
    const cap = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.045, 1.0, 3, 0.018), dark);
    cap.position.set(0, soleY + 0.225, trunkZ);
    this.root.add(cap);
    // Daggerboard blade sticking beneath the hull.
    const blade = new THREE.Mesh(new RoundedBoxGeometry(0.034, cfg.board.depth, cfg.board.chord, 3, 0.018), carbon);
    blade.position.set(0, soleY + 0.09 - cfg.board.depth * 0.5, trunkZ + 0.03);
    blade.castShadow = true;
    this.root.add(blade);
    // Board head above the trunk.
    const head = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.2, 0.28, 2, 0.02), dark);
    head.position.set(0, soleY + 0.36, trunkZ + 0.02);
    this.root.add(head);

    // Mast step collar.
    const mastZ = this.spec.rig.mastZ;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.05, 20), carbon);
    collar.position.set(0, soleY + 0.05, mastZ);
    this.root.add(collar);

    // Hiking strap along the cockpit centreline.
    const hsPts: THREE.Vector3[] = [];
    const hs0 = trunkZ + 0.5;
    const hs1 = Math.min(zAt(0.76) - 0.05, hs0 + 1.25);
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      hsPts.push(new THREE.Vector3(0, soleY + 0.025 + 0.05 * Math.sin(Math.PI * t), lerp(hs0, hs1, t)));
    }
    const hsMesh = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hsPts), 22, 0.02, 5, false),
      dark,
    );
    this.root.add(hsMesh);
    // Strap anchors.
    for (const zz of [hs0, hs1]) {
      const anchor = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.025, 12), carbon);
      anchor.position.set(0, soleY + 0.02, zz);
      this.root.add(anchor);
    }

    // Mainsheet ratchet block and rope.
    const blockZ = trunkZ + 0.45;
    const block = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.055, 16), new THREE.MeshStandardMaterial({ color: '#7e8790', roughness: 0.35, metalness: 0.75 }));
    block.position.set(0, soleY + 0.05, blockZ);
    this.root.add(block);
    this.blockAnchor.set(0, soleY + 0.085, blockZ);

    // Two rope spans: clew -> ratchet block, ratchet block -> sheet hand area.
    for (let i = 0; i < 2; i++) {
      const rope = new THREE.Mesh(this.unitCylinder, ropeMat);
      rope.frustumCulled = false;
      rope.castShadow = false;
      this.root.add(rope);
      this.sheetRopes.push(rope);
    }
    this.sheetBlock.set(0, 0, 0);

    // Toe strap under the hiking position.
    const toe = new THREE.Mesh(new RoundedBoxGeometry(this.halfBeamAtHeight(cfg.cockpit.s0 + 0.1, 0.1) * 2, 0.02, 0.035, 2, 0.008), dark);
    toe.position.set(0, soleY + 0.02, zAt(cfg.cockpit.s0) + 0.3);
    this.root.add(toe);
  }

  /** Optimist interior: white GRP daggerboard case, wooden foils, blue hiking
   *  straps, red buoyancy bags and the floor ratchet block. */
  private buildOpFittings(): void {
    const cfg = this.hullCfg;
    const soleY = cfg.cockpit.soleY;
    const white = new THREE.MeshStandardMaterial({ color: '#e7e9e5', roughness: 0.52, metalness: 0.0, envMapIntensity: 0.5 });
    const wood = new THREE.MeshStandardMaterial({ color: '#c7a26e', roughness: 0.52, metalness: 0.0, envMapIntensity: 0.45 });
    const woodDark = new THREE.MeshStandardMaterial({ color: '#a8834f', roughness: 0.56, metalness: 0.0 });
    const dark = new THREE.MeshStandardMaterial({ color: '#181c20', roughness: 0.62, metalness: 0.08 });
    const red = new THREE.MeshStandardMaterial({ color: '#d62f26', roughness: 0.44, metalness: 0.0, envMapIntensity: 0.55 });
    const blue = new THREE.MeshStandardMaterial({ color: '#1f4f9e', roughness: 0.72, metalness: 0.0 });
    const steel = new THREE.MeshStandardMaterial({ color: '#8a939a', roughness: 0.34, metalness: 0.78, envMapIntensity: 0.9 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: '#d9d6c8', roughness: 0.78, metalness: 0.0 });

    const trunkZ = -0.12;

    // Daggerboard case: moulded white box standing proud of the gunwale line.
    const caseTop = soleY + 0.215;
    const trunk = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.21, 0.46, 4, 0.05), white);
    trunk.position.set(0, soleY + 0.1, trunkZ);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    this.root.add(trunk);
    const slot = new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.012, 0.34, 2, 0.005), dark);
    slot.position.set(0, caseTop + 0.001, trunkZ + 0.01);
    this.root.add(slot);
    // Daggerboard head just proud of the case with a small pull handle.
    const boardHead = new THREE.Mesh(new RoundedBoxGeometry(0.026, 0.115, 0.3, 3, 0.012), wood);
    boardHead.position.set(0, caseTop + 0.048, trunkZ + 0.012);
    boardHead.castShadow = true;
    this.root.add(boardHead);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.14, 8), woodDark);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(0, caseTop + 0.122, trunkZ + 0.012);
    this.root.add(handle);
    // Daggerboard blade below the hull.
    const blade = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.72, 0.36, 3, 0.02), wood);
    blade.position.set(0, -0.26, trunkZ + 0.03);
    blade.castShadow = true;
    this.root.add(blade);

    // Two blue hiking straps running fore-and-aft along the floor.
    for (const sx of [-0.155, 0.155]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        pts.push(new THREE.Vector3(sx, soleY + 0.018 + 0.045 * Math.sin(Math.PI * t), lerp(0.14, 0.84, t)));
      }
      const strap = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 26, 0.011, 5, false), blue);
      this.root.add(strap);
      for (const zz of [0.14, 0.84]) {
        const pad = new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.014, 0.05, 2, 0.005), dark);
        pad.position.set(sx, soleY + 0.008, zz);
        this.root.add(pad);
      }
    }

    // Red buoyancy bags: two side bags in the forward half and a stern bag.
    const addBag = (w: number, h: number, l: number, x: number, y: number, z: number) => {
      const bag = new THREE.Mesh(new RoundedBoxGeometry(w, h, l, 6, Math.min(w, h) * 0.34), red);
      bag.position.set(x, y, z);
      bag.castShadow = true;
      bag.receiveShadow = true;
      this.root.add(bag);
    };
    const bagY = soleY + 0.088;
    for (const sx of [-0.335, 0.335]) {
      addBag(0.185, 0.15, 0.56, sx, bagY, -0.28);
      for (const dz of [-0.15, 0.15]) {
        const band = new THREE.Mesh(new RoundedBoxGeometry(0.196, 0.162, 0.036, 2, 0.014), dark);
        band.position.set(sx, bagY, -0.28 + dz);
        this.root.add(band);
      }
    }
    addBag(0.56, 0.155, 0.22, 0, bagY, 0.85);
    for (const dx of [-0.165, 0.165]) {
      const band = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.167, 0.232, 2, 0.014), dark);
      band.position.set(dx, bagY, 0.85);
      this.root.add(band);
    }
    // Small white GRP well / bailer box just forward of the stern bag.
    const box = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.115, 0.16, 3, 0.03), white);
    box.position.set(-0.19, soleY + 0.062, 0.655);
    box.castShadow = true;
    this.root.add(box);

    // Mainsheet ratchet block on the floor aft of the daggerboard case.
    const blockZ = 0.42;
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.012, 0.16, 2, 0.005), dark);
    plate.position.set(0, soleY + 0.006, blockZ);
    this.root.add(plate);
    const block = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.05, 18), steel);
    block.position.set(0, soleY + 0.05, blockZ);
    block.castShadow = true;
    this.root.add(block);
    this.blockAnchor.set(0, soleY + 0.092, blockZ);

    // Mainsheet: boom block -> ratchet block, ratchet block -> sheet hand.
    for (let i = 0; i < 2; i++) {
      const rope = new THREE.Mesh(this.unitCylinder, ropeMat);
      rope.frustumCulled = false;
      rope.castShadow = false;
      this.root.add(rope);
      this.sheetRopes.push(rope);
    }
    this.sheetBlock.set(0, 0, 0);
  }

  private buildRig(): void {
    const spec = this.spec;
    const pal = spec.palette;
    const rig = spec.rig;
    const cfg = this.hullCfg;
    const sMast = clamp((rig.mastZ + spec.length / 2) / spec.length, 0.02, 0.98);
    const deckAtMast = this.yDeck(sMast);
    const mastBaseY = cfg.cockpit.soleY + 0.02;
    this.mastTopY = deckAtMast + rig.mastHeight;
    const mastLen = this.mastTopY - mastBaseY;

    const isAlu = spec.id === 'topper' || this.isOp;
    const mastMat = isAlu
      ? new THREE.MeshStandardMaterial({ color: pal.mast, roughness: 0.32, metalness: 0.78, envMapIntensity: 0.95 })
      : new THREE.MeshStandardMaterial({ color: pal.mast, roughness: 0.36, metalness: 0.25, envMapIntensity: 0.8 });
    const boomMat = new THREE.MeshStandardMaterial({ color: pal.boom, roughness: 0.34, metalness: 0.55, envMapIntensity: 0.85 });
    const sailTex = makeSailTexture(spec);
    const sailCloth = new THREE.MeshStandardMaterial({
      color: pal.sail,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide,
    });

    // Mast: the Optimist spar is a uniform 45 mm aluminium tube (class rule
    // 3.5.2.1, 2350 mm overall); the other classes use a tapered section.
    const mast = this.isOp
      ? new THREE.Mesh(new THREE.CylinderGeometry(0.0225, 0.0225, mastLen, 18, 1, false), mastMat)
      : new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.042, mastLen, 16, 1, false), mastMat);
    mast.position.set(0, mastBaseY + mastLen / 2, rig.mastZ);
    mast.castShadow = true;
    this.root.add(mast);
    const mastTopCap = this.isOp
      ? new THREE.Mesh(new THREE.CylinderGeometry(0.0245, 0.0245, 0.016, 18), mastMat)
      : new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 8), mastMat);
    mastTopCap.position.set(0, this.mastTopY + (this.isOp ? 0.0 : 0.012), rig.mastZ);
    this.root.add(mastTopCap);
    // Collar where mast passes through the deck.
    const mastCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(this.isOp ? 0.05 : 0.055, this.isOp ? 0.058 : 0.062, this.isOp ? 0.06 : 0.04, 18),
      new THREE.MeshStandardMaterial({ color: this.isOp ? '#e3e5e0' : '#20272d', roughness: this.isOp ? 0.5 : 0.5 }),
    );
    mastCollar.position.set(0, deckAtMast + (this.isOp ? 0.035 : 0.006), rig.mastZ);
    this.root.add(mastCollar);

    if (this.isOp) {
      // Blue mast measurement bands (610 mm and 635 mm below the masthead).
      const bandMat = new THREE.MeshStandardMaterial({ color: '#1d4f9e', roughness: 0.5, metalness: 0.0 });
      for (const off of [0.61, 0.645]) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0234, 0.0234, 0.012, 18, 1, true), bandMat);
        band.position.set(0, this.mastTopY - off, rig.mastZ);
        this.root.add(band);
      }
      // Orange wind indicator on a short stalk at the masthead.
      const vaneMat = new THREE.MeshStandardMaterial({ color: '#ff6a1f', roughness: 0.45, metalness: 0.05 });
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.11, 6), mastMat);
      stalk.position.set(0, this.mastTopY + 0.062, rig.mastZ);
      this.root.add(stalk);
      const vane = new THREE.Group();
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.085, 8), vaneMat);
      arrow.rotation.x = -Math.PI / 2;
      arrow.position.set(0, 0, -0.045);
      vane.add(arrow);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.03, 0.07), vaneMat);
      tail.position.set(0, 0, 0.055);
      vane.add(tail);
      vane.position.set(0, this.mastTopY + 0.12, rig.mastZ);
      this.root.add(vane);
    }

    // Luff sleeve around the mast (sail cloth colour).
    if (rig.type !== 'sprig') {
      const sleeveLen = rig.luff * 0.96;
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.052, sleeveLen, 14, 1, true), sailCloth);
      sleeve.position.set(0, deckAtMast + rig.boomHeight + sleeveLen * 0.5 + 0.02, rig.mastZ);
      this.root.add(sleeve);
    }

    // Boom pivot (tack point).
    this.boomPivotY = deckAtMast + rig.boomHeight;
    this.boomFoot = rig.foot;
    this.boomPivot.position.set(0, this.boomPivotY, rig.mastZ);
    this.root.add(this.boomPivot);

    // Boom along the foot of the sail (used on every rig, including the Optimist).
    if (this.isOp) {
      // Optimist boom: 2057 mm aluminium tube with jaws at the mast.
      const boomLen = rig.foot + 0.02;
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, boomLen, 16), boomMat);
      boom.rotation.x = Math.PI / 2;
      boom.position.set(0, -0.028, boomLen * 0.5 + 0.015);
      boom.castShadow = true;
      this.boomPivot.add(boom);
      const darkMat = new THREE.MeshStandardMaterial({ color: '#20262b', roughness: 0.5, metalness: 0.1 });
      const boomEnd = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 14), darkMat);
      boomEnd.rotation.x = Math.PI / 2;
      boomEnd.position.set(0, -0.028, boomLen + 0.02);
      this.boomPivot.add(boomEnd);
      // Boom jaws wrapping the mast.
      const jaw = new THREE.Mesh(new RoundedBoxGeometry(0.078, 0.095, 0.08, 3, 0.022), darkMat);
      jaw.position.set(0, -0.012, 0.0);
      this.boomPivot.add(jaw);
      // Mainsheet block hanging under the boom at ~54% of the foot.
      const blockZ = rig.foot * 0.54;
      const hanger = new THREE.Mesh(new RoundedBoxGeometry(0.03, 0.05, 0.022, 2, 0.008), darkMat);
      hanger.position.set(0, -0.062, blockZ);
      this.boomPivot.add(hanger);
      const boomBlock = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 0.026, 16),
        new THREE.MeshStandardMaterial({ color: '#9aa3a9', roughness: 0.34, metalness: 0.6, envMapIntensity: 0.9 }),
      );
      boomBlock.rotation.z = Math.PI / 2;
      boomBlock.position.set(0, -0.1, blockZ);
      this.boomPivot.add(boomBlock);
    } else {
      const boomLen = rig.foot + 0.1;
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.03, boomLen, 14), boomMat);
      boom.rotation.x = Math.PI / 2;
      boom.position.set(0, -0.035, boomLen * 0.5 - 0.02);
      boom.castShadow = true;
      this.boomPivot.add(boom);
      const boomEnd = new THREE.Mesh(new THREE.SphereGeometry(0.033, 12, 8), new THREE.MeshStandardMaterial({ color: '#1a2127', roughness: 0.5 }));
      boomEnd.position.set(0, -0.035, boomLen - 0.02);
      this.boomPivot.add(boomEnd);
      // Boom vang.
      const vang = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.36, 8), new THREE.MeshStandardMaterial({ color: '#b7bdc1', roughness: 0.3, metalness: 0.8 }));
      vang.position.set(0, -0.17, 0.13);
      vang.rotation.x = -0.62;
      this.boomPivot.add(vang);
    }
    if (rig.type === 'sprig') {
      // Optimist sprit (2286 mm max, 27.5 mm tube): its heel rests in the eye
      // on the front of the mast about 0.66 m above the boom and the spar runs
      // straight up through the loop at the peak, poking out past the headboard.
      const peakY = rig.peakY ?? 2.554;
      const peakZ = rig.peakZ ?? 0.93;
      const base = new THREE.Vector3(0.03, 0.665, -0.045);
      const peak = new THREE.Vector3(0, peakY, peakZ);
      const dir = peak.clone().sub(base);
      const len = dir.length();
      dir.normalize();
      const spritLen = len + 0.17;
      const sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.0138, 0.0138, spritLen, 14), boomMat);
      sprit.position.copy(base).addScaledVector(dir, spritLen * 0.5);
      sprit.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      sprit.castShadow = true;
      this.boomPivot.add(sprit);
      // Black rubber sleeve where the sprit bears on the mast.
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0165, 0.0165, 0.17, 14),
        new THREE.MeshStandardMaterial({ color: '#23282c', roughness: 0.74, metalness: 0.0 }),
      );
      sleeve.position.copy(base).addScaledVector(dir, 0.19);
      sleeve.quaternion.copy(sprit.quaternion);
      this.boomPivot.add(sleeve);
      // Headboard where the sprit passes through the peak of the sail.
      const headboard = new THREE.Mesh(
        new RoundedBoxGeometry(0.034, 0.17, 0.12, 2, 0.012),
        new THREE.MeshStandardMaterial({ color: '#e4e2d8', roughness: 0.55 }),
      );
      headboard.position.set(0, peakY - 0.035, peakZ - 0.045);
      headboard.rotation.x = -0.5;
      this.boomPivot.add(headboard);
      // Rope loop at the peak through which the sprit passes.
      const loop = new THREE.Mesh(
        new THREE.TorusGeometry(0.032, 0.006, 6, 14),
        new THREE.MeshStandardMaterial({ color: '#d9d6c8', roughness: 0.8 }),
      );
      loop.position.set(0, peakY - 0.01, peakZ - 0.01);
      loop.rotation.y = Math.PI / 2;
      loop.rotation.x = 0.6;
      this.boomPivot.add(loop);
      // Sprit eye on the mast (fixed to the mast, not the boom).
      const eye = new THREE.Mesh(
        new THREE.TorusGeometry(0.028, 0.007, 6, 14),
        new THREE.MeshStandardMaterial({ color: '#8c949a', roughness: 0.4, metalness: 0.6 }),
      );
      eye.position.set(0, this.boomPivotY + 0.665, rig.mastZ - 0.052);
      eye.rotation.y = Math.PI / 2;
      this.root.add(eye);
    }

    // Sail.
    const params: SailBuildParams =
      rig.type === 'sprig'
        ? {
            type: 'sprit',
            luff: rig.luff,
            foot: rig.foot,
            head: rig.head,
            roach: rig.roach,
            camber: 0.112,
            twist: 0.085,
            peakY: rig.peakY,
            peakZ: rig.peakZ,
          }
        : {
            type: 'cat',
            luff: rig.luff,
            foot: rig.foot,
            head: rig.head,
            roach: rig.roach,
            camber: 0.108,
            twist: spec.id.startsWith('ilca') ? 0.16 : 0.13,
          };
    this.sail = new SailSurface(params, sailTex);
    this.boomPivot.add(this.sail.mesh);

    // Mainsheet clew point in boom-local coordinates.
    this.sheetClewLocal.set(
      0,
      this.isOp ? -0.1 : -0.05,
      this.isOp ? rig.foot * 0.54 : rig.foot * 0.82,
    );
  }

  private buildTiller(): void {
    const cfg = this.hullCfg;
    const L = this.spec.length;
    const sternY = this.yDeck(1);
    this.tillerPivot.position.set(0, sternY + 0.025, L / 2 - (this.isOp ? 0.008 : 0.035));
    this.root.add(this.tillerPivot);

    const carbon = new THREE.MeshStandardMaterial({ color: '#2b333a', roughness: 0.32, metalness: 0.25, envMapIntensity: 0.8 });
    // Optimist: varnished plywood foils on a white GRP stock with an
    // aluminium tiller; the other classes carry carbon/composite foils.
    const wood = new THREE.MeshStandardMaterial({ color: '#c7a26e', roughness: 0.5, metalness: 0.0, envMapIntensity: 0.5 });
    const bladeMat = this.isOp
      ? wood
      : new THREE.MeshPhysicalMaterial({ color: '#20272d', roughness: 0.28, metalness: 0.1, clearcoat: 0.6, envMapIntensity: 0.8 });
    const stockMat = this.isOp
      ? new THREE.MeshStandardMaterial({ color: '#e7e9e5', roughness: 0.5, metalness: 0.0 })
      : carbon;
    const tillerMat = this.isOp
      ? new THREE.MeshStandardMaterial({ color: '#c3c9cd', roughness: 0.34, metalness: 0.72, envMapIntensity: 0.9 })
      : carbon;
    const gripMat = new THREE.MeshStandardMaterial({ color: '#0f1418', roughness: 0.78 });

    // Rudder blade extends down and aft from the stock.
    const blade = new THREE.Mesh(new RoundedBoxGeometry(this.isOp ? 0.024 : 0.034, cfg.rudder.bladeH, cfg.rudder.bladeC, 3, 0.018), bladeMat);
    if (this.isOp) {
      blade.position.set(0, -cfg.rudder.bladeH * 0.5 + 0.045, 0.085);
      blade.rotation.x = 0.05;
    } else {
      blade.position.set(0, -cfg.rudder.bladeH * 0.5 + 0.04, 0.02 + cfg.rudder.bladeC * 0.35);
      blade.rotation.x = 0.1;
    }
    blade.castShadow = true;
    this.tillerPivot.add(blade);

    if (this.isOp) {
      // White GRP rudder head bolted against the transom; the tiller pivots
      // inside its top.
      const rudderHead = new THREE.Mesh(new RoundedBoxGeometry(0.066, 0.27, 0.1, 4, 0.028), stockMat);
      rudderHead.position.set(0, 0.005, 0.012);
      rudderHead.castShadow = true;
      this.tillerPivot.add(rudderHead);
      for (const sx of [-1, 1]) {
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.085, 8), new THREE.MeshStandardMaterial({ color: '#8d969c', roughness: 0.35, metalness: 0.7 }));
        pin.rotation.z = Math.PI / 2;
        pin.position.set(sx * 0.012, -0.015, 0.0);
        this.tillerPivot.add(pin);
      }
    } else {
      const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 12), stockMat);
      stock.position.set(0, 0.05, 0);
      this.tillerPivot.add(stock);
      const head = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.07, 0.2, 3, 0.025), stockMat);
      head.position.set(0, 0.1, 0.02);
      this.tillerPivot.add(head);
    }

    // Curved tiller + extension.
    const len = cfg.rudder.tillerLen;
    const ty = this.isOp ? -0.05 : 0;
    const pts = [
      new THREE.Vector3(0, 0.12 + ty, 0.0),
      new THREE.Vector3(0, 0.19 + ty, -len * 0.42),
      new THREE.Vector3(0, 0.28 + ty, -len * 0.85),
      new THREE.Vector3(0, 0.33 + ty, -len * 1.18),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const tiller = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, this.isOp ? 0.018 : 0.021, 8, false), tillerMat);
    tiller.castShadow = true;
    this.tillerPivot.add(tiller);
    // Rubber grip on the extension.
    const gripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.322 + ty, -len * 1.05),
      new THREE.Vector3(0, 0.33 + ty, -len * 1.18),
    ]);
    const grip = new THREE.Mesh(new THREE.TubeGeometry(gripCurve, 6, 0.027, 8, false), gripMat);
    this.tillerPivot.add(grip);
  }

  private setRopeUnit(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius = 0.008): void {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-4) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.multiplyScalar(1 / len));
    mesh.scale.set(radius, len, radius);
  }

  /** Per-frame rig, sail and sailor update. */
  update(state: PhysicsState, time: number, windSpeed: number): void {
    const s = state;
    // Boom swings around the mast.
    this.boomPivot.rotation.y = s.boomSigned;
    // Tiller and rudder follow helm.
    this.tillerPivot.rotation.y = s.steerSmoothed * 0.46;

    // Sail trim/camber responds to wind strength and luffing.
    const power = clamp(windSpeed / 8, 0.25, 1.35);
    this.sail.update(time, s.luffing, s.boomSigned, power);

    // Mainsheet ropes.
    const clew = this.sheetClewLocal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), s.boomSigned);
    clew.x += this.boomPivot.position.x;
    clew.y += this.boomPivot.position.y;
    clew.z += this.boomPivot.position.z;
    this.setRopeUnit(this.sheetRopes[0], clew, this.blockAnchor, 0.008);
    const handTarget = new THREE.Vector3(
      -Math.sin(s.boomSigned) * 0.12,
      this.seat.deckY + 0.28,
      this.seat.seatZ - 0.08,
    );
    this.setRopeUnit(this.sheetRopes[1], this.blockAnchor, handTarget, 0.007);

    // Sailor pose.
    const side = clamp(s.crewPos, -1, 1);
    const pelvis = new THREE.Vector3(
      side * this.seat.railX * (0.9 + 0.08 * s.crewEffort),
      this.seat.deckY + 0.065,
      this.seat.seatZ,
    );
    // If crossing, `Sailor.update` lifts the body over the centreline; keep the pelvis
    // from jumping outboard while |crewPos| is small.
    this.sailor.update(
      {
        crewPos: s.crewPos,
        crewEffort: s.crewEffort,
        steer: s.steerSmoothed,
        boomSigned: s.boomSigned,
      },
      this.seat,
      pelvis,
    );
  }
}
