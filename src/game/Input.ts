export type GameAction =
  | 'tack'
  | 'toggleTrim'
  | 'toggleCrew'
  | 'camera'
  | 'rescue'
  | 'pause'
  | 'hud'
  | 'mute'
  | 'help'
  | 'photo'
  | 'env';

export interface InputSnapshot {
  steer: number;
  trim: number;
  crew: number;
  tackRequested: boolean;
}

/**
 * Keyboard + touch state. Menu/overlay shortcuts are emitted as one-shot actions,
 * while steering/trim/crew are polled every physics tick.
 */
export class Input {
  private keys = new Set<string>();
  touchSteer = 0;
  touchTrim = 0;
  touchCrew = 0;
  private tackQueued = false;
  onAction: (action: GameAction) => void = () => {};
  enabled = true;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private onBlur = (): void => {
    this.keys.clear();
    this.touchSteer = 0;
    this.touchTrim = 0;
    this.touchCrew = 0;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    this.keys.add(code);
    if (!this.enabled) return;
    switch (code) {
      case 'Space':
        this.tackQueued = true;
        this.onAction('tack');
        break;
      case 'KeyF':
        this.onAction('toggleTrim');
        break;
      case 'KeyG':
        this.onAction('toggleCrew');
        break;
      case 'KeyC':
      case 'KeyV':
        this.onAction('camera');
        break;
      case 'KeyR':
        this.onAction('rescue');
        break;
      case 'Escape':
        this.onAction('pause');
        break;
      case 'KeyH':
        this.onAction('hud');
        break;
      case 'KeyM':
        this.onAction('mute');
        break;
      case 'KeyI':
        this.onAction('help');
        break;
      case 'KeyP':
        this.onAction('photo');
        break;
      case 'KeyB':
        this.onAction('env');
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private axis(neg: string[], pos: string[]): number {
    let v = 0;
    if (neg.some((k) => this.keys.has(k))) v -= 1;
    if (pos.some((k) => this.keys.has(k))) v += 1;
    return v;
  }

  poll(): InputSnapshot {
    const keys = this.keys;
    let steer = this.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']) + this.touchSteer;
    let trim = this.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) + this.touchTrim; // + = sheet in
    let crew = this.axis(['KeyE'], ['KeyQ']) + this.touchCrew; // Q = hike harder, E = relax
    steer = Math.max(-1, Math.min(1, steer));
    trim = Math.max(-1, Math.min(1, trim));
    crew = Math.max(-1, Math.min(1, crew));
    const tack = this.tackQueued;
    this.tackQueued = false;
    return { steer, trim, crew, tackRequested: tack };
  }

  clearPending(): void {
    this.tackQueued = false;
  }
}
