import type { BoatSpec } from './boats/specs';
import type { WindSample } from './environment';
import { WaveField } from './waves';

export interface SimInput {
  /** -1 = turn to port, +1 = turn to starboard. */
  steer: number;
  /** +1 = sheet in, -1 = ease out (manual trim only). */
  trim: number;
  /** +1 = hike harder, -1 = relax (manual crew only). */
  crew: number;
  autoTrim: boolean;
  autoCrew: boolean;
  /** Edge-triggered request: cross the wind via a tack or a gybe. */
  tackRequested: boolean;
}

export interface SimEnvironment {
  wind: WindSample;
  /** Current flowing toward East / South in m/s. */
  currentEast: number;
  currentSouth: number;
  time: number;
  waveField?: WaveField;
}

export interface PhysicsDebug {
  tws: number;
  twd: number;
  aws: number;
  awaDeg: number;
  /** Signed bearing of the apparent wind source relative to the bow (+ = starboard). */
  apparentRelDeg: number;
  alphaDeg: number;
  sailSide: number;
  boomDeg: number;
  targetBoomDeg: number;
  lift: number;
  drag: number;
  forwardForce: number;
  lateralForce: number;
  heelMoment: number;
  leeway: number;
  stw: number;
  sog: number;
  luffing: number;
  inIrons: boolean;
  inGust: boolean;
}

export interface PhysicsState {
  x: number;
  z: number;
  yaw: number;
  /** Water-relative velocity in world XZ (m/s). */
  vx: number;
  vz: number;
  yawRate: number;
  /** Heel caused by sail forces, radians (+ = starboard side lifted). */
  roll: number;
  rollRate: number;
  /** Following the water surface, radians. */
  waveRoll: number;
  wavePitch: number;
  heave: number;
  /** Smoothed rudder angle actually applied, radians (+ = toward port). */
  rudderAngle: number;
  steerSmoothed: number;
  boomSigned: number;
  boomMag: number;
  sailSide: number;
  luffing: number;
  crewPos: number; // -1 port .. +1 starboard
  crewSide: number;
  crewEffort: number;
  assistActive: boolean;
  assistTimer: number;
  assistDir: number;
  assistStartSide: number;
  assistFlipped: boolean;
  assistBearing: boolean;
  grounding: number;
}

const RHO_AIR = 1.225;
const RHO_WATER = 1025;
const G = 9.81;

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}
function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Flat-plate sail aerodynamics with a realistic stall and cambered peak. */
export function sailCoefficients(alphaRad: number): { cl: number; cd: number } {
  const a = (alphaRad * 180) / Math.PI;
  const aa = Math.abs(a);
  const sgn = a >= 0 ? 1 : -1;
  const rad = clamp(aa, 0, 180) * (Math.PI / 180);
  const sin2 = Math.pow(Math.sin(rad), 2);
  let cl = 0;
  let cd = 0.06 + 0.12 * sin2;
  if (aa <= 20) {
    cl = 0.06 + (aa / 20) * (1.12 - 0.06);
    cl *= sgn;
  } else if (aa <= 55) {
    const t = (aa - 20) / 35;
    cl = 1.12 - 0.58 * t;
    cl *= sgn;
  } else if (aa <= 92) {
    const t = (aa - 55) / 37;
    cl = 0.54 * Math.cos((t * Math.PI) / 2);
    cl *= sgn;
  } else {
    // Deep stall / running by the lee: only a small negative lift remains.
    const t = clamp((aa - 92) / 60, 0, 1);
    cl = -0.16 * Math.sin(t * Math.PI) * sgn;
  }
  cd += 0.085 * cl * cl;
  if (aa > 24) {
    // Separated flow: a squared-off sail running dead downwind is essentially a
    // parachute, with a drag coefficient close to 1.2.
    cd += 0.68 * Math.pow(clamp((aa - 24) / 58, 0, 1.32), 1.2) * sin2;
  }
  return { cl, cd };
}

