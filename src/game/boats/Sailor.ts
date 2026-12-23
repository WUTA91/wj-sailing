import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { BoatSpec } from './specs';
import { makeFlagPatchTexture } from './boatTextures';

export interface SailorPose {
  /** -1 = sitting on port side, +1 = sitting on starboard side, continuous while crossing. */
  crewPos: number;
  /** 0..1 hiking commitment. */
  crewEffort: number;
  /** Smoothed helm input, -1..1. */
  steer: number;
  /** Signed boom angle, used to pull the sheet hand a little. */
  boomSigned: number;
}

export interface SailorSeat {
  deckY: number;
  soleY: number;
  railX: number;
  seatZ: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e1 = new THREE.Euler();

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

/** Two-bone analytic IK. Returns the elbow/knee position in the same space. */
function solveTwoBone(
  root: THREE.Vector3,
  target: THREE.Vector3,
  l1: number,
  l2: number,
  hint: THREE.Vector3,
  outJoint: THREE.Vector3,
  outEnd: THREE.Vector3,
): void {
  outEnd.copy(target);
  _v1.copy(target).sub(root);
  let d = _v1.length();
  if (d < 1e-5) {
    _v1.set(0, -1, 0);
    d = 1e-5;
  }
  _v1.divideScalar(d);
  const maxD = l1 + l2 - 0.004;
  const minD = Math.abs(l1 - l2) + 0.01;
  d = clamp(d, minD, maxD);
  outEnd.copy(root).addScaledVector(_v1, d);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // Component of the hint perpendicular to the root->target direction.
  _v2.copy(hint).addScaledVector(_v1, -hint.dot(_v1));
  if (_v2.lengthSq() < 1e-6) {
    _v2.set(0, 1, 0).addScaledVector(_v1, -_v1.y);
  }
  _v2.normalize();
  outJoint.copy(root).addScaledVector(_v1, a).addScaledVector(_v2, h);
}

export class Sailor {
  group = new THREE.Group();
  spec: BoatSpec;
  scale = 1;

  private torso = new THREE.Group();
  private head = new THREE.Group();

  private upperArms: THREE.Mesh[] = [];
  private foreArms: THREE.Mesh[] = [];
  private hands: THREE.Mesh[] = [];
  private thighs: THREE.Mesh[] = [];
  private shins: THREE.Mesh[] = [];
  private boots: THREE.Mesh[] = [];
  private elbows: THREE.Mesh[] = [];
  private knees: THREE.Mesh[] = [];

  private L_UPPER_ARM = 0.295;
  private L_FORE_ARM = 0.275;
  private L_THIGH = 0.44;
  private L_SHIN = 0.43;

  // Reusable vectors to avoid per-frame allocations.
  private shoulderR = new THREE.Vector3();
  private shoulderL = new THREE.Vector3();
  private elbow = new THREE.Vector3();
  private hand = new THREE.Vector3();
  private hip = new THREE.Vector3();
  private knee = new THREE.Vector3();
  private foot = new THREE.Vector3();
  private kneeHint = new THREE.Vector3(0, 1, 0);
  private elbowHint = new THREE.Vector3(0, -1, 0);

  constructor(spec: BoatSpec) {
    this.spec = spec;
    this.scale = spec.sailorScale;
    this.group.scale.setScalar(this.scale);
    this.group.name = 'sailor';
    this.build();
  }

