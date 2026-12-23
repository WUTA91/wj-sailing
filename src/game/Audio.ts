/**
 * Fully procedural marine soundscape (no audio downloads):
 * wind over the rig, open-sea wash, hull rush, luffing sail cloth, wave slap
 * and a few interface cues, all synthesised with the Web Audio API.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private seaGain!: GainNode;
  private rushGain!: GainNode;
  private rushFilter!: BiquadFilterNode;
  private sailGain!: GainNode;
  private slapGain!: GainNode;
  private padGain!: GainNode;

  private muted = false;
  private volume = 0.7;
  private unlocked = false;
  private smoothedLuff = 0;
  private smoothedSlap = 0;
  private slapCooldown = 0;

  get isMuted(): boolean {
    return this.muted;
  }

  get ready(): boolean {
    return this.unlocked && this.ctx?.state === 'running';
  }

  /** Create/resume the audio graph from a user gesture. */
  unlock(): void {
    if (!this.ctx) this.build();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.unlocked = true;
  }

  private makeNoiseBuffer(seconds: number, kind: 'white' | 'pink' | 'brown'): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') {
        data[i] = w * 0.55;
      } else if (kind === 'pink') {
        b0 = 0.99765 * b0 + w * 0.099;
        b1 = 0.963 * b1 + w * 0.2965;
        b2 = 0.57 * b2 + w * 1.0526;
        data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
      } else {
        last = (last + 0.02 * w) / 1.02;
        data[i] = last * 3.2;
      }
    }
    return buf;
  }

  private loopNoise(kind: 'white' | 'pink' | 'brown', seconds = 4): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.makeNoiseBuffer(seconds, kind);
    src.loop = true;
    src.start();
    return src;
  }

  private build(): void {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume * 0.62;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 20;
    comp.ratio.value = 3;
    comp.attack.value = 0.02;
    comp.release.value = 0.3;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // --- Open sea ambience ---
    this.seaGain = ctx.createGain();
    this.seaGain.gain.value = 0.45;
    const seaFilter = ctx.createBiquadFilter();
    seaFilter.type = 'lowpass';
    seaFilter.frequency.value = 520;
    const seaSrc = this.loopNoise('brown', 5);
    seaSrc.connect(seaFilter).connect(this.seaGain).connect(this.master);
    // Slow swell modulation on the wash.
    const swellLfo = ctx.createOscillator();
    swellLfo.frequency.value = 0.13;
    const swellDepth = ctx.createGain();
    swellDepth.gain.value = 0.16;
    swellLfo.connect(swellDepth).connect(this.seaGain.gain);
    swellLfo.start();

    // --- Wind in the rig ---
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 0.65;
    const windSrc = this.loopNoise('pink', 5);
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.master);
    // High whistle layer that appears in gusts.
    const whistleFilter = ctx.createBiquadFilter();
    whistleFilter.type = 'bandpass';
    whistleFilter.frequency.value = 1450;
    whistleFilter.Q.value = 2.6;
    const whistleGain = ctx.createGain();
    whistleGain.gain.value = 0.12;
    const windSrc2 = this.loopNoise('white', 3);
    windSrc2.connect(whistleFilter).connect(whistleGain).connect(this.windGain);

    // --- Hull rush as boat speed builds ---
    this.rushGain = ctx.createGain();
    this.rushGain.gain.value = 0.0;
    this.rushFilter = ctx.createBiquadFilter();
    this.rushFilter.type = 'bandpass';
    this.rushFilter.frequency.value = 750;
    this.rushFilter.Q.value = 0.55;
    const rushSrc = this.loopNoise('white', 4);
    rushSrc.connect(this.rushFilter).connect(this.rushGain).connect(this.master);

    // --- Luffing sail cloth ---
    this.sailGain = ctx.createGain();
    this.sailGain.gain.value = 0.0;
    const sailFilter = ctx.createBiquadFilter();
    sailFilter.type = 'bandpass';
    sailFilter.frequency.value = 190;
    sailFilter.Q.value = 1.1;
    const sailSrc = this.loopNoise('pink', 4);
    sailSrc.connect(sailFilter).connect(this.sailGain).connect(this.master);

    // --- Wave slap against the hull ---
    this.slapGain = ctx.createGain();
    this.slapGain.gain.value = 0;
    const slapFilter = ctx.createBiquadFilter();
    slapFilter.type = 'lowpass';
    slapFilter.frequency.value = 240;
    const slapSrc = this.loopNoise('brown', 3);
    slapSrc.connect(slapFilter).connect(this.slapGain).connect(this.master);

    // --- Soft low pad for menus / quiet moments ---
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 420;
    const freqs = [65.41, 98.0, 130.81, 196.0];
    const pads: GainNode[] = [];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = f < 100 ? 0.24 : 0.11;
      osc.connect(g).connect(padFilter);
      osc.start();
      pads.push(g);
      // gentle detune drift
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07 + Math.random() * 0.1;
      const lg = ctx.createGain();
      lg.gain.value = 0.6;
      lfo.connect(lg).connect(osc.detune);
      lfo.start();
    }
    padFilter.connect(this.padGain).connect(this.master);
    void pads;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.62, this.ctx.currentTime, 0.08);
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.62, this.ctx.currentTime, 0.06);
    }
    return this.muted;
  }

  setMuted(value: boolean): void {
    this.muted = value;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.62, this.ctx.currentTime, 0.06);
    }
  }

  /** Short synthetic interface / event cue. */
  cue(kind: 'click' | 'confirm' | 'tack' | 'splash' | 'gust' | 'aground' | 'rescue'): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(this.master);
    if (kind === 'click' || kind === 'confirm') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const base = kind === 'confirm' ? 660 : 520;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.5, now + 0.08);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.12, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (kind === 'tack') {
      // Rope / block rattle.
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(0.4, 'white');
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(900, now);
      f.frequency.exponentialRampToValueAtTime(320, now + 0.32);
      f.Q.value = 2.2;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.18, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      src.connect(f).connect(g);
      src.start(now);
    } else if (kind === 'splash' || kind === 'rescue') {
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(1.2, 'white');
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1800, now);
      f.frequency.exponentialRampToValueAtTime(280, now + 0.9);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(kind === 'splash' ? 0.24 : 0.16, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);
      src.connect(f).connect(g);
      src.start(now);
    } else if (kind === 'gust') {
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(1.8, 'pink');
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(380, now);
      f.frequency.linearRampToValueAtTime(900, now + 0.8);
      f.frequency.linearRampToValueAtTime(480, now + 1.7);
      f.Q.value = 0.8;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.12, now + 0.8);
      g.gain.linearRampToValueAtTime(0.0001, now + 1.75);
      src.connect(f).connect(g);
      src.start(now);
    } else if (kind === 'aground') {
      // Low hull thud.
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.35);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.36, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.58);
    }
  }

  /**
   * Called every rendered frame. Values are real physical quantities so the mix
   * literally follows apparent wind, boat speed and sail luffing.
   */
  update(
    dt: number,
    p: {
      appWind: number; // m/s
      boatSpeed: number; // m/s
      luffing: number; // 0..1
      gust: number; // 0..1 extra
      waveSlap: number; // 0..1 impulse
      sailing: boolean;
      time: number;
    },
  ): void {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const t = this.ctx.currentTime;
    const smooth = (param: AudioParam, value: number, tc = 0.12) => param.setTargetAtTime(value, t, tc);
    if (!p.sailing) {
      smooth(this.windGain.gain, 0.16 + 0.04 * (p.appWind / 7), 0.5);
      smooth(this.windFilter.frequency, 380 + p.appWind * 25, 0.5);
      smooth(this.seaGain.gain, 0.42, 0.5);
      smooth(this.rushGain.gain, 0.0, 0.4);
      smooth(this.sailGain.gain, p.luffing * 0.05, 0.3);
      smooth(this.slapGain.gain, 0, 0.4);
      smooth(this.padGain.gain, 0.085, 1.2);
      return;
    }
    smooth(this.padGain.gain, 0.018, 1.0);
    const windLevel = 0.08 + 0.42 * Math.min(1.25, p.appWind / 10) + 0.12 * p.gust;
    smooth(this.windGain.gain, windLevel, 0.25);
    smooth(this.windFilter.frequency, 300 + p.appWind * 58 + p.gust * 180, 0.3);
    smooth(this.seaGain.gain, 0.28 + 0.06 * p.gust, 0.4);
    // Hull rush: comes in above ~1.2 m/s, rising quickly to planing speed.
    const rush = Math.pow(Math.max(0, p.boatSpeed - 0.7) / 3.2, 1.35) * 0.44;
    smooth(this.rushGain.gain, Math.min(0.5, rush), 0.18);
    smooth(this.rushFilter.frequency, 480 + p.boatSpeed * 230, 0.2);

    // Luffing: chop the gain at ~11 Hz to mimic cloth flapping.
    this.smoothedLuff += (p.luffing - this.smoothedLuff) * (1 - Math.exp(-dt * 10));
    const flap = 0.5 + 0.5 * Math.sin(p.time * 70) * (0.5 + 0.5 * Math.sin(p.time * 23 + 1.3));
    smooth(this.sailGain.gain, this.smoothedLuff * (0.1 + 0.2 * flap) * (0.45 + 0.08 * p.appWind), 0.04);

    this.slapCooldown -= dt;
    if (p.waveSlap > 0.2 && this.slapCooldown <= 0) {
      this.slapCooldown = 0.55 + Math.random() * 0.7;
      this.smoothedSlap = Math.min(1, p.waveSlap);
    }
    this.smoothedSlap *= Math.exp(-dt * 3.4);
    smooth(this.slapGain.gain, this.smoothedSlap * 0.55, 0.06);
  }
}
