import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { VenueConfig } from '../../config/venue';
import { BREAKWATERS, MOORED_DINGHIES } from '../../config/venue';
import { BOATS, type BoatId, type BoatSpec } from '../boats/specs';
import type { WaveField } from '../waves';
import {
  canvasTexture,
  makeConcreteCanvas,
  makeFacadeStyle,
  makeFlagCanvas,
  makePavingCanvas,
  makeSignCanvas,
  makeTerrainCanvas,
  makeTreadPlateCanvas,
  makeWoodCanvas,
  mulberry32,
  type FacadeStyle,
} from './textures';

type Quality = 'high' | 'medium' | 'low';

interface FlagEntry {
  mesh: THREE.Mesh;
  positions: Float32Array;
  base: Float32Array;
  width: number;
  height: number;
  phase: number;
  amp: number;
}

interface DinghyEntry {
  group: THREE.Group;
  baseY: number;
  phase: number;
  baseRotZ: number;
}

interface BuoyEntry {
  group: THREE.Group;
  x: number;
  z: number;
  phase: number;
}

interface GullEntry {
  group: THREE.Group;
  left: THREE.Mesh;
  right: THREE.Mesh;
  cx: number;
  cz: number;
  cy: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
}

interface YachtEntry {
  group: THREE.Group;
  baseY: number;
  phase: number;
}

interface TowerDef {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  style: 'glassBlue' | 'glassTeal' | 'glassDark' | 'officeWhite' | 'residentialWarm' | 'residentialCool';
  crown: 'spire' | 'step' | 'crown' | 'flat';
  sign?: string;
}

const GLASS_STYLES = new Set(['glassBlue', 'glassTeal', 'glassDark']);

function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material | THREE.Material[],
  cast = false,
  receive = false,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}

function cyl(
  parent: THREE.Object3D,
  rTop: number,
  rBot: number,
  h: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  seg = 14,
  cast = false,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  parent.add(m);
  return m;
}

function tubeBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, radial = 6): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, radial), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

function signPlane(
  w: number,
  h: number,
  canvas: HTMLCanvasElement,
  emissive = false,
): THREE.Mesh {
  const tex = canvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const mat = emissive
    ? new THREE.MeshBasicMaterial({ map: tex, toneMapped: true, fog: true })
    : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.08, envMapIntensity: 0.5 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return mesh;
}

export class Marina {
  group = new THREE.Group();
  venue: VenueConfig;
  quality: Quality;

  private rng: () => number;
  private flags: FlagEntry[] = [];
  private dinghies: DinghyEntry[] = [];
  private yachts: YachtEntry[] = [];
  private buoys: BuoyEntry[] = [];
  private gulls: GullEntry[] = [];

  private terrainTex: THREE.CanvasTexture | null = null;
  private facadeStyles: Record<string, FacadeStyle> = {};
  private facadeTexBase: Array<{ canvas: HTMLCanvasElement; style: FacadeStyle }> = [];

  // Shared materials
  private matSteel = new THREE.MeshStandardMaterial({ color: '#c3c9cd', metalness: 0.9, roughness: 0.28, envMapIntensity: 1.0 });
  private matDarkMetal = new THREE.MeshStandardMaterial({ color: '#252d33', metalness: 0.55, roughness: 0.45, envMapIntensity: 0.7 });
  private matRoof = new THREE.MeshStandardMaterial({ color: '#3a434a', roughness: 0.78, metalness: 0.12 });
  private matWhite = new THREE.MeshStandardMaterial({ color: '#e8e7e2', roughness: 0.52, metalness: 0.02, envMapIntensity: 0.6 });
  private matWarmLight = new THREE.MeshBasicMaterial({ color: '#ffe6b8', toneMapped: true });
  private matGreenLight = new THREE.MeshBasicMaterial({ color: '#3fe28f', toneMapped: true });
  private matRedLight = new THREE.MeshBasicMaterial({ color: '#ff4d3d', toneMapped: true });

  constructor(venue: VenueConfig, quality: Quality = 'high') {
    this.venue = venue;
    this.quality = quality;
    this.rng = mulberry32(20261221);
    this.group.name = 'marina';
    this.initFacadeStyles();
    this.buildQuay();
    this.buildPontoons();
    this.buildRamp();
    this.buildPromenadeProps();
    this.buildClubhouse();
    this.buildLighthouse();
    this.buildBreakwaters();
    this.buildHeadlands();
    this.buildCity();
    this.buildDistantLand();
    this.buildDinghies();
    this.buildYachts();
    this.buildGulls();
    this.buildTrees();
  }

  // -------------------------------------------------------------------------
  // Materials / facades
  // -------------------------------------------------------------------------

  private initFacadeStyles(): void {
    const defs: Array<[string, Parameters<typeof makeFacadeStyle>[0], number]> = [
      ['glassBlue', 'glassBlue', 11],
      ['glassTeal', 'glassTeal', 23],
      ['glassDark', 'glassDark', 37],
      ['officeWhite', 'officeWhite', 41],
      ['residentialWarm', 'residentialWarm', 53],
      ['residentialCool', 'residentialCool', 67],
    ];
    for (const [key, kind, seed] of defs) {
      const st = makeFacadeStyle(kind, seed);
      this.facadeStyles[key] = st;
      this.facadeTexBase.push({ canvas: st.canvas, style: st });
    }
  }