export class SailingPhysics {
  spec: BoatSpec;
  state: PhysicsState;
  debug: PhysicsDebug;

  /** Manual sheet target angle, radians. */
  private manualBoom = 0.5;
  private manualCrew = 0.6;
  private wasAutoTrim = true;
  private wasAutoCrew = true;
  private lastFs = -0.1;

  constructor(spec: BoatSpec) {
    this.spec = spec;
    this.state = this.freshState();
    this.debug = {
      tws: 0,
      twd: 0,
      aws: 0,
      awaDeg: 0,
      apparentRelDeg: 0,
      alphaDeg: 0,
      sailSide: 0,
      boomDeg: 0,
      targetBoomDeg: 0,
      lift: 0,
      drag: 0,
      forwardForce: 0,
      lateralForce: 0,
      heelMoment: 0,
      leeway: 0,
      stw: 0,
      sog: 0,
      luffing: 0,
      inIrons: false,
      inGust: false,
    };
  }

  private freshState(): PhysicsState {
    return {
      x: 0,
      z: 0,
      yaw: 0,
      vx: 0,
      vz: 0,
      yawRate: 0,
      roll: 0,
      rollRate: 0,
      waveRoll: 0,
      wavePitch: 0,
      heave: 0,
      rudderAngle: 0,
      steerSmoothed: 0,
      boomSigned: this.spec.physics.maxBoom * 0.62,
      boomMag: this.spec.physics.maxBoom * 0.62,
      sailSide: 1,
      luffing: 0,
      crewPos: 1,
      crewSide: 1,
      crewEffort: 0.5,
      assistActive: false,
      assistTimer: 0,
      assistDir: 1,
      assistStartSide: 1,
      assistFlipped: false,
      assistBearing: false,
      grounding: 0,
    };
  }

  setSpec(spec: BoatSpec): void {
    this.spec = spec;
    this.state.boomSigned = spec.physics.maxBoom * 0.62;
    this.state.boomMag = spec.physics.maxBoom * 0.62;
  }

  resetAt(x: number, z: number, yaw: number, speedForward = 0): void {
    const keep = this.state;
    const fresh = this.freshState();
    fresh.x = x;
    fresh.z = z;
    fresh.yaw = wrapAngle(yaw);
    const fx = Math.sin(fresh.yaw);
    const fz = Math.cos(fresh.yaw);
    fresh.vx = fx * speedForward;
    fresh.vz = fz * speedForward;
    fresh.sailSide = keep.sailSide >= 0 ? 1 : -1;
    fresh.boomSigned = fresh.sailSide * fresh.boomMag;
    fresh.crewSide = fresh.sailSide;
    fresh.crewPos = fresh.crewSide;
    fresh.assistActive = false;
    fresh.assistTimer = 0;
    this.state = fresh;
    this.manualBoom = fresh.boomMag;
    this.manualCrew = 0.65;
    this.wasAutoTrim = true;
    this.wasAutoCrew = true;
  }

