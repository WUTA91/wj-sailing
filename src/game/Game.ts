import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { QINGDAO_VENUE } from '../config/venue';
import { AudioEngine } from './Audio';
import { BoatModel } from './boats/BoatModel';
import { BOATS, type BoatId, type BoatSpec } from './boats/specs';
import { CameraRig, type CameraMode } from './CameraRig';
import { WindField } from './environment';
import { Input, type GameAction } from './Input';
import { Ocean, SpraySystem, WakeTrail } from './Ocean';
import { SailingPhysics, compassHeadingToYaw, headingCompassDeg } from './physics';
import { resolveQuality, saveSettings, type AppSettings, type QualitySetting, type ResolvedQuality } from './settings';
import type { UI } from './UI';
import { WaveField, estimateSignificantWaveHeight, harborAttenuation } from './waves';
import { Marina } from './world/Marina';

const FIXED_DT = 1 / 120;
const SUN_DIR = new THREE.Vector3(0.628, 0.774, 0.42).normalize();
const SUN_COLOR = new THREE.Color('#ffefd6');

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => disposeMaterial(m));
    else if (mat) disposeMaterial(mat);
  });
}

function disposeMaterial(m: THREE.Material): void {
  const anyMat = m as THREE.Material & Record<string, unknown>;
  for (const key of ['map', 'emissiveMap', 'bumpMap', 'roughnessMap', 'normalMap']) {
    const tex = anyMat[key] as THREE.Texture | null | undefined;
    if (tex && typeof tex.dispose === 'function') tex.dispose();
  }
  m.dispose();
}

export class Game {
  ui: UI;
  settings: AppSettings;
  venue = QINGDAO_VENUE;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cameraRig = new CameraRig();
  camera: THREE.PerspectiveCamera;
  audio = new AudioEngine();
  input = new Input();

  waveField = new WaveField();
  windField = new WindField();
  physics: SailingPhysics;
  boat!: BoatModel;
  spec: BoatSpec;

  hdr: THREE.Texture | null = null;
  ocean!: Ocean;
  marina!: Marina;
  wake = new WakeTrail();
  spray = new SpraySystem(220);
  sunLight!: THREE.DirectionalLight;
  hemiLight!: THREE.HemisphereLight;

  mode: 'menu' | 'sailing' = 'menu';
  paused = false;
  resolvedQuality: ResolvedQuality = 'high';
  simTime = 0;
  private frameCount = 0;
  private accum = 0;
  private lastFrame = 0;
  private raf = 0;
  private started = false;
  private tackPending = false;
  private wasInGust = false;
  private lastHeave = 0;
  private impactCooldownUntil = 0;
  private dragging = false;
  private dragPointer = -1;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private tmpVec = new THREE.Vector3();
  private boundMenuWeather = 0;
  private demoStallTime = 0;

