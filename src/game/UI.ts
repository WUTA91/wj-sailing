import { BOATS, BOAT_ORDER, formatBoatStats, type BoatId, type BoatSpec } from './boats/specs';
import { CAMERA_MODES, type CameraMode } from './CameraRig';
import { SEA_PRESETS, windDegToCompass } from './environment';
import { estimateSignificantWaveHeight } from './waves';
import type { Input } from './Input';
import type { AppSettings, QualitySetting, SeaSettings, TouchZone } from './settings';
import { DEFAULT_TOUCH_LAYOUT, loadTouchLayout, saveSettings, seaFromPreset } from './settings';
import { SPEED_UNITS, altUnitFor, speedNum, speedText, type SpeedUnit } from './units';

export interface HudData {
  /** Speed through water, m/s. */
  stwMs: number;
  /** Speed over ground, m/s. */
  sogMs: number;
  tws: number;
  twd: number;
  gustRatio: number;
  inGust: boolean;
  aws: number;
  awaDeg: number;
  apparentRelDeg: number;
  alphaDeg: number;
  boomDeg: number;
  targetBoomDeg: number;
  maxBoomDeg: number;
  heelDeg: number;
  luffing: number;
  inIrons: boolean;
  assistActive: boolean;
  autoTrim: boolean;
  autoCrew: boolean;
  cameraMode: CameraMode;
  headingDeg: number;
  time: number;
}

export interface UICallbacks {
  onSail: () => void;
  onPreviewBoat: (id: BoatId) => void;
  onSeaChange: (sea: SeaSettings, presetId: string | null) => void;
  onQualityChange: (q: QualitySetting) => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => boolean;
  onPauseChange: (paused: boolean) => void;
  onCameraCycle: () => void;
  onCameraReset: () => void;
  onToggleTrim: () => boolean;
  onToggleCrew: () => boolean;
  onTack: () => void;
  onPhotoToggle: () => boolean;
  onRescue: () => void;
  onBackToMenu: () => void;
  onQuit: () => void;
}

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

function pad3(n: number): string {
  return Math.round(((n % 360) + 360) % 360)
    .toString()
    .padStart(3, '0');
}

