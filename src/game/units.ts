/**
 * Speed units. Sailors talk in knots, so knots are the default; programmers and
 * metric-minded crews can switch to km/h or m/s. Everything inside the physics
 * stays in SI (m/s) - this module only converts for display and slider labels.
 */

export type SpeedUnit = 'kn' | 'kmh' | 'ms';

export interface SpeedUnitDef {
  id: SpeedUnit;
  /** Short symbol printed after a number. */
  label: string;
  /** Name used in the settings dropdown. */
  name: string;
  /** m/s -> unit factor. */
  perMs: number;
}

export const SPEED_UNITS: Record<SpeedUnit, SpeedUnitDef> = {
  kn: { id: 'kn', label: 'kn', name: '节 kn', perMs: 1.943844 },
  kmh: { id: 'kmh', label: 'km/h', name: '公里/时 km/h', perMs: 3.6 },
  ms: { id: 'ms', label: 'm/s', name: '米/秒 m/s', perMs: 1 },
};

export const SPEED_UNIT_ORDER: SpeedUnit[] = ['kn', 'kmh', 'ms'];

export function toSpeedUnit(raw: unknown): SpeedUnit {
  return raw === 'kmh' || raw === 'ms' ? raw : 'kn';
}

/** Convert m/s into the chosen unit. */
export function toUnit(ms: number, unit: SpeedUnit): number {
  return ms * SPEED_UNITS[unit].perMs;
}

/** Number string (no unit symbol) for the chosen unit. */
export function speedNum(ms: number, unit: SpeedUnit, digits = 1): string {
  return toUnit(ms, unit).toFixed(digits);
}

/** Number + symbol, e.g. "13.2 kn". */
export function speedText(ms: number, unit: SpeedUnit, digits = 1): string {
  return `${speedNum(ms, unit, digits)} ${SPEED_UNITS[unit].label}`;
}

/** The alternate unit shown next to the primary read-out. */
export function altUnitFor(unit: SpeedUnit): SpeedUnit {
  return unit === 'ms' ? 'kn' : unit === 'kmh' ? 'kn' : 'ms';
}
