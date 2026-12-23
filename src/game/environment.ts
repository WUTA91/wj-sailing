import { bearingToFromVector } from './waves';

export interface WindFieldParams {
  /** Mean true wind speed in m/s at 10 m. */
  baseSpeed: number;
  /** Mean direction the wind comes FROM, meteorological bearing (0=N, 90=E). */
  baseFromDeg: number;
  /** 0..1 strength of gusts and lulls. */
  gustiness: number;
  /** 0..1 strength of oscillating wind shifts. */
  shiftiness: number;
}

export interface WindSample {
  /** True wind speed in m/s including the current gust/lull. */
  speed: number;
  /** Direction the wind comes FROM at this instant (deg). */
  fromDeg: number;
  /** Unit vector of air flowing TOWARD (world XZ). */
  flowX: number;
  flowZ: number;
  /** Multiplicative gust ratio relative to base speed. */
  gustRatio: number;
  /** True during a noticeable gust. */
  inGust: boolean;
  /** Local wind shift in degrees relative to the mean direction. */
  shiftDeg: number;
}

export interface SeaPreset {
  id: string;
  name: string;
  shortName: string;
  description: string;
  windSpeed: number;
  windFromDeg: number;
  swellM: number;
  swellFromDeg: number;
  seaState: number;
  gustiness: number;
  shiftiness: number;
  /** Beaufort force, purely for display. */
  beaufort: number;
}

export const SEA_PRESETS: SeaPreset[] = [
  {
    id: 'gentle',
    name: '和风 · 3 级',
    shortName: '和风',
    description: '轻柔陆风，水面碎浪细密，适合熟悉操舵与调帆。',
    windSpeed: 4.2,
    windFromDeg: 30,
    swellM: 0.28,
    swellFromDeg: 160,
    seaState: 0.28,
    gustiness: 0.4,
    shiftiness: 0.55,
    beaufort: 3,
  },
  {
    id: 'classic',
    name: '奥帆好风 · 4 级',
    shortName: '好风',
    description: '浮山湾经典午后：稳定岸风、清晰涌浪，全船型都能跑出节奏。',
    windSpeed: 6.8,
    windFromDeg: 42,
    swellM: 0.5,
    swellFromDeg: 160,
    seaState: 0.55,
    gustiness: 0.78,
    shiftiness: 0.72,
    beaufort: 4,
  },
  {
    id: 'seabreeze',
    name: '午后海风 · 5 级',
    shortName: '海风',
    description: '东南海风正面吹向港口，出港需要迎风换舷，浪峰开始泛白。',
    windSpeed: 8.6,
    windFromDeg: 150,
    swellM: 0.78,
    swellFromDeg: 155,
    seaState: 0.76,
    gustiness: 0.86,
    shiftiness: 0.82,
    beaufort: 5,
  },
  {
    id: 'gale',
    name: '大风浪 · 6 级',
    shortName: '强风',
    description: '强风与一米余涌浪叠加，白浪成片，压舷与控帆缺一不可。',
    windSpeed: 11.2,
    windFromDeg: 185,
    swellM: 1.25,
    swellFromDeg: 170,
    seaState: 1.0,
    gustiness: 0.94,
    shiftiness: 0.88,
    beaufort: 6,
  },
];

/** Rich, deterministic low-frequency model of a real coastal wind field. */
export class WindField {
  params: WindFieldParams = {
    baseSpeed: 6.8,
    baseFromDeg: 42,
    gustiness: 0.78,
    shiftiness: 0.72,
  };

  setParams(p: Partial<WindFieldParams>): void {
    Object.assign(this.params, p);
  }

  sample(x: number, z: number, t: number): WindSample {
    const { baseSpeed, baseFromDeg, gustiness, shiftiness } = this.params;

    // Direction first: the mean direction plus a slow synoptic-style oscillation
    // and a small spatial wobble that drifts with the wind.
    const shift =
      shiftiness *
      (6.4 * Math.sin(t * 0.113 + 1.7) +
        3.1 * Math.sin(t * 0.307 + 0.4) +
        1.7 * Math.sin(t * 0.773 + 2.2));
    const [baseFromX, baseFromZ] = bearingToFromVector(baseFromDeg);
    const meanFlowX = -baseFromX;
    const meanFlowZ = -baseFromZ;
    const along = x * meanFlowX + z * meanFlowZ;
    const across = -x * meanFlowZ + z * meanFlowX;
    const localShift =
      1.5 * Math.sin(across * 0.006 + t * 0.05) +
      0.7 * Math.sin(along * 0.013 - across * 0.008 - t * 0.13);
    const fromDeg = ((baseFromDeg + shift + localShift) % 360 + 360) % 360;
    const [fromX, fromZ] = bearingToFromVector(fromDeg);
    const flowX = -fromX;
    const flowZ = -fromZ;

    // Gusts: a slow temporal envelope (the whole bay breathes together) plus
    // travelling gust cells that drift downwind at ~0.6 of the wind speed, so
    // puffs reach upwind marks before downwind ones instead of switching on
    // everywhere at once.
    const g1 = Math.sin(t * 0.191 + 0.8);
    const g2 = Math.sin(t * 0.433 + 2.1);
    const g3 = Math.sin(t * 0.971 + 0.37);
    const g4 = Math.sin(t * 0.071 - 0.4);
    const temporal = 0.62 * (0.55 * g1 + 0.28 * g2 + 0.17 * g3) + 0.46 * g4;
    const cellSpeed = Math.min(8.5, Math.max(1.6, 0.62 * baseSpeed));
    const k1 = 0.055;
    const k2 = 0.118;
    const cellA = Math.sin(k1 * along - k1 * cellSpeed * t + 0.9 + 0.35 * Math.sin(across * 0.021 + t * 0.07));
    const cellB = Math.sin(k2 * along - k2 * cellSpeed * 1.12 * t + 2.4 + 0.3 * Math.sin(across * 0.043 - t * 0.11));
    const cells = 0.62 * cellA + 0.38 * cellB;
    const rawG = 0.62 * temporal + 0.55 * cells;
    const g = Math.tanh(rawG * 1.22);
    const gustRatio = Math.min(1.48, Math.max(0.5, 1 + gustiness * (0.25 * g + 0.105 * Math.max(0, g) * g)));
    const speed = Math.max(0.2, baseSpeed * gustRatio);

    return {
      speed,
      fromDeg,
      flowX,
      flowZ,
      gustRatio,
      inGust: gustRatio > 1.07 && gustiness > 0.2,
      shiftDeg: shift + localShift,
    };
  }
}

export interface CurrentField {
  /** Water movement toward east (m/s). */
  east: number;
  /** Water movement toward south (m/s). */
  south: number;
}

export function windDegToCompass(deg: number): string {
  const dirs = ['北', '东北偏北', '东北', '东北偏东', '东', '东南偏东', '东南', '东南偏南', '南', '西南偏南', '西南', '西南偏西', '西', '西北偏西', '西北', '西北偏北'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}

export function windDegToArrow(deg: number): string {
  const arrows = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];
  // Meteorological wind direction: arrow points where wind is going, or source? We keep
  // a "from" arrow in the compass widget and a separate flow arrow in the HUD canvas.
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return arrows[idx];
}

export function msToKnots(v: number): number {
  return v * 1.943844;
}