  /** Advance by dt seconds. The Game calls this from a fixed 1/120 s accumulator. */
  step(dt: number, input: SimInput, env: SimEnvironment): void {
    const s = this.state;
    const spec = this.spec;
    const phys = spec.physics;
    const t = env.time;

    // Numerical safety net: a single bad frame (tab switch, huge wave spike, odd
    // wind sample) must never poison the integrator permanently.
    if (
      !Number.isFinite(s.x + s.z + s.yaw + s.vx + s.vz + s.yawRate + s.roll + s.rollRate + s.heave + s.wavePitch + s.waveRoll + s.boomSigned)
    ) {
      s.vx = 0;
      s.vz = 0;
      s.yawRate = 0;
      s.rollRate = 0;
      s.roll = Number.isFinite(s.roll) ? s.roll : 0;
      s.heave = Number.isFinite(s.heave) ? s.heave : 0;
      s.wavePitch = 0;
      s.waveRoll = 0;
      s.boomSigned = Number.isFinite(s.boomSigned) ? s.boomSigned : s.sailSide * phys.maxBoom * 0.6;
      s.x = Number.isFinite(s.x) ? s.x : 0;
      s.z = Number.isFinite(s.z) ? s.z : 0;
      s.yaw = Number.isFinite(s.yaw) ? s.yaw : 0;
    }

    // ---------- Wind & apparent wind ----------
    const trueSpeed = env.wind.speed;
    const flowX = env.wind.flowX * trueSpeed;
    const flowZ = env.wind.flowZ * trueSpeed;
    const vGroundX = s.vx + env.currentEast;
    const vGroundZ = s.vz + env.currentSouth;

    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    // Starboard unit vector (screen right when viewed from behind the boat).
    const sx = -fz;
    const sz = fx;

    const u = s.vx * fx + s.vz * fz;
    const v = s.vx * sx + s.vz * sz;

    // Apparent wind = true wind velocity - boat ground velocity.
    const awx = flowX - vGroundX;
    const awz = flowZ - vGroundZ;
    const aws = Math.hypot(awx, awz) + 1e-4;
    const ff = (awx * fx + awz * fz) / aws; // flow component along bow
    const fs = (awx * sx + awz * sz) / aws; // flow component toward starboard
    const q = 0.5 * RHO_AIR * spec.sailArea * aws * aws;

    // Apparent wind angle: 0 = dead ahead, 180 = dead astern.
    const awaAbs = Math.atan2(Math.abs(fs), -ff);
    const awaDeg = (awaAbs * 180) / Math.PI;

    // ---------- Tack / gybe assist ----------
    if (input.tackRequested && !s.assistActive) {
      const side0 = Math.abs(fs) > 0.06 ? Math.sign(fs) : Math.sign(this.lastFs || 1);
      s.assistActive = true;
      s.assistTimer = 0;
      s.assistStartSide = side0;
      s.assistDir = -side0; // turn toward the side the wind comes from
      s.assistFlipped = false;
      s.assistBearing = false;
    }
    let steerCmd = clamp(input.steer, -1, 1);
    let assistAuthority = 1;
    let assistDamp = 1;
    if (s.assistActive) {
      s.assistTimer += dt;
      const sideNow = Math.abs(fs) > 0.045 ? Math.sign(fs) : s.assistStartSide;
      if (sideNow !== s.assistStartSide) s.assistFlipped = true;
      if (!s.assistFlipped) {
        // Phase 1 — helm up and scull / roll the boat through the eye of the wind.
        steerCmd = s.assistDir * 0.95;
        assistAuthority = 1.85;
        assistDamp = 0.55;
      } else if (!s.assistBearing) {
        // Phase 2 — check the turn with opposite rudder until the rotation is arrested.
        steerCmd = -s.assistDir * 0.9;
        assistAuthority = 1.25;
        assistDamp = 0.9;
        if (s.assistTimer > 0.45 && Math.abs(s.yawRate) < 0.1) {
          s.assistBearing = true;
        }
      } else {
        // Phase 3 — bear away onto a healthy reaching angle on the new tack.
        steerCmd = s.assistDir * 0.55;
        assistAuthority = 1.0;
        assistDamp = 1.0;
        if (s.assistTimer > 0.6 && awaAbs > 0.78) {
          s.assistActive = false;
        }
      }
      if (s.assistTimer > 8.4) s.assistActive = false;
    }
    if (Math.abs(fs) > 0.04) this.lastFs = fs;

    // Rudder response (smoothed helm).
    s.steerSmoothed = moveToward(s.steerSmoothed, steerCmd, dt * (Math.abs(steerCmd) > Math.abs(s.steerSmoothed) ? 3.2 : 4.2));
    // Rudder sign: +angle turns the bow to port. Positive steer turns to starboard.
    s.rudderAngle = -s.steerSmoothed * 0.56;

    // ---------- Sheet & sail side ----------
    if (input.autoTrim && !this.wasAutoTrim) {
      this.manualBoom = s.boomMag;
    }
    if (!input.autoTrim && this.wasAutoTrim) {
      this.manualBoom = s.boomMag;
    }
    if (input.autoCrew && !this.wasAutoCrew) {
      this.manualCrew = s.crewEffort;
    }
    if (!input.autoCrew && this.wasAutoCrew) {
      this.manualCrew = s.crewEffort;
    }
    this.wasAutoTrim = input.autoTrim;
    this.wasAutoCrew = input.autoCrew;

    // Which side is leeward? The sail is blown toward the side the air flows to.
    let sideWanted = s.sailSide;
    if (fs > 0.08) sideWanted = 1;
    else if (fs < -0.08) sideWanted = -1;
    // If the wind has clearly crossed, don't wait for the 0.08 deadband.
    if (s.assistActive && Math.sign(fs) !== s.assistStartSide && Math.abs(fs) > 0.03) {
      sideWanted = Math.sign(fs);
    }
    s.sailSide = sideWanted;

    // Optimal angle of attack: slightly larger when reaching/running.
    const alphaOpt = (20 + 5 * smoothstep(0.7, 1.9, awaAbs)) * (Math.PI / 180);
    const rawOpt = awaAbs - alphaOpt;
    let autoBoom = clamp(rawOpt, 0.06, phys.maxBoom);
    // In the no-go zone ease the sail to let it luff and the bow bear away.
    if (awaAbs < 0.64) {
      const tEase = smoothstep(0.26, 0.64, awaAbs);
      autoBoom = lerp(phys.maxBoom * 0.92, Math.max(autoBoom, 0.06), tEase);
    }
    let targetBoomMag: number;
    if (input.autoTrim) {
      targetBoomMag = autoBoom;
      this.manualBoom = targetBoomMag;
    } else {
      this.manualBoom = clamp(this.manualBoom - clamp(input.trim, -1, 1) * 0.95 * dt, 0.035, phys.maxBoom);
      targetBoomMag = this.manualBoom;
    }
    const targetSigned = s.sailSide * targetBoomMag;
    let boomRate: number;
    if (Math.sign(targetSigned) !== Math.sign(s.boomSigned) && Math.abs(s.boomSigned) > 0.02) {
      boomRate = 2.15; // swinging across during a tack / gybe
    } else if (Math.abs(targetSigned) > Math.abs(s.boomSigned)) {
      boomRate = 1.45;
    } else {
      boomRate = 0.95;
    }
    s.boomSigned = moveToward(s.boomSigned, targetSigned, boomRate * dt);
    s.boomMag = Math.abs(s.boomSigned);

    // ---------- Sail aerodynamics ----------
    const sideCorrect = Math.sign(s.boomSigned) === Math.sign(fs) || Math.abs(fs) < 0.045;
    const alpha = awaAbs - Math.abs(s.boomSigned); // radians; positive when not over-sheeted
    const coeff = sailCoefficients(alpha);
    const heelAbs = Math.abs(s.roll);
    const heelLoss = Math.pow(Math.max(0.22, Math.cos(Math.min(heelAbs, 1.2))), 1.25);
    // A real dinghy spills wind progressively as it heels: the sailor feathers the
    // sheet, the leech twists off and the top of the sail luffs.
    const spill = Math.max(0.3, 1 - 0.62 * smoothstep(0.16, 0.62, heelAbs));
    const sideQuality = sideCorrect ? 1 : 0.13;
    const flowQuality = ff < -0.2 ? 1 : 1; // downwind uses drag, already encoded in CL/CD
    const lift = q * coeff.cl * heelLoss * spill * sideQuality * flowQuality;
    const drag = q * Math.max(0.03, coeff.cd) * (0.82 + 0.18 * heelLoss) * sideQuality * (sideCorrect ? 1 : 1.6);

    // Unit vectors in world XZ.
    const flowDirX = awx / aws;
    const flowDirZ = awz / aws;
    // Sail force basis in boat frame: lift = (|fs|, -sign(fs)*ff), drag = (ff, fs).
    let liftF = Math.abs(fs);
    let liftS = -Math.sign(fs || 1) * ff;
    if (!sideCorrect) {
      // Backwinded sail: push roughly with the flow instead of producing clean lift.
      liftF = 0.25 * ff;
      liftS = 0.25 * fs;
    }
    const forceF = lift * liftF + drag * ff;
    const forceS = lift * liftS + drag * fs;
    let sailForceX = forceF * fx + forceS * sx;
    let sailForceZ = forceF * fz + forceS * sz;

    // Windage of hull, rig and sailor (mostly matters when stalled or in irons).
    const windageQ = 0.5 * RHO_AIR * phys.windage * aws * aws;
    const windageX = windageQ * flowDirX;
    const windageZ = windageQ * flowDirZ;
    sailForceX += windageX;
    sailForceZ += windageZ;

    // ---------- Heel dynamics ----------
    // Heeling moment: lateral sail force acting at the centre of effort.
    const lateralForce = lift * liftS + drag * fs;
    const heelMoment = -lateralForce * phys.sailCE * Math.cos(clamp(s.roll, -1.1, 1.1));

    // Crew moves to windward. Sail force toward starboard (-lateral) heels to starboard -> crew to port.
    const crewSideWanted = Math.abs(lateralForce) > 4 ? -Math.sign(lateralForce) : s.crewSide;
    s.crewSide = crewSideWanted;
    s.crewPos = moveToward(s.crewPos, crewSideWanted, dt * 2.35);

    if (input.autoCrew) {
      // Estimate the raw aerodynamic heeling load before heel-spill so the crew
      // commits to hiking early instead of waiting for a feedback loop to build.
      const rawHeel = q * 0.86 * phys.sailCE;
      const power = clamp((rawHeel / Math.max(15, phys.righting + phys.crewRighting * 0.35) - 0.12) / 0.68, 0, 1);
      s.crewEffort = lerp(s.crewEffort, clamp(0.24 + 0.76 * power, 0.24, 1), 1 - Math.exp(-dt * 2.8));
      this.manualCrew = s.crewEffort;
    } else {
      this.manualCrew = clamp(this.manualCrew + clamp(input.crew, -1, 1) * 1.15 * dt, 0, 1);
      s.crewEffort = lerp(s.crewEffort, this.manualCrew, 1 - Math.exp(-dt * 5));
    }
    // Righting moment. Crew side relative to heel: positive when crew is on the high (windward) side.
    const highSide = Math.sign(s.roll || 1);
    const crewAlignment = 0.42 + 0.58 * clamp((s.crewPos * highSide + 1) * 0.5, 0, 1);
    const rightingMoment =
      (phys.righting + phys.crewRighting * s.crewEffort * crewAlignment) * Math.sin(s.roll) +
      phys.righting * 0.55 * Math.sin(s.roll) * Math.abs(Math.sin(s.roll));

    let extraRollAccel = 0;

    // ---------- Waves: buoyancy samples, surface following, wave forces ----------
    let waveSurgeF = 0;
    let waveSwayS = 0;
    if (env.waveField) {
      const wf = env.waveField;
      const halfL = spec.length * 0.42;
      const halfB = spec.beam * 0.42;
      const flx = s.x + fx * halfL - sx * halfB;
      const flz = s.z + fz * halfL - sz * halfB;
      const frx = s.x + fx * halfL + sx * halfB;
      const frz = s.z + fz * halfL + sz * halfB;
      const blx = s.x - fx * halfL - sx * halfB;
      const blz = s.z - fz * halfL - sz * halfB;
      const brx = s.x - fx * halfL + sx * halfB;
      const brz = s.z - fz * halfL + sz * halfB;
      const hFL = wf.heightAt(flx, flz, t);
      const hFR = wf.heightAt(frx, frz, t);
      const hBL = wf.heightAt(blx, blz, t);
      const hBR = wf.heightAt(brx, brz, t);
      const front = (hFL + hFR) * 0.5;
      const back = (hBL + hBR) * 0.5;
      const star = (hFR + hBR) * 0.5;
      const port = (hFL + hBL) * 0.5;
      const meanHeave = (hFL + hFR + hBL + hBR) * 0.25;
      const crestHeave = Math.max(hFL, hFR, hBL, hBR);
      // Bias the aim point slightly towards the highest of the four samples so a
      // hull never sinks visibly into the face of a crest, and rise faster than
      // it settles (water pushes the boat up quickly, lets it down gently).
      const targetHeave = meanHeave * 0.86 + crestHeave * 0.14;
      const targetWavePitch = Math.atan2(front - back, spec.length * 0.84);
      const targetWaveRoll = Math.atan2(star - port, spec.beam * 0.84);
      const k = 1 - Math.exp(-dt * (targetHeave > s.heave ? 10.5 : 5.6));
      s.heave = lerp(s.heave, targetHeave, k);
      const kAtt = 1 - Math.exp(-dt * 6.6);
      s.wavePitch = lerp(s.wavePitch, targetWavePitch, kAtt);
      s.waveRoll = lerp(s.waveRoll, targetWaveRoll, kAtt);
      const slopeAlong = (front - back) / (spec.length * 0.84);
      const slopeAcross = (star - port) / (spec.beam * 0.84);
      // A little wave orbital acceleration feels like real surfing and roll pumping.
      waveSurgeF = slopeAlong * phys.mass * G * 0.085;
      waveSwayS = slopeAcross * phys.mass * G * 0.10;
      extraRollAccel = slopeAcross * 0.55;
    } else {
      const k = 1 - Math.exp(-dt * 4);
      s.heave = lerp(s.heave, 0, k);
      s.wavePitch = lerp(s.wavePitch, 0, k);
      s.waveRoll = lerp(s.waveRoll, 0, k);
    }

    // Limit the equilibrium heel and introduce soft cap at the class limit.
    const overHeel = Math.max(0, Math.abs(s.roll) - phys.heelLimit);
    const softCap = -Math.sign(s.roll || 1) * overHeel * 42;
    const rollAccel =
      (heelMoment - rightingMoment + softCap) / phys.rollInertia -
      (phys.rollDamp / phys.rollInertia) * s.rollRate +
      extraRollAccel;
    s.rollRate += rollAccel * dt;
    s.roll += s.rollRate * dt;
    const maxRoll = phys.heelLimit + 0.18;
    if (Math.abs(s.roll) > maxRoll) {
      s.roll = Math.sign(s.roll) * maxRoll;
      s.rollRate *= 0.35;
    }

    // ---------- Hull hydrodynamics ----------
    const speed = Math.hypot(u, v);
    // Forward resistance + rudder drag + wave surge.
    const rudderDrag = phys.rudderDrag * Math.abs(s.rudderAngle) * u * Math.abs(u) * 6.5;
    let hullForward = -(phys.dragLin * u + phys.dragQuad * u * Math.abs(u)) - rudderDrag;
    hullForward += waveSurgeF;
    // Lateral resistance is weak at rest and firm once water flows past the board.
    const boardFlow = clamp(Math.abs(u) / 1.15, 0.16, 1);
    let hullLateral = -((phys.latLin * boardFlow + 10) * v + phys.latQuad * v * Math.abs(v));
    hullLateral += waveSwayS;
    // Extra leeway drag when moving sideways adds a little forward resistance too.
    hullForward -= Math.abs(v) * 4.5 * clamp(Math.abs(u) * 0.3, 0, 1);

    const totalForceF = forceF + hullForward;
    const totalForceS = forceS + hullLateral;
    const accelF = totalForceF / phys.mass;
    const accelS = totalForceS / phys.mass;

    // Update water-relative velocity in world space.
    s.vx += (accelF * fx + accelS * sx) * dt;
    s.vz += (accelF * fz + accelS * sz) * dt;
    // Hard speed ceiling (m/s) as a last line of defence against blow-ups.
    const sp2 = s.vx * s.vx + s.vz * s.vz;
    if (sp2 > 625) {
      const f = 25 / Math.sqrt(sp2);
      s.vx *= f;
      s.vz *= f;
    }

    // ---------- Yaw dynamics ----------
    // Keep a usable minimum of steering authority so a boat parked in irons can
    // always be steered out; only reverse the helm when truly sailing backwards.
    const speedAuthority =
      clamp(0.38 + 0.62 * clamp(Math.abs(u) / 2.2, 0, 1.1), 0.38, 1.08) *
      assistAuthority;
    // rudderAngle = -steer * 0.56, so positive rudderAngle (helm to port) turns the bow to port.
    const yawAccel =
      (s.rudderAngle / 0.56) * phys.turnPower * speedAuthority -
      phys.yawDamp * assistDamp * s.yawRate;
    s.yawRate += yawAccel * dt;
    // A touch of yaw damping from lateral velocity keeps slow drift controllable.
    s.yawRate *= 1 - 0.18 * dt;
    s.yaw += s.yawRate * dt;
    s.yaw = wrapAngle(s.yaw);

    // ---------- Integrate position (water velocity + current) ----------
    s.x += (s.vx + env.currentEast) * dt;
    s.z += (s.vz + env.currentSouth) * dt;

    // ---------- Diagnostic values ----------
    const luffing = clamp(
      Math.max(
        sideCorrect ? 0 : 0.85,
        clamp(1 - alpha / 0.13, 0, 1) * (awaAbs > 0.55 ? 1 : 0.7),
        awaAbs < 0.55 ? (0.55 - awaAbs) * 1.3 : 0,
      ),
      0,
      1,
    );
    s.luffing = lerp(s.luffing, luffing, 1 - Math.exp(-dt * 10));

    const vGround2X = s.vx + env.currentEast;
    const vGround2Z = s.vz + env.currentSouth;

    const d = this.debug;
    d.tws = trueSpeed;
    d.twd = env.wind.fromDeg;
    d.aws = aws;
    d.awaDeg = awaDeg;
    d.apparentRelDeg = (Math.atan2(-fs, ff) * 180) / Math.PI;
    d.alphaDeg = (alpha * 180) / Math.PI;
    d.sailSide = s.sailSide;
    d.boomDeg = (s.boomSigned * 180) / Math.PI;
    d.targetBoomDeg = (targetSigned * 180) / Math.PI;
    d.lift = lift;
    d.drag = drag;
    d.forwardForce = forceF;
    d.lateralForce = lateralForce;
    d.heelMoment = heelMoment;
    d.leeway = v;
    d.stw = Math.hypot(s.vx, s.vz);
    d.sog = Math.hypot(vGround2X, vGround2Z);
    d.luffing = s.luffing;
    d.inIrons = awaAbs < 0.5 || (u < 0.25 && aws > 2 && awaAbs < 0.7);
    d.inGust = env.wind.inGust;
  }
}

export function headingCompassDeg(yaw: number): number {
  // +Z = South, -Z = North, +X = East. Forward = (sin yaw, cos yaw).
  // Compass heading = atan2(East, North) = atan2(sin yaw, -cos yaw).
  let h = 180 - (yaw * 180) / Math.PI;
  h = ((h % 360) + 360) % 360;
  return h;
}

export function compassHeadingToYaw(deg: number): number {
  return wrapAngle(((180 - deg) * Math.PI) / 180);
}
