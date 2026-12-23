/**
 * Shared wave field: the exact same six Gerstner components drive the GPU ocean
 * vertex shader and the CPU buoyancy sampler used by the sailing physics.
 * World axes: +X = East, +Z = South, +Y = up. 1 unit = 1 metre.
 */

export const GRAVITY = 9.81;
export const WAVE_COUNT = 6;

export interface WaveComponent {
  dirX: number;
  dirZ: number;
  amplitude: number;
  length: number;
  omega: number;
  phase: number;
  chop: number;
}

export interface WaveSample {
  height: number;
  /** Height relative to the local significant amplitude, roughly -1..1. */
  crest: number;
  nx: number;
  ny: number;
  nz: number;
  slopeX: number;
  slopeZ: number;
}

export interface SeaParameters {
  /** Base true wind speed in m/s. */
  windSpeed: number;
  /** Meteorological bearing the wind comes FROM (0=N, 90=E). */
  windFromDeg: number;
  /** Significant swell height in metres. */
  swellM: number;
  /** 0..1 overall sea state multiplier. */
  seaState: number;
  /** Bearing the swell comes FROM. */
  swellFromDeg: number;
}

const TWO_PI = Math.PI * 2;

function degToRad(d: number): number {
  return (d * Math.PI) / 180;
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

/** Harbour breakwaters shelter the basin; this scales wave height inside the marina. */
export function harborAttenuation(x: number, z: number): number {
  const insideZ = smoothstep(25, 135, z);
  const outsideX = smoothstep(90, 155, Math.abs(x)) * 0.35;
  const h = clamp(insideZ + outsideX, 0, 1);
  return 0.36 + 0.64 * h;
}

function smoothstep(a: number, b: number, v: number): number {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Meteorological bearing -> unit vector pointing FROM the source toward the origin. */
export function bearingToFromVector(deg: number): [number, number] {
  const r = degToRad(deg);
  return [Math.sin(r), -Math.cos(r)];
}


/**
 * Analytic estimate of the significant wave height (crest-to-trough, metres)
 * produced by the current sea parameters. Used by the UI read-outs so the
 * numbers shown in the sea drawer match the actual wave field.
 */
export function estimateSignificantWaveHeight(windSpeed: number, swellM: number, seaState: number): number {
  const sea = clamp(seaState, 0.05, 1.4);
  const swellAmp = clamp(swellM, 0.05, 2.2) * 0.48;
  const windFactor = Math.pow(clamp((windSpeed - 2.0) / 10.0, 0.02, 1.2), 1.45);
  const windAmp = clamp((0.04 + 0.5 * windFactor) * (0.52 + sea * 0.55), 0.035, 0.72);
  const total = swellAmp * (1 + 0.56) + windAmp * (1 + 0.55) + (0.024 + windAmp * 0.18) * (0.55 + sea * 0.45) + (0.012 + windAmp * 0.09) * (0.55 + sea * 0.45);
  return total * 1.6;
}

export class WaveField {
  /** Live components used by the physics sampler and the ocean shader. */
  components: WaveComponent[] = [];
  /** Components the sea is easing towards after a sea-state change. */
  private target: WaveComponent[] = [];
  params: SeaParameters = {
    windSpeed: 6.8,
    windFromDeg: 42,
    swellM: 0.5,
    seaState: 0.5,
    swellFromDeg: 160,
  };

  constructor(params?: Partial<SeaParameters>) {
    if (params) Object.assign(this.params, params);
    this.rebuild();
  }

  setParameters(p: Partial<SeaParameters>): void {
    Object.assign(this.params, p);
    this.rebuild();
  }

  rebuild(): void {
    const { windSpeed, windFromDeg, swellM, seaState, swellFromDeg } = this.params;
    // Wind blows toward the opposite of the "from" bearing.
    const [wfX, wfZ] = bearingToFromVector(windFromDeg);
    const windFlowX = -wfX;
    const windFlowZ = -wfZ;
    const [sfX, sfZ] = bearingToFromVector(swellFromDeg);
    const swellPropX = -sfX;
    const swellPropZ = -sfZ;

    const sea = clamp(seaState, 0.05, 1.4);
    // The swell carries long-period energy in from the open bay; the wind sea is
    // shorter, steeper and responds strongly to both wind speed and sea state.
    const swellAmp = clamp(swellM, 0.05, 2.2) * 0.48;
    // Nonlinear wind response: gentle in a 3-4 breeze, steep and short in a 6.
    const windFactor = Math.pow(clamp((windSpeed - 2.0) / 10.0, 0.02, 1.2), 1.45);
    const windAmp = clamp((0.04 + 0.5 * windFactor) * (0.52 + sea * 0.55), 0.035, 0.72);

    const raw: Array<[number, number, number, number, number, number]> = [
      // dirX, dirZ, amplitude, length, phase, chop
      [swellPropX, swellPropZ, swellAmp, 48, 0.0, 0.55],
      [
        swellPropX * Math.cos(0.42) - swellPropZ * Math.sin(0.42),
        swellPropX * Math.sin(0.42) + swellPropZ * Math.cos(0.42),
        swellAmp * 0.56,
        28.5,
        1.73,
        0.5,
      ],
      [windFlowX, windFlowZ, windAmp, 14.5, 0.7, 0.62],
      [
        windFlowX * Math.cos(-0.47) - windFlowZ * Math.sin(-0.47),
        windFlowX * Math.sin(-0.47) + windFlowZ * Math.cos(-0.47),
        windAmp * 0.55,
        8.6,
        2.6,
        0.62,
      ],
      [
        windFlowX * Math.cos(0.9) - windFlowZ * Math.sin(0.9),
        windFlowX * Math.sin(0.9) + windFlowZ * Math.cos(0.9),
        (0.024 + windAmp * 0.18) * (0.55 + sea * 0.45),
        4.9,
        4.1,
        0.6,
      ],
      [
        windFlowX * Math.cos(-1.05) - windFlowZ * Math.sin(-1.05),
        windFlowX * Math.sin(-1.05) + windFlowZ * Math.cos(-1.05),
        (0.012 + windAmp * 0.09) * (0.55 + sea * 0.45),
        2.7,
        5.4,
        0.55,
      ],
    ];

    this.target = raw.map(([dirX, dirZ, amplitude, length, phase, chop]) => {
      const k = TWO_PI / length;
      return {
        dirX,
        dirZ,
        amplitude,
        length,
        omega: Math.sqrt(GRAVITY * k) * 0.92,
        phase,
        chop,
      };
    });
    // First build (or a structural change) snaps straight to the new sea; later
    // changes are eased in `advance` so the surface never pops under the boat.
    if (this.components.length !== this.target.length) {
      this.components = this.target.map((c) => ({ ...c }));
    }
  }

  /**
   * Ease the live wave components towards the latest target. Called once per
   * rendered frame. Returns true while anything is still changing so the ocean
   * uniforms can be refreshed.
   */
  advance(dt: number): boolean {
    if (this.target.length === 0) return false;
    const k = 1 - Math.exp(-dt * 1.5);
    let changed = false;
    for (let i = 0; i < this.target.length; i++) {
      const c = this.components[i];
      const t = this.target[i];
      if (!c) {
        this.components[i] = { ...t };
        changed = true;
        continue;
      }
      if (Math.abs(t.amplitude - c.amplitude) > 2e-4) {
        c.amplitude += (t.amplitude - c.amplitude) * k;
        changed = true;
      }
      const dx = t.dirX - c.dirX;
      const dz = t.dirZ - c.dirZ;
      if (dx * dx + dz * dz > 1e-7) {
        c.dirX += dx * k;
        c.dirZ += dz * k;
        const l = Math.hypot(c.dirX, c.dirZ) || 1;
        c.dirX /= l;
        c.dirZ /= l;
        changed = true;
      }
      if (Math.abs(t.length - c.length) > 2e-3) {
        c.length += (t.length - c.length) * k;
        c.omega = Math.sqrt(GRAVITY * (TWO_PI / c.length)) * 0.92;
        changed = true;
      }
      if (Math.abs(t.chop - c.chop) > 2e-4) {
        c.chop += (t.chop - c.chop) * k;
        changed = true;
      }
    }
    return changed;
  }

  /** Jump straight to the current target (used after resets). */
  snap(): void {
    this.components = this.target.map((c) => ({ ...c }));
  }

  /** Raw displacement at an undisplaced horizontal coordinate. */
  private displacementAt(bx: number, bz: number, t: number): [number, number, number] {
    let dx = 0;
    let dz = 0;
    let y = 0;
    const att = harborAttenuation(bx, bz);
    for (let i = 0; i < this.components.length; i++) {
      const w = this.components[i];
      const k = TWO_PI / w.length;
      const theta = k * (w.dirX * bx + w.dirZ * bz) - w.omega * t + w.phase;
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const amp = w.amplitude * att;
      y += amp * s;
      const h = w.chop * amp * c;
      dx += w.dirX * h;
      dz += w.dirZ * h;
    }
    return [dx, dz, y];
  }

  /** Invert horizontal Gerstner displacement and return the visible surface height. */
  heightAt(x: number, z: number, t: number): number {
    let bx = x;
    let bz = z;
    for (let i = 0; i < 2; i++) {
      const [dx, dz] = this.displacementAt(bx, bz, t);
      bx = x - dx;
      bz = z - dz;
    }
    return this.displacementAt(bx, bz, t)[2];
  }

  /** Surface height plus analytic normal at a visible horizontal position. */
  sample(x: number, z: number, t: number): WaveSample {
    let bx = x;
    let bz = z;
    let dx = 0;
    let dz = 0;
    let y = 0;
    for (let iter = 0; iter < 2; iter++) {
      [dx, dz, y] = this.displacementAt(bx, bz, t);
      bx = x - dx;
      bz = z - dz;
    }
    // Final evaluation at the inverted base coordinate.
    let slopeX = 0;
    let slopeZ = 0;
    let ampSum = 0;
    y = 0;
    const att = harborAttenuation(bx, bz);
    for (let i = 0; i < this.components.length; i++) {
      const w = this.components[i];
      const k = TWO_PI / w.length;
      const theta = k * (w.dirX * bx + w.dirZ * bz) - w.omega * t + w.phase;
      const c = Math.cos(theta);
      const amp = w.amplitude * att;
      y += amp * Math.sin(theta);
      // Slope of the displaced surface is steeper than the base sine slope.
      const steep = amp * k * c;
      slopeX += w.dirX * steep;
      slopeZ += w.dirZ * steep;
      ampSum += amp;
    }
    const nx = -slopeX;
    const nz = -slopeZ;
    const len = Math.hypot(nx, 1, nz);
    return {
      height: y,
      crest: ampSum > 1e-5 ? y / ampSum : 0,
      nx: nx / len,
      ny: 1 / len,
      nz: nz / len,
      slopeX,
      slopeZ,
    };
  }

  /** Approximate significant wave height (sum of amplitudes * 2 for crest-to-trough feel). */
  significantHeight(): number {
    let sum = 0;
    for (const w of this.components) sum += w.amplitude;
    return sum * 1.6;
  }
}