function normDeg(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

const CARDINAL: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

export class UI {
  settings: AppSettings;
  cb: UICallbacks;
  input: Input | null = null;
  isTouch = false;
  mode: 'menu' | 'sailing' = 'menu';
  photoMode = false;
  seaOpen = false;
  boatOpen = false;
  guideOpen = false;
  pauseOpen = false;
  private pausedByGuide = false;
  private pausedByPhoto = false;
  private selectedBoat: BoatId;
  autoTrim = true;
  autoCrew = true;
  private muted = false;
  private toastTimer = 0;
  private textCache = new Map<string, string>();
  private lastCompassKey = '';
  private compassCtx: CanvasRenderingContext2D;
  private compassTouchCtx: CanvasRenderingContext2D;
  private tapeCtx: CanvasRenderingContext2D;
  private rotateDismissed = false;
  joyConfigOpen = false;
  private jcDraft: { steer: TouchZone; trim: TouchZone } = loadTouchLayout(undefined);
  private jcRender: () => void = () => {};

  constructor(settings: AppSettings, callbacks: UICallbacks) {
    this.settings = settings;
    this.cb = callbacks;
    this.selectedBoat = settings.boatId;
    this.autoTrim = settings.autoTrim;
    this.autoCrew = settings.autoCrew;
    this.muted = settings.muted;
    this.isTouch =
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
      (navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
    document.body.classList.toggle('touch', this.isTouch);
    document.body.classList.toggle('manual-crew', !this.autoCrew);

    this.compassCtx = ($<HTMLCanvasElement>('compass')).getContext('2d')!;
    this.compassTouchCtx = ($<HTMLCanvasElement>('compass-touch')).getContext('2d')!;
    this.tapeCtx = ($<HTMLCanvasElement>('heading-tape')).getContext('2d')!;

    this.buildBoatCards();
    this.buildSeaPresets();
    this.bindEvents();
    this.bindJoyConfig();
    this.syncControlsFromSettings();
    this.setMenuBoat(BOATS[this.selectedBoat]);
    this.renderSeaReadout();
    this.updateMuteUI();
    window.addEventListener('resize', () => this.updateRotateHint());
    window.addEventListener('orientationchange', () => setTimeout(() => this.updateRotateHint(), 120));
  }

  attachInput(input: Input): void {
    this.input = input;
    this.bindJoysticks();
  }

  setMutedState(muted: boolean): void {
    this.muted = muted;
    this.settings.muted = muted;
    this.updateMuteUI();
  }

  /** Apply the saved (normalised) touch zones to the two zone elements. */
  private applyTouchLayout(): void {
    const layout = loadTouchLayout(this.settings.touchLayout);
    this.settings.touchLayout = layout;
    for (const key of ['steer', 'trim'] as const) {
      const z = layout[key];
      const el = key === 'steer' ? $('zone-steer') : $('zone-trim');
      el.style.left = `${z.x * 100}%`;
      el.style.top = `${z.y * 100}%`;
      el.style.width = `${z.w * 100}%`;
      el.style.height = `${z.h * 100}%`;
    }
  }

  /**
   * Floating virtual joysticks. Touching anywhere inside a zone spawns the stick
   * under the finger, so the control point is always exactly where the player put
   * their thumb - no fixed offset to fight against on different screen shapes.
   */
  private bindJoysticks(): void {
    this.applyTouchLayout();
    const zoneSteer = $('zone-steer');
    const zoneTrim = $('zone-trim');
    const floatSteer = $('float-steer');
    const floatTrim = $('float-trim');
    const steerNub = $('joy-steer-nub');
    const trimNub = $('joy-trim-nub');
    const clampP = (v: number): number => Math.max(-1, Math.min(1, v));
    const STEER_RADIUS = 46;
    const TRIM_RADIUS = 44;
    const HALF = 59; // half of the 118 px floating base

    const floatTo = (el: HTMLElement, x: number, y: number): void => {
      el.style.left = `${x - HALF}px`;
      el.style.top = `${y - HALF}px`;
    };

    // ---- Steer zone ----
    let steerPid: number | null = null;
    let steerOrigin = { x: 0, y: 0 };
    const endSteer = (e: PointerEvent): void => {
      if (e.pointerId !== steerPid) return;
      steerPid = null;
      if (this.input) this.input.touchSteer = 0;
      zoneSteer.classList.remove('active');
      floatSteer.classList.remove('active');
      steerNub.style.transform = 'translate(0px, 0px)';
    };
    zoneSteer.addEventListener('pointerdown', (e) => {
      if (!this.input || steerPid !== null) return;
      steerPid = e.pointerId;
      steerOrigin = { x: e.clientX, y: e.clientY };
      try {
        zoneSteer.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointers may not support capture */
      }
      floatTo(floatSteer, e.clientX, e.clientY);
      zoneSteer.classList.add('active');
      floatSteer.classList.add('active');
      steerNub.style.transform = 'translate(0px, 0px)';
      this.input.touchSteer = 0;
      e.preventDefault();
      e.stopPropagation();
    });
    zoneSteer.addEventListener('pointermove', (e) => {
      if (e.pointerId !== steerPid || !this.input) return;
      const dx = clampP((e.clientX - steerOrigin.x) / STEER_RADIUS);
      const dy = clampP((e.clientY - steerOrigin.y) / STEER_RADIUS);
      this.input.touchSteer = dx;
      steerNub.style.transform = `translate(${(dx * STEER_RADIUS).toFixed(1)}px, ${(dy * STEER_RADIUS * 0.32).toFixed(1)}px)`;
      e.preventDefault();
    });
    zoneSteer.addEventListener('pointerup', endSteer);
    zoneSteer.addEventListener('pointercancel', endSteer);
    zoneSteer.addEventListener('lostpointercapture', endSteer);
    zoneSteer.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---- Sheet / trim zone ----
    let trimPid: number | null = null;
    let trimOrigin = { x: 0, y: 0 };
    let trimEngaged = false;
    const endTrim = (e: PointerEvent): void => {
      if (e.pointerId !== trimPid) return;
      trimPid = null;
      trimEngaged = false;
      if (this.input) this.input.touchTrim = 0;
      zoneTrim.classList.remove('active');
      floatTrim.classList.remove('active');
      trimNub.style.transform = 'translate(0px, 0px)';
    };
    zoneTrim.addEventListener('pointerdown', (e) => {
      if (!this.input || trimPid !== null) return;
      trimPid = e.pointerId;
      trimEngaged = false;
      trimOrigin = { x: e.clientX, y: e.clientY };
      try {
        zoneTrim.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      floatTo(floatTrim, e.clientX, e.clientY);
      zoneTrim.classList.add('active');
      floatTrim.classList.add('active');
      trimNub.style.transform = 'translate(0px, 0px)';
      e.preventDefault();
      e.stopPropagation();
    });
    zoneTrim.addEventListener('pointermove', (e) => {
      if (e.pointerId !== trimPid || !this.input) return;
      const dx = clampP((e.clientX - trimOrigin.x) / TRIM_RADIUS);
      const dy = clampP((e.clientY - trimOrigin.y) / TRIM_RADIUS);
      if (this.autoTrim) {
        // Pulling the sheet with auto-trim on hands control to the sailor; the pull counts.
        if (Math.abs(dy) > 0.3) {
          const on = this.cb.onToggleTrim();
          this.autoTrim = on;
          if (!this.autoTrim) this.audioCuePick();
        }
      }
      if (!this.autoTrim) {
        if (Math.abs(dy) > 0.08) trimEngaged = true;
        this.input.touchTrim = trimEngaged ? clampP(-dy) : 0;
        trimNub.style.transform = `translate(${(dx * TRIM_RADIUS * 0.22).toFixed(1)}px, ${(dy * TRIM_RADIUS).toFixed(1)}px)`;
      } else {
        this.input.touchTrim = 0;
        trimNub.style.transform = 'translate(0px, 0px)';
      }
      e.preventDefault();
    });
    zoneTrim.addEventListener('pointerup', endTrim);
    zoneTrim.addEventListener('pointercancel', endTrim);
    zoneTrim.addEventListener('lostpointercapture', endTrim);
    zoneTrim.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---- Manual crew buttons ----
    const bindHold = (id: string, value: number): void => {
      const el = $(id);
      const set = (e: PointerEvent, on: boolean): void => {
        if (!this.input) return;
        this.input.touchCrew = on ? value : 0;
        e.preventDefault();
      };
      el.addEventListener('pointerdown', (e) => {
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        set(e, true);
      });
      el.addEventListener('pointerup', (e) => set(e, false));
      el.addEventListener('pointercancel', (e) => set(e, false));
      el.addEventListener('lostpointercapture', (e) => set(e, false));
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    bindHold('btn-hike-hard', 1);
    bindHold('btn-hike-relax', -1);
  }

  // -------------------------------------------------------------------------
  // Joystick zone editor
  // -------------------------------------------------------------------------

  private bindJoyConfig(): void {
    const stage = $('jc-stage');
    const boxes: Array<{ key: 'steer' | 'trim'; el: HTMLElement }> = [
      { key: 'steer', el: $('jc-steer') },
      { key: 'trim', el: $('jc-trim') },
    ];
    let drag: { key: 'steer' | 'trim'; mode: 'move' | 'resize'; pid: number; startX: number; startY: number; box: TouchZone; rect: DOMRect } | null = null;

    // The editable 0..1 area is inset from the stage edges so the resize handles
    // (which sit just outside each box) stay visible and grabbable.
    const PAD = 16;
    this.jcRender = (): void => {
      for (const { key, el } of boxes) {
        const z = this.jcDraft[key];
        el.style.left = `calc(${PAD}px + (100% - ${PAD * 2}px) * ${z.x})`;
        el.style.top = `calc(${PAD}px + (100% - ${PAD * 2}px) * ${z.y})`;
        el.style.width = `calc((100% - ${PAD * 2}px) * ${z.w})`;
        el.style.height = `calc((100% - ${PAD * 2}px) * ${z.h})`;
      }
    };

    for (const { key, el } of boxes) {
      el.addEventListener('pointerdown', (e) => {
        if (!this.joyConfigOpen) return;
        const target = e.target as HTMLElement;
        const mode: 'move' | 'resize' = target.dataset.handle === key ? 'resize' : 'move';
        drag = {
          key,
          mode,
          pid: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          box: { ...this.jcDraft[key] },
          rect: stage.getBoundingClientRect(),
        };
        el.classList.add('dragging');
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        e.preventDefault();
        e.stopPropagation();
      });
      el.addEventListener('pointermove', (e) => {
        if (!drag || drag.pid !== e.pointerId || drag.key !== key) return;
        const r = drag.rect;
        const dx = (e.clientX - drag.startX) / Math.max(1, r.width - 32);
        const dy = (e.clientY - drag.startY) / Math.max(1, r.height - 32);
        const b = drag.box;
        if (drag.mode === 'move') {
          const x = Math.min(1 - b.w, Math.max(0, b.x + dx));
          const y = Math.min(1 - b.h, Math.max(0, b.y + dy));
          this.jcDraft[key] = { x, y, w: b.w, h: b.h };
        } else {
          const w = Math.min(1 - b.x, Math.max(0.18, b.w + dx));
          const h = Math.min(1 - b.y, Math.max(0.22, b.h + dy));
          this.jcDraft[key] = { x: b.x, y: b.y, w, h };
        }
        this.jcRender();
        e.preventDefault();
      });
      const end = (e: PointerEvent): void => {
        if (drag && drag.pid === e.pointerId && drag.key === key) {
          drag = null;
          el.classList.remove('dragging');
        }
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
    }

    $('jc-done').addEventListener('click', () => this.closeJoyConfig());
    $('jc-reset').addEventListener('click', () => {
      this.jcDraft = { steer: { ...DEFAULT_TOUCH_LAYOUT.steer }, trim: { ...DEFAULT_TOUCH_LAYOUT.trim } };
      this.jcRender();
    });
  }

  openJoyConfig(): void {
    if (this.mode !== 'sailing') return;
    this.joyConfigOpen = true;
    this.jcDraft = loadTouchLayout(this.settings.touchLayout);
    $('joy-config').classList.remove('hidden');
    this.jcRender();
    this.cb.onPauseChange(true);
  }

  closeJoyConfig(): void {
    if (!this.joyConfigOpen) return;
    this.joyConfigOpen = false;
    this.settings.touchLayout = loadTouchLayout(this.jcDraft);
    this.applyTouchLayout();
    saveSettings(this.settings);
    $('joy-config').classList.add('hidden');
    this.input && this.input.clearPending();
    if (!this.pauseOpen) this.cb.onPauseChange(false);
  }

  private audioCuePick(): void {
    // Subtle tactile confirmation when a sheet joystick pull switches to manual trim.
    try {
      if (navigator.vibrate) navigator.vibrate(12);
    } catch {
      /* ignore */
    }
  }

  // -------------------------------------------------------------------------
  // Settings / controls
  // -------------------------------------------------------------------------

  private syncControlsFromSettings(): void {
    const s = this.settings;
    ($<HTMLSelectElement>('menu-quality')).value = s.quality;
    ($<HTMLSelectElement>('pause-quality')).value = s.quality;
    ($<HTMLSelectElement>('menu-units')).value = s.speedUnit;
    ($<HTMLSelectElement>('pause-units')).value = s.speedUnit;
    ($<HTMLInputElement>('pause-volume')).value = String(s.volume);
    this.syncSeaControls();
    this.updateMuteUI();
  }

  /** Format a speed (m/s) in the player's chosen unit, e.g. "13.2 kn". */
  fmtSpeed(ms: number, digits = 1): string {
    return speedText(ms, this.settings.speedUnit, digits);
  }

  private setSpeedUnit(unit: SpeedUnit): void {
    if (this.settings.speedUnit === unit) return;
    this.settings.speedUnit = unit;
    ($<HTMLSelectElement>('menu-units')).value = unit;
    ($<HTMLSelectElement>('pause-units')).value = unit;
    saveSettings(this.settings);
    // Rebuild everything that prints a speed.
    this.buildSeaPresets();
    this.updateSeaLabels();
    const s = this.settings.sea;
    const sig = estimateSignificantWaveHeight(s.windSpeed, s.swellM, s.seaState);
    this.updateMenuWaves(sig);
    const preset = SEA_PRESETS.find((p) => p.id === s.presetId);
    $('menu-weather-chip').textContent = `真风 ${this.fmtSpeed(s.windSpeed)} · ${windDegToCompass(s.windFromDeg)}风`;
    const seaMeta = $('menu-sea-meta');
    if (seaMeta) seaMeta.textContent = `真风 ${this.fmtSpeed(s.windSpeed)} · 涌浪 ${s.swellM.toFixed(2)} m`;
    this.textCache.clear();
  }

  private syncSeaControls(): void {
    const sea = this.settings.sea;
    ($<HTMLInputElement>('rng-wind')).value = String(sea.windSpeed);
    ($<HTMLInputElement>('rng-dir')).value = String(Math.round(sea.windFromDeg));
    ($<HTMLInputElement>('rng-swell')).value = String(sea.swellM);
    ($<HTMLInputElement>('rng-sea')).value = String(sea.seaState);
    this.updateSeaLabels();
    this.highlightPreset(sea.presetId);
  }

  private updateSeaLabels(): void {
    const sea = this.settings.sea;
    const unit = this.settings.speedUnit;
    $('val-wind').textContent = speedNum(sea.windSpeed, unit, 1);
    $('val-wind-unit').textContent = SPEED_UNITS[unit].label;
    $('val-dir').textContent = String(Math.round(sea.windFromDeg) % 360).padStart(3, '0');
    $('val-swell').textContent = sea.swellM.toFixed(2);
    $('val-sea').textContent = sea.seaState.toFixed(2);
    this.renderSeaReadout();
  }

  private highlightPreset(id: string | null): void {
    document.querySelectorAll<HTMLElement>('.sea-card').forEach((el) => {
      el.classList.toggle('active', el.dataset.preset === id);
    });
  }

  private renderSeaReadout(): void {
    const s = this.settings.sea;
    const sigWave = estimateSignificantWaveHeight(s.windSpeed, s.swellM, s.seaState);
    const whitecap = Math.round(clamp(((s.windSpeed - 4.2) / 8) * 62 + s.seaState * 32, 0, 100));
    const gustMax = s.windSpeed * (1 + s.gustiness * 0.34);
    const shift = Math.round(11.2 * s.shiftiness);
    const whitecapText = whitecap < 12 ? '零星' : whitecap < 32 ? '少量' : whitecap < 55 ? '成片' : '密集白浪';
    const items: Array<[string, string]> = [
      ['真风等级', `${windDegToCompass(s.windFromDeg)} ${this.fmtSpeed(s.windSpeed)}`],
      ['有效波高', `${sigWave.toFixed(2)} m`],
      ['白浪程度', `${whitecapText} · ${whitecap}%`],
      ['阵风上限', `约 ${this.fmtSpeed(gustMax)}`],
      ['风向摆动', `±${shift}°`],
      ['主涌浪向', `${Math.round(s.swellFromDeg)}° 外海`],
    ];
    $('sea-readout').innerHTML = items.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  }

  private updateMuteUI(): void {
    const btn = $('btn-mute-menu');
    btn.classList.toggle('muted', this.muted);
    const pauseMute = $('pause-mute');
    pauseMute.textContent = this.muted ? '声音：关' : '声音：开';
    pauseMute.classList.toggle('manual', this.muted);
  }

  private onMuteClick(): void {
    this.muted = this.cb.onToggleMute();
    this.settings.muted = this.muted;
    saveSettings(this.settings);
    this.updateMuteUI();
  }

  // -------------------------------------------------------------------------
  // Boat drawer
  // -------------------------------------------------------------------------

  private buildBoatCards(): void {
    const wrap = $('boat-cards');
    wrap.innerHTML = '';
    for (const id of BOAT_ORDER) {
      const spec = BOATS[id];
      const btn = document.createElement('button');
      btn.className = 'boat-card';
      btn.dataset.id = id;
      btn.type = 'button';
      const diffBars = Array.from({ length: 5 }, (_, i) => `<i class="${i < spec.difficulty ? 'on' : ''}"></i>`).join('');
      btn.innerHTML = `
        <div class="bc-top"><span>${spec.dinghyClass}</span><span>${spec.sailArea.toFixed(2)} m²</span></div>
        <div class="bc-name">${spec.name}</div>
        <div class="bc-tag">${spec.tagline}</div>
        <div class="bc-difficulty" title="上手难度 ${spec.difficulty}/5">${diffBars}</div>
      `;
      btn.addEventListener('click', () => {
        this.selectedBoat = id;
        this.cb.onPreviewBoat(id);
        this.highlightBoatCard(id);
        this.renderBoatDetail(BOATS[id]);
      });
      wrap.appendChild(btn);
    }
  }

  private highlightBoatCard(id: BoatId): void {
    document.querySelectorAll<HTMLElement>('.boat-card').forEach((el) => {
      el.classList.toggle('active', el.dataset.id === id);
    });
  }

  private renderBoatDetail(spec: BoatSpec): void {
    const stats = formatBoatStats(spec)
      .map(
        (s) => `
        <div class="stat-row">
          <span>${s.label}</span>
          <div class="bar"><i style="width:${s.value * 20}%"></i></div>
          <b>${s.value}</b>
        </div>`,
      )
      .join('');
    const el = $('boat-detail');
    el.innerHTML = `
      <div class="bd-desc">
        <div class="bd-title"><strong>${spec.name}</strong><em>${spec.englishName} · ${spec.sailArea} m²</em></div>
        <p>${spec.description}</p>
        <div class="bd-tags"><span>${spec.crewLabel}</span><span>${spec.rigKind}</span><span>${spec.tagline}</span></div>
      </div>
      <div class="bd-stats">${stats}</div>
      <div class="bd-specs">
        <div><span>船长 LOA</span><b>${spec.length.toFixed(2)}<em>m</em></b></div>
        <div><span>船宽 BEAM</span><b>${spec.beam.toFixed(2)}<em>m</em></b></div>
        <div><span>帆面积 SAIL</span><b>${spec.sailArea.toFixed(2)}<em>m²</em></b></div>
        <div><span>船体重量 HULL</span><b>${spec.hullWeight.toFixed(0)}<em>kg</em></b></div>
        <div><span>下水岸线</span><b style="font-size:14px">1 号岸线<em>奥帆中心</em></b></div>
        <div><span>稳向板 / 舵</span><b style="font-size:14px">${spec.rig.type === 'sprig' ? '提拉式' : '插板式'}<em>单舵</em></b></div>
      </div>
      <div class="bd-actions">
        <button class="ghost-btn" id="bd-close-btn">返回</button>
        <button class="solid-btn" id="bd-sail-btn">驾驶 ${spec.name} 从 1 号岸线启航 →</button>
      </div>
    `;
    $('bd-close-btn').addEventListener('click', () => this.closeBoats());
    $('bd-sail-btn').addEventListener('click', () => {
      this.closeBoats();
      this.cb.onSail();
    });
  }

  setMenuBoat(spec: BoatSpec): void {
    this.selectedBoat = spec.id;
    this.settings.boatId = spec.id;
    $('menu-boat-name').textContent = spec.name;
    $('menu-boat-meta').textContent = `${spec.sailArea.toFixed(2)} m² 帆面积 · ${spec.crewLabel}`;
    this.highlightBoatCard(spec.id);
    if (this.boatOpen) this.renderBoatDetail(spec);
  }

  openBoats(): void {
    this.boatOpen = true;
    $('boat-drawer').classList.remove('hidden');
    this.highlightBoatCard(this.selectedBoat);
    this.renderBoatDetail(BOATS[this.selectedBoat]);
  }

  closeBoats(): void {
    this.boatOpen = false;
    $('boat-drawer').classList.add('hidden');
  }

  // -------------------------------------------------------------------------
  // Sea drawer
  // -------------------------------------------------------------------------

  private buildSeaPresets(): void {
    const wrap = $('sea-presets');
    wrap.innerHTML = '';
    for (const p of SEA_PRESETS) {
      const btn = document.createElement('button');
      btn.className = 'sea-card';
      btn.type = 'button';
      btn.dataset.preset = p.id;
      btn.innerHTML = `<strong>${p.name}</strong><small>真风 ${this.fmtSpeed(p.windSpeed)} · 涌浪 ${p.swellM.toFixed(2)} m</small>`;
      btn.title = p.description;
      btn.addEventListener('click', () => {
        this.settings.sea = seaFromPreset(p);
        this.syncSeaControls();
        this.cb.onSeaChange(this.settings.sea, p.id);
        saveSettings(this.settings);
      });
      wrap.appendChild(btn);
    }
  }

  private onSliderChange(key: keyof SeaSettings, raw: string): void {
    const val = parseFloat(raw);
    if (!Number.isFinite(val)) return;
    (this.settings.sea as unknown as Record<string, number | null>)[key] = val;
    this.settings.sea.presetId = null;
    this.updateSeaLabels();
    this.highlightPreset(null);
    this.cb.onSeaChange(this.settings.sea, null);
    saveSettings(this.settings);
  }

  openSea(fromHud = false): void {
    this.seaOpen = true;
    const el = $('sea-drawer');
    el.classList.remove('hidden');
    el.classList.toggle('over-modal', fromHud && this.pauseOpen);
    this.syncSeaControls();
  }

  closeSea(): void {
    this.seaOpen = false;
    const el = $('sea-drawer');
    el.classList.add('hidden');
    el.classList.remove('over-modal');
  }

  toggleSea(): void {
    if (this.seaOpen) this.closeSea();
    else this.openSea(this.mode === 'sailing');
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  private bindEvents(): void {
    $('btn-sail').addEventListener('click', () => {
      this.cb.onSail();
    });
    $('btn-boats').addEventListener('click', () => this.openBoats());
    $('btn-sea').addEventListener('click', () => this.openSea(false));
    $('btn-guide').addEventListener('click', () => this.openGuide(false));
    $('btn-mute-menu').addEventListener('click', () => this.onMuteClick());
    $('btn-boats-close').addEventListener('click', () => this.closeBoats());
    $('btn-sea-close').addEventListener('click', () => this.closeSea());
    $('btn-guide-close').addEventListener('click', () => this.closeGuide());
    $('btn-guide-ok').addEventListener('click', () => this.closeGuide());

    $('menu-quality').addEventListener('change', (e) => {
      const q = (e.target as HTMLSelectElement).value as QualitySetting;
      this.settings.quality = q;
      $<HTMLSelectElement>('pause-quality').value = q;
      this.cb.onQualityChange(q);
      saveSettings(this.settings);
    });
    $('pause-quality').addEventListener('change', (e) => {
      const q = (e.target as HTMLSelectElement).value as QualitySetting;
      this.settings.quality = q;
      $<HTMLSelectElement>('menu-quality').value = q;
      this.cb.onQualityChange(q);
      saveSettings(this.settings);
    });
    $('pause-volume').addEventListener('input', (e) => {
      const v = parseFloat((e.target as HTMLInputElement).value);
      this.settings.volume = v;
      this.cb.onVolumeChange(v);
      saveSettings(this.settings);
    });
    $('pause-mute').addEventListener('click', () => this.onMuteClick());
    const onUnitChange = (e: Event): void => {
      this.setSpeedUnit((e.target as HTMLSelectElement).value as SpeedUnit);
    };
    $('menu-units').addEventListener('change', onUnitChange);
    $('pause-units').addEventListener('change', onUnitChange);
    $('btn-pause-joystick').addEventListener('click', () => this.openJoyConfig());

    $('rng-wind').addEventListener('input', (e) => this.onSliderChange('windSpeed', (e.target as HTMLInputElement).value));
    $('rng-dir').addEventListener('input', (e) => this.onSliderChange('windFromDeg', (e.target as HTMLInputElement).value));
    $('rng-swell').addEventListener('input', (e) => this.onSliderChange('swellM', (e.target as HTMLInputElement).value));
    $('rng-sea').addEventListener('input', (e) => this.onSliderChange('seaState', (e.target as HTMLInputElement).value));

    // HUD buttons.
    $('btn-hud-env').addEventListener('click', () => this.openSea(true));
    $('btn-hud-photo').addEventListener('click', () => this.cb.onPhotoToggle());
    $('btn-hud-pause').addEventListener('click', () => this.openPause());
    $('btn-cam').addEventListener('click', () => this.cb.onCameraCycle());
    $('btn-cam-reset').addEventListener('click', () => this.cb.onCameraReset());
    $('btn-tack').addEventListener('click', () => this.cb.onTack());
    $('chip-trim').addEventListener('click', () => {
      this.autoTrim = this.cb.onToggleTrim();
      this.settings.autoTrim = this.autoTrim;
      saveSettings(this.settings);
    });
    $('chip-crew').addEventListener('click', () => {
      this.autoCrew = this.cb.onToggleCrew();
      this.settings.autoCrew = this.autoCrew;
      saveSettings(this.settings);
    });

    // Pause menu.
    $('btn-resume').addEventListener('click', () => this.closePause());
    $('btn-pause-env').addEventListener('click', () => this.openSea(true));
    $('btn-pause-guide').addEventListener('click', () => this.openGuide(true));
    $('btn-pause-rescue').addEventListener('click', () => {
      this.closePause();
      this.cb.onRescue();
    });
    $('btn-pause-menu').addEventListener('click', () => {
      this.closePause();
      this.cb.onBackToMenu();
    });
    $('btn-pause-quit').addEventListener('click', () => this.cb.onQuit());

    $('btn-rotate-dismiss').addEventListener('click', () => {
      this.rotateDismissed = true;
      $('rotate-hint').classList.add('hidden');
    });

    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.mode !== 'menu') return;
      if (this.boatOpen) this.closeBoats();
      else if (this.seaOpen) this.closeSea();
      else if (this.guideOpen) this.closeGuide();
    });
  }

  // -------------------------------------------------------------------------
  // Loading / transitions
  // -------------------------------------------------------------------------

  setLoading(progress: number, text: string): void {
    const p = Math.round(clamp(progress, 0, 100));
    ($('loading-fill') as HTMLElement).style.width = `${p}%`;
    $('loading-pct').textContent = `${p}%`;
    $('loading-sub').textContent = text;
  }

  finishLoading(): void {
    const el = $('loading');
    el.classList.add('fade-out');
    window.setTimeout(() => el.classList.add('hidden'), 750);
  }

  showMenu(): void {
    this.mode = 'menu';
    this.photoMode = false;
    this.pauseOpen = false;
    this.seaOpen = false;
    this.boatOpen = false;
    this.guideOpen = false;
    this.pausedByGuide = false;
    this.pausedByPhoto = false;
    $('hud').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('guide').classList.add('hidden');
    $('sea-drawer').classList.add('hidden');
    $('boat-drawer').classList.add('hidden');
    $('rotate-hint').classList.add('hidden');
    $('joy-config').classList.add('hidden');
    this.joyConfigOpen = false;
    $('menu').classList.remove('hidden');
    document.body.classList.remove('sailing', 'photo-mode');
  }

  enterSailing(): void {
    this.mode = 'sailing';
    this.photoMode = false;
    this.pauseOpen = false;
    this.seaOpen = false;
    this.boatOpen = false;
    this.guideOpen = false;
    this.pausedByGuide = false;
    this.pausedByPhoto = false;
    this.rotateDismissed = false;
    $('menu').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('guide').classList.add('hidden');
    $('sea-drawer').classList.add('hidden');
    $('sea-drawer').classList.remove('over-modal');
    $('boat-drawer').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('hud-locked').classList.add('hidden');
    $('joy-config').classList.add('hidden');
    this.joyConfigOpen = false;
    this.applyTouchLayout();
    document.body.classList.add('sailing');
    document.body.classList.remove('photo-mode');
    this.textCache.clear();
    this.updateRotateHint();
  }

  private updateRotateHint(): void {
    const el = $('rotate-hint');
    if (this.mode !== 'sailing' || !this.isTouch || this.photoMode || this.rotateDismissed) {
      el.classList.add('hidden');
      return;
    }
    const portrait = window.innerHeight > window.innerWidth;
    const narrow = window.innerWidth <= 760;
    el.classList.toggle('hidden', !(portrait && narrow));
  }

  toast(text: string, duration = 2400, warn = false): void {
    const el = $('hud-toast');
    el.textContent = text;
    el.classList.toggle('warn', warn);
    el.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), duration);
  }

  // -------------------------------------------------------------------------
  // Pause / guide / photo
  // -------------------------------------------------------------------------

  openPause(): void {
    if (this.mode !== 'sailing' || this.pauseOpen || this.photoMode) return;
    this.pauseOpen = true;
    $('pause').classList.remove('hidden');
    this.cb.onPauseChange(true);
  }

  closePause(): void {
    if (!this.pauseOpen) return;
    this.pauseOpen = false;
    $('pause').classList.add('hidden');
    this.cb.onPauseChange(false);
  }

  openGuide(fromPause: boolean): void {
    if (this.guideOpen) return;
    this.guideOpen = true;
    this.pausedByGuide = false;
    if (this.mode === 'sailing' && !this.pauseOpen && !this.photoMode) {
      this.pausedByGuide = true;
      this.cb.onPauseChange(true);
    }
    $('guide').classList.remove('hidden');
    void fromPause;
  }

  closeGuide(): void {
    if (!this.guideOpen) return;
    this.guideOpen = false;
    $('guide').classList.add('hidden');
    this.settings.guideSeen = true;
    saveSettings(this.settings);
    if (this.pausedByGuide) {
      this.pausedByGuide = false;
      this.cb.onPauseChange(false);
    }
  }

  togglePhoto(): boolean {
    if (this.mode !== 'sailing' || this.pauseOpen) return this.photoMode;
    this.photoMode = !this.photoMode;
    document.body.classList.toggle('photo-mode', this.photoMode);
    $('hud-locked').classList.toggle('hidden', !this.photoMode);
    if (this.photoMode) this.closeSea();
    return this.photoMode;
  }

  /** Escape / Back handling priority: photo → sea → guide → pause → open pause. */
  handleEscape(): void {
    if (this.joyConfigOpen) {
      this.closeJoyConfig();
      return;
    }
    if (this.photoMode) {
      this.cb.onPhotoToggle();
      return;
    }
    if (this.seaOpen) {
      this.closeSea();
      return;
    }
    if (this.guideOpen) {
      this.closeGuide();
      return;
    }
    if (this.mode !== 'sailing') return;
    if (this.pauseOpen) this.closePause();
    else this.openPause();
  }

  setPhotoMode(on: boolean): void {
    this.photoMode = on;
    document.body.classList.toggle('photo-mode', on);
    $('hud-locked').classList.toggle('hidden', !on);
  }

  // -------------------------------------------------------------------------
  // HUD data
  // -------------------------------------------------------------------------

  updateMenuWeather(tws: number, twd: number, gustRatio: number): void {
    const chip = $('menu-weather-chip');
    const gust = gustRatio > 1.12 ? ' · 阵风' : '';
    chip.textContent = `真风 ${this.fmtSpeed(tws)} · ${windDegToCompass(twd)}风${gust}`;
    const seaName = $('menu-sea-name');
    const seaMeta = $('menu-sea-meta');
    const preset = SEA_PRESETS.find((p) => p.id === this.settings.sea.presetId);
    seaName.textContent = preset ? preset.name : '自定义海况';
    seaMeta.textContent = `真风 ${this.fmtSpeed(tws)} · 涌浪 ${this.settings.sea.swellM.toFixed(2)} m`;
  }

  updateMenuWaves(sigWave: number): void {
    const el = $('menu-sea-meta');
    const preset = SEA_PRESETS.find((p) => p.id === this.settings.sea.presetId);
    el.textContent = `${preset ? `真风 ${this.fmtSpeed(preset.windSpeed)}` : '自定义风场'} · 有效波高约 ${sigWave.toFixed(2)} m`;
  }

  private setText(id: string, text: string): void {
    if (this.textCache.get(id) === text) return;
    this.textCache.set(id, text);
    $(id).textContent = text;
  }

  private setClass(id: string, cls: string, on: boolean): void {
    const key = `${id}.${cls}`;
    if (this.textCache.get(key) === String(on)) return;
    this.textCache.set(key, String(on));
    $(id).classList.toggle(cls, on);
  }

  updateHUD(d: HudData): void {
    this.autoTrim = d.autoTrim;
    this.autoCrew = d.autoCrew;
    document.body.classList.toggle('manual-crew', !d.autoCrew);

    const unit = this.settings.speedUnit;
    const alt = altUnitFor(unit);
    this.setText('hud-speed', speedNum(d.stwMs, unit, 1));
    this.setText('hud-speed-unit', SPEED_UNITS[unit].label);
    this.setText('hud-speed-alt', `${speedNum(d.stwMs, alt, 1)} ${SPEED_UNITS[alt].label}`);
    this.setText('hud-sog', speedNum(d.sogMs, unit, 1));
    this.setText('hud-sog-unit', SPEED_UNITS[unit].label);

    this.setText('hud-tws', speedNum(d.tws, unit, 1));
    this.setText('hud-tws-unit', SPEED_UNITS[unit].label);
    this.setText('hud-tws-alt', `${speedNum(d.tws, alt, 1)} ${SPEED_UNITS[alt].label}`);
    const gustText = d.inGust && d.gustRatio > 1.09 ? `阵风 +${Math.max(1, Math.round((d.gustRatio - 1) * 100))}%` : '';
    if (this.textCache.get('hud-gust') !== gustText) {
      this.textCache.set('hud-gust', gustText);
      $('hud-gust').textContent = gustText;
    }
    // Wind direction text node + optional gust span: set via DOM once when changed.
    const twdLine = `${pad3(d.twd)}° ${windDegToCompass(d.twd)}风`;
    if (this.textCache.get('hud-twd-line') !== twdLine) {
      this.textCache.set('hud-twd-line', twdLine);
      const el = $('hud-twd');
      el.childNodes[0].nodeValue = twdLine + ' ';
    }
    this.setText('hud-aws', speedNum(d.aws, unit, 1));
    this.setText('hud-aws-unit', SPEED_UNITS[unit].label);
    this.setText('hud-awa', `${Math.round(d.awaDeg)}°`);
    this.setText('hud-alpha', `${Math.round(d.alphaDeg)}°`);
    this.setText('hud-alpha2', `${Math.round(d.alphaDeg)}°`);
    this.setText('hud-boom', `${Math.round(Math.abs(d.boomDeg))}°`);

    // Trim bar.
    const boomAbs = Math.abs(d.boomDeg);
    const fill = $('trim-fill');
    fill.style.width = `${clamp(boomAbs / 90, 0, 1) * 100}%`;
    const targetAbs = Math.abs(d.targetBoomDeg);
    const optLeft = clamp((targetAbs - 9) / 90, 0, 0.9) * 100;
    $('trim-opt').style.left = `${optLeft}%`;

    // Trim state wording.
    let trimState = '受力良好';
    let trimWarn = false;
    const atMaxSheet = boomAbs >= d.maxBoomDeg - 4;
    if (d.inIrons) {
      trimState = '顶风失速';
      trimWarn = true;
    } else if (atMaxSheet && d.awaDeg > 98) {
      trimState = '顺风满帆';
    } else if (d.autoTrim) {
      // The automatic sheet is always hunting the optimum; only flag genuine trouble.
      trimState = d.luffing > 0.5 ? '帆面抖动' : '受力良好';
      if (d.luffing > 0.5) trimWarn = true;
    } else if (d.alphaDeg < 8 && d.luffing > 0.3) {
      trimState = '帆面抖动 · 过紧';
      trimWarn = true;
    } else if (d.alphaDeg > 42 && !atMaxSheet) {
      trimState = '帆面失速 · 过松';
      trimWarn = true;
    } else if (d.luffing > 0.45 && !atMaxSheet) {
      trimState = '帆面抖动 · 过紧';
      trimWarn = true;
    } else if (d.alphaDeg < 14) {
      trimState = '偏紧';
    } else if (d.alphaDeg > 32) {
      trimState = '偏松';
    }
    this.setText('hud-trim-state', trimState);
    this.setClass('hud-trim-state', 'warn', trimWarn);

    // Mode pills.
    const trimPill = $('chip-trim');
    const trimPillText = d.autoTrim ? '自动调帆' : '手动调帆';
    if (this.textCache.get('chip-trim') !== trimPillText + d.autoTrim) {
      this.textCache.set('chip-trim', trimPillText + d.autoTrim);
      trimPill.innerHTML = `${trimPillText} <kbd>F</kbd>`;
      trimPill.classList.toggle('manual', !d.autoTrim);
    }
    const crewPill = $('chip-crew');
    const crewPillText = d.autoCrew ? '自动压舷' : '手动压舷';
    if (this.textCache.get('chip-crew') !== crewPillText + d.autoCrew) {
      this.textCache.set('chip-crew', crewPillText + d.autoCrew);
      crewPill.innerHTML = `${crewPillText} <kbd>G</kbd>`;
      crewPill.classList.toggle('manual', !d.autoCrew);
    }
    const trimJoy = $('float-trim');
    if (trimJoy.dataset.mode !== (d.autoTrim ? 'auto' : 'manual')) {
      trimJoy.dataset.mode = d.autoTrim ? 'auto' : 'manual';
    }

    // Heel indicator.
    const heel = d.heelDeg;
    const absHeel = Math.abs(heel);
    this.setText('hud-heel', `${Math.round(absHeel)}°`);
    this.setText('hud-heel-dir', absHeel < 2 ? '正浮' : heel > 0 ? '左倾' : '右倾');
    const frac = clamp(heel / 45, -1, 1) * 50;
    const hf = $('heel-fill');
    if (frac >= 0) {
      hf.style.left = `${50 - frac}%`;
      hf.style.width = `${frac}%`;
    } else {
      hf.style.left = '50%';
      hf.style.width = `${-frac}%`;
    }

    // Tack button.
    const tackBtn = $('btn-tack');
    if (this.textCache.get('tack-busy') !== String(d.assistActive)) {
      this.textCache.set('tack-busy', String(d.assistActive));
      tackBtn.classList.toggle('busy', d.assistActive);
      tackBtn.querySelector('span')!.textContent = d.assistActive ? '换舷中…' : '换舷';
    }

    // Camera labels.
    const camLabel = CAMERA_MODES.find((m) => m.id === d.cameraMode)?.label ?? '追尾';
    this.setText('hud-cam-label', camLabel);
    this.setText('btn-cam-label', camLabel);

    // Contextual hint.
    const hint = $('hud-hint');
    let hintHtml = '';
    if (!this.photoMode && !this.pauseOpen && d.inIrons && !d.assistActive) {
      hintHtml = '船头正对风眼，帆已失速：按 <b>A / D</b> 让船头偏转，或按 <b>Space / 换舷</b> 自动带出';
    }
    if (this.textCache.get('hud-hint') !== hintHtml) {
      this.textCache.set('hud-hint', hintHtml);
      hint.innerHTML = hintHtml;
      hint.classList.toggle('show', hintHtml.length > 0);
    }

    const key = `${Math.round(d.headingDeg)}|${Math.round(d.twd)}|${Math.round(d.apparentRelDeg)}|${d.inGust}`;
    if (key !== this.lastCompassKey) {
      this.lastCompassKey = key;
      if (this.isTouch) this.drawTouchCompass(d);
      else this.drawCompass(d);
      this.drawTape(d);
    }
  }

  private drawCompass(d: HudData): void {
    const ctx = this.compassCtx;
    const W = 440;
    const c = W / 2;
    const R = 164;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.translate(c, c);

    // Back glow rings.
    const glow = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.05);
    glow.addColorStop(0, 'rgba(10,32,44,0.36)');
    glow.addColorStop(0.8, 'rgba(8,24,35,0.24)');
    glow.addColorStop(1, 'rgba(8,24,35,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.08, 0, Math.PI * 2);
    ctx.fill();

    // No-go zone wedge around the true-wind source direction.
    const windRel = normDeg(d.twd - d.headingDeg);
    const noGo = (38 * Math.PI) / 180;
    const a0 = ((windRel - 38 - 90) * Math.PI) / 180;
    const a1 = ((windRel + 38 - 90) * Math.PI) / 180;
    const wedgeGrad = ctx.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
    wedgeGrad.addColorStop(0, 'rgba(255,107,61,0.02)');
    wedgeGrad.addColorStop(1, 'rgba(255,107,61,0.17)');
    ctx.fillStyle = wedgeGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, a0, a1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,122,84,0.52)';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    for (const ba of [windRel - 38, windRel + 38]) {
      const ca = ((ba - 90) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ca) * 26, Math.sin(ca) * 26);
      ctx.lineTo(Math.cos(ca) * R, Math.sin(ca) * R);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // No-go label.
    {
      const ca = ((windRel - 90) * Math.PI) / 180;
      ctx.save();
      ctx.translate(Math.cos(ca) * R * 0.73, Math.sin(ca) * R * 0.73);
      ctx.fillStyle = 'rgba(255,157,124,0.85)';
      ctx.font = '500 20px "Noto Sans SC Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('顶风禁区', 0, -11);
      ctx.font = '600 17px "Barlow Condensed", sans-serif';
      ctx.fillText('NO-GO 38°', 0, 12);
      ctx.restore();
    }

    // Dial ring.
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.5;
    for (const rr of [R * 0.68, R * 0.38]) {
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ticks + labels, rotated so the boat's heading is up.
    for (let b = 0; b < 360; b += 5) {
      const rel = normDeg(b - d.headingDeg);
      const ca = ((rel - 90) * Math.PI) / 180;
      const major = b % 30 === 0;
      const mid = b % 15 === 0;
      const inner = R - (major ? 17 : mid ? 11 : 6);
      ctx.strokeStyle = major ? 'rgba(243,238,226,0.78)' : mid ? 'rgba(243,238,226,0.46)' : 'rgba(243,238,226,0.25)';
      ctx.lineWidth = major ? 4 : mid ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ca) * inner, Math.sin(ca) * inner);
      ctx.lineTo(Math.cos(ca) * (R - 2), Math.sin(ca) * (R - 2));
      ctx.stroke();
      if (major) {
        const lr = R + 23;
        const lx = Math.cos(ca) * lr;
        const ly = Math.sin(ca) * lr;
        const card = CARDINAL[b];
        ctx.save();
        ctx.translate(lx, ly);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (card) {
          ctx.fillStyle = b === Math.round(d.headingDeg / 90) * 90 ? '#f2d192' : '#f3eee2';
          ctx.font = '700 30px "Barlow Condensed", sans-serif';
          ctx.fillText(card, 0, 0);
        } else {
          ctx.fillStyle = 'rgba(243,238,226,0.48)';
          ctx.font = '600 20px "Barlow Condensed", sans-serif';
          ctx.fillText(String(b), 0, 0);
        }
        ctx.restore();
      }
    }

    // True wind arrow (teal): where the wind comes from, pointing inward.
    {
      const ca = ((windRel - 90) * Math.PI) / 180;
      const ux = Math.cos(ca);
      const uy = Math.sin(ca);
      const rTail = R - 30;
      const rTip = R * 0.44;
      const tx = ux * rTail;
      const ty = uy * rTail;
      const px = ux * rTip;
      const py = uy * rTip;
      ctx.strokeStyle = '#74e0da';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(116,224,218,0.55)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(px + ux * 8, py + uy * 8);
      ctx.stroke();
      ctx.shadowBlur = 0;
      // Arrowhead pointing inward.
      const hx = px;
      const hy = py;
      const nx = -uy;
      const ny = ux;
      ctx.fillStyle = '#8cf0e9';
      ctx.beginPath();
      ctx.moveTo(hx - ux * 4, hy - uy * 4);
      ctx.lineTo(hx + ux * 34 + nx * 15, hy + uy * 34 + ny * 15);
      ctx.lineTo(hx + ux * 34 - nx * 15, hy + uy * 34 - ny * 15);
      ctx.closePath();
      ctx.fill();
      // Label "真风".
      const lr = R * 0.58;
      ctx.fillStyle = '#8cf0e9';
      ctx.font = '600 26px "Noto Sans SC Variable", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.save();
      ctx.translate(ux * lr + nx * 0, uy * lr);
      ctx.fillText('真风', 0, 0);
      ctx.restore();
    }

    // Apparent wind arrow (coral, thinner).
    {
      const rel = d.apparentRelDeg;
      const ca = ((rel - 90) * Math.PI) / 180;
      const ux = Math.cos(ca);
      const uy = Math.sin(ca);
      const rTail = R * 0.52;
      const rTip = R * 0.3;
      ctx.strokeStyle = 'rgba(255,140,100,0.92)';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ux * rTail, uy * rTail);
      ctx.lineTo(ux * (rTip + 8), uy * (rTip + 8));
      ctx.stroke();
      const nx = -uy;
      const ny = ux;
      ctx.fillStyle = 'rgba(255,150,112,0.96)';
      ctx.beginPath();
      ctx.moveTo(ux * rTip, uy * rTip);
      ctx.lineTo(ux * (rTip + 20) + nx * 9, uy * (rTip + 20) + ny * 9);
      ctx.lineTo(ux * (rTip + 20) - nx * 9, uy * (rTip + 20) - ny * 9);
      ctx.closePath();
      ctx.fill();
    }

    // Boat glyph (heading up).
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#f6f1e5';
    ctx.beginPath();
    ctx.moveTo(0, -46);
    ctx.quadraticCurveTo(17, -10, 13, 30);
    ctx.lineTo(0, 39);
    ctx.lineTo(-13, 30);
    ctx.quadraticCurveTo(-17, -10, 0, -46);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(7,22,31,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Sail / mast mark on the boat glyph.
    ctx.fillStyle = '#d6ae6a';
    ctx.beginPath();
    ctx.moveTo(0, -27);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d6ae6a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -29);
    ctx.lineTo(0, 21);
    ctx.stroke();

    // Heading readout below the dial.
    ctx.fillStyle = 'rgba(243,238,226,0.62)';
    ctx.font = '600 20px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`HDG ${pad3(d.headingDeg)}°  ·  TWA ${Math.abs(Math.round(windRel))}°`, 0, R + 44);
    ctx.restore();
  }

  /**
   * Compact wind map for touch screens: heading-up dial, no-go wedge, true wind
   * arrow, apparent wind arrow and the boat glyph. Kept inside #touch-controls so
   * it only shows during touch sailing.
   */
  private drawTouchCompass(d: HudData): void {
    const ctx = this.compassTouchCtx;
    const W = 300;
    const c = W / 2;
    const R = 112;
    ctx.clearRect(0, 0, W, W);
    ctx.save();
    ctx.translate(c, c);

    // Glass dial.
    const bg = ctx.createRadialGradient(0, -R * 0.25, R * 0.1, 0, 0, R * 1.04);
    bg.addColorStop(0, 'rgba(14, 40, 55, 0.78)');
    bg.addColorStop(0.8, 'rgba(6, 20, 30, 0.74)');
    bg.addColorStop(1, 'rgba(4, 14, 22, 0.5)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(0, 0, R + 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();

    const windRel = normDeg(d.twd - d.headingDeg);

    // No-go wedge around the true wind source.
    const a0 = ((windRel - 38 - 90) * Math.PI) / 180;
    const a1 = ((windRel + 38 - 90) * Math.PI) / 180;
    const wedge = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R);
    wedge.addColorStop(0, 'rgba(255,107,61,0.04)');
    wedge.addColorStop(1, 'rgba(255,107,61,0.24)');
    ctx.fillStyle = wedge;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, a0, a1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,132,96,0.66)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([6, 6]);
    for (const ba of [windRel - 38, windRel + 38]) {
      const ca = ((ba - 90) * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ca) * 28, Math.sin(ca) * 28);
      ctx.lineTo(Math.cos(ca) * R, Math.sin(ca) * R);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Ticks (45 degrees) and cardinal letters.
    const headingQuad = Math.round(d.headingDeg / 90) * 90;
    for (let b = 0; b < 360; b += 45) {
      const rel = normDeg(b - d.headingDeg);
      const ca = ((rel - 90) * Math.PI) / 180;
      const major = b % 90 === 0;
      ctx.strokeStyle = major ? 'rgba(243,238,226,0.62)' : 'rgba(243,238,226,0.34)';
      ctx.lineWidth = major ? 3.4 : 2.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ca) * (R - (major ? 2 : 3)), Math.sin(ca) * (R - (major ? 2 : 3)) - 0);
      ctx.lineTo(Math.cos(ca) * (R - (major ? 15 : 12)), Math.sin(ca) * (R - (major ? 15 : 12)));
      ctx.stroke();
      if (major) {
        const card = CARDINAL[b];
        ctx.save();
        ctx.translate(Math.cos(ca) * (R - 28), Math.sin(ca) * (R - 28));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = b === headingQuad ? '#f2d192' : '#f3eee3';
        ctx.font = '700 30px "Barlow Condensed", "Arial Narrow", sans-serif';
        ctx.fillText(card, 0, 1);
        ctx.restore();
      }
    }

    // True wind arrow (teal), pointing inward from where the wind comes.
    {
      const ca = ((windRel - 90) * Math.PI) / 180;
      const ux = Math.cos(ca);
      const uy = Math.sin(ca);
      const nx = -uy;
      const ny = ux;
      const rTail = R - 34;
      const rTip = R * 0.36;
      ctx.strokeStyle = '#74e0da';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(116,224,218,0.6)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(ux * rTail, uy * rTail);
      ctx.lineTo(ux * (rTip + 10), uy * (rTip + 10));
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#8cf0e9';
      ctx.beginPath();
      ctx.moveTo(ux * (rTip - 4), uy * (rTip - 4));
      ctx.lineTo(ux * (rTip + 32) + nx * 15, uy * (rTip + 32) + ny * 15);
      ctx.lineTo(ux * (rTip + 32) - nx * 15, uy * (rTip + 32) - ny * 15);
      ctx.closePath();
      ctx.fill();
      // Label beside the shaft.
      ctx.save();
      ctx.translate(ux * (R * 0.6) + nx * 34, uy * (R * 0.6) + ny * 34);
      ctx.fillStyle = '#9df3ee';
      ctx.font = '700 26px "Noto Sans SC Variable", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('真风', 0, 0);
      ctx.restore();
    }

    // Apparent wind arrow (coral, thinner, shorter).
    {
      const ca = ((d.apparentRelDeg - 90) * Math.PI) / 180;
      const ux = Math.cos(ca);
      const uy = Math.sin(ca);
      const nx = -uy;
      const ny = ux;
      const rTail = R * 0.5;
      const rTip = R * 0.26;
      ctx.strokeStyle = 'rgba(255,140,100,0.95)';
      ctx.lineWidth = 5.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ux * rTail, uy * rTail);
      ctx.lineTo(ux * (rTip + 8), uy * (rTip + 8));
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,150,112,0.98)';
      ctx.beginPath();
      ctx.moveTo(ux * rTip, uy * rTip);
      ctx.lineTo(ux * (rTip + 22) + nx * 10, uy * (rTip + 22) + ny * 10);
      ctx.lineTo(ux * (rTip + 22) - nx * 10, uy * (rTip + 22) - ny * 10);
      ctx.closePath();
      ctx.fill();
    }

    // Boat glyph (heading up).
    ctx.save();
    ctx.scale(0.62, 0.62);
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#f6f1e5';
    ctx.beginPath();
    ctx.moveTo(0, -46);
    ctx.quadraticCurveTo(17, -10, 13, 30);
    ctx.lineTo(0, 39);
    ctx.lineTo(-13, 30);
    ctx.quadraticCurveTo(-17, -10, 0, -46);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(7,22,31,0.5)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#d6ae6a';
    ctx.beginPath();
    ctx.moveTo(0, -27);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d6ae6a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -29);
    ctx.lineTo(0, 21);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  private drawTape(d: HudData): void {
    const ctx = this.tapeCtx;
    const W = 640;
    const H = 54;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2 + 18;
    const ppd = 4.7;
    const heading = d.headingDeg;
    // Background fade.
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(4,14,21,0)');
    g.addColorStop(0.16, 'rgba(4,14,21,0.42)');
    g.addColorStop(0.84, 'rgba(4,14,21,0.42)');
    g.addColorStop(1, 'rgba(4,14,21,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 2, W, 42);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, 46);
    ctx.clip();
    for (let b = 0; b < 360; b += 5) {
      const diff = normDeg(b - heading);
      if (Math.abs(diff) > 67) continue;
      const x = cx + diff * ppd;
      const fade = 1 - Math.pow(Math.abs(diff) / 67, 1.8);
      const major = b % 30 === 0;
      const mid = b % 15 === 0;
      ctx.strokeStyle = `rgba(243,238,226,${fade * (major ? 0.85 : mid ? 0.52 : 0.28)})`;
      ctx.lineWidth = major ? 2.8 : mid ? 2 : 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x, major ? 20 : mid ? 16 : 12);
      ctx.stroke();
      if (major && Math.abs(diff) > 11) {
        const card = CARDINAL[b];
        ctx.fillStyle = card ? `rgba(242,209,146,${fade})` : `rgba(243,238,226,${fade * 0.82})`;
        ctx.font = card ? '700 21px "Barlow Condensed", sans-serif' : '600 16px "Barlow Condensed", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(card ?? String(b), x, 32);
      }
    }
    ctx.restore();

    // Centre caret & heading pill.
    ctx.fillStyle = '#e8c07c';
    ctx.beginPath();
    ctx.moveTo(cx, 20);
    ctx.lineTo(cx - 7, 6);
    ctx.lineTo(cx + 7, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,192,124,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, 20);
    ctx.lineTo(cx, 44);
    ctx.stroke();

    const label = `${pad3(heading)}° ${windDegToCompass(heading).slice(0, 1)}`;
    ctx.font = '600 20px "Barlow Condensed", "Noto Sans SC Variable", sans-serif';
    const tw = ctx.measureText(label).width + 24;
    ctx.fillStyle = 'rgba(5,17,25,0.84)';
    ctx.fillRect(cx - tw / 2, 54, tw, 27);
    ctx.strokeStyle = 'rgba(214,174,106,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - tw / 2 + 1, 55, tw - 2, 25);
    ctx.fillStyle = '#f3eee2';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, 68);
  }
}