  private seg(
    radius: number,
    length: number,
    mat: THREE.Material,
    parent: THREE.Object3D,
    radial = 12,
  ): THREE.Mesh {
    const geo = new THREE.CapsuleGeometry(radius, Math.max(0.02, length - radius * 2), 5, radial);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  private build(): void {
    const p = this.spec.palette;

    const wetsuit = new THREE.MeshStandardMaterial({
      color: p.wetsuit,
      roughness: 0.42,
      metalness: 0.03,
      envMapIntensity: 0.6,
    });
    const wetsuitPanel = new THREE.MeshStandardMaterial({
      color: p.wetsuitPanel,
      roughness: 0.46,
      metalness: 0.02,
      envMapIntensity: 0.6,
    });
    const pfdMat = new THREE.MeshStandardMaterial({
      color: p.pfd,
      roughness: 0.58,
      metalness: 0.0,
      envMapIntensity: 0.5,
    });
    const pfdAccent = new THREE.MeshStandardMaterial({
      color: p.pfdAccent,
      roughness: 0.68,
      metalness: 0.05,
    });
    const strapMat = new THREE.MeshStandardMaterial({ color: '#13181d', roughness: 0.75 });
    const skin = new THREE.MeshStandardMaterial({
      color: '#caa07f',
      roughness: 0.52,
      metalness: 0.0,
      envMapIntensity: 0.55,
    });
    const skinShadow = new THREE.MeshStandardMaterial({ color: '#b68c6b', roughness: 0.6 });
    const glove = new THREE.MeshStandardMaterial({ color: '#151c22', roughness: 0.68 });
    const bootMat = new THREE.MeshStandardMaterial({ color: '#1b232b', roughness: 0.6 });
    const capMat = new THREE.MeshStandardMaterial({ color: p.cap, roughness: 0.82 });
    const hair = new THREE.MeshStandardMaterial({ color: '#211914', roughness: 0.9 });
    const glasses = new THREE.MeshPhysicalMaterial({
      color: '#0b1016',
      roughness: 0.08,
      metalness: 0.45,
      clearcoat: 1,
    });

    // ----- Pelvis -----
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.165, 20, 12), wetsuit);
    pelvis.scale.set(1.08, 0.82, 0.88);
    pelvis.position.set(0, -0.015, 0);
    pelvis.castShadow = true;
    this.group.add(pelvis);
    // Panel stripe on the hip.
    const hipStripe = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.018, 6, 18), wetsuitPanel);
    hipStripe.rotation.x = Math.PI / 2;
    hipStripe.scale.set(1.06, 0.86, 1);
    hipStripe.position.set(0, 0.04, 0);
    this.group.add(hipStripe);

    // ----- Torso (pivot at hips) -----
    this.torso.position.set(0, 0, 0);
    this.group.add(this.torso);

    const torsoMesh = this.seg(0.158, 0.47, wetsuit, this.torso, 18);
    torsoMesh.position.set(0, 0.265, 0);
    torsoMesh.scale.set(1.06, 1, 0.72);

    const waist = this.seg(0.145, 0.22, wetsuit, this.torso, 16);
    waist.position.set(0, 0.05, 0);
    waist.scale.set(1.05, 1, 0.8);

    // Coloured side panels of the wetsuit (visible around the PFD).
    for (const sx of [-1, 1]) {
      const panel = this.seg(0.048, 0.25, wetsuitPanel, this.torso, 10);
      panel.position.set(sx * 0.145, 0.27, 0.0);
      panel.scale.set(0.6, 1, 1.25);

      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.092, 16, 12), wetsuitPanel);
      shoulder.scale.set(1.05, 0.95, 0.95);
      shoulder.position.set(sx * 0.205, 0.455, 0);
      shoulder.castShadow = true;
      this.torso.add(shoulder);
    }

    // ----- PFD (buoyancy aid) -----
    const pfdBack = new THREE.Mesh(new RoundedBoxGeometry(0.345, 0.355, 0.082, 4, 0.036), pfdMat);
    pfdBack.position.set(0, 0.275, 0.098);
    pfdBack.castShadow = true;
    this.torso.add(pfdBack);

    for (const sx of [-1, 1]) {
      const front = new THREE.Mesh(new RoundedBoxGeometry(0.156, 0.34, 0.078, 4, 0.032), pfdMat);
      front.position.set(sx * 0.092, 0.275, -0.1);
      front.castShadow = true;
      this.torso.add(front);
    }
    // Collar roll behind the neck.
    const collar = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.22, 5, 12), pfdMat);
    collar.rotation.z = Math.PI / 2;
    collar.position.set(0, 0.465, 0.048);
    this.torso.add(collar);

    // Zipper and central webbing.
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.32, 0.012), strapMat);
    zip.position.set(0, 0.27, -0.142);
    this.torso.add(zip);
    for (const y of [0.17, 0.275, 0.375]) {
      for (const sx of [-1, 1]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.038, 0.014), strapMat);
        strap.position.set(sx * 0.094, y, -0.143);
        this.torso.add(strap);
      }
    }
    const buckle = new THREE.Mesh(new RoundedBoxGeometry(0.068, 0.052, 0.022, 2, 0.01), pfdAccent);
    buckle.position.set(0, 0.285, -0.152);
    this.torso.add(buckle);

    // Side straps wrapping the rib cage.
    for (const sx of [-1, 1]) {
      for (const y of [0.18, 0.33]) {
        const sideStrap = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.04, 0.23), strapMat);
        sideStrap.position.set(sx * 0.172, y, -0.005);
        this.torso.add(sideStrap);
      }
    }

    // Reflective strip across the back and a PFD shoulder logo patch.
    const refl = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.01), new THREE.MeshStandardMaterial({ color: '#e6e9e6', roughness: 0.35, metalness: 0.15 }));
    refl.position.set(0, 0.38, 0.142);
    this.torso.add(refl);

    const patchMat = new THREE.MeshStandardMaterial({
      map: makeFlagPatchTexture(),
      roughness: 0.72,
      transparent: false,
    });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.076, 0.05), patchMat);
    flag.position.set(0.092, 0.37, -0.141);
    flag.rotation.y = Math.PI;
    this.torso.add(flag);

    // Grab loop on the back of the PFD.
    const grab = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.01, 6, 14, Math.PI), strapMat);
    grab.position.set(0, 0.47, 0.09);
    this.torso.add(grab);

    // ----- Neck & head -----
    const neck = this.seg(0.058, 0.13, skin, this.torso, 12);
    neck.position.set(0, 0.545, -0.005);

    this.head.position.set(0, 0.655, -0.012);
    this.torso.add(this.head);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.098, 24, 18), skin);
    skull.scale.set(0.95, 1.09, 1.02);
    skull.position.set(0, 0.065, 0);
    skull.castShadow = true;
    this.head.add(skull);

    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.078, 18, 12), skinShadow);
    jaw.scale.set(0.94, 0.8, 0.98);
    jaw.position.set(0, 0.008, -0.016);
    this.head.add(jaw);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.06, 10), skin);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 0.042, -0.102);
    this.head.add(nose);

    // Ears.
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), skin);
      ear.scale.set(0.55, 1, 0.8);
      ear.position.set(sx * 0.092, 0.052, 0.005);
      this.head.add(ear);
    }
    // Hair at the back and sides under the cap.
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.097, 18, 12, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.5), hair);
    hairBack.scale.set(0.95, 1.05, 1.02);
    hairBack.position.set(0, 0.058, 0.012);
    hairBack.rotation.x = 0.15;
    this.head.add(hairBack);

    // Sunglasses wrap.
    const glassesBand = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.093, 0.03, 20, 1, true, Math.PI * 0.69, Math.PI * 0.62), glasses);
    glassesBand.scale.set(0.95, 1, 1.03);
    glassesBand.position.set(0, 0.068, -0.004);
    this.head.add(glassesBand);
    const glassesLens = new THREE.Mesh(new RoundedBoxGeometry(0.148, 0.028, 0.022, 3, 0.012), glasses);
    glassesLens.position.set(0, 0.068, -0.09);
    this.head.add(glassesLens);

    // Sailing cap: crown + curved brim.
    const capCrown = new THREE.Mesh(new THREE.SphereGeometry(0.104, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), capMat);
    capCrown.scale.set(0.98, 0.86, 1.04);
    capCrown.position.set(0, 0.092, -0.004);
    capCrown.castShadow = true;
    this.head.add(capCrown);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.104, 0.112, 0.012, 24, 1, false, Math.PI * 0.04, Math.PI * 0.92), capMat);
    brim.scale.set(1.0, 1, 0.76);
    brim.rotation.y = Math.PI / 2;
    brim.position.set(0, 0.09, -0.045);
    brim.rotation.x = -0.14;
    this.head.add(brim);
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), capMat);
    button.position.set(0, 0.19, 0.0);
    this.head.add(button);

    // ----- Ligaments (two-bone IK segments) -----
    for (let i = 0; i < 2; i++) {
      const armMat = wetsuit;
      const ua = this.seg(0.054, this.L_UPPER_ARM, armMat, this.group, 12);
      const fa = this.seg(0.045, this.L_FORE_ARM, armMat, this.group, 12);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), glove);
      hand.scale.set(0.9, 0.9, 1.25);
      hand.castShadow = true;
      this.group.add(hand);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.057, 12, 10), wetsuitPanel);
      this.group.add(elbow);

      const th = this.seg(0.085, this.L_THIGH, wetsuit, this.group, 14);
      const sh = this.seg(0.064, this.L_SHIN, wetsuit, this.group, 12);
      const boot = new THREE.Mesh(new RoundedBoxGeometry(0.115, 0.105, 0.255, 3, 0.04), bootMat);
      boot.castShadow = true;
      this.group.add(boot);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.086, 14, 10), wetsuit);
      this.group.add(knee);
      // Knee panel accent.
      const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 8), wetsuitPanel);
      kneePad.scale.set(0.75, 0.85, 0.55);
      kneePad.position.set(0, 0, 0.055);
      knee.add(kneePad);

      this.upperArms.push(ua);
      this.foreArms.push(fa);
      this.hands.push(hand);
      this.thighs.push(th);
      this.shins.push(sh);
      this.boots.push(boot);
      this.elbows.push(elbow);
      this.knees.push(knee);
    }
    // Small accent cuff on each upper arm.
    for (let i = 0; i < 2; i++) {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.055, 0.06, 12, 1, true), wetsuitPanel);
      this.upperArms[i].add(cuff);
      cuff.position.set(0, 0.04, 0);
    }
  }

  private placeSegment(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, stretch = 1): void {
    _v3.copy(b).sub(a);
    const len = _v3.length();
    mesh.position.copy(a).addScaledVector(_v3, 0.5);
    _v3.divideScalar(len || 1);
    _q1.setFromUnitVectors(UP, _v3);
    mesh.quaternion.copy(_q1);
    mesh.scale.set(stretch, 1, stretch);
  }

  /**
   * Update the sailor's whole body. All coordinates are in boat-local metres;
   * the figure is scaled internally by spec.sailorScale.
   */
  update(pose: SailorPose, seat: SailorSeat, pelvisWorld: THREE.Vector3): void {
    const s = clamp(pose.crewPos, -1, 1);
    const absS = Math.abs(s);
    const crossing = clamp(1 - absS, 0, 1);
    const effort = clamp(pose.crewEffort, 0, 1);
    const scale = this.scale;

    // Root follows the pelvis; lifting while crossing keeps the sailor clear of the deck.
    this.group.position.set(
      pelvisWorld.x + s * crossing * 0.04,
      pelvisWorld.y + crossing * 0.12,
      pelvisWorld.z - crossing * 0.035,
    );
    this.group.scale.setScalar(scale);
    // Keep local coordinates in boat metres (scaled root would otherwise scale placements).
    // We therefore convert all targets below into local adult metres.

    // Torso orientation: lean outboard (rotation.z) and back when hiking, forward when crossing.
    const rotZ = -s * (0.26 + 0.74 * effort) * (1 - 0.72 * crossing);
    const rotX = -0.16 - 0.5 * crossing + 0.24 * effort * (1 - crossing);
    const rotY = s * 0.2;
    _e1.set(rotX, rotY, rotZ, 'YXZ');
    this.torso.quaternion.setFromEuler(_e1);
    this.head.quaternion.setFromEuler(_e1.set(-0.15 - 0.2 * crossing, -s * 0.35 + pose.steer * 0.12, -rotZ * 0.5, 'YXZ'));

    // ----- Arms -----
    // Right (+X) hand keeps the tiller; left (-X) hand works the sheet.
    this.shoulderR.set(0.2, 0.455, 0);
    this.shoulderL.set(-0.2, 0.455, 0);
    this.shoulderR.applyQuaternion(this.torso.quaternion);
    this.shoulderL.applyQuaternion(this.torso.quaternion);

    const sheetPull = Math.sin(pose.boomSigned) * 0.06;
    // Hand targets are expressed relative to the pelvis in local metres.
    const tillerY = 0.17 - 0.04 * crossing;
    const tillerX = s * 0.12 - pose.steer * 0.05 * (s >= 0 ? 1 : -1);
    const tillerZ = -0.25 - 0.1 * effort - 0.06 * crossing;
    const sheetX = s * 0.015 + sheetPull * 0.4;
    const sheetY = 0.26 - 0.02 * crossing - 0.04 * effort;
    const sheetZ = -0.41 - 0.08 * effort - 0.04 * crossing;

    // Right arm -> tiller.
    _v4.set(tillerX, tillerY, tillerZ);
    this.elbowHint.set(s * 1.0 + 0.55, -0.95, 0.4);
    solveTwoBone(this.shoulderR, _v4, this.L_UPPER_ARM, this.L_FORE_ARM, this.elbowHint, this.elbow, this.hand);
    this.placeSegment(this.upperArms[0], this.shoulderR, this.elbow);
    this.placeSegment(this.foreArms[0], this.elbow, this.hand);
    this.elbows[0].position.copy(this.elbow);
    this.hands[0].position.copy(this.hand);
    _q1.setFromUnitVectors(UP, _v3.copy(this.hand).sub(this.elbow).normalize());
    this.hands[0].quaternion.copy(_q1);

    // Left arm -> mainsheet.
    _v4.set(sheetX, sheetY, sheetZ);
    this.elbowHint.set(s * 1.0 - 0.55, -0.9, 0.35);
    solveTwoBone(this.shoulderL, _v4, this.L_UPPER_ARM, this.L_FORE_ARM, this.elbowHint, this.elbow, this.hand);
    this.placeSegment(this.upperArms[1], this.shoulderL, this.elbow);
    this.placeSegment(this.foreArms[1], this.elbow, this.hand);
    this.elbows[1].position.copy(this.elbow);
    this.hands[1].position.copy(this.hand);

    // ----- Legs -----
    const legDrop = clamp((this.group.position.y - (seat.soleY + 0.12)) / scale, 0.13, 0.5);
    const inward = (-s * seat.railX * 0.52) / scale;
    const footBaseZ = -0.3;
    for (let i = 0; i < 2; i++) {
      const sideSign = i === 0 ? 1 : -1;
      this.hip.set(sideSign * 0.105, -0.02, 0.02);
      // Knees point up/outboard, feet rest on the cockpit sole.
      this.kneeHint.set(s * 0.9 + sideSign * 0.22, 1.35, -0.45);
      this.foot.set(
        inward + s * 0.08 + sideSign * 0.085,
        -legDrop - 0.015,
        footBaseZ + sideSign * 0.025 - 0.08 * crossing,
      );
      solveTwoBone(this.hip, this.foot, this.L_THIGH, this.L_SHIN, this.kneeHint, this.knee, _v4);
      this.placeSegment(this.thighs[i], this.hip, this.knee);
      this.placeSegment(this.shins[i], this.knee, _v4);
      this.knees[i].position.copy(this.knee);
      this.knees[i].quaternion.identity();
      // _v4 now holds the exact, clamped foot target.
      this.boots[i].position.set(_v4.x, _v4.y - 0.03, _v4.z - 0.06);
      this.boots[i].rotation.set(-0.12, 0, 0);
    }
  }
}
