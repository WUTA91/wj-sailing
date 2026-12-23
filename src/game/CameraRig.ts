import * as THREE from 'three';
import type { BoatSpec } from './boats/specs';
import type { PhysicsState } from './physics';
import type { WaveField } from './waves';

export type CameraMode = 'chase' | 'close' | 'helm' | 'drone';

export const CAMERA_MODES: Array<{ id: CameraMode; label: string; hint: string }> = [
  { id: 'chase', label: '追尾', hint: '经典追尾视角' },
  { id: 'close', label: '近景', hint: '船尾侧后方近景' },
  { id: 'helm', label: '舵手', hint: '第一人称操舵视角' },
  { id: 'drone', label: '航拍', hint: '高位跟拍' },
];

const UP = new THREE.Vector3(0, 1, 0);
const _pos = new THREE.Vector3();
const _target = new THREE.Vector3();
const _up = new THREE.Vector3();

export class CameraRig {
  camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'chase';
  orbitYaw = 0;
  orbitPitch = 0;
  zoom = 1;

  private curPos = new THREE.Vector3(8, 4, 8);
  private curTarget = new THREE.Vector3(0, 1, 0);
  private curFov = 40;
  private curUp = new THREE.Vector3(0, 1, 0);
  private transition = 0;
  private menuBlend = 0;
  private orbitIdle = 0;
  private initialized = false;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.12, 16000);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode: CameraMode, snap = false): void {
    this.mode = mode;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.transition = snap ? 0 : 0.55;
  }

  cycleMode(): CameraMode {
    const idx = CAMERA_MODES.findIndex((m) => m.id === this.mode);
    this.setMode(CAMERA_MODES[(idx + 1) % CAMERA_MODES.length].id);
    return this.mode;
  }

  resetOrbit(): void {
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.zoom = 1;
  }

  dragOrbit(dx: number, dy: number): void {
    this.orbitYaw -= dx * 0.0052;
    this.orbitPitch = Math.max(-0.3, Math.min(0.8, this.orbitPitch + dy * 0.0038));
    this.orbitYaw = Math.max(-2.9, Math.min(2.9, this.orbitYaw));
    this.orbitIdle = 0;
  }

  zoomBy(delta: number): void {
    const factor = Math.exp(delta * 0.0011);
    this.zoom = Math.max(0.62, Math.min(1.75, this.zoom * factor));
  }

  enterMenu(): void {
    this.menuBlend = 0.8;
    this.transition = 0;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
  }

  enterSailing(): void {
    this.transition = 0.75;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.orbitIdle = 0;
    this.zoom = 1;
  }

  snap(): void {
    this.initialized = false;
  }

  /** Hero menu shot: the selected boat showing off on open water, skyline far behind. */
  updateMenu(
    dt: number,
    time: number,
    p: {
      boatPos: THREE.Vector3;
      yaw: number;
      spec?: BoatSpec;
      state?: PhysicsState;
    },
  ): void {
    const f = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    const s = new THREE.Vector3(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
    const size = p.spec ? p.spec.length / 4.7 : 1;
    const drift = Math.sin(time * 0.06) * 0.55;
    const bob = Math.sin(time * 0.11 + 0.6) * 0.16;
    // Fly ahead of the bow and to port, looking back at the boat so the city skyline
    // and the weather sit behind it like a title sequence.
    _pos.copy(p.boatPos)
      .addScaledVector(f, 17.4 * size + drift)
      .addScaledVector(s, 2.15 * size + Math.sin(time * 0.09) * 0.35)
      .add(new THREE.Vector3(0, 3.55 + bob, 0));
    _target.copy(p.boatPos)
      .addScaledVector(s, 2.35 * size)
      .addScaledVector(f, 0.4)
      .add(new THREE.Vector3(0, 2.75, 0));
    _up.copy(UP);
    this.apply(dt, _pos, _target, 36, _up, 1.25, 4);
  }

  updateSailing(
    dt: number,
    time: number,
    p: {
      boatPos: THREE.Vector3;
      yaw: number;
      spec: BoatSpec;
      state: PhysicsState;
      waves: WaveField;
      waveTime: number;
    },
  ): void {
    this.orbitIdle += dt;
    // Slowly let the orbit drift back to the default chase line after a few idle seconds.
    if (this.orbitIdle > 5.5 && this.mode !== 'drone') {
      const k = 1 - Math.exp(-dt * 1.8);
      this.orbitYaw += (0 - this.orbitYaw) * k;
      this.orbitPitch += (0 - this.orbitPitch) * k;
    }

    const { boatPos, yaw, spec, state, waves, waveTime } = p;
    const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const s = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
    const zoom = this.zoom;
    const specCam = spec.camera;
    let fov = 54;
    let upMix = 0;

    if (this.mode === 'chase') {
      const ang = yaw + Math.PI + this.orbitYaw;
      const dist = specCam.chaseDistance * zoom;
      const baseH = specCam.chaseHeight * (0.82 + 0.25 * zoom);
      const height = Math.max(0.85, baseH + this.orbitPitch * dist * 1.3);
      // Sit a touch to port of the centreline so the boat rests right of the HUD.
      const portShift = -0.62 * zoom;
      _pos.set(
        boatPos.x + Math.sin(ang) * dist + s.x * portShift,
        boatPos.y + height,
        boatPos.z + Math.cos(ang) * dist + s.z * portShift,
      );
      // Aim slightly to port (screen left) and well ahead so sea & horizon dominate.
      const left = -0.95 * zoom + Math.sin(this.orbitYaw) * 1.2;
      _target.copy(boatPos)
        .addScaledVector(f, specCam.lookAhead * 0.8)
        .addScaledVector(s, left)
        .add(new THREE.Vector3(0, 1.65 + state.heave * 0.1, 0));
      fov = 56;
    } else if (this.mode === 'close') {
      const dist = specCam.chaseDistance * 0.7 * zoom;
      const ang = yaw + Math.PI + 0.5 + this.orbitYaw;
      _pos.set(boatPos.x + Math.sin(ang) * dist, boatPos.y + specCam.chaseHeight * 0.86 + this.orbitPitch * dist, boatPos.z + Math.cos(ang) * dist);
      _target.copy(boatPos).addScaledVector(f, 0.6).add(new THREE.Vector3(0, 1.25, 0));
      fov = 47;
    } else if (this.mode === 'helm') {
      // Helm POV: seated near the windward quarter, looking forward past the mast and sail.
      const deck = this.helmDeck(spec);
      const windward = state.boomSigned >= 0 ? -1 : 1; // sail to starboard -> helm sits to port
      _pos.copy(boatPos)
        .addScaledVector(f, -0.38)
        .addScaledVector(s, windward * 0.37 + this.orbitYaw * 0.12)
        .add(new THREE.Vector3(0, deck + 1.18, 0));
      _target.copy(boatPos)
        .addScaledVector(f, 11.0)
        .addScaledVector(s, windward * 0.5 + this.orbitYaw * 3.6)
        .add(new THREE.Vector3(0, deck + 1.02 + this.orbitPitch * 4.2, 0));
      // Let the horizon tilt a little with the heel so the boat feels alive.
      const totalRoll = state.roll + state.waveRoll;
      _up.copy(UP).addScaledVector(s, -Math.sin(totalRoll) * 0.55).normalize();
      upMix = 1;
      fov = 68;
    } else {
      // Drone: slow orbiting high shot.
      const a = yaw + 0.82 + Math.sin(time * 0.045) * 0.5 + this.orbitYaw;
      const dist = 16.5 * zoom;
      const height = (9.0 + this.orbitPitch * 9) * (0.85 + 0.15 * zoom);
      _pos.set(boatPos.x + Math.sin(a) * dist, boatPos.y + height, boatPos.z + Math.cos(a) * dist);
      _target.copy(boatPos).addScaledVector(f, 1.2).add(new THREE.Vector3(0, 1.2, 0));
      fov = 43;
    }

    // Keep the lens above the water.
    const surface = waves.heightAt(_pos.x, _pos.z, waveTime);
    if (_pos.y < surface + 0.42) _pos.y = surface + 0.42;
    if (!upMix) _up.copy(UP);
    this.apply(dt, _pos, _target, fov, _up, 4.2, upMix > 0.5 ? 5 : 6);
    this.initialized = true;
  }

  private helmDeck(spec: BoatSpec): number {
    switch (spec.id) {
      case 'optimist':
        return 0.26;
      case 'topper':
        return 0.29;
      default:
        return 0.28;
    }
  }

  private apply(dt: number, pos: THREE.Vector3, target: THREE.Vector3, fov: number, up: THREE.Vector3, stiffness: number, upStiffness = 5): void {
    if (!this.initialized) {
      this.curPos.copy(pos);
      this.curTarget.copy(target);
      this.curFov = fov;
      this.curUp.copy(up);
      this.initialized = true;
    } else {
      this.transition = Math.max(0, this.transition - dt);
      const boost = this.transition > 0 ? 2.1 : 1;
      const k = 1 - Math.exp(-dt * stiffness * boost);
      const ku = 1 - Math.exp(-dt * upStiffness);
      this.curPos.lerp(pos, k);
      this.curTarget.lerp(target, k * 0.95 + 0.02);
      this.curFov += (fov - this.curFov) * k;
      this.curUp.lerp(up, ku).normalize();
    }
    this.camera.position.copy(this.curPos);
    this.camera.up.copy(this.curUp);
    this.camera.lookAt(this.curTarget);
    if (Math.abs(this.camera.fov - this.curFov) > 0.01) {
      this.camera.fov = this.curFov;
      this.camera.updateProjectionMatrix();
    }
    this.menuBlend = 0;
  }
}
