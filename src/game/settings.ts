import { SEA_PRESETS, type SeaPreset } from './environment';
import type { BoatId } from './boats/specs';
import { toSpeedUnit, type SpeedUnit } from './units';

export type QualitySetting = 'auto' | 'high' | 'medium' | 'low';
export type ResolvedQuality = 'high' | 'medium' | 'low';

/** A rectangular touch zone in normalised viewport coordinates (0..1, origin top-left). */
export interface TouchZone {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TouchLayout {
  steer: TouchZone;
  trim: TouchZone;
}

/** Default floating-joystick zones: steer on the left half, sheet on the right half. */
export const DEFAULT_TOUCH_LAYOUT: TouchLayout = {
  steer: { x: 0.0, y: 0.44, w: 0.45, h: 0.56 },
  trim: { x: 0.55, y: 0.44, w: 0.45, h: 0.56 },
};

function clampZone(z: TouchZone | undefined, fallback: TouchZone): TouchZone {
  if (!z || typeof z !== 'object') return { ...fallback };
  const num = (v: unknown, f: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : f);
  const w = Math.min(1, Math.max(0.16, num(z.w, fallback.w)));
  const h = Math.min(1, Math.max(0.2, num(z.h, fallback.h)));
  const x = Math.min(1 - w, Math.max(0, num(z.x, fallback.x)));
  const y = Math.min(1 - h, Math.max(0, num(z.y, fallback.y)));
  return { x, y, w, h };
}

export function loadTouchLayout(raw: Partial<TouchLayout> | undefined): TouchLayout {
  return {
    steer: clampZone(raw?.steer, DEFAULT_TOUCH_LAYOUT.steer),
    trim: clampZone(raw?.trim, DEFAULT_TOUCH_LAYOUT.trim),
  };
}

export interface SeaSettings {
  windSpeed: number;
  windFromDeg: number;
  swellM: number;
  seaState: number;
  swellFromDeg: number;
  gustiness: number;
  shiftiness: number;
  presetId: string | null;
}

export interface AppSettings {
  quality: QualitySetting;
  volume: number;
  muted: boolean;
  boatId: BoatId;
  autoTrim: boolean;
  autoCrew: boolean;
  sea: SeaSettings;
  guideSeen: boolean;
  /** Speed unit used across the HUD, menus and sea drawer (defaults to knots). */
  speedUnit: SpeedUnit;
  /** User-positioned floating joystick zones (touch devices). */
  touchLayout: TouchLayout;
}

export const SETTINGS_KEY = 'fushan-bay-sailing-v1';

export function seaFromPreset(p: SeaPreset): SeaSettings {
  return {
    windSpeed: p.windSpeed,
    windFromDeg: p.windFromDeg,
    swellM: p.swellM,
    seaState: p.seaState,
    swellFromDeg: p.swellFromDeg,
    gustiness: p.gustiness,
    shiftiness: p.shiftiness,
    presetId: p.id,
  };
}

export function defaultSettings(): AppSettings {
  const classic = SEA_PRESETS.find((p) => p.id === 'classic') ?? SEA_PRESETS[1];
  return {
    quality: 'auto',
    volume: 0.7,
    muted: false,
    boatId: 'ilca7',
    autoTrim: true,
    autoCrew: true,
    sea: seaFromPreset(classic),
    guideSeen: false,
    speedUnit: 'kn',
    touchLayout: loadTouchLayout(undefined),
  };
}

export function loadSettings(): AppSettings {
  const def = defaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const sea: SeaSettings = { ...def.sea, ...(parsed.sea ?? {}) };
    const validBoats: BoatId[] = ['optimist', 'topper', 'ilca6', 'ilca7'];
    return {
      quality: ['auto', 'high', 'medium', 'low'].includes(parsed.quality ?? '') ? (parsed.quality as QualitySetting) : def.quality,
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : def.volume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : def.muted,
      boatId: validBoats.includes(parsed.boatId as BoatId) ? (parsed.boatId as BoatId) : def.boatId,
      autoTrim: typeof parsed.autoTrim === 'boolean' ? parsed.autoTrim : def.autoTrim,
      autoCrew: typeof parsed.autoCrew === 'boolean' ? parsed.autoCrew : def.autoCrew,
      sea: {
        windSpeed: clampNum(sea.windSpeed, 2.6, 13.5, def.sea.windSpeed),
        windFromDeg: clampNum(sea.windFromDeg, 0, 359, def.sea.windFromDeg),
        swellM: clampNum(sea.swellM, 0.1, 1.8, def.sea.swellM),
        seaState: clampNum(sea.seaState, 0.15, 1.15, def.sea.seaState),
        swellFromDeg: clampNum(sea.swellFromDeg, 0, 359, def.sea.swellFromDeg),
        gustiness: clampNum(sea.gustiness, 0, 1.2, def.sea.gustiness),
        shiftiness: clampNum(sea.shiftiness, 0, 1.2, def.sea.shiftiness),
        presetId: typeof sea.presetId === 'string' ? sea.presetId : null,
      },
      guideSeen: typeof parsed.guideSeen === 'boolean' ? parsed.guideSeen : def.guideSeen,
      speedUnit: toSpeedUnit(parsed.speedUnit),
      touchLayout: loadTouchLayout(parsed.touchLayout as Partial<TouchLayout> | undefined),
    };
  } catch {
    return def;
  }
}

function clampNum(v: number, a: number, b: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : fallback;
}

export function saveSettings(s: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // Storage can be unavailable in private mode or a sandboxed WebView. Settings then
    // simply last for the current session.
  }
}

/** Decide the actual render tier once at start-up (and when the user changes it). */
export function resolveQuality(q: QualitySetting): ResolvedQuality {
  if (q !== 'auto') return q;
  const coarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  if (coarse || mem <= 4 || cores <= 4) return 'medium';
  return 'high';
}