  constructor(ui: UI) {
    this.ui = ui;
    this.settings = ui.settings;
    this.resolvedQuality = resolveQuality(this.settings.quality);
    this.spec = BOATS[this.settings.boatId] ?? BOATS.ilca7;
    this.physics = new SailingPhysics(this.spec);

    const canvas = document.getElementById('gl') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.resolvedQuality !== 'low',
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = this.resolvedQuality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = true;
    this.camera = this.cameraRig.camera;
    this.scene.fog = new THREE.FogExp2(0xb8c7d3, 0.00072);

    this.audio.setVolume(this.settings.volume);
    this.audio.setMuted(this.settings.muted);

    // Environment state from settings.
    this.applySeaToFields();
    this.physics.resetAt(this.venue.startX, this.venue.startZ, this.venue.startYaw, 0);

    this.input.enabled = false;
    this.input.onAction = (a) => this.handleAction(a);
    this.ui.attachInput(this.input);

    const unlock = (): void => {
      this.audio.unlock();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 150));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.lastFrame = 0;
      } else {
        this.lastFrame = 0;
      }
    });
    this.bindPointerLook(canvas);
    this.applyRendererQuality(this.resolvedQuality);
  }

  // -------------------------------------------------------------------------
  // Initialisation
  // -------------------------------------------------------------------------

  async init(onProgress: (pct: number, text: string) => void): Promise<void> {
    const pause = (ms = 20) => new Promise<void>((r) => window.setTimeout(r, ms));
    onProgress(4, '读取浮山湾天空与海面光照…');
    await pause(30);

    const skyUrl = new URL('assets/sky/qingdao_day_4k.hdr', document.baseURI).href;
    const loader = new RGBELoader();
    this.hdr = await new Promise<THREE.Texture>((resolve, reject) => {
      loader.load(
        skyUrl,
        (tex) => resolve(tex),
        (ev) => {
          const frac = ev.total > 0 ? ev.loaded / ev.total : 0.4;
          onProgress(4 + frac * 30, '读取浮山湾天空与海面光照…');
        },
        (err) => reject(err),
      );
    });
    const hdr = this.hdr;
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    hdr.generateMipmaps = true;
    hdr.minFilter = THREE.LinearMipmapLinearFilter;
    hdr.magFilter = THREE.LinearFilter;
    hdr.wrapS = THREE.RepeatWrapping;
    hdr.wrapT = THREE.ClampToEdgeWrapping;
    hdr.needsUpdate = true;
    this.scene.background = hdr;
    this.scene.backgroundIntensity = 1.0;
    this.scene.environmentIntensity = 0.9;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envRT = pmrem.fromEquirectangular(hdr);
    this.scene.environment = envRT.texture;
    pmrem.dispose();

    onProgress(40, '生成浮山湾海面与实时风浪场…');
    await pause(30);

    // Lights.
    this.sunLight = new THREE.DirectionalLight(0xfff1dc, 2.35);
    this.sunLight.position.copy(SUN_DIR).multiplyScalar(70);
    this.sunLight.target.position.set(0, 0, 0);
    this.sunLight.castShadow = this.resolvedQuality !== 'low';
    this.sunLight.shadow.mapSize.set(this.resolvedQuality === 'high' ? 2048 : 1024, this.resolvedQuality === 'high' ? 2048 : 1024);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 160;
    this.sunLight.shadow.camera.left = -18;
    this.sunLight.shadow.camera.right = 18;
    this.sunLight.shadow.camera.top = 18;
    this.sunLight.shadow.camera.bottom = -18;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight, this.sunLight.target);
    this.hemiLight = new THREE.HemisphereLight(0xbdd9ec, 0x394852, 0.42);
    this.scene.add(this.hemiLight);

    this.ocean = new Ocean(this.waveField, hdr, this.resolvedQuality);
    this.ocean.setSun(SUN_DIR, SUN_COLOR);
    this.ocean.setHaze(new THREE.Color(0xb9c8d3), 0.00034);
    this.scene.add(this.ocean.mesh);

    this.scene.add(this.wake.mesh, this.spray.points);

    onProgress(55, '搭建青岛奥帆中心岸线与浮山湾天际线…');
    await pause(30);
    this.marina = new Marina(this.venue, this.resolvedQuality);
    this.scene.add(this.marina.group);

    onProgress(78, '整备四款帆船与帆装细节…');
    await pause(30);
    this.boat = new BoatModel(this.spec, this.resolvedQuality === 'low' ? 'low' : 'high');
    this.boat.root.rotation.order = 'YXZ';
    this.scene.add(this.boat.root);
    this.placeBoat();

    this.onResize();
    // Warm up shaders before revealing the scene.
    onProgress(92, '校准风帆受力与涌浪浮力…');
    await pause(30);
    this.update(1 / 60, true);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
    onProgress(100, '浮山湾就绪');
    await pause(60);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.lastFrame = 0;
    const loop = (now: number): void => {
      this.raf = requestAnimationFrame(loop);
      if (!this.lastFrame) this.lastFrame = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      if (!this.paused) {
        this.update(dt);
      }
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(loop);
  }

  // -------------------------------------------------------------------------
  // Sea / environment state
  // -------------------------------------------------------------------------

  private applySeaToFields(): void {
    const sea = this.settings.sea;
    this.waveField.setParameters({
      windSpeed: sea.windSpeed,
      windFromDeg: sea.windFromDeg,
      swellM: sea.swellM,
      seaState: sea.seaState,
      swellFromDeg: sea.swellFromDeg,
    });
    this.windField.setParams({
      baseSpeed: sea.windSpeed,
      baseFromDeg: sea.windFromDeg,
      gustiness: sea.gustiness,
      shiftiness: sea.shiftiness,
    });
  }

  onSeaChange(): void {
    this.applySeaToFields();
    this.ui.updateMenuWaves(estimateSignificantWaveHeight(this.settings.sea.windSpeed, this.settings.sea.swellM, this.settings.sea.seaState));
  }

  private whitecapStrength(liveWindSpeed: number): number {
    const sea = this.settings.sea;
    const w = clamp((liveWindSpeed - 3.8) / 8.6, 0, 1);
    return clamp(w * 0.74 * (0.7 + 0.3 * sea.seaState) + sea.seaState * 0.09, 0.05, 0.92);
  }

  // -------------------------------------------------------------------------
  // Mode transitions & callbacks
  // -------------------------------------------------------------------------

  /** Hero sequence: the selected boat sails a broad reach on open water behind the menu. */
  private resetMenuDemo(): void {
    this.physics.setSpec(this.spec);
    const baseFrom = this.settings.sea.windFromDeg;
    const heading = (((baseFrom + 128) % 360) + 360) % 360;
    const yaw = compassHeadingToYaw(heading);
    this.physics.resetAt(24, 285, yaw, 2.35);
    const s = this.physics.state;
    s.roll = 0.07;
    s.rollRate = 0;
    this.lastHeave = s.heave;
    this.demoStallTime = 0;
    this.wake.clear();
    this.spray.clear();
  }

  enterMenu(): void {
    this.mode = 'menu';
    this.paused = false;
    this.accum = 0;
    this.tackPending = false;
    this.dragging = false;
    this.input.enabled = false;
    this.input.clearPending();
    this.ui.showMenu();
    this.resetMenuDemo();
    this.cameraRig.snap();
    this.cameraRig.enterMenu();
    const s = this.physics.state;
    const wind = this.windField.sample(s.x, s.z, this.simTime);
    this.wasInGust = wind.inGust;
  }

  startSailing(): void {
    if (this.mode === 'sailing') return;
    this.mode = 'sailing';
    this.paused = false;
    this.accum = 0;
    this.ui.enterSailing();
    this.audio.unlock();
    this.audio.cue('confirm');
    this.physics.setSpec(this.spec);
    this.physics.resetAt(this.venue.startX, this.venue.startZ, this.venue.startYaw, 0);
    // Cast off: a gentle shove off the finger pontoon.
    const s = this.physics.state;
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    s.vx = fx * 0.55 + fz * 0.34; // starboard is (-cos yaw, sin yaw); at yaw=0 that is -X
    s.vz = fz * 0.55 - fx * 0.34;
    s.roll = 0.02;
    this.physics.debug.stw = 0.65;
    this.spray.clear();
    this.wake.clear();
    this.cameraRig.snap();
    this.cameraRig.enterSailing();
    this.input.enabled = true;
    this.input.clearPending();
    const wind = this.windField.sample(s.x, s.z, this.simTime);
    this.wasInGust = wind.inGust;
    this.lastHeave = s.heave;
    this.audio.cue('splash');
    this.ui.toast(`解缆启航 · ${this.spec.name} · 真风 ${this.ui.fmtSpeed(wind.speed)}`, 2400);
    saveSettings(this.settings);
  }

  onPauseChange(paused: boolean): void {
    this.paused = paused;
    this.input.clearPending();
    this.dragging = false;
  }

  onPreviewBoat(id: BoatId): void {
    if (id === this.spec.id) {
      this.ui.setMenuBoat(this.spec);
      return;
    }
    const spec = BOATS[id];
    if (!spec) return;
    if (this.boat) {
      this.scene.remove(this.boat.root);
      disposeObject(this.boat.root);
    }
    this.spec = spec;
    this.settings.boatId = id;
    this.boat = new BoatModel(spec, this.resolvedQuality === 'low' ? 'low' : 'high');
    this.boat.root.rotation.order = 'YXZ';
    this.scene.add(this.boat.root);
    this.resetMenuDemo();
    this.placeBoat();
    this.ui.setMenuBoat(spec);
    this.cameraRig.snap();
    this.cameraRig.enterMenu();
    this.audio.cue('click');
    saveSettings(this.settings);
  }

  rescue(): void {
    if (this.mode !== 'sailing') return;
    const s = this.physics.state;
    this.physics.resetAt(this.venue.startX, 11.0, this.venue.startYaw, 1.35);
    s.roll = 0.02;
    this.wake.clear();
    this.spray.clear();
    this.input.clearPending();
    this.accum = 0;
    this.lastHeave = s.heave;
    this.cameraRig.enterSailing();
    this.audio.cue('rescue');
    this.ui.toast('救援艇已将你拖回 1 号岸线外安全水域', 2600);
  }

  cycleCamera(): CameraMode {
    if (this.mode !== 'sailing' || this.paused) return this.cameraRig.mode;
    const mode = this.cameraRig.cycleMode();
    this.audio.cue('click');
    const names: Record<string, string> = { chase: '追尾视角', close: '近景视角', helm: '舵手视角', drone: '航拍视角' };
    this.ui.toast(names[mode] ?? '视角切换', 1200);
    return mode;
  }

  private handleAction(a: GameAction): void {
    if (this.mode !== 'sailing') return;
    switch (a) {
      case 'tack':
        if (!this.paused && !this.ui.photoMode) {
          this.tackPending = true;
          this.audio.cue('tack');
        }
        break;
      case 'camera':
        this.cycleCamera();
        break;
      case 'rescue':
        if (!this.paused) this.rescue();
        break;
      case 'pause':
        this.ui.handleEscape();
        break;
      case 'photo':
        if (!this.paused) this.ui.togglePhoto();
        break;
      case 'env':
        if (!this.paused) this.ui.toggleSea();
        break;
      case 'help':
        if (!this.paused && !this.ui.photoMode) this.ui.openGuide(false);
        break;
      case 'mute':
        this.toggleMute();
        break;
      case 'toggleTrim':
        if (!this.paused && !this.ui.photoMode) this.toggleTrim();
        break;
      case 'toggleCrew':
        if (!this.paused && !this.ui.photoMode) this.toggleCrew();
        break;
      case 'hud':
        break;
    }
  }

  private toggleMute(): void {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.settings.muted = muted;
    this.ui.setMutedState(muted);
    saveSettings(this.settings);
  }

  toggleTrim(): boolean {
    if (this.mode === 'sailing') {
      this.ui.autoTrim = !this.ui.autoTrim;
      this.settings.autoTrim = this.ui.autoTrim;
      saveSettings(this.settings);
      this.audio.cue('click');
      this.ui.toast(
        this.ui.autoTrim ? '调帆：自动 · 系统持续寻找最佳迎角' : '调帆：手动 · W / S 或右侧摇杆收紧与放松',
        1800,
      );
    }
    return this.ui.autoTrim;
  }

  toggleCrew(): boolean {
    if (this.mode === 'sailing') {
      this.ui.autoCrew = !this.ui.autoCrew;
      this.settings.autoCrew = this.ui.autoCrew;
      saveSettings(this.settings);
      this.audio.cue('click');
      this.ui.toast(
        this.ui.autoCrew ? '压舷：自动 · 水手随帆力自动探身' : '压舷：手动 · Q 压舷 / E 放松，触屏用两侧按钮',
        2000,
      );
    }
    return this.ui.autoCrew;
  }

  requestTack(): void {
    if (this.mode !== 'sailing' || this.paused || this.ui.photoMode) return;
    this.tackPending = true;
    this.audio.cue('tack');
  }

  onQualityChange(_q: QualitySetting): void {
    this.applyRendererQuality(resolveQuality(this.settings.quality));
  }

  togglePhoto(): boolean {
    if (this.mode !== 'sailing' || this.paused) return this.ui.photoMode;
    const on = this.ui.togglePhoto();
    if (on) this.audio.cue('click');
    return on;
  }

  // -------------------------------------------------------------------------
  // Renderer quality / resize / pointer controls
  // -------------------------------------------------------------------------

  private applyRendererQuality(q: ResolvedQuality): void {
    this.resolvedQuality = q;
    const dpr = window.devicePixelRatio || 1;
    const cap = q === 'high' ? 1.75 : q === 'medium' ? 1.3 : 1.0;
    this.renderer.setPixelRatio(Math.min(dpr, cap));
    const shadows = q !== 'low';
    this.renderer.shadowMap.enabled = shadows;
    if (this.sunLight) {
      this.sunLight.castShadow = shadows;
      const size = q === 'high' ? 2048 : 1024;
      if (this.sunLight.shadow.mapSize.x !== size) {
        this.sunLight.shadow.mapSize.set(size, size);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          (this.sunLight.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
        }
      }
    }
    this.onResize();
  }

  private onResize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.cameraRig.resize(w, h);
  }

  private bindPointerLook(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'sailing' || this.paused || this.ui.pauseOpen || this.ui.guideOpen) return;
      this.dragging = true;
      this.dragPointer = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointers in tests may not support capture.
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging || e.pointerId !== this.dragPointer) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      if (this.mode === 'sailing' && !this.paused) this.cameraRig.dragOrbit(dx, dy);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.dragPointer) {
        this.dragging = false;
        this.dragPointer = -1;
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('lostpointercapture', end);
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'sailing' || this.paused) return;
        e.preventDefault();
        this.cameraRig.zoomBy(e.deltaY);
      },
      { passive: false },
    );
    // Stop the browser context menu from interrupting long presses / right drags.
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // -------------------------------------------------------------------------
  // Physics boundary handling
  // -------------------------------------------------------------------------

  private resolveBounds(): void {
    const s = this.physics.state;
    const v = this.venue;
    const rad = 0.9;
    let impact = 0;
    let message = '';
    // Quay wall / shore.
    if (s.z < v.bounds.minZ) {
      const vn = s.vz;
      s.z = v.bounds.minZ;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        s.vz = -vn * 0.12;
        s.vx *= 0.86;
      }
      message = '已贴近岸壁 · 请转向离岸';
    }
    if (s.z > v.bounds.maxZ) {
      const vn = s.vz;
      s.z = v.bounds.maxZ;
      if (vn > 0) {
        impact = Math.max(impact, vn);
        s.vz = -vn * 0.2;
      }
      message = '已到自由航行区边界 · 请调头返航';
    }
    if (s.x < v.bounds.minX) {
      const vn = s.vx;
      s.x = v.bounds.minX;
      if (vn < 0) {
        impact = Math.max(impact, -vn);
        s.vx = -vn * 0.2;
      }
      message = '已到自由航行区边界 · 请调头返航';
    }
    if (s.x > v.bounds.maxX) {
      const vn = s.vx;
      s.x = v.bounds.maxX;
      if (vn > 0) {
        impact = Math.max(impact, vn);
        s.vx = -vn * 0.2;
      }
      message = '已到自由航行区边界 · 请调头返航';
    }
    // Breakwaters & shoreline rocks as capsule colliders.
    for (const c of v.colliders) {
      const abx = c.bx - c.ax;
      const abz = c.bz - c.az;
      const len2 = abx * abx + abz * abz;
      let t = len2 > 1e-6 ? ((s.x - c.ax) * abx + (s.z - c.az) * abz) / len2 : 0;
      t = clamp(t, 0, 1);
      const cx = c.ax + abx * t;
      const cz = c.az + abz * t;
      let dx = s.x - cx;
      let dz = s.z - cz;
      let dist = Math.hypot(dx, dz);
      const minD = c.radius + rad;
      if (dist < minD) {
        if (dist < 1e-4) {
          dx = 0;
          dz = 1;
          dist = 1;
        }
        const nx = dx / dist;
        const nz = dz / dist;
        s.x = cx + nx * minD;
        s.z = cz + nz * minD;
        const vn = s.vx * nx + s.vz * nz;
        if (vn < 0) {
          impact = Math.max(impact, -vn);
          s.vx -= 1.14 * vn * nx;
          s.vz -= 1.14 * vn * nz;
        }
        message = '触到防波堤 / 礁石 · 请向外侧转向';
      }
    }
    this.physics.state.grounding = impact > 0.5 ? Math.min(1, impact) : this.physics.state.grounding * 0.9;
    if (impact > 0.55 && this.simTime > this.impactCooldownUntil) {
      this.impactCooldownUntil = this.simTime + 2.4;
      this.audio.cue('aground');
      this.ui.toast(message || '擦碰 · 注意航向', 2400, true);
    }
  }

  // -------------------------------------------------------------------------
  // Frame update
  // -------------------------------------------------------------------------

  private placeBoat(): void {
    const s = this.physics.state;
    this.boat.root.position.set(s.x, s.heave, s.z);
    this.boat.root.rotation.order = 'YXZ';
    this.boat.root.rotation.set(s.wavePitch, s.yaw + Math.PI, s.roll + s.waveRoll);
  }

  private update(dt: number, initial = false): void {
    this.frameCount++;
    if (!this.marina || !this.boat || !this.ocean) return;
    this.simTime += dt;
    // Ease the sea towards any pending sea-state change before anything samples it.
    this.waveField.advance(dt);
    const s = this.physics.state;

    // Environment sample at the boat.
    const wind = this.windField.sample(s.x, s.z, this.simTime);
    const curE = this.venue.currentEast;
    const curS = this.venue.currentSouth;
    const env = { wind, currentEast: curE, currentSouth: curS, time: this.simTime, waveField: this.waveField };
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const sx = -fz;
    const sz = fx;
    const boatPos = this.tmpVec.set(s.x, s.heave, s.z);

    if (this.mode === 'menu') {
      const menuInput = { steer: 0, trim: 0, crew: 0, autoTrim: true, autoCrew: true, tackRequested: false };
      const sub = 2;
      for (let i = 0; i < sub; i++) this.physics.step(dt / sub, menuInput, env);
      const stalled = this.physics.debug.inIrons || this.physics.debug.sog < 0.55;
      this.demoStallTime = stalled ? this.demoStallTime + dt : Math.max(0, this.demoStallTime - dt * 0.6);
      if (s.z > 1020 || Math.abs(s.x) > 520 || this.demoStallTime > 2.6) {
        this.resetMenuDemo();
        this.cameraRig.snap();
        this.cameraRig.enterMenu();
      }
      const fx2 = Math.sin(s.yaw);
      const fz2 = Math.cos(s.yaw);
      const sx2 = -fz2;
      const sz2 = fx2;
      this.boat.update(s, this.simTime, wind.speed);
      this.placeBoat();
      boatPos.set(s.x, s.heave, s.z);
      this.cameraRig.updateMenu(dt, this.simTime, { boatPos, yaw: s.yaw, spec: this.spec, state: s });
      this.marina.update(this.simTime, dt, wind.flowX, wind.flowZ, wind.speed, this.waveField, this.simTime);
      const sog = Math.hypot(s.vx + curE, s.vz + curS);
      this.syncOcean(wind.speed, sog, fx2, fz2, sx2, sz2);
      this.updateShadow(s.x, s.z);
      this.updateSprayScale();
      this.wake.update(dt, this.simTime, s.x - fx2 * this.spec.length * 0.46, s.z - fz2 * this.spec.length * 0.46, fx2, fz2, sog, this.waveField, this.simTime);
      this.spray.update(dt, s.x, s.z, fx2, fz2, sx2, sz2, sog, this.spec.length, this.spec.beam, this.waveField, this.simTime, s.vx, s.vz);
      const heaveRate = (s.heave - this.lastHeave) / Math.max(dt, 1e-3);
      this.lastHeave = s.heave;
      this.audio.update(dt, {
        appWind: this.physics.debug.aws,
        boatSpeed: this.physics.debug.stw,
        luffing: s.luffing,
        gust: clamp((wind.gustRatio - 1) * 2.2, 0, 1),
        waveSlap: clamp((Math.abs(heaveRate) - 0.16) * 2.2 + sog * 0.05, 0, 1),
        sailing: true,
        time: this.simTime,
      });
      if (this.simTime > this.boundMenuWeather) {
        this.boundMenuWeather = this.simTime + 0.25;
        this.ui.updateMenuWeather(wind.speed, wind.fromDeg, wind.gustRatio);
        this.ui.updateMenuWaves(estimateSignificantWaveHeight(this.settings.sea.windSpeed, this.settings.sea.swellM, this.settings.sea.seaState));
      }
      return;
    }

    if (this.paused) return;

    // Sailing update.
    const photo = this.ui.photoMode;
    const snap = photo ? { steer: 0, trim: 0, crew: 0, tackRequested: false } : this.input.poll();
    if (photo) this.input.clearPending();
    const tackNow = snap.tackRequested || this.tackPending;
    this.tackPending = false;
    const autoTrim = this.ui.autoTrim;
    const autoCrew = this.ui.autoCrew;

    this.accum += dt;
    let steps = 0;
    while (this.accum >= FIXED_DT && steps < 9) {
      this.physics.step(
        FIXED_DT,
        {
          steer: snap.steer,
          trim: snap.trim,
          crew: snap.crew,
          autoTrim,
          autoCrew,
          tackRequested: steps === 0 ? tackNow : false,
        },
        env,
      );
      this.resolveBounds();
      this.accum -= FIXED_DT;
      steps++;
    }
    if (steps >= 9) this.accum = 0;
    if (steps === 0 && tackNow) {
      // A frame shorter than the fixed step: keep the request for the next tick.
      this.tackPending = true;
    }

    const d = this.physics.debug;
    this.boat.update(s, this.simTime, wind.speed);
    this.placeBoat();
    boatPos.set(s.x, s.heave, s.z);

    const speedWater = Math.hypot(s.vx, s.vz);
    const sog = Math.hypot(s.vx + curE, s.vz + curS);
    const sternX = s.x - fx * this.spec.length * 0.46;
    const sternZ = s.z - fz * this.spec.length * 0.46;
    this.wake.update(dt, this.simTime, sternX, sternZ, fx, fz, sog, this.waveField, this.simTime);
    this.spray.update(dt, s.x, s.z, fx, fz, sx, sz, sog, this.spec.length, this.spec.beam, this.waveField, this.simTime, s.vx, s.vz);

    this.cameraRig.updateSailing(dt, this.simTime, {
      boatPos,
      yaw: s.yaw,
      spec: this.spec,
      state: s,
      waves: this.waveField,
      waveTime: this.simTime,
    });
    this.marina.update(this.simTime, dt, wind.flowX, wind.flowZ, wind.speed, this.waveField, this.simTime);
    this.syncOcean(wind.speed, sog, fx, fz, sx, sz);
    this.updateShadow(s.x, s.z);
    this.updateSprayScale();

    // Soundscape follows the physics.
    const heaveRate = (s.heave - this.lastHeave) / Math.max(dt, 1e-3);
    this.lastHeave = s.heave;
    const waveSlap = clamp((Math.abs(heaveRate) - 0.16) * 2.4 + speedWater * 0.06, 0, 1);
    this.audio.update(dt, {
      appWind: d.aws,
      boatSpeed: d.stw,
      luffing: s.luffing,
      gust: clamp((wind.gustRatio - 1) * 2.6, 0, 1),
      waveSlap,
      sailing: true,
      time: this.simTime,
    });

    // Gust onset cue.
    if (wind.inGust && !this.wasInGust && d.stw > 0.6 && wind.gustRatio > 1.1 && !initial) {
      this.audio.cue('gust');
      this.ui.toast(`阵风 +${Math.max(1, Math.round((wind.gustRatio - 1) * 100))}% · 真风 ${this.ui.fmtSpeed(wind.speed)}`, 2000);
    }
    this.wasInGust = wind.inGust;

    // HUD.
    const heelDeg = ((s.roll + s.waveRoll) * 180) / Math.PI;
    this.ui.updateHUD({
      stwMs: d.stw,
      sogMs: sog,
      tws: wind.speed,
      twd: wind.fromDeg,
      gustRatio: wind.gustRatio,
      inGust: wind.inGust && wind.gustRatio > 1.09,
      aws: d.aws,
      awaDeg: d.awaDeg,
      apparentRelDeg: d.apparentRelDeg,
      alphaDeg: d.alphaDeg,
      boomDeg: d.boomDeg,
      targetBoomDeg: d.targetBoomDeg,
      maxBoomDeg: (this.spec.physics.maxBoom * 180) / Math.PI,
      heelDeg,
      luffing: s.luffing,
      inIrons: d.inIrons,
      assistActive: s.assistActive,
      autoTrim,
      autoCrew,
      cameraMode: this.cameraRig.mode,
      headingDeg: headingCompassDeg(s.yaw),
      time: this.simTime,
    });
  }

  private syncOcean(liveWindSpeed: number, hullSpeed: number, fx: number, fz: number, sx: number, sz: number): void {
    const wind = this.windField.sample(this.physics.state.x, this.physics.state.z, this.simTime);
    this.ocean.syncWaves(this.waveField);
    this.ocean.setWind(wind.flowX, wind.flowZ);
    // Keep the scale of hull foam relative to the local wave climate.
    this.ocean.update({
      camera: this.camera,
      time: this.simTime,
      whitecap: this.whitecapStrength(liveWindSpeed),
      hullPos: new THREE.Vector2(this.physics.state.x, this.physics.state.z),
      hullFwd: new THREE.Vector2(fx, fz),
      hullRight: new THREE.Vector2(sx, sz),
      hullDims: new THREE.Vector2(this.spec.length * 0.46, this.spec.beam * 0.46),
      hullSpeed: hullSpeed,
    });
  }

  private updateShadow(x: number, z: number): void {
    if (!this.sunLight) return;
    this.sunLight.target.position.set(x, 0.4, z);
    this.sunLight.position.set(x + SUN_DIR.x * 70, SUN_DIR.y * 70, z + SUN_DIR.z * 70);
    this.sunLight.target.updateMatrixWorld();
    // Shadow strength fades slightly in harbour light.
    void harborAttenuation;
  }

  private updateSprayScale(): void {
    const h = this.renderer.domElement.height;
    const scale = h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.spray.setPixelScale(scale);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
  }
}