  private facadeMaterial(styleKey: string, w: number, h: number): THREE.MeshStandardMaterial {
    this.facadeStyles[styleKey] ??= this.facadeStyles.glassBlue;
    const entry = this.facadeStyles[styleKey];
    const tex = canvasTexture(entry.canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(
      Math.max(0.6, w / (entry.cols * entry.bayW)),
      Math.max(0.8, h / (entry.rows * entry.floorH)),
    );
    const glass = GLASS_STYLES.has(styleKey);
    return new THREE.MeshStandardMaterial({
      map: tex,
      color: '#ffffff',
      roughness: glass ? 0.17 : 0.68,
      metalness: glass ? 0.55 : 0.06,
      envMapIntensity: glass ? 1.25 : 0.35,
    });
  }

  // -------------------------------------------------------------------------
  // Quay & promenade
  // -------------------------------------------------------------------------

  private buildQuay(): void {
    const v = this.venue;
    const qz = v.quayFrontZ;
    const qy = v.quayTopY;

    // Main paved apron, stretching inland under the city.
    const pavingTex = canvasTexture(makePavingCanvas('#a8a49c', '#7d7a74', 3, 4), 480 / 5.2, 760 / 5.2);
    const pavingMat = new THREE.MeshStandardMaterial({ map: pavingTex, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.3 });
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(480, 760), pavingMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, qy, qz - 380);
    apron.receiveShadow = true;
    this.group.add(apron);

    // Darker granite promenade strip near the water.
    const promTex = canvasTexture(makePavingCanvas('#8e8a83', '#67645f', 9, 4), 480 / 3.0, 11 / 3.0);
    const promMat = new THREE.MeshStandardMaterial({ map: promTex, roughness: 0.8, metalness: 0.0, envMapIntensity: 0.35 });
    const prom = new THREE.Mesh(new THREE.PlaneGeometry(480, 11), promMat);
    prom.rotation.x = -Math.PI / 2;
    prom.position.set(0, qy + 0.008, qz - 5.5);
    prom.receiveShadow = true;
    this.group.add(prom);

    // Quay wall & coping.
    const concrete = makeConcreteCanvas(7);
    const wallTex = canvasTexture(concrete, 46, 1.15);
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.93, metalness: 0.0, envMapIntensity: 0.25 });
    box(this.group, 480, 5.6, 1.2, 0, qy - 2.8, qz - 0.6, wallMat);
    const copingTex = canvasTexture(makeConcreteCanvas(13), 60, 0.4);
    const copingMat = new THREE.MeshStandardMaterial({ map: copingTex, color: '#d6d1c7', roughness: 0.78, metalness: 0.0 });
    box(this.group, 480, 0.2, 1.4, 0, qy + 0.1, qz - 0.35, copingMat, false, true);
    // Dark waterline algae band.
    const stainMat = new THREE.MeshStandardMaterial({
      color: '#3f4b41',
      roughness: 1,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    box(this.group, 480, 0.52, 0.03, 0, -0.12, qz + 0.02, stainMat);
    // Old timber fender piles along the wall.
    const pileMat = new THREE.MeshStandardMaterial({ color: '#4b4338', roughness: 0.92 });
    for (let x = -150; x <= 160; x += 10.5) {
      cyl(this.group, 0.26, 0.3, 4.6, x, 0.15, qz + 0.42, pileMat, 10);
      cyl(this.group, 0.2, 0.22, 0.16, x, 2.48, qz + 0.42, this.matDarkMetal, 10);
    }

    // Stainless guard rail on the quay (with openings at the ramp and pontoon access).
    const railSections: Array<[number, number]> = [
      [-170, -40],
      [-22, 4],
      [12, 76],
      [86, 170],
    ];
    const postGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.1, 8);
    const totalPosts = railSections.reduce((n, [a, b]) => n + Math.floor((b - a) / 2.4) + 1, 0);
    const posts = new THREE.InstancedMesh(postGeo, this.matSteel, totalPosts);
    let pi = 0;
    const dummy = new THREE.Object3D();
    for (const [a, b] of railSections) {
      for (let x = a; x <= b + 0.01; x += 2.4) {
        dummy.position.set(x, qy + 0.2 + 0.55, qz - 0.28);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        posts.setMatrixAt(pi++, dummy.matrix);
      }
      const len = b - a;
      for (const yy of [0.68, 1.1, 1.24]) {
        const rail = cyl(this.group, yy > 1.15 ? 0.045 : 0.025, yy > 1.15 ? 0.045 : 0.025, len, (a + b) / 2, qy + 0.2 + yy, qz - 0.28, this.matSteel, 8);
        rail.rotation.z = Math.PI / 2;
      }
    }
    posts.count = pi;
    posts.instanceMatrix.needsUpdate = true;
    this.group.add(posts);
  }

  // -------------------------------------------------------------------------
  // Floating pontoons
  // -------------------------------------------------------------------------

  private getFingerPositions(): number[] {
    return [-1.75, 6.8, 15.3, 23.8, 32.3, 40.8, 49.3, 57.8, 66.3, 74.8, -9.8, -18.3, -44, -52];
  }

  /** Player berth 01 is kept short so the boat sits at the seaward end with open water ahead. */
  private fingerTipZ(fx: number): number {
    return Math.abs(fx + 1.75) < 0.01 ? -3.05 : 2.2;
  }

  private buildPontoons(): void {
    const v = this.venue;
    const topY = v.pontoonTopY;
    const backZ = v.pontoonBackZ;
    const frontZ = v.pontoonFrontZ;
    const tipZ = 2.2;
    const zMid = (backZ + frontZ) / 2;
    const widthZ = frontZ - backZ;
    const rnd = mulberry32(404);

    const woodTex = canvasTexture(makeWoodCanvas(11), 1, 1);
    const plankMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      color: '#ffffff',
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.35,
    });

    // Walkway planks.
    const walkX0 = -60;
    const walkX1 = 80;
    const plankW = 0.985;
    const nWalk = Math.floor((walkX1 - walkX0) / 1.0);
    const walkGeo = new THREE.BoxGeometry(plankW, 0.06, widthZ);
    const walkPlanks = new THREE.InstancedMesh(walkGeo, plankMat, nWalk);
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    for (let i = 0; i < nWalk; i++) {
      dummy.position.set(walkX0 + 0.5 + i * 1.0, topY - 0.03 + (rnd() - 0.5) * 0.004, zMid);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      walkPlanks.setMatrixAt(i, dummy.matrix);
      const shade = 0.86 + rnd() * 0.16;
      walkPlanks.setColorAt(i, c.setRGB(shade, shade * 0.97, shade * 0.93));
    }
    walkPlanks.instanceColor!.needsUpdate = true;
    walkPlanks.castShadow = true;
    walkPlanks.receiveShadow = true;
    this.group.add(walkPlanks);

    // Finger planks (each finger can have its own length).
    const fingers = this.getFingerPositions();
    const fingerZ0 = frontZ;
    const fPlank = 0.39;
    const fGeo = new THREE.BoxGeometry(1.58, 0.06, fPlank - 0.012);
    const counts = fingers.map((fx) => Math.floor((this.fingerTipZ(fx) - fingerZ0) / 0.4));
    const totalFingerPlanks = counts.reduce((a, b) => a + b, 0);
    const fPlanks = new THREE.InstancedMesh(fGeo, plankMat, totalFingerPlanks);
    let idx = 0;
    fingers.forEach((fx, fi) => {
      for (let j = 0; j < counts[fi]; j++) {
        dummy.position.set(fx, topY - 0.03 + (rnd() - 0.5) * 0.003, fingerZ0 + 0.2 + j * 0.4);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        fPlanks.setMatrixAt(idx, dummy.matrix);
        const shade = 0.86 + rnd() * 0.16;
        fPlanks.setColorAt(idx, c.setRGB(shade, shade * 0.97, shade * 0.93));
        idx++;
      }
    });
    fPlanks.instanceColor!.needsUpdate = true;
    fPlanks.castShadow = true;
    fPlanks.receiveShadow = true;
    this.group.add(fPlanks);

    // Dark anodised aluminium frame.
    const frameMat = this.matDarkMetal;
    box(this.group, nWalk, 0.24, 0.14, (walkX0 + walkX1) / 2, topY - 0.17, backZ - 0.06, frameMat, true);
    box(this.group, nWalk, 0.24, 0.14, (walkX0 + walkX1) / 2, topY - 0.17, frontZ + 0.06, frameMat, true);
    for (const fx of fingers) {
      const tip = this.fingerTipZ(fx);
      const fLen = tip - fingerZ0;
      for (const s of [-1, 1]) {
        box(this.group, 0.09, 0.2, fLen, fx + s * 0.79, topY - 0.17, (fingerZ0 + tip) / 2, frameMat, true);
      }
      box(this.group, 1.66, 0.22, 0.09, fx, topY - 0.17, tip - 0.01, frameMat, true);
    }

    // Floats under the walkway.
    const floatMat = new THREE.MeshStandardMaterial({ color: '#1a1f23', roughness: 0.62, metalness: 0.05 });
    for (let x = walkX0 + 2.5; x < walkX1; x += 5.0) {
      const f = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, widthZ - 0.4, 14), floatMat);
      f.rotation.x = Math.PI / 2;
      f.position.set(x, 0.25, zMid);
      this.group.add(f);
    }

    // Cleats (instanced).
    const nCleatsPerFinger = 4;
    const cleatBase = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.055, 0.09, 8), this.matSteel, fingers.length * nCleatsPerFinger);
    const cleatBar = new THREE.InstancedMesh(new RoundedBoxGeometry(0.28, 0.045, 0.065, 2, 0.02), this.matSteel, fingers.length * nCleatsPerFinger);
    idx = 0;
    for (const fx of fingers) {
      const ft = this.fingerTipZ(fx);
      for (let k = 0; k < nCleatsPerFinger; k++) {
        const s = k % 2 === 0 ? 1 : -1;
        const z = k < 2 ? -11.2 + (k % 2) * 3.0 : ft - 4.2 + (k % 2) * 2.3;
        dummy.position.set(fx + s * 0.68, topY + 0.045, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        cleatBase.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(fx + s * 0.68, topY + 0.115, z);
        dummy.updateMatrix();
        cleatBar.setMatrixAt(idx, dummy.matrix);
        idx++;
      }
    }
    cleatBase.instanceMatrix.needsUpdate = true;
    cleatBar.instanceMatrix.needsUpdate = true;
    this.group.add(cleatBase, cleatBar);

    // White cylindrical fenders hanging between fingers and boats.
    const fenderGeo = new THREE.CapsuleGeometry(0.105, 0.28, 5, 10);
    const fenderMat = new THREE.MeshStandardMaterial({ color: '#e8e5de', roughness: 0.55, metalness: 0.0, envMapIntensity: 0.5 });
    const nFenders = fingers.length * 3;
    const fenders = new THREE.InstancedMesh(fenderGeo, fenderMat, nFenders);
    const fenderRopes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 5), this.matDarkMetal, nFenders);
    idx = 0;
    for (const fx of fingers) {
      const ft = this.fingerTipZ(fx);
      const fz = [-10.2, -6.4, ft - 1.15];
      for (let k = 0; k < 3; k++) {
        const s = k % 2 === 0 ? 1 : -1;
        const z = fz[k];
        dummy.position.set(fx + s * 0.9, topY - 0.35 + (rnd() - 0.5) * 0.05, z);
        dummy.rotation.set(0, 0, (rnd() - 0.5) * 0.12);
        dummy.updateMatrix();
        fenders.setMatrixAt(idx, dummy.matrix);
        dummy.position.set(fx + s * 0.86, topY - 0.1, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        fenderRopes.setMatrixAt(idx, dummy.matrix);
        idx++;
      }
    }
    fenders.instanceMatrix.needsUpdate = true;
    fenderRopes.instanceMatrix.needsUpdate = true;
    this.group.add(fenders, fenderRopes);

    // Tubular steel piles at finger ends.
    const pileGeo = new THREE.CylinderGeometry(0.16, 0.17, 5.6, 12);
    const pileMat = new THREE.MeshStandardMaterial({ color: '#4c5153', roughness: 0.62, metalness: 0.28, envMapIntensity: 0.5 });
    const piles = new THREE.InstancedMesh(pileGeo, pileMat, fingers.length);
    const pileCaps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.19, 0.19, 0.12, 12), this.matSteel, fingers.length);
    fingers.forEach((fx, i) => {
      const pt = this.fingerTipZ(fx) + 0.32;
      dummy.position.set(fx + 0.72, 0.55, pt);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      piles.setMatrixAt(i, dummy.matrix);
      dummy.position.set(fx + 0.72, 3.0, pt);
      dummy.updateMatrix();
      pileCaps.setMatrixAt(i, dummy.matrix);
    });
    piles.castShadow = true;
    this.group.add(piles, pileCaps);

    // Dock power / water pedestals.
    const pedMat = new THREE.MeshStandardMaterial({ color: '#d6d9d8', roughness: 0.5, metalness: 0.1 });
    const pedAccent = new THREE.MeshStandardMaterial({ color: '#175b86', roughness: 0.45, metalness: 0.1 });
    for (const fx of fingers) {
      if (fx < -40) continue;
      const px = fx + 1.4;
      const pz = frontZ - 0.7;
      cyl(this.group, 0.045, 0.045, 0.95, px, topY + 0.475, pz, this.matDarkMetal, 8);
      box(this.group, 0.3, 0.5, 0.2, px, topY + 1.05, pz, pedMat, true);
      box(this.group, 0.31, 0.11, 0.21, px, topY + 1.24, pz, pedAccent);
    }

    // Berth number tile on the player's finger.
    const numMesh = signPlane(0.72, 0.72, makeSignCanvas({ width: 256, height: 256, bg: '#0f3e61', border: '#d7b571', title: '01', titleColor: '#f4efe2' }));
    numMesh.rotation.x = -Math.PI / 2;
    numMesh.position.set(-1.75, topY + 0.006, -11.9);
    this.group.add(numMesh);

    // Life-ring station at the ramp foot.
    this.addLifeRingStation(-24.9, -13.4, topY);
    this.addLifeRingStation(4.9, -13.0, topY);

    // Small marina rules sign on the walkway.
    const rules = signPlane(
      1.25,
      1.6,
      makeSignCanvas({
        width: 512,
        height: 640,
        bg: '#0b2c42',
        border: '#d7b571',
        title: '码头安全须知',
        subtitle: 'MARINA SAFETY',
        small: '请穿着救生衣 · 注意脚下 · 禁止跳水',
        serif: false,
      }),
    );
    rules.position.set(-8.6, topY + 1.35, -12.38);
    this.group.add(rules);
    cyl(this.group, 0.035, 0.035, 1.6, -9.05, topY + 0.8, -12.45, this.matSteel, 8);
    cyl(this.group, 0.035, 0.035, 1.6, -8.15, topY + 0.8, -12.45, this.matSteel, 8);
  }

  private addLifeRingStation(x: number, z: number, baseY: number): void {
    const postMat = this.matWhite;
    box(this.group, 0.12, 1.9, 0.12, x, baseY + 0.95, z, postMat, true);
    const back = box(this.group, 0.72, 0.86, 0.07, x, baseY + 1.38, z + 0.02, new THREE.MeshStandardMaterial({ color: '#e9e6de', roughness: 0.6 }), true);
    back.name = 'life-ring-board';
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.27, 0.075, 10, 28),
      new THREE.MeshStandardMaterial({ color: '#f26a1b', roughness: 0.5, metalness: 0.0 }),
    );
    ring.position.set(x, baseY + 1.48, z + 0.115);
    ring.castShadow = true;
    this.group.add(ring);
    const bandMat = new THREE.MeshStandardMaterial({ color: '#f1efe8', roughness: 0.55 });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.08, 8, 6, 0.36), bandMat);
      band.position.copy(ring.position);
      band.rotation.z = a - 0.18;
      this.group.add(band);
    }
    const label = signPlane(
      0.6,
      0.2,
      makeSignCanvas({ width: 384, height: 128, bg: '#eae6dc', title: '救生圈', titleColor: '#1b4a63', subtitle: 'LIFE RING', subtitleColor: '#1b4a63' }),
    );
    label.position.set(x, baseY + 1.92, z + 0.07);
    this.group.add(label);
  }

  // -------------------------------------------------------------------------
  // Gangway ramp
  // -------------------------------------------------------------------------

  private buildRamp(): void {
    const v = this.venue;
    const qy = v.quayTopY + 0.2;
    const py = v.pontoonTopY;
    const x = -31;
    const zTop = v.quayFrontZ + 0.0;
    const zBottom = -11.3;
    const width = 2.9;
    const dz = zBottom - zTop;
    const dy = py - qy;
    const len = Math.hypot(dz, dy);
    const angle = Math.atan2(-dy, dz); // local +Z slopes down toward the pontoon
    const midY = (qy + py) / 2;
    const midZ = (zTop + zBottom) / 2;

    const treadTex = canvasTexture(makeTreadPlateCanvas(), 3, 8);
    const treadMat = new THREE.MeshStandardMaterial({ map: treadTex, color: '#c1c7ca', roughness: 0.56, metalness: 0.55, envMapIntensity: 0.8 });
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, len), treadMat);
    ramp.position.set(x, midY + 0.02, midZ);
    ramp.rotation.x = angle;
    ramp.receiveShadow = true;
    this.group.add(ramp);
    // Side stringers.
    for (const s of [-1, 1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, len), this.matDarkMetal);
      beam.position.set(x + s * (width / 2 + 0.02), midY - 0.1, midZ);
      beam.rotation.x = angle;
      this.group.add(beam);
    }
    // Handrails.
    for (const s of [-1, 1]) {
      const rx = x + s * (width / 2 + 0.04);
      const posts: THREE.Vector3[] = [];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        const z = THREE.MathUtils.lerp(zTop, zBottom, t);
        const y = THREE.MathUtils.lerp(qy, py, t);
        const post = cyl(this.group, 0.035, 0.04, 1.06, rx, y + 0.53, z, this.matSteel, 8);
        post.castShadow = true;
        posts.push(new THREE.Vector3(rx, y + 1.08, z));
      }
      const topCurve = new THREE.CatmullRomCurve3(posts);
      const topTube = new THREE.Mesh(new THREE.TubeGeometry(topCurve, 16, 0.04, 8, false), this.matSteel);
      this.group.add(topTube);
      const midPts = posts.map((p) => new THREE.Vector3(p.x, p.y - 0.48, p.z));
      const midTube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(midPts), 16, 0.024, 6, false), this.matSteel);
      this.group.add(midTube);
    }
    // Ramp landing at the quay.
    box(this.group, width + 0.8, 0.1, 1.3, x, qy - 0.02, zTop - 0.45, treadMat, false, true);
    // Landing at the pontoon.
    box(this.group, width + 0.6, 0.07, 1.1, x, py - 0.01, zBottom + 0.35, treadMat, false, true);
  }

  // -------------------------------------------------------------------------
  // Promenade furniture & flags
  // -------------------------------------------------------------------------

  private buildPromenadeProps(): void {
    const v = this.venue;
    const qy = v.quayTopY;
    const qz = v.quayFrontZ;

    // Street lamps.
    const lampMat = new THREE.MeshStandardMaterial({ color: '#2e363c', roughness: 0.48, metalness: 0.55, envMapIntensity: 0.7 });
    const lampGeoCache = new THREE.CylinderGeometry(0.075, 0.11, 5.4, 10);
    for (let x = -138; x <= 150; x += 14.5) {
      const z = qz - 4.4;
      const pole = new THREE.Mesh(lampGeoCache, lampMat);
      pole.position.set(x, qy + 2.7, z);
      pole.castShadow = true;
      this.group.add(pole);
      // Arm reaching toward the water.
      const armPts = [
        new THREE.Vector3(x, qy + 5.35, z),
        new THREE.Vector3(x, qy + 5.62, z + 0.45),
        new THREE.Vector3(x, qy + 5.46, z + 1.2),
      ];
      const arm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(armPts), 10, 0.045, 6, false), lampMat);
      this.group.add(arm);
      const head = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.09, 0.72, 2, 0.03), lampMat);
      head.position.set(x, qy + 5.4, z + 1.42);
      this.group.add(head);
      const glow = box(this.group, 0.26, 0.02, 0.55, x, qy + 5.35, z + 1.42, this.matWarmLight);
      glow.name = 'lamp-glow';
    }

    // Benches facing the bay.
    const woodMat = new THREE.MeshStandardMaterial({ color: '#7d5a3c', roughness: 0.78, metalness: 0.0 });
    for (let x = -118; x <= 124; x += 22) {
      if (Math.abs(x + 29) < 10) continue;
      const z = qz - 9.0;
      box(this.group, 2.1, 0.09, 0.55, x, qy + 0.46, z, woodMat, false, true);
      box(this.group, 2.1, 0.52, 0.08, x, qy + 0.78, z - 0.29, woodMat, false, true).rotation.x = -0.15;
      for (const s of [-0.82, 0.82]) {
        box(this.group, 0.08, 0.46, 0.5, x + s, qy + 0.23, z, this.matDarkMetal);
      }
    }

    // Planters with low shrubs near the plaza.
    const planterMat = new THREE.MeshStandardMaterial({ color: '#5d5f5d', roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: '#3f5e3a', roughness: 0.92 });
    for (const [px, pz] of [
      [-7.5, qz - 6.2],
      [9.5, qz - 6.2],
      [-49, qz - 6.2],
      [45, qz - 6.2],
    ] as Array<[number, number]>) {
      box(this.group, 3.4, 0.56, 1.0, px, qy + 0.28, pz, planterMat, true, true);
      for (let k = 0; k < 4; k++) {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52 + (k % 2) * 0.1, 1), leafMat);
        bush.position.set(px - 1.2 + k * 0.8, qy + 0.78, pz + (k % 2 ? 0.1 : -0.1));
        bush.scale.y = 0.72;
        this.group.add(bush);
      }
    }

    // Main launch-shore sign beside the player's finger.
    this.addStartSign(-4.55, this.venue.pontoonFrontZ - 0.12, this.venue.pontoonTopY);

    // Flag poles along the promenade and at the clubhouse roof.
    const addPole = (x: number, yBase: number, z: number, height: number, canvas: HTMLCanvasElement, fw: number, fh: number, phase: number) => {
      cyl(this.group, 0.055, 0.075, height, x, yBase + height / 2, z, this.matSteel, 10, true);
      // Gold finial.
      const fin = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: '#d9b45d', roughness: 0.3, metalness: 0.85 }));
      fin.position.set(x, yBase + height + 0.06, z);
      this.group.add(fin);
      const geo = new THREE.PlaneGeometry(fw, fh, 16, 10);
      geo.translate(fw / 2, 0, 0);
      const tex = canvasTexture(canvas);
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const mat = new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.8, metalness: 0.0, emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.12 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, yBase + height - fh / 2 - 0.08, z);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      this.flags.push({
        mesh,
        positions: (posAttr.array as Float32Array).slice(),
        base: (posAttr.array as Float32Array).slice(),
        width: fw,
        height: fh,
        phase,
        amp: 1,
      });
    };

    const china = makeFlagCanvas('china');
    const event = makeFlagCanvas('event');
    const signal = makeFlagCanvas('signal');
    addPole(-73, qy, qz - 3.2, 10.5, china, 3.2, 2.0, 0.3);
    addPole(-68, qy, qz - 3.2, 10.5, event, 3.2, 2.0, 1.7);
    addPole(-63, qy, qz - 3.2, 10.5, signal, 3.2, 2.0, 2.9);
    addPole(104, qy, qz - 3.2, 10.5, china, 3.2, 2.0, 1.1);
    addPole(109, qy, qz - 3.2, 10.5, event, 3.2, 2.0, 2.2);
    // Clubhouse roof flags.
    addPole(-40, 15.1, -35.0, 6.5, china, 2.4, 1.5, 0.5);
    addPole(-36.5, 15.1, -35.0, 6.5, event, 2.4, 1.5, 1.8);
    addPole(-33, 15.1, -35.0, 6.5, signal, 2.4, 1.5, 2.6);
  }

  private addStartSign(x: number, z: number, baseY: number): void {
    const postH = 2.25;
    for (const s of [-1.38, 1.38]) {
      const post = cyl(this.group, 0.05, 0.06, postH, x + s, baseY + postH / 2, z, this.matSteel, 10, true);
      post.name = 'start-sign-post';
    }
    const panel = signPlane(
      3.25,
      1.22,
      makeSignCanvas({
        title: '青岛奥帆中心',
        subtitle: 'QINGDAO OLYMPIC SAILING CENTER',
        small: '1 号下水岸线  ·  LAUNCH BERTH 01  ·  浮山湾',
        bg: '#0b2b45',
        border: '#d9b86c',
        accent: '#d9b86c',
        titleColor: '#f7f2e6',
        subtitleColor: '#e3c37a',
        serif: true,
      }),
    );
    panel.position.set(x, baseY + 1.86, z + 0.06);
    this.group.add(panel);
    // Backing plate.
    box(this.group, 3.3, 1.27, 0.05, x, baseY + 1.86, z + 0.0, this.matDarkMetal, true);
    // Small "下水坡道 →" direction plaque beneath.
    const arrow = signPlane(
      1.65,
      0.36,
      makeSignCanvas({
        width: 768,
        height: 168,
        bg: '#f0ede4',
        title: '下水坡道  LAUNCH RAMP  ←',
        titleColor: '#123a56',
        serif: false,
      }),
    );
    arrow.position.set(x, baseY + 1.08, z + 0.065);
    this.group.add(arrow);
  }

  // -------------------------------------------------------------------------
  // Clubhouse & lighthouse
  // -------------------------------------------------------------------------

  private buildClubhouse(): void {
    const qy = this.venue.quayTopY;
    const g = new THREE.Group();
    g.name = 'clubhouse';
    const glassMat = this.facadeMaterial('glassBlue', 38, 11.2);
    const glassSide = this.facadeMaterial('glassBlue', 22, 11.2);
    const roofMat = this.matRoof;
    const body = new THREE.Mesh(new THREE.BoxGeometry(38, 11.2, 22), [glassSide, glassSide, roofMat, roofMat, glassMat, glassMat]);
    body.position.set(-27, qy + 5.6, -46.5);
    g.add(body);

    // Plinth and horizontal slabs.
    const slabMat = new THREE.MeshStandardMaterial({ color: '#e8e6df', roughness: 0.5, metalness: 0.05, envMapIntensity: 0.6 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#7c7b77', roughness: 0.85 });
    box(g, 39.5, 1.0, 23.5, -27, qy + 0.5, -46.5, stoneMat);
    box(g, 39.2, 0.42, 23.0, -27, qy + 4.1, -46.5, slabMat);
    box(g, 39.2, 0.42, 23.0, -27, qy + 7.9, -46.5, slabMat);
    box(g, 43.5, 0.9, 27.0, -27, qy + 12.05, -46.5, slabMat);
    // Deep roof fascia shadow gap.
    box(g, 43.8, 0.18, 27.3, -27, qy + 11.55, -46.5, this.matDarkMetal);
    // Roof-top penthouse / plant room.
    box(g, 19, 3.0, 10, -35, qy + 14.0, -49.5, slabMat);
    box(g, 12, 2.2, 8, -17, qy + 13.6, -49.0, this.matRoof);
    // Solar array on the roof.
    const solarMat = new THREE.MeshStandardMaterial({ color: '#1c3550', roughness: 0.22, metalness: 0.55, envMapIntensity: 1.0 });
    for (let i = 0; i < 5; i++) {
      const p = box(g, 2.8, 0.08, 3.6, -24 + i * 3.2, qy + 12.95, -45.8, solarMat);
      p.rotation.x = 0.28;
    }

    // Vertical fins across the seaward facade.
    for (let i = 0; i <= 8; i++) {
      const fx = -45 + i * 4.5;
      box(g, 0.24, 11.2, 0.65, fx, qy + 5.6, -35.1, slabMat);
    }
    // Entrance terrace and steps.
    const terraceMat = new THREE.MeshStandardMaterial({ color: '#a9a59e', roughness: 0.85 });
    box(g, 17, 0.25, 5.2, -27, qy + 0.125, -32.4, terraceMat);
    box(g, 14, 0.16, 3.2, -27, qy + 0.08, -28.8, terraceMat);
    box(g, 10, 0.16, 2.0, -27, qy + 0.08, -26.4, terraceMat);
    // Entrance canopy.
    box(g, 13, 0.26, 5.4, -27, qy + 4.25, -32.2, slabMat).castShadow = false;
    for (const px of [-32.6, -21.4]) {
      cyl(g, 0.14, 0.16, 4.2, px, qy + 2.1, -29.8, this.matSteel, 12);
    }
    // Entrance glazing & door frame.
    const doorMat = new THREE.MeshStandardMaterial({ color: '#17232d', roughness: 0.16, metalness: 0.55, envMapIntensity: 1.2 });
    box(g, 6.4, 3.2, 0.18, -27, qy + 1.75, -34.95, doorMat);
    box(g, 3.0, 2.6, 0.2, -27, qy + 1.55, -34.82, new THREE.MeshStandardMaterial({ color: '#5f849f', roughness: 0.12, metalness: 0.6, envMapIntensity: 1.3 }));
    // Large roof sign facing the bay.
    const signCanvas = makeSignCanvas({
      width: 1536,
      height: 232,
      bg: '#0b2942',
      border: '#d8b56a',
      title: '青岛国际帆船中心',
      subtitle: 'QINGDAO INTERNATIONAL SAILING CENTRE',
      titleColor: '#f6f0e2',
      subtitleColor: '#dfbf77',
      serif: true,
    });
    const sign = signPlane(21.5, 3.25, signCanvas, true);
    sign.position.set(-27, qy + 13.55, -32.95);
    g.add(sign);
    box(g, 21.6, 3.3, 0.35, -27, qy + 13.55, -33.2, this.matDarkMetal);
    for (const px of [-34, -20]) {
      box(g, 0.14, 2.6, 0.14, px, qy + 12.8, -33.35, this.matSteel);
    }
    // Blue vertical banner near the right corner.
    const banner = signPlane(
      5.2,
      1.25,
      makeSignCanvas({
        width: 1024,
        height: 256,
        bg: '#0c4f78',
        border: '#8fc5de',
        title: '向海而生 · SAILING LIFE',
        subtitle: 'QINGDAO · FUSHAN BAY · SINCE 2006',
        titleColor: '#f5efe2',
        subtitleColor: '#f0cf86',
        serif: true,
      }),
    );
    banner.position.set(-13.0, qy + 9.5, -34.8);
    g.add(banner);

    // Small harbour office to the right of the plaza.
    const officeMat = this.facadeMaterial('officeWhite', 14, 6.4);
    const office = new THREE.Mesh(new THREE.BoxGeometry(14, 6.4, 10), [officeMat, officeMat, roofMat, roofMat, officeMat, officeMat]);
    office.position.set(22, qy + 3.2, -43);
    g.add(office);
    box(g, 15.2, 0.45, 11.4, 22, qy + 6.6, -43, slabMat);
    box(g, 8, 2.2, 6, 24, qy + 7.9, -44, this.matRoof);
    box(g, 10, 0.2, 3.4, 22, qy + 3.8, -36.8, slabMat);
    for (const px of [18.4, 25.6]) cyl(g, 0.1, 0.12, 3.7, px, qy + 1.9, -35.4, this.matSteel, 10);

    // Plaza sculpture: three stainless "sails" on a granite plinth.
    const plinth = box(g, 5.2, 0.75, 5.2, 8, qy + 0.375, -27.0, new THREE.MeshStandardMaterial({ color: '#5e5d5a', roughness: 0.8 }), true, true);
    plinth.name = 'sculpture-plinth';
    const steelMat = new THREE.MeshStandardMaterial({ color: '#d5dbdf', roughness: 0.16, metalness: 0.96, envMapIntensity: 1.4 });
    const sailShapes: Array<[number, number, number, number]> = [
      [0, 0.0, 4.2, 0.32],
      [-0.7, -0.5, 3.4, -0.25],
      [0.65, 0.35, 3.0, 0.7],
    ];
    for (const [ox, oz, h, ry] of sailShapes) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.5, h * 0.4, -0.3),
        new THREE.Vector3(0.2, h * 0.8, -0.1),
        new THREE.Vector3(-0.2, h, 0.25),
      ]);
      const ribbon = new THREE.Mesh(new THREE.TubeGeometry(curve, 22, 0.11, 8, false), steelMat);
      ribbon.position.set(8 + ox, qy + 0.75, -27 + oz);
      ribbon.rotation.y = ry;
      ribbon.castShadow = true;
      g.add(ribbon);
      const sailCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.1, 0),
        new THREE.Vector3(1.1, h * 0.35, 0),
        new THREE.Vector3(0.6, h * 0.75, 0),
        new THREE.Vector3(-0.2, h, 0.25),
      ]);
      const sailMesh = new THREE.Mesh(new THREE.TubeGeometry(sailCurve, 18, 0.045, 6, false), steelMat);
      sailMesh.position.copy(ribbon.position);
      sailMesh.rotation.y = ry;
      g.add(sailMesh);
    }
    this.group.add(g);
  }

  private buildLighthouse(): void {
    const qy = this.venue.quayTopY;
    const g = new THREE.Group();
    g.name = 'lighthouse';
    const x = 64;
    const z = -26.0;
    const white = new THREE.MeshStandardMaterial({ color: '#eeede8', roughness: 0.62, metalness: 0.02, envMapIntensity: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: '#b42f2c', roughness: 0.55, metalness: 0.04, envMapIntensity: 0.5 });
    const dark = this.matDarkMetal;

    // Base pavilion.
    box(g, 8.0, 4.2, 8.0, x, qy + 2.1, z, white);
    box(g, 8.6, 0.35, 8.6, x, qy + 4.35, z - 0.1, red);
    box(g, 4.2, 2.6, 0.2, x, qy + 1.5, z + 4.02, new THREE.MeshStandardMaterial({ color: '#203746', roughness: 0.18, metalness: 0.55, envMapIntensity: 1.2 }));
    box(g, 5.0, 0.22, 2.2, x, qy + 3.2, z + 4.8, red);
    // Tapered tower.
    const towerBottom = qy + 4.5;
    const towerTop = qy + 22.0;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 2.05, towerTop - towerBottom, 28), white);
    tower.position.set(x, (towerBottom + towerTop) / 2, z);
    g.add(tower);
    cyl(g, 1.9, 1.93, 1.5, x, qy + 9.2, z, red, 28);
    cyl(g, 1.68, 1.72, 1.5, x, qy + 17.4, z, red, 28);

    // Gallery deck.
    const deckY = towerTop;
    cyl(g, 2.65, 2.4, 0.3, x, deckY, z, dark, 28);
    const rail = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.045, 8, 40), dark);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(x, deckY + 1.0, z);
    g.add(rail);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      cyl(g, 0.035, 0.035, 1.0, x + Math.cos(a) * 2.5, deckY + 0.5, z + Math.sin(a) * 2.5, dark, 6);
    }
    // Lantern room.
    const glass = new THREE.MeshStandardMaterial({ color: '#31556e', roughness: 0.08, metalness: 0.55, envMapIntensity: 1.3, transparent: true, opacity: 0.82 });
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.3, 20), glass);
    lantern.position.set(x, deckY + 1.35, z);
    g.add(lantern);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      box(g, 0.07, 2.3, 0.07, x + Math.cos(a) * 1.3, deckY + 1.35, z + Math.sin(a) * 1.3, dark);
    }
    cyl(g, 1.46, 1.3, 0.22, x, deckY + 2.6, z, dark, 20);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.75, 1.8, 24), red);
    roof.position.set(x, deckY + 3.55, z);
    g.add(roof);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), this.matWarmLight);
    beacon.position.set(x, deckY + 4.55, z);
    g.add(beacon);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), new THREE.MeshBasicMaterial({ color: '#fff0c8', transparent: true, opacity: 0.55 }));
    lamp.position.set(x, deckY + 1.35, z);
    g.add(lamp);
    this.group.add(g);
  }

  // -------------------------------------------------------------------------
  // Breakwaters, beacons, headlands, islands
  // -------------------------------------------------------------------------

  private buildBreakwaters(): void {
    const concrete = makeConcreteCanvas(21);
    const coreMat = new THREE.MeshStandardMaterial({ map: canvasTexture(concrete, 8, 1), roughness: 0.92, metalness: 0.0 });
    const capMat = new THREE.MeshStandardMaterial({ color: '#b5b1a8', roughness: 0.88 });
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: '#8c8a85', roughness: 0.96, metalness: 0.0, flatShading: true });
    const rnd = mulberry32(7781);
    const sampleCurve = (pts: Array<[number, number]>, n: number): Array<[number, number]> => {
      const out: Array<[number, number]> = [];
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * (pts.length - 1);
        const k = Math.min(pts.length - 2, Math.floor(t));
        const f = t - k;
        out.push([lerp(pts[k][0], pts[k + 1][0], f), lerp(pts[k][1], pts[k + 1][1], f)]);
      }
      return out;
    };
    const rockPositions: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; shade: number }> = [];

    for (const arm of ['west', 'east'] as const) {
      const pts = BREAKWATERS[arm];
      const samples = sampleCurve(pts, 34);
      for (let i = 0; i < samples.length - 1; i++) {
        const [ax, az] = samples[i];
        const [bx, bz] = samples[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx, dz);
        const mx = (ax + bx) / 2;
        const mz = (az + bz) / 2;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.6, len + 0.45), coreMat);
        seg.position.set(mx, -0.1, mz);
        seg.rotation.y = yaw;
        this.group.add(seg);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, len + 0.5), capMat);
        cap.position.set(mx, 2.28, mz);
        cap.rotation.y = yaw;
        this.group.add(cap);
        // Rock armour along both flanks, two rows.
        const nx = Math.cos(yaw);
        const nz = -Math.sin(yaw);
        for (const side of [-1, 1]) {
          for (let row = 0; row < 2; row++) {
            const offset = (row === 0 ? 2.65 : 3.65) * side + (rnd() - 0.5) * 0.55;
            const along = (rnd() - 0.5) * len * 0.8;
            const scale = (row === 0 ? 1.1 : 1.4) + rnd() * 0.55;
            rockPositions.push({
              x: mx + nx * offset + (dx / len) * along,
              y: (row === 0 ? 0.65 : 0.15) + (rnd() - 0.5) * 0.5,
              z: mz + nz * offset + (dz / len) * along,
              sx: scale * (0.85 + rnd() * 0.5),
              sy: scale * (0.65 + rnd() * 0.4),
              sz: scale * (0.9 + rnd() * 0.5),
              ry: rnd() * Math.PI * 2,
              shade: 0.62 + rnd() * 0.32,
            });
          }
        }
      }
      // Navigation beacon at the head.
      const [tx, tz] = pts[pts.length - 1];
      const g = new THREE.Group();
      const white = new THREE.MeshStandardMaterial({ color: '#efeee9', roughness: 0.55 });
      const band = new THREE.MeshStandardMaterial({ color: arm === 'west' ? '#b8302c' : '#1d8a5b', roughness: 0.5 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.65, 1.2, 20), capMat);
      base.position.y = 2.95;
      g.add(base);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 1.05, 4.4, 20), white);
      body.position.y = 5.75;
      g.add(body);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.95, 1.0, 20), band);
      stripe.position.y = 6.1;
      g.add(stripe);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.22, 20), this.matDarkMetal);
      top.position.y = 8.05;
      g.add(top);
      const lampMat = arm === 'west' ? this.matRedLight : this.matGreenLight;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 10), lampMat);
      lamp.position.y = 8.55;
      g.add(lamp);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.8, 0.8, 16), band);
      cap.position.y = 9.25;
      g.add(cap);
      g.position.set(tx, 2.15, tz + 0.8);
      this.group.add(g);
    }

    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    rockPositions.forEach((r, i) => {
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.ry * 0.4, r.ry, r.ry * 0.25);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      rocks.setColorAt(i, color.setRGB(r.shade, r.shade * 0.985, r.shade * 0.95));
    });
    rocks.instanceColor!.needsUpdate = true;
    this.group.add(rocks);

    // Channel buoys out in the bay.
    this.addBuoy(-43, 138, 'port');
    this.addBuoy(44, 138, 'starboard');
    this.addBuoy(-36, 296, 'port');
    this.addBuoy(38, 296, 'starboard');
    this.addBuoy(0, 470, 'special');
  }

  private addBuoy(x: number, z: number, kind: 'port' | 'starboard' | 'special'): void {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: kind === 'port' ? '#c6302c' : kind === 'starboard' ? '#1e8d5c' : '#f0b922',
      roughness: 0.48,
      metalness: 0.05,
      envMapIntensity: 0.5,
    });
    const white = new THREE.MeshStandardMaterial({ color: '#e8e6df', roughness: 0.5 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.5, 16), bodyMat);
    base.position.y = 0.1;
    g.add(base);
    if (kind === 'special') {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.65, 1.25, 16), bodyMat);
      can.position.y = 0.95;
      g.add(can);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.22, 16), white);
      band.position.y = 1.1;
      g.add(band);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), this.matWarmLight);
      light.position.y = 1.72;
      g.add(light);
    } else {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.5, 16), bodyMat);
      cone.position.y = 1.05;
      g.add(cone);
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), kind === 'port' ? this.matRedLight : this.matGreenLight);
      light.position.y = 1.86;
      g.add(light);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.58, 0.18, 16), white);
      band.position.y = 0.55;
      g.add(band);
    }
    g.position.set(x, 0, z);
    this.group.add(g);
    this.buoys.push({ group: g, x, z, phase: x * 0.13 + z * 0.07 });
  }

  private terrainHeightLeft(x: number, z: number): number {
    const cx = -510;
    const cz = 40;
    const rx = 380;
    const rz = 520;
    const q = 1 - ((x - cx) / rx) ** 2 - ((z - cz) / rz) ** 2;
    if (q <= 0) return -6;
    const mask = THREE.MathUtils.smoothstep(q, 0.0, 0.1);
    const ridged = 0.72 + 0.2 * Math.sin(x * 0.013 + z * 0.009) + 0.11 * Math.sin(x * 0.027 - z * 0.019 + 1.4);
    const peak = 84 * (0.86 + 0.14 * Math.sin(z * 0.012));
    return -4 + mask * 4.2 + Math.pow(q, 0.85) * peak * ridged;
  }

  private terrainHeightRight(x: number, z: number): number {
    const cx = 545;
    const cz = 20;
    const rx = 370;
    const rz = 480;
    const q = 1 - ((x - cx) / rx) ** 2 - ((z - cz) / rz) ** 2;
    if (q <= 0) return -6;
    const mask = THREE.MathUtils.smoothstep(q, 0.0, 0.1);
    const ridged = 0.74 + 0.19 * Math.sin(x * 0.014 - z * 0.011 + 2.1) + 0.1 * Math.sin(x * 0.031 + z * 0.017);
    const peak = 68 * (0.85 + 0.15 * Math.sin(z * 0.014 + 1.0));
    return -4 + mask * 4.2 + Math.pow(q, 0.85) * peak * ridged;
  }

  private buildHeadlands(): void {
    const rockMat = new THREE.Color('#5d6464');
    const lowGreen = new THREE.Color('#324a3a');
    const highGreen = new THREE.Color('#20372f');
    const build = (
      cx: number,
      cz: number,
      w: number,
      d: number,
      fn: (x: number, z: number) => number,
      segX: number,
      segZ: number,
    ) => {
      const geo = new THREE.PlaneGeometry(w, d, segX, segZ);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      const col = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + cx;
        const z = pos.getZ(i) + cz;
        const h = fn(x, z);
        pos.setY(i, h);
        const n = Math.sin(x * 0.09) * Math.cos(z * 0.07) * 0.5 + 0.5;
        if (h < 3.2) col.copy(rockMat).lerp(lowGreen, THREE.MathUtils.clamp(h / 3.2, 0, 1) * 0.5);
        else {
          const t = THREE.MathUtils.clamp((h - 3.2) / 48 + n * 0.3, 0, 1);
          col.copy(lowGreen).lerp(highGreen, t);
        }
        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      if (!this.terrainTex) {
        this.terrainTex = canvasTexture(makeTerrainCanvas(31), 18, 24);
        this.terrainTex.anisotropy = 8;
      }
      const tex = this.terrainTex.clone();
      tex.repeat.set(w / 56, d / 58);
      tex.needsUpdate = true;
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        vertexColors: true,
        color: '#dfe4d8',
        roughness: 0.97,
        metalness: 0.0,
        envMapIntensity: 0.14,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx, 0, cz);
      this.group.add(mesh);
    };
    build(-510, 40, 760, 1040, (x, z) => this.terrainHeightLeft(x, z), 70, 80);
    build(545, 20, 740, 960, (x, z) => this.terrainHeightRight(x, z), 66, 72);
  }

  // -------------------------------------------------------------------------
  // City skyline
  // -------------------------------------------------------------------------

  private buildCity(): void {
    const baseY = this.venue.quayTopY;
    const towers: TowerDef[] = [
      { x: -22, z: -142, w: 22, d: 22, h: 86, style: 'glassBlue', crown: 'spire' },
      { x: 18, z: -168, w: 25, d: 24, h: 118, style: 'glassTeal', crown: 'step', sign: '浮山湾' },
      { x: -58, z: -196, w: 21, d: 23, h: 98, style: 'glassDark', crown: 'crown' },
      { x: 60, z: -122, w: 20, d: 20, h: 78, style: 'glassBlue', crown: 'flat' },
      { x: 96, z: -178, w: 23, d: 24, h: 134, style: 'glassBlue', crown: 'spire', sign: '青岛' },
      { x: -110, z: -156, w: 24, d: 22, h: 84, style: 'officeWhite', crown: 'flat' },
      { x: 142, z: -236, w: 26, d: 24, h: 106, style: 'glassTeal', crown: 'step' },
      { x: -150, z: -226, w: 22, d: 22, h: 112, style: 'glassDark', crown: 'crown' },
      { x: 44, z: -252, w: 23, d: 23, h: 142, style: 'glassBlue', crown: 'spire' },
      { x: -88, z: -290, w: 23, d: 23, h: 128, style: 'glassTeal', crown: 'step', sign: '奥帆海岸' },
      { x: 182, z: -162, w: 25, d: 25, h: 78, style: 'residentialCool', crown: 'flat' },
      { x: -204, z: -184, w: 23, d: 23, h: 74, style: 'residentialWarm', crown: 'flat' },
      { x: -26, z: -228, w: 19, d: 21, h: 108, style: 'glassDark', crown: 'crown' },
      { x: 112, z: -300, w: 22, d: 22, h: 122, style: 'glassBlue', crown: 'spire' },
      { x: 210, z: -258, w: 25, d: 24, h: 92, style: 'glassTeal', crown: 'step' },
      { x: -192, z: -292, w: 25, d: 25, h: 96, style: 'officeWhite', crown: 'flat' },
    ];

    const rnd = mulberry32(9127);
    const styles: TowerDef['style'][] = ['glassBlue', 'glassTeal', 'glassDark', 'officeWhite', 'residentialWarm', 'residentialCool'];
    const crowns: TowerDef['crown'][] = ['flat', 'flat', 'step', 'crown', 'spire', 'flat'];
    let guard = 0;
    while (towers.length < 31 && guard++ < 600) {
      const x = -245 + rnd() * 500;
      const z = -112 - rnd() * 335;
      if (x > -68 && x < 38 && z > -110) continue;
      if (x < -62 && x > -140 && z > -70) continue;
      const w = 14 + rnd() * 10;
      const d = 14 + rnd() * 10;
      let ok = true;
      for (const t of towers) {
        if (Math.abs(t.x - x) < (t.w + w) * 0.5 + 5 && Math.abs(t.z - z) < (t.d + d) * 0.5 + 5) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const farBonus = THREE.MathUtils.clamp((-z - 160) / 250, 0, 1) * 26;
      towers.push({
        x,
        z,
        w,
        d,
        h: 42 + rnd() * 52 + farBonus,
        style: styles[Math.floor(rnd() * styles.length)],
        crown: crowns[Math.floor(rnd() * crowns.length)],
      });
    }

    // The bay is wide: push the skyline back and trim tower heights so sky and clouds
    // stay visible above the city instead of forming a solid glass wall.
    for (const t of towers) {
      this.addTower({ ...t, z: t.z - 92, h: t.h * 0.78 }, baseY);
    }

    // Second row of far, hazy background blocks.
    const farMat = new THREE.MeshStandardMaterial({ color: '#7f98ad', roughness: 0.55, metalness: 0.25, envMapIntensity: 0.6 });
    const farMat2 = new THREE.MeshStandardMaterial({ color: '#90a5b6', roughness: 0.62, metalness: 0.15, envMapIntensity: 0.5 });
    for (let i = 0; i < 18; i++) {
      const w = 22 + rnd() * 22;
      const d = 20 + rnd() * 20;
      const h = 58 + rnd() * 72;
      const x = -380 + i * 44 + (rnd() - 0.5) * 20;
      const z = -650 - rnd() * 160;
      box(this.group, w, h, d, x, this.venue.quayTopY + h / 2, z, i % 2 === 0 ? farMat : farMat2);
      if (h > 120) box(this.group, w * 0.5, 8, d * 0.5, x, this.venue.quayTopY + h + 4, z, farMat);
    }

    // Coastal boulevard (asphalt + lane markings) between promenade and city.
    const asphaltTex = canvasTexture(makePavingCanvas('#4c5054', '#393d40', 17, 2), 120, 2.2);
    const roadMat = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.93, metalness: 0.0 });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(480, 16), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, baseY + 0.02, -74);
    this.group.add(road);
    const lineMat = new THREE.MeshStandardMaterial({ color: '#e6e4dc', roughness: 0.7 });
    for (let x = -238; x <= 238; x += 7.5) {
      box(this.group, 3.4, 0.02, 0.16, x, baseY + 0.04, -74, lineMat);
    }
    for (const zz of [-66.8, -81.2]) {
      box(this.group, 480, 0.03, 0.22, 0, baseY + 0.035, zz, new THREE.MeshStandardMaterial({ color: '#d8d2bf', roughness: 0.8 }));
      for (let x = -238; x <= 238; x += 9) {
        box(this.group, 4.2, 0.035, 0.18, x, baseY + 0.038, zz + 3.6, new THREE.MeshStandardMaterial({ color: '#d8d2bf', roughness: 0.8 }));
      }
    }
    // Crosswalk near the clubhouse.
    for (let i = 0; i < 8; i++) {
      box(this.group, 0.55, 0.025, 13.5, 2 + i * 0.95, baseY + 0.045, -74, lineMat);
    }
  }

  private addTower(t: TowerDef, baseY: number): void {
    const sideMat = this.facadeMaterial(t.style, t.w, t.h);
    const roofMat = this.matRoof;
    const geom = new THREE.BoxGeometry(t.w, t.h, t.d);
    const tower = new THREE.Mesh(geom, [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat]);
    const yBase = baseY + 1.6;
    tower.position.set(t.x, yBase + t.h / 2, t.z);
    this.group.add(tower);
    const topY = yBase + t.h;
    // Parapet.
    box(this.group, t.w + 0.5, 0.55, t.d + 0.5, t.x, topY + 0.27, t.z, roofMat);

    const trimMat = new THREE.MeshStandardMaterial({
      color: GLASS_STYLES.has(t.style) ? '#8ca3b5' : '#d7d5cf',
      roughness: 0.4,
      metalness: GLASS_STYLES.has(t.style) ? 0.55 : 0.1,
      envMapIntensity: 0.8,
    });
    const glassCrown = this.facadeMaterial('glassTeal', t.w * 0.8, 5);
    if (t.crown === 'spire') {
      box(this.group, t.w * 0.74, 3.0, t.d * 0.74, t.x, topY + 2.0, t.z, glassCrown);
      box(this.group, t.w * 0.5, 3.6, t.d * 0.5, t.x, topY + 5.3, t.z, trimMat);
      box(this.group, t.w * 0.28, 4.4, t.d * 0.28, t.x, topY + 9.3, t.z, trimMat);
      cyl(this.group, 0.18, 0.32, 16, t.x, topY + 19.5, t.z, this.matSteel, 8);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), this.matRedLight);
      beacon.position.set(t.x, topY + 27.8, t.z);
      this.group.add(beacon);
    } else if (t.crown === 'step') {
      box(this.group, t.w * 0.82, 4.0, t.d * 0.82, t.x, topY + 2.5, t.z, glassCrown);
      box(this.group, t.w * 0.82 + 0.6, 0.35, t.d * 0.82 + 0.6, t.x, topY + 4.65, t.z, trimMat);
      box(this.group, t.w * 0.56, 4.2, t.d * 0.56, t.x, topY + 6.9, t.z, glassCrown);
      box(this.group, t.w * 0.56 + 0.5, 0.35, t.d * 0.56 + 0.5, t.x, topY + 9.2, t.z, trimMat);
      cyl(this.group, 0.12, 0.22, 9, t.x, topY + 13.8, t.z, this.matSteel, 8);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), this.matRedLight);
      beacon.position.set(t.x, topY + 18.4, t.z);
      this.group.add(beacon);
    } else if (t.crown === 'crown') {
      box(this.group, t.w * 0.86, 5.2, t.d * 0.86, t.x, topY + 3.1, t.z, glassCrown);
      // Four corner piers and crown slab.
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          box(this.group, 0.8, 5.6, 0.8, t.x + sx * t.w * 0.42, topY + 3.1, t.z + sz * t.d * 0.42, trimMat);
        }
      }
      box(this.group, t.w * 0.9 + 0.6, 0.45, t.d * 0.9 + 0.6, t.x, topY + 5.85, t.z, trimMat);
      cyl(this.group, 0.1, 0.2, 7, t.x, topY + 9.6, t.z, this.matSteel, 8);
    } else {
      box(this.group, t.w * 0.48, 2.4, t.d * 0.48, t.x, topY + 1.7, t.z, trimMat);
      box(this.group, t.w * 0.26, 1.2, t.d * 0.26, t.x + t.w * 0.09, topY + 3.5, t.z - t.d * 0.05, roofMat);
    }
    if (t.sign) {
      const sc = makeSignCanvas({
        width: 768,
        height: 192,
        bg: '#0c2233',
        border: '#9ec4dc',
        title: t.sign,
        titleColor: t.style === 'glassTeal' ? '#a8ecdf' : '#d9efff',
        accent: '#d7b56d',
        serif: false,
      });
      const p = signPlane(t.w * 0.78, t.w * 0.78 * 0.25, sc, true);
      p.position.set(t.x, topY - 5.0, t.z + t.d / 2 + 0.08);
      this.group.add(p);
    }
  }

  private buildDistantLand(): void {
    const baseY = this.venue.quayTopY;

    // Laoshan-style coastal mountain range behind the city, built as a smooth
    // height field so the skyline stays natural rather than reading as cones.
    {
      const geo = new THREE.PlaneGeometry(2300, 620, 100, 26);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      const peaks: Array<[number, number, number, number, number]> = [
        [-900, -930, 150, 240, 140],
        [-560, -985, 188, 260, 145],
        [-210, -1040, 252, 255, 155],
        [110, -1070, 208, 235, 160],
        [430, -1005, 172, 255, 150],
        [740, -955, 142, 230, 145],
      ];
      const cLow = new THREE.Color('#3d525b');
      const cMid = new THREE.Color('#536b78');
      const cHigh = new THREE.Color('#718895');
      const col = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const wz = -1010 + pos.getZ(i);
        let h = 0;
        for (const [px, pz, ph, rx, rz] of peaks) {
          const dx = (x - px) / rx;
          const dz = (wz - pz) / rz;
          h += ph * Math.exp(-(dx * dx + dz * dz) * 1.9);
        }
        h += 44 * Math.exp(-Math.pow((wz + 1010) / 125, 2)) * (0.55 + 0.45 * Math.sin(x * 0.008 + 1.2) * Math.cos(x * 0.0031));
        const ridgeNoise = 0.86 + 0.14 * Math.sin(x * 0.017 + wz * 0.011) + 0.06 * Math.sin(x * 0.041 - wz * 0.017 + 1.7);
        const y = -8 + h * ridgeNoise;
        pos.setY(i, y);
        const t = THREE.MathUtils.clamp(y / 185, 0, 1);
        col.copy(cLow).lerp(cMid, THREE.MathUtils.clamp(t * 2.1, 0, 1)).lerp(cHigh, THREE.MathUtils.smoothstep(t, 0.42, 1.0));
        col.multiplyScalar(0.92 + 0.14 * Math.sin(x * 0.05 + wz * 0.04));
        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.18 });
      const range = new THREE.Mesh(geo, mat);
      range.position.set(0, baseY, -1010);
      this.group.add(range);
    }

    // Low, hazy islands far out in the bay (outside the free-sail boundary).
    const addIsland = (cx: number, cz: number, rx: number, rz: number, peak: number, seed: number): void => {
      const geo = new THREE.PlaneGeometry(rx * 2.8, rz * 2.8, 34, 20);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      const rock = new THREE.Color('#49595d');
      const green = new THREE.Color('#334b46');
      const col = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i);
        const lz = pos.getZ(i);
        const q = (lx / rx) * (lx / rx) + (lz / rz) * (lz / rz);
        const shape = Math.max(0, 1 - q);
        const ridged = 0.72 + 0.2 * Math.sin(lx * 0.019 + seed) + 0.12 * Math.sin(lz * 0.033 + seed * 1.7) + 0.08 * Math.sin((lx + lz) * 0.047);
        const h = -5 + Math.pow(shape, 0.75) * peak * ridged * 1.6;
        pos.setY(i, h);
        const t = THREE.MathUtils.clamp(h / (peak * 0.65), 0, 1);
        col.copy(rock).lerp(green, t);
        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      if (!this.terrainTex) {
        this.terrainTex = canvasTexture(makeTerrainCanvas(31), 18, 24);
      }
      const itex = this.terrainTex.clone();
      itex.repeat.set((rx * 2.8) / 70, (rz * 2.8) / 70);
      itex.needsUpdate = true;
      const mat = new THREE.MeshStandardMaterial({
        map: itex,
        vertexColors: true,
        color: '#cdd6cc',
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx, 0, cz);
      this.group.add(mesh);
    };
    addIsland(-430, 1450, 270, 105, 62, 1.3);
    addIsland(385, 1630, 300, 128, 82, 2.7);
    addIsland(-40, 1790, 210, 86, 46, 4.1);
    addIsland(-760, 1250, 150, 70, 38, 5.4);
  }

  // -------------------------------------------------------------------------
  // Trees
  // -------------------------------------------------------------------------

  private buildTrees(): void {
    const rnd = mulberry32(5511);
    interface TreeInst {
      x: number;
      y: number;
      z: number;
      h: number;
      r: number;
      rot: number;
      palette: number;
      bright: number;
    }
    const trees: TreeInst[] = [];
    const pushTree = (x: number, y: number, z: number, h: number, r: number): void => {
      trees.push({
        x,
        y,
        z,
        h,
        r,
        rot: rnd() * Math.PI * 2,
        palette: Math.floor(rnd() * 4),
        bright: 0.78 + rnd() * 0.34,
      });
    };
    const qy = this.venue.quayTopY;
    const qz = this.venue.quayFrontZ;

    // Coastal trees along the promenade: kept lower near the sea wall so they frame,
    // rather than hide, the clubhouse and the bay.
    for (let x = -170; x <= 166; x += 9.5) {
      if (x > -47 && x < -5) continue;
      if (Math.abs(x + 31) < 4.2) continue;
      pushTree(x + (rnd() - 0.5) * 2.4, qy, qz - 12.2 - rnd() * 2.4, 3.0 + rnd() * 1.2, 1.5 + rnd() * 0.45);
    }
    // A second, looser row frames the far side of the plaza.
    for (let x = -206; x <= 214; x += 12.5) {
      if (x > -50 && x < -4) continue;
      pushTree(x + (rnd() - 0.5) * 4.5, qy, -32.5 - rnd() * 3.5, 3.4 + rnd() * 1.5, 1.65 + rnd() * 0.5);
    }
    // Boulevard planting.
    for (let x = -226; x <= 228; x += 12.8) {
      pushTree(x + (rnd() - 0.5) * 4, qy, -89.5 - rnd() * 3.5, 3.6 + rnd() * 1.8, 1.8 + rnd() * 0.6);
      pushTree(x + 6 + (rnd() - 0.5) * 4, qy, -59.5 - rnd() * 2.5, 3.2 + rnd() * 1.4, 1.6 + rnd() * 0.5);
    }
    // Headland forest.
    for (let i = 0; i < 640; i++) {
      const left = i % 2 === 0;
      let x: number;
      let z: number;
      let h: number;
      if (left) {
        x = -760 + rnd() * 560;
        z = -160 + rnd() * 600;
        h = this.terrainHeightLeft(x, z);
      } else {
        x = 230 + rnd() * 560;
        z = -160 + rnd() * 560;
        h = this.terrainHeightRight(x, z);
      }
      if (h < 3.4) continue;
      pushTree(x, h - 0.3, z, 3.6 + rnd() * 3.0, 2.3 + rnd() * 1.5);
    }

    // Organic crown mesh: a noise-displaced icosphere reads far more natural than flat facets.
    const crownGeo = new THREE.IcosahedronGeometry(1, 2);
    {
      const pos = crownGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const n = 1 + 0.13 * Math.sin(x * 3.9 + y * 2.3 + z * 4.1) + 0.07 * Math.sin(x * 7.3 - y * 5.1 + z * 6.7 + 1.2);
        pos.setXYZ(i, x * n, y * n, z * n);
      }
      crownGeo.computeVertexNormals();
    }
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.2, 1, 7);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4c4338', roughness: 0.95, envMapIntensity: 0.2 });
    const crownMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.94, metalness: 0.0, envMapIntensity: 0.22 });
    const lobesPerTree = 4;
    const n = trees.length;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, n);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, n * lobesPerTree);
    const palette = ['#2e4a33', '#39573b', '#243e2c', '#42603f'].map((h) => new THREE.Color(h));
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    trees.forEach((t, i) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.set(1, t.h, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      const baseCol = palette[t.palette];
      const offsets: Array<[number, number, number, number, number]> = [
        [0, 0.82, 0, 1.0, 0.78],
        [0.52, 0.68, 0.28, 0.7, 0.6],
        [-0.48, 0.66, -0.3, 0.66, 0.58],
        [0.06, 0.62, 0.52, 0.62, 0.56],
      ];
      for (let k = 0; k < lobesPerTree; k++) {
        const [ox, oy, oz, sr, sy] = offsets[k];
        const wob = 0.9 + 0.2 * ((i * 7 + k * 3) % 5) / 5;
        dummy.position.set(t.x + ox * t.r, t.y + t.h * oy + t.r * 0.18, t.z + oz * t.r);
        dummy.rotation.set(t.rot + k, t.rot * 0.7 + k * 1.3, k * 0.6);
        dummy.scale.set(t.r * sr * wob, t.r * sr * sy * wob, t.r * sr * wob);
        dummy.updateMatrix();
        crowns.setMatrixAt(i * lobesPerTree + k, dummy.matrix);
        col.copy(baseCol).multiplyScalar(t.bright * (k === 0 ? 1.0 : 0.9 + k * 0.03));
        crowns.setColorAt(i * lobesPerTree + k, col);
      }
    });
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    crowns.instanceColor!.needsUpdate = true;
    trunks.frustumCulled = false;
    crowns.frustumCulled = false;
    this.group.add(trunks, crowns);
  }

  // -------------------------------------------------------------------------
  // Moored dinghies, yachts
  // -------------------------------------------------------------------------

  private buildDinghies(): void {
    for (const d of MOORED_DINGHIES) {
      const spec = BOATS[d.id as BoatId];
      const group = this.createMooredDinghy(spec, d.hull ?? spec.palette.hull);
      group.position.set(d.x, 0, d.z);
      group.rotation.y = Math.PI + d.yaw;
      this.group.add(group);
      this.dinghies.push({ group, baseY: 0, phase: d.phase, baseRotZ: 0 });
    }
  }

  private createMooredDinghy(spec: BoatSpec, hullColor: string): THREE.Group {
    const g = new THREE.Group();
    const L = spec.length;
    const B = spec.beam;
    const pal = spec.palette;
    const isOp = spec.id === 'optimist';
    const isIlca = spec.id.startsWith('ilca');
    const NS = 14;
    const NA = 9;
    const rnd = mulberry32(spec.id.length * 101 + Math.round(B * 100));

    const beamNorm = (s: number): number => {
      if (isIlca) {
        if (s < 0.64) return 0.04 + 0.96 * Math.pow(Math.sin((s / 0.64) * Math.PI * 0.5), 0.82);
        return 1 - 0.2 * Math.pow((s - 0.64) / 0.36, 1.3);
      }
      if (isOp) {
        if (s < 0.04) return 0.78;
        const rise = Math.min(1, (s - 0.04) / 0.48);
        return 0.78 + 0.22 * Math.sin(rise * Math.PI * 0.5) - 0.12 * Math.pow(Math.max(0, (s - 0.68) / 0.32), 1.2);
      }
      if (s < 0.68) return 0.06 + 0.94 * Math.pow(Math.sin((s / 0.68) * Math.PI * 0.5), 0.88);
      return 1 - 0.13 * Math.pow((s - 0.68) / 0.32, 1.2);
    };
    const yDeck = (s: number): number => {
      const free = isOp ? 0.22 : isIlca ? 0.215 : 0.235;
      return free + 0.13 * Math.pow(1 - s, 2.0) + 0.045 * Math.pow(s, 2.0);
    };
    const yKeel = (s: number): number => -0.11 * (0.58 + 0.42 * Math.pow(Math.sin(Math.PI * s), 0.5));
    const halfB = (s: number): number => (B * 0.5) * beamNorm(s) + 0.0001;

    const positions: number[] = [];
    const indices: number[] = [];
    const grid: THREE.Vector3[][] = [];
    for (let i = 0; i <= NS; i++) {
      const s = i / NS;
      const z = -L / 2 + s * L;
      const row: THREE.Vector3[] = [];
      for (let j = 0; j < NA; j++) {
        const t = -1 + (2 * j) / (NA - 1);
        const at = Math.abs(t);
        const yf = isIlca
          ? at < 0.76
            ? 0.54 * Math.pow(at / 0.76, 1.55)
            : 0.54 + 0.46 * Math.pow((at - 0.76) / 0.24, 1.15)
          : 1 - Math.pow(1 - at, isOp ? 2.2 : 1.95);
        row.push(new THREE.Vector3(halfB(s) * t, yKeel(s) + (yDeck(s) - yKeel(s)) * yf, z));
      }
      grid.push(row);
    }
    for (let i = 0; i < NS; i++) {
      for (let j = 0; j < NA - 1; j++) {
        const a = grid[i][j];
        const b = grid[i][j + 1];
        const c = grid[i + 1][j];
        const d = grid[i + 1][j + 1];
        const base = positions.length / 3;
        // Same outward winding as the player's boat: (c, d, a, b).
        for (const p of [c, d, a, b]) positions.push(p.x, p.y, p.z);
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const hullMat = isIlca
      ? new THREE.MeshPhysicalMaterial({ color: hullColor, roughness: 0.25, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 0.9 })
      : new THREE.MeshStandardMaterial({ color: hullColor, roughness: 0.46, metalness: 0, envMapIntensity: 0.65 });
    const hull = new THREE.Mesh(geo, hullMat);
    hull.castShadow = true;
    g.add(hull);

    // Bow and stern caps.
    for (const front of [true, false]) {
      const row = front ? grid[0] : grid[NS];
      const c = new THREE.Vector3();
      for (const p of row) c.add(p);
      c.multiplyScalar(1 / row.length);
      const arr: number[] = [];
      const idx: number[] = [];
      for (let j = 0; j < row.length; j++) arr.push(row[j].x, row[j].y, row[j].z);
      arr.push(c.x, c.y, c.z);
      const ci = row.length;
      for (let j = 0; j < row.length - 1; j++) {
        if (front) idx.push(ci, j + 1, j);
        else idx.push(ci, j, j + 1);
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      cg.setIndex(idx);
      cg.computeVertexNormals();
      g.add(new THREE.Mesh(cg, hullMat));
    }

    // Deck surface strips.
    const dPos: number[] = [];
    const dIdx: number[] = [];
    const addDeckQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
      const base = dPos.length / 3;
      for (const p of [a, b, c, d]) dPos.push(p.x, p.y, p.z);
      dIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    };
    for (let i = 0; i < NS; i++) {
      const s0 = i / NS;
      const s1 = (i + 1) / NS;
      const z0 = -L / 2 + s0 * L;
      const z1 = -L / 2 + s1 * L;
      for (const side of [-1, 1]) {
        const a = new THREE.Vector3(side * halfB(s0) * 0.995, yDeck(s0) + 0.006, z0);
        const b = new THREE.Vector3(side * halfB(s0) * 0.4, yDeck(s0) + 0.02, z0);
        const c = new THREE.Vector3(side * halfB(s1) * 0.995, yDeck(s1) + 0.006, z1);
        const d = new THREE.Vector3(side * halfB(s1) * 0.4, yDeck(s1) + 0.02, z1);
        if (side > 0) addDeckQuad(b, a, d, c);
        else addDeckQuad(a, b, c, d);
      }
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    dGeo.setIndex(dIdx);
    dGeo.computeVertexNormals();
    const deckMat = new THREE.MeshStandardMaterial({ color: pal.deck, roughness: 0.72, metalness: 0, envMapIntensity: 0.4 });
    g.add(new THREE.Mesh(dGeo, deckMat));

    // Gunwale tubes.
    const gunMat = new THREE.MeshStandardMaterial({ color: pal.gunwale, roughness: 0.62 });
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const s = i / 14;
        pts.push(new THREE.Vector3(side * (halfB(s) + 0.012), yDeck(s) + 0.004, -L / 2 + s * L));
      }
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, isOp ? 0.032 : 0.027, 7, false), gunMat);
      g.add(tube);
    }

    // Mast + boom with a furled sail cover.
    const mastMat = new THREE.MeshStandardMaterial({ color: '#bcc3c8', roughness: 0.34, metalness: 0.55, envMapIntensity: 0.8 });
    const mastZ = spec.rig.mastZ;
    const sMast = (mastZ + L / 2) / L;
    const deckAtMast = yDeck(sMast);
    const mastH = spec.rig.mastHeight * 0.94;
    cyl(g, 0.024, 0.038, mastH, 0, deckAtMast + mastH / 2, mastZ, mastMat, 10);
    const boomLen = spec.rig.foot * 0.92;
    const boomY = deckAtMast + 0.56;
    const coverMat = new THREE.MeshStandardMaterial({ color: isOp ? '#214c6b' : '#203548', roughness: 0.82, metalness: 0.0 });
    const cover = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.26, boomLen, 4, 0.1), coverMat);
    cover.position.set(0, boomY + 0.13, mastZ + boomLen * 0.52);
    cover.castShadow = true;
    g.add(cover);
    // Ties around the sail cover.
    for (const k of [0.22, 0.5, 0.78]) {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.013, 5, 12), new THREE.MeshStandardMaterial({ color: '#d7d2c3', roughness: 0.8 }));
      tie.rotation.y = Math.PI / 2;
      tie.scale.set(1, 1, 0.9);
      tie.position.set(0, boomY + 0.13, mastZ + boomLen * (0.1 + k));
      g.add(tie);
    }
    // Short forestay.
    const stay = tubeBetween(new THREE.Vector3(0, deckAtMast + mastH - 0.02, mastZ), new THREE.Vector3(0, yDeck(0.02) + 0.05, -L / 2 + 0.1), 0.006, gunMat, 5);
    g.add(stay);
    return g;
  }

  private buildYachts(): void {
    const defs = [
      { name: '逐风号', x: 62.05, z: -4.2, hull: '#f1f1ec', stripe: '#143b5c', phase: 0.4, cover: '#14324a' },
      { name: '海韵号', x: 70.55, z: -4.6, hull: '#eef0ee', stripe: '#8a1f2a', phase: 2.1, cover: '#1d2a36' },
    ];
    for (const d of defs) {
      const g = this.createYacht(d.name, d.hull, d.stripe, d.cover);
      g.position.set(d.x, 0, d.z);
      g.rotation.y = Math.PI;
      this.group.add(g);
      this.yachts.push({ group: g, baseY: 0, phase: d.phase });
    }
  }

  private createYacht(name: string, hullHex: string, stripeHex: string, coverHex: string): THREE.Group {
    const g = new THREE.Group();
    const L = 10.8;
    const B = 3.3;
    const NS = 22;
    const NA = 13;
    const rnd = mulberry32(3321);

    const beamNorm = (s: number): number => {
      if (s < 0.58) return 0.035 + 0.965 * Math.pow(Math.sin((s / 0.58) * Math.PI * 0.5), 0.85);
      return 1 - 0.26 * Math.pow((s - 0.58) / 0.42, 1.45);
    };
    const deckY = (s: number): number => 1.0 + 0.34 * Math.pow(1 - s, 2.2) + 0.12 * Math.pow(s, 2.6);
    const keelY = (s: number): number => -0.92 * (0.55 + 0.45 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s))), 0.55));
    const halfB = (s: number): number => (B * 0.5) * beamNorm(s) + 0.0001;
    const sectionX = (s: number, y: number): number => {
      const top = deckY(s);
      const bot = keelY(s);
      const f = THREE.MathUtils.clamp((y - bot) / (top - bot), 0.01, 0.99);
      return halfB(s) * (1 - Math.pow(1 - f, 1 / 2.15));
    };

    const grid: THREE.Vector3[][] = [];
    for (let i = 0; i <= NS; i++) {
      const s = i / NS;
      const z = -L / 2 + s * L;
      const row: THREE.Vector3[] = [];
      for (let j = 0; j < NA; j++) {
        const t = -1 + (2 * j) / (NA - 1);
        const at = Math.abs(t);
        const yf = 1 - Math.pow(1 - at, 2.15);
        row.push(new THREE.Vector3(halfB(s) * t, keelY(s) + (deckY(s) - keelY(s)) * yf, z));
      }
      grid.push(row);
    }
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < NS; i++) {
      for (let j = 0; j < NA - 1; j++) {
        const a = grid[i][j];
        const b = grid[i][j + 1];
        const c = grid[i + 1][j];
        const d = grid[i + 1][j + 1];
        const base = positions.length / 3;
        for (const p of [c, d, a, b]) positions.push(p.x, p.y, p.z);
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: hullHex,
      roughness: 0.2,
      metalness: 0.0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.0,
    });
    const hull = new THREE.Mesh(geo, hullMat);
    hull.castShadow = true;
    g.add(hull);
    // Transom.
    {
      const row = grid[NS];
      const c = new THREE.Vector3();
      for (const p of row) c.add(p);
      c.multiplyScalar(1 / row.length);
      const arr: number[] = [];
      const idx: number[] = [];
      for (const p of row) arr.push(p.x, p.y, p.z);
      arr.push(c.x, c.y, c.z);
      const ci = row.length;
      for (let j = 0; j < row.length - 1; j++) idx.push(ci, j, j + 1);
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      cg.setIndex(idx);
      cg.computeVertexNormals();
      g.add(new THREE.Mesh(cg, hullMat));
    }

    // Sheer stripe.
    const stripeMat = new THREE.MeshStandardMaterial({ color: stripeHex, roughness: 0.35, metalness: 0.08, envMapIntensity: 0.8 });
    const sp: number[] = [];
    const si: number[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < NS; i++) {
        const s0 = i / NS;
        const s1 = (i + 1) / NS;
        const z0 = -L / 2 + s0 * L;
        const z1 = -L / 2 + s1 * L;
        const yt0 = deckY(s0) - 0.16;
        const yb0 = deckY(s0) - 0.27;
        const yt1 = deckY(s1) - 0.16;
        const yb1 = deckY(s1) - 0.27;
        const a = new THREE.Vector3(side * (sectionX(s0, yb0) + 0.01), yb0, z0);
        const b = new THREE.Vector3(side * (sectionX(s0, yt0) + 0.01), yt0, z0);
        const c = new THREE.Vector3(side * (sectionX(s1, yb1) + 0.01), yb1, z1);
        const d = new THREE.Vector3(side * (sectionX(s1, yt1) + 0.01), yt1, z1);
        const base = sp.length / 3;
        if (side > 0) for (const p of [b, a, d, c]) sp.push(p.x, p.y, p.z);
        else for (const p of [a, b, c, d]) sp.push(p.x, p.y, p.z);
        si.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setIndex(si);
    sg.computeVertexNormals();
    g.add(new THREE.Mesh(sg, stripeMat));

    // Deck.
    const deckMat = new THREE.MeshStandardMaterial({ color: '#dcd9cf', roughness: 0.68, metalness: 0.0, envMapIntensity: 0.5 });
    const dPos: number[] = [];
    const dIdx: number[] = [];
    for (let i = 0; i < NS; i++) {
      const sA = i / NS;
      const sB = (i + 1) / NS;
      const zA = -L / 2 + sA * L;
      const zB = -L / 2 + sB * L;
      const N1 = 4;
      for (let j = 0; j < N1; j++) {
        const fA = -1 + (2 * j) / N1;
        const fB = -1 + (2 * (j + 1)) / N1;
        const pt = (s: number, f: number, z: number) => new THREE.Vector3(halfB(s) * f * 0.985, deckY(s) + 0.03 + 0.03 * (1 - f * f), z);
        const a = pt(sA, fA, zA);
        const b = pt(sA, fB, zA);
        const c = pt(sB, fA, zB);
        const d = pt(sB, fB, zB);
        const base = dPos.length / 3;
        for (const p of [a, b, c, d]) dPos.push(p.x, p.y, p.z);
        dIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
    dg.setIndex(dIdx);
    dg.computeVertexNormals();
    g.add(new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ color: '#dcd9cf', roughness: 0.68, side: THREE.DoubleSide })));

    const deckAt = (s: number) => deckY(s) + 0.04;
    const midDeck = deckAt(0.55);

    // Cabin trunk with dark glazing.
    const cabinMat = new THREE.MeshPhysicalMaterial({ color: '#f0efea', roughness: 0.22, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.15, envMapIntensity: 0.9 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: '#16242f', roughness: 0.08, metalness: 0.5, clearcoat: 1, envMapIntensity: 1.3 });
    const cabin = new THREE.Mesh(new RoundedBoxGeometry(2.06, 0.62, 3.5, 4, 0.22), cabinMat);
    cabin.position.set(0, midDeck + 0.29, 0.55);
    cabin.castShadow = true;
    g.add(cabin);
    for (const side of [-1, 1]) {
      for (const zc of [-0.45, 0.55, 1.5]) {
        const win = new RoundedBoxGeometry(0.035, 0.2, 0.62, 2, 0.04);
        const wm = new THREE.Mesh(win, glassMat);
        wm.position.set(side * 1.03, midDeck + 0.36, zc);
        g.add(wm);
      }
    }
    // Windshield strip across the front of the cabin.
    const shield = new THREE.Mesh(new RoundedBoxGeometry(1.72, 0.24, 0.05, 2, 0.05), glassMat);
    shield.position.set(0, midDeck + 0.38, 0.55 - 1.76);
    g.add(shield);
    // Coachroof handrails.
    for (const side of [-1, 1]) {
      box(g, 0.05, 0.035, 2.2, side * 0.7, midDeck + 0.66, 0.55, this.matSteel);
    }

    // Cockpit well.
    const cockpit = new THREE.Mesh(new RoundedBoxGeometry(2.05, 0.14, 2.2, 3, 0.1), new THREE.MeshStandardMaterial({ color: '#cfc9bb', roughness: 0.75 }));
    cockpit.position.set(0, deckAt(0.84) + 0.03, 3.45);
    g.add(cockpit);
    // Coaming lip.
    for (const side of [-1, 1]) {
      box(g, 0.12, 0.2, 2.3, side * 1.06, deckAt(0.84) + 0.14, 3.45, cabinMat);
    }
    // Steering pedestal & wheel.
    cyl(g, 0.07, 0.11, 0.95, 0, deckAt(0.88) + 0.48, 4.15, this.matSteel, 10);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.035, 8, 26), new THREE.MeshStandardMaterial({ color: '#d8dde0', roughness: 0.25, metalness: 0.9 }));
    wheel.position.set(0, deckAt(0.88) + 1.08, 4.22);
    wheel.rotation.x = -0.22;
    g.add(wheel);
    for (let k = 0; k < 3; k++) {
      const spoke = box(g, 0.9, 0.035, 0.035, 0, deckAt(0.88) + 1.08, 4.22, this.matSteel);
      spoke.rotation.z = (k / 3) * Math.PI;
    }

    // Mast, boom & furled sails.
    const mastZ = -0.7;
    const mastS = (mastZ + L / 2) / L;
    const mastBase = deckAt(mastS);
    const mastTop = mastBase + 14.2;
    const alu = new THREE.MeshStandardMaterial({ color: '#c2c8cc', roughness: 0.3, metalness: 0.82, envMapIntensity: 0.9 });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.1, mastTop - mastBase, 14), alu);
    mast.position.set(0, (mastTop + mastBase) / 2, mastZ);
    mast.castShadow = true;
    g.add(mast);
    // Spreaders.
    box(g, 2.3, 0.07, 0.08, 0, mastBase + 7.4, mastZ, alu);
    // Boom & sail cover.
    const boomY = mastBase + 1.25;
    const boomLen = 4.1;
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, boomLen, 12), alu);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, boomY, mastZ + boomLen / 2);
    g.add(boom);
    const cover = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.42, boomLen * 0.97, 5, 0.16), new THREE.MeshStandardMaterial({ color: coverHex, roughness: 0.82 }));
    cover.position.set(0, boomY + 0.22, mastZ + boomLen * 0.5);
    cover.castShadow = true;
    g.add(cover);
    for (const k of [0.25, 0.5, 0.75]) {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.018, 5, 14), new THREE.MeshStandardMaterial({ color: '#c9c4b6', roughness: 0.8 }));
      tie.rotation.y = Math.PI / 2;
      tie.scale.set(1.0, 0.95, 0.8);
      tie.position.set(0, boomY + 0.22, mastZ + boomLen * k);
      g.add(tie);
    }
    // Furled headsail along the forestay.
    const bowPoint = new THREE.Vector3(0, deckY(0.02) + 0.08, -L / 2 + 0.14);
    const mastHead = new THREE.Vector3(0, mastTop - 0.35, mastZ);
    const jibDir = new THREE.Vector3().subVectors(mastHead, bowPoint);
    const jibLen = jibDir.length();
    const jibCover = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, jibLen * 0.8, 5, 10), new THREE.MeshStandardMaterial({ color: '#e6e8e9', roughness: 0.8 }));
    jibCover.position.copy(bowPoint).addScaledVector(jibDir, 0.42);
    jibCover.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), jibDir.clone().normalize());
    g.add(jibCover);
    const wireMat = new THREE.MeshStandardMaterial({ color: '#4c555c', roughness: 0.4, metalness: 0.6 });
    g.add(tubeBetween(bowPoint, mastHead, 0.012, wireMat, 5));
    const sternPoint = new THREE.Vector3(0, deckAt(0.99) + 0.1, L / 2 - 0.3);
    g.add(tubeBetween(mastHead, sternPoint, 0.01, wireMat, 5));
    for (const side of [-1, 1]) {
      const chain = new THREE.Vector3(side * halfB(mastS) * 0.95, deckAt(mastS) + 0.04, mastZ + 0.15);
      g.add(tubeBetween(new THREE.Vector3(side * 1.1, mastBase + 7.42, mastZ), chain, 0.012, wireMat, 5));
    }

    // Stanchions and guard rails.
    const railMat = new THREE.MeshStandardMaterial({ color: '#bcc4c9', roughness: 0.28, metalness: 0.88 });
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 1; i <= 12; i++) {
        const s = 0.035 + (i / 12) * 0.9;
        const x = side * halfB(s) * 0.94;
        const z = -L / 2 + s * L;
        const y = deckAt(s);
        // Leave a gap for the cockpit boarding gate near the stern.
        if (s > 0.82 && s < 0.9) continue;
        cyl(g, 0.022, 0.022, 0.62, x, y + 0.31, z, railMat, 6);
        pts.push(new THREE.Vector3(x, y + 0.62, z));
      }
      if (pts.length > 2) {
        g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.018, 6, false), railMat));
        const low = pts.map((p) => new THREE.Vector3(p.x, p.y - 0.3, p.z));
        g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(low), 30, 0.012, 5, false), railMat));
      }
    }

    // Transom name decal.
    const nameCanvas = document.createElement('canvas');
    nameCanvas.width = 512;
    nameCanvas.height = 128;
    const nctx = nameCanvas.getContext('2d')!;
    nctx.clearRect(0, 0, 512, 128);
    nctx.fillStyle = stripeHex;
    nctx.font = '700 76px "Noto Serif SC Variable", "Microsoft YaHei", serif';
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    nctx.fillText(name, 256, 52);
    nctx.font = '600 26px "Barlow Condensed", sans-serif';
    nctx.fillText('QINGDAO · CHN', 256, 107);
    const nameTex = canvasTexture(nameCanvas);
    nameTex.wrapS = nameTex.wrapT = THREE.ClampToEdgeWrapping;
    const namePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 0.42),
      new THREE.MeshStandardMaterial({ map: nameTex, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    namePlane.position.set(0, deckY(1) - 0.39, L / 2 + 0.012);
    g.add(namePlane);

    // Small details: winches and deck hatches.
    for (const side of [-1, 1]) {
      cyl(g, 0.11, 0.13, 0.17, side * 1.25, midDeck + 0.1, 2.25, this.matSteel, 12);
    }
    const hatch = box(g, 0.62, 0.07, 0.62, 0, midDeck + 0.65, 0.25, new THREE.MeshStandardMaterial({ color: '#2d3a44', roughness: 0.2, metalness: 0.4, envMapIntensity: 1.0 }));
    hatch.name = 'hatch';
    // A slim dark waterline antifoul band.
    void rnd;
    return g;
  }

  // -------------------------------------------------------------------------
  // Seagulls
  // -------------------------------------------------------------------------

  private buildGulls(): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#eef0f0', roughness: 0.85 });
    const wingMat = new THREE.MeshStandardMaterial({ color: '#dfe4e6', roughness: 0.85, side: THREE.DoubleSide });
    const tipMat = new THREE.MeshStandardMaterial({ color: '#5e676d', roughness: 0.85, side: THREE.DoubleSide });
    const wingGeo = new THREE.BoxGeometry(0.62, 0.025, 0.24);
    wingGeo.translate(0.31, 0, 0);
    const tipGeo = new THREE.BoxGeometry(0.2, 0.02, 0.17);
    tipGeo.translate(0.1, 0, -0.04);
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.28, 4, 8), bodyMat);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), bodyMat);
      head.position.set(0, 0.035, -0.2);
      g.add(head);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.1, 5), new THREE.MeshStandardMaterial({ color: '#d9a13e', roughness: 0.6 }));
      beak.rotation.x = -Math.PI / 2;
      beak.position.set(0, 0.03, -0.3);
      g.add(beak);
      const left = new THREE.Mesh(wingGeo, wingMat);
      left.scale.x = -1;
      left.position.set(-0.04, 0.04, 0);
      left.add(new THREE.Mesh(tipGeo, tipMat));
      g.add(left);
      const right = new THREE.Mesh(wingGeo, wingMat);
      right.position.set(0.04, 0.04, 0);
      right.add(new THREE.Mesh(tipGeo, tipMat));
      g.add(right);
      g.scale.setScalar(1.1 + (i % 3) * 0.12);
      this.group.add(g);
      const centers = [
        [10, 62, 24, 34, 26],
        [-22, 84, 19, 26, 22],
        [42, 110, 30, 40, 30],
        [4, 36, 16, 18, 14],
        [-6, 58, 22, 24, 27],
        [28, 150, 36, 46, 38],
        [58, 74, 21, 30, 22],
        [-32, 120, 27, 36, 32],
        [18, 200, 44, 54, 48],
      ];
      const [cx, cz, cy, rx, rz] = centers[i];
      this.gulls.push({
        group: g,
        left,
        right,
        cx,
        cz,
        cy,
        rx,
        rz,
        speed: 0.055 + (i % 3) * 0.012,
        phase: i * 1.37,
      });
    }
  }

  // -------------------------------------------------------------------------
  // Runtime update
  // -------------------------------------------------------------------------

  update(time: number, dt: number, windFlowX: number, windFlowZ: number, windSpeed: number, waves: WaveField, waveTime: number): void {
    // Flag cloth.
    const flagDir = Math.atan2(-windFlowZ, windFlowX);
    const windPower = THREE.MathUtils.clamp(windSpeed / 7, 0.35, 1.5);
    for (const f of this.flags) {
      f.mesh.rotation.y = flagDir + 0.1 * Math.sin(time * 0.2 + f.phase);
      const pos = f.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const W = f.width;
      const amp = 0.28 * windPower;
      const droop = 0.16 - 0.08 * Math.min(1, windPower);
      for (let i = 0; i < arr.length / 3; i++) {
        const bx = f.base[i * 3];
        const by = f.base[i * 3 + 1];
        const k = Math.max(0, bx / W);
        const wave1 = Math.sin(bx * 3.1 - time * (5.2 + windPower * 2.2) + by * 1.3 + f.phase);
        const wave2 = Math.sin(bx * 6.4 - time * 9.1 + by * 2.4 + f.phase * 1.7);
        arr[i * 3] = bx * (1 - 0.02 * k);
        arr[i * 3 + 1] = by - droop * k * k * (1.2 - 0.35 * wave1);
        arr[i * 3 + 2] = f.base[i * 3 + 2] + (wave1 * 0.72 + wave2 * 0.28) * amp * Math.pow(k, 1.15);
      }
      pos.needsUpdate = true;
      f.mesh.geometry.computeVertexNormals();
    }

    // Moored dinghies bob with the passing ripples.
    for (const d of this.dinghies) {
      const h = waves.heightAt(d.group.position.x, d.group.position.z, waveTime) * 0.55;
      d.group.position.y = d.baseY + h;
      d.group.rotation.z = Math.sin(time * 0.85 + d.phase) * 0.018 + h * 0.05;
      d.group.rotation.x = Math.sin(time * 0.62 + d.phase * 1.3) * 0.012;
    }
    for (const y of this.yachts) {
      const h = waves.heightAt(y.group.position.x, y.group.position.z, waveTime) * 0.35;
      y.group.position.y = y.baseY + h;
      y.group.rotation.z = Math.sin(time * 0.55 + y.phase) * 0.008;
      y.group.rotation.x = Math.sin(time * 0.43 + y.phase) * 0.006;
    }
    for (const b of this.buoys) {
      const h = waves.heightAt(b.x, b.z, waveTime);
      const slope = waves.sample(b.x, b.z, waveTime);
      b.group.position.y = h - 0.08;
      b.group.rotation.z = -Math.atan(slope.slopeX) * 0.6;
      b.group.rotation.x = Math.atan(slope.slopeZ) * 0.6;
    }
    for (const g of this.gulls) {
      const a = time * g.speed + g.phase;
      const x = g.cx + Math.cos(a) * g.rx;
      const z = g.cz + Math.sin(a) * g.rz * 0.72;
      const y = g.cy + Math.sin(time * 0.33 + g.phase) * 3.2;
      g.group.position.set(x, y, z);
      // Heading along the tangent of the ellipse.
      const dx = -Math.sin(a) * g.rx;
      const dz = Math.cos(a) * g.rz * 0.72;
      g.group.rotation.y = Math.atan2(-dx, -dz);
      const glide = 0.72 + 0.28 * Math.sin(time * 0.5 + g.phase * 2.0);
      const flap = Math.sin(time * 5.2 + g.phase) * 0.55 * glide;
      g.right.rotation.z = flap + 0.12;
      g.left.rotation.z = flap + 0.12;
      g.group.rotation.z = Math.sin(a * 2.1) * 0.16;
    }
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
