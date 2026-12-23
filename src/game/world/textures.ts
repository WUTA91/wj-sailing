import * as THREE from 'three';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** Speckled stone / concrete paving with cut joints. Tileable. */
export function makePavingCanvas(base = '#a9a59d', joint = '#7f7c76', seed = 3, tiles = 4): HTMLCanvasElement {
  const S = 512;
  const [c, ctx] = newCanvas(S, S);
  const rnd = mulberry32(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  const step = S / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shade = (rnd() - 0.5) * 16;
      const x = tx * step;
      const y = ty * step;
      ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 130})` : `rgba(0,0,0,${-shade / 130})`;
      ctx.fillRect(x, y, step, step);
      // Subtle weathered centre.
      const g = ctx.createRadialGradient(x + step * 0.5, y + step * 0.5, 4, x + step * 0.5, y + step * 0.5, step * 0.72);
      g.addColorStop(0, 'rgba(255,255,255,0.055)');
      g.addColorStop(1, 'rgba(0,0,0,0.07)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, step, step);
    }
  }
  // Fine aggregate speckle.
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const v = rnd();
    ctx.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.04 + rnd() * 0.09})` : `rgba(20,20,20,${0.03 + rnd() * 0.08})`;
    ctx.fillRect(x, y, 1 + rnd() * 2.2, 1 + rnd() * 2.2);
  }
  // Joints.
  ctx.strokeStyle = joint;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.75;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(S, p);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Occasional stains.
  for (let i = 0; i < 8; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const g = ctx.createRadialGradient(x, y, 1, x, y, 30 + rnd() * 60);
    g.addColorStop(0, 'rgba(35,32,28,0.10)');
    g.addColorStop(1, 'rgba(35,32,28,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 90, y - 90, 180, 180);
  }
  return c;
}

/** Cast concrete with formwork seams, tie holes and weather streaks. */
export function makeConcreteCanvas(seed = 7): HTMLCanvasElement {
  const S = 512;
  const [c, ctx] = newCanvas(S, S);
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#9d9b96';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 160; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 20 + rnd() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rnd() > 0.5;
    g.addColorStop(0, light ? 'rgba(255,255,255,0.08)' : 'rgba(20,20,20,0.09)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Vertical drip stains.
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S;
    const len = 40 + rnd() * 260;
    const g = ctx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, 'rgba(28,30,28,0.25)');
    g.addColorStop(1, 'rgba(28,30,28,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, rnd() * S * 0.4, 2 + rnd() * 6, len);
  }
  // Formwork seams and tie holes.
  ctx.strokeStyle = 'rgba(40,42,40,0.35)';
  ctx.lineWidth = 2;
  for (const y of [0, 256, 512]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(256, 0);
  ctx.lineTo(256, S);
  ctx.stroke();
  ctx.fillStyle = 'rgba(35,35,35,0.45)';
  for (const x of [70, 194, 318, 442]) {
    for (const y of [70, 194, 318, 442]) {
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  return c;
}

export interface FacadeStyle {
  canvas: HTMLCanvasElement;
  cols: number;
  rows: number;
  bayW: number;
  floorH: number;
}

/**
 * Window-grid facade tile. Each canvas contains `cols` bays x `rows` floors so
 * textures can be repeated per building at a realistic window scale.
 */
export function makeFacadeStyle(
  kind: 'glassBlue' | 'glassTeal' | 'glassDark' | 'officeWhite' | 'residentialWarm' | 'residentialCool',
  seed = 1,
): FacadeStyle {
  const cols = 4;
  const rows = 6;
  const cw = 128;
  const ch = 128;
  const W = cols * cw;
  const H = rows * ch;
  const [canvas, ctx] = newCanvas(W, H);
  const rnd = mulberry32(seed);
  const palettes: Record<string, { frame: string; wall: string; glassA: string; glassB: string; glassC: string; slab: string; curtain: boolean }> = {
    glassBlue: { frame: '#22313f', wall: '#31485c', glassA: '#a9c7df', glassB: '#567f9f', glassC: '#243f5b', slab: '#3b4c5c', curtain: true },
    glassTeal: { frame: '#1d343b', wall: '#2e4b53', glassA: '#a3d3d2', glassB: '#4c8d95', glassC: '#214955', slab: '#38535a', curtain: true },
    glassDark: { frame: '#141d26', wall: '#1d2c3a', glassA: '#87a8c2', glassB: '#3e5c78', glassC: '#152838', slab: '#263746', curtain: true },
    officeWhite: { frame: '#6d747a', wall: '#d7d9d6', glassA: '#9dbfd9', glassB: '#547793', glassC: '#294359', slab: '#b8bcba', curtain: false },
    residentialWarm: { frame: '#746f66', wall: '#c9bfae', glassA: '#a4bed0', glassB: '#5e7c93', glassC: '#34495d', slab: '#b3a898', curtain: false },
    residentialCool: { frame: '#677077', wall: '#cfd5d7', glassA: '#a8c5da', glassB: '#5b7d98', glassC: '#314b62', slab: '#b5bdc2', curtain: false },
  };
  const p = palettes[kind];
  ctx.fillStyle = p.wall;
  ctx.fillRect(0, 0, W, H);

  for (let r = 0; r < rows; r++) {
    for (let c0 = 0; c0 < cols; c0++) {
      const x = c0 * cw;
      const y = r * ch;
      // Wall panel shading per bay.
      ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${0.015 + rnd() * 0.025})`;
      ctx.fillRect(x, y, cw, ch);

      let wx: number, wy: number, ww: number, wh: number;
      if (p.curtain) {
        wx = x + 5;
        wy = y + 8;
        ww = cw - 10;
        wh = ch - 16;
      } else if (kind === 'officeWhite') {
        wx = x + 12;
        wy = y + 20;
        ww = cw - 24;
        wh = ch - 44;
      } else {
        // Residential punched windows with a balcony slab.
        wx = x + 22 + (c0 % 2 === 0 ? 0 : 2);
        wy = y + 24;
        ww = cw - 46;
        wh = ch - 52;
      }
      // Glass: vertical sky reflection gradient plus random curtain/blind tint.
      const g = ctx.createLinearGradient(wx, wy, wx + ww * 0.15, wy + wh);
      g.addColorStop(0, p.glassA);
      g.addColorStop(0.45, p.glassB);
      g.addColorStop(1, p.glassC);
      ctx.fillStyle = g;
      ctx.fillRect(wx, wy, ww, wh);
      const bright = rnd();
      if (bright > 0.72) {
        ctx.fillStyle = `rgba(255,255,255,${0.10 + rnd() * 0.16})`;
        ctx.fillRect(wx, wy, ww, wh * (0.18 + rnd() * 0.35));
      } else if (bright < 0.25) {
        ctx.fillStyle = 'rgba(10,18,26,0.24)';
        ctx.fillRect(wx, wy, ww, wh);
      }
      // Diagonal sky reflection band.
      ctx.save();
      ctx.beginPath();
      ctx.rect(wx, wy, ww, wh);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(wx + ww * (0.1 + rnd() * 0.4), wy);
      ctx.lineTo(wx + ww * (0.35 + rnd() * 0.4), wy);
      ctx.lineTo(wx + ww * 0.1, wy + wh);
      ctx.lineTo(wx - ww * 0.15, wy + wh);
      ctx.closePath();
      ctx.fill();
      // A few interior ceiling lights.
      if (rnd() > 0.62) {
        ctx.fillStyle = 'rgba(255,236,190,0.35)';
        ctx.fillRect(wx + ww * 0.15, wy + wh * 0.1, ww * (0.15 + rnd() * 0.4), 3);
      }
      ctx.restore();
      // Glazing bars.
      ctx.strokeStyle = p.frame;
      ctx.lineWidth = p.curtain ? 3 : 5;
      ctx.strokeRect(wx, wy, ww, wh);
      ctx.lineWidth = 2;
      if (p.curtain) {
        ctx.beginPath();
        ctx.moveTo(wx + ww / 2, wy);
        ctx.lineTo(wx + ww / 2, wy + wh);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(wx + ww / 2, wy);
        ctx.lineTo(wx + ww / 2, wy + wh);
        ctx.stroke();
        // Sill.
        ctx.fillStyle = p.slab;
        ctx.fillRect(wx - 5, wy + wh, ww + 10, 6);
        if (kind.startsWith('residential')) {
          // Balcony slab and rail.
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          ctx.fillRect(x + 10, y + ch - 34, cw - 20, 6);
          ctx.strokeStyle = 'rgba(40,45,50,0.45)';
          ctx.lineWidth = 2;
          for (let k = 0; k <= 8; k++) {
            const bx = x + 12 + (k / 8) * (cw - 24);
            ctx.beginPath();
            ctx.moveTo(bx, y + ch - 34);
            ctx.lineTo(bx, y + ch - 16);
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.moveTo(x + 12, y + ch - 16);
          ctx.lineTo(x + cw - 12, y + ch - 16);
          ctx.stroke();
        }
      }
    }
    // Floor slab band.
    ctx.fillStyle = p.slab;
    ctx.fillRect(0, r * ch, W, p.curtain ? 7 : 10);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(0, r * ch, W, 2);
    // Vertical structural piers.
    ctx.fillStyle = p.slab;
    for (let c0 = 0; c0 <= cols; c0++) {
      const width = p.curtain ? 5 : 11;
      ctx.fillRect(c0 * cw - width / 2, r * ch, width, ch);
    }
  }
  // Overall grime and rain streaks.
  for (let i = 0; i < 40; i++) {
    const x = rnd() * W;
    const g = ctx.createLinearGradient(0, 0, 0, 160);
    g.addColorStop(0, 'rgba(20,25,30,0.13)');
    g.addColorStop(1, 'rgba(20,25,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, rnd() * H, 3 + rnd() * 10, 160);
  }
  return { canvas, cols, rows, bayW: 2.5, floorH: 3.6 };
}

export interface SignOptions {
  width?: number;
  height?: number;
  bg?: string;
  border?: string;
  title: string;
  subtitle?: string;
  small?: string;
  titleColor?: string;
  subtitleColor?: string;
  accent?: string;
  serif?: boolean;
}

/** Renders a crisp Chinese / English venue sign. */
export function makeSignCanvas(opts: SignOptions): HTMLCanvasElement {
  const W = opts.width ?? 1024;
  const H = opts.height ?? 256;
  const [canvas, ctx] = newCanvas(W, H);
  ctx.fillStyle = opts.bg ?? '#0c2a45';
  ctx.fillRect(0, 0, W, H);
  // Subtle gradient & border.
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0.08)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = Math.max(4, H * 0.025);
    ctx.strokeRect(ctx.lineWidth / 2 + 6, ctx.lineWidth / 2 + 6, W - ctx.lineWidth - 12, H - ctx.lineWidth - 12);
  }
  const hasSub = !!opts.subtitle;
  const hasSmall = !!opts.small;
  const maxTextW = W - H * 0.16;
  const fit = (size: number, weight: number, family: string, text: string, min = 12): number => {
    let s = size;
    ctx.font = `${weight} ${s}px ${family}`;
    while (ctx.measureText(text).width > maxTextW && s > min) {
      s *= 0.955;
      ctx.font = `${weight} ${Math.round(s)}px ${family}`;
    }
    return Math.round(s);
  };
  const titleFamily = `"${opts.serif ? 'Noto Serif SC Variable' : 'Noto Sans SC Variable'}", "Microsoft YaHei", sans-serif`;
  const titleSize = fit(Math.round(H * (hasSub ? 0.46 : 0.56)), opts.serif ? 800 : 700, titleFamily, opts.title);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.titleColor ?? '#f6f2e8';
  ctx.font = `${opts.serif ? 800 : 700} ${titleSize}px ${titleFamily}`;
  const titleY = hasSub ? H * 0.4 : H * (hasSmall ? 0.4 : 0.52);
  ctx.fillText(opts.title, W / 2, titleY);
  if (opts.accent) {
    ctx.fillStyle = opts.accent;
    const lineW = W * 0.14;
    ctx.fillRect(W / 2 - lineW / 2, titleY + titleSize * 0.52, lineW, Math.max(3, H * 0.015));
  }
  if (hasSub) {
    ctx.fillStyle = opts.subtitleColor ?? '#e3c88a';
    const subSize = fit(Math.round(H * 0.17), 600, '"Barlow Condensed", "Arial Narrow", sans-serif', opts.subtitle!);
    ctx.font = `600 ${subSize}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.fillText(opts.subtitle!, W / 2, H * 0.73);
  }
  if (hasSmall) {
    ctx.fillStyle = opts.subtitleColor ?? 'rgba(255,255,255,0.82)';
    const smallSize = fit(Math.round(H * 0.12), 500, '"Noto Sans SC Variable", "Microsoft YaHei", sans-serif', opts.small!);
    ctx.font = `500 ${smallSize}px "Noto Sans SC Variable", "Microsoft YaHei", sans-serif`;
    ctx.fillText(opts.small!, W / 2, H * 0.86);
  }
  return canvas;
}

/** National / event flags. */
export function makeFlagCanvas(kind: 'china' | 'event' | 'signal'): HTMLCanvasElement {
  const [c, ctx] = newCanvas(256, 160);
  if (kind === 'china') {
    ctx.fillStyle = '#d8261c';
    ctx.fillRect(0, 0, 256, 160);
    const star = (cx: number, cy: number, r: number, rot = 0) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r : r * 0.38;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fillStyle = '#ffe14a';
      ctx.fill();
      ctx.restore();
    };
    star(46, 40, 28);
    star(92, 18, 9, 0.5);
    star(112, 44, 9, 0.9);
    star(112, 78, 9, 0.2);
    star(92, 104, 9, -0.4);
  } else if (kind === 'event') {
    ctx.fillStyle = '#0b5e86';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(128, 22);
    ctx.lineTo(160, 122);
    ctx.lineTo(112, 84);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f1bf4d';
    ctx.beginPath();
    ctx.moveTo(140, 30);
    ctx.lineTo(174, 122);
    ctx.lineTo(152, 122);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(40, 128, 176, 5);
  } else {
    // International code flag "O" (man overboard) style red/yellow diagonal.
    ctx.fillStyle = '#d12c2c';
    ctx.fillRect(0, 0, 128, 160);
    ctx.fillStyle = '#f2c230';
    ctx.fillRect(128, 0, 128, 160);
    ctx.fillStyle = '#d12c2c';
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(256, 160);
    ctx.lineTo(256, 0);
    ctx.closePath();
    ctx.fill();
  }
  return c;
}

/** Soft radial shadow blob used under objects. */
export function makeRadialAlphaCanvas(inner = 'rgba(0,0,0,0.55)', outer = 'rgba(0,0,0,0)'): HTMLCanvasElement {
  const [c, ctx] = newCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return c;
}

/** Small brushed-metal / non-slip textures. */
export function makeTreadPlateCanvas(): HTMLCanvasElement {
  const [c, ctx] = newCanvas(256, 256);
  ctx.fillStyle = '#8b9296';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 3;
  for (let i = -256; i < 512; i += 22) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 70, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i + 70, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 500; i++) ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 2);
  return c;
}

/** Weathered composite timber decking grain. */
export function makeWoodCanvas(seed = 11): HTMLCanvasElement {
  const S = 256;
  const [c, ctx] = newCanvas(S, S);
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#97846d';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 170; i++) {
    const y = rnd() * S;
    const light = rnd() > 0.5;
    ctx.strokeStyle = light ? `rgba(255,235,205,${0.04 + rnd() * 0.11})` : `rgba(50,35,22,${0.05 + rnd() * 0.12})`;
    ctx.lineWidth = 0.8 + rnd() * 2.2;
    ctx.beginPath();
    const x0 = rnd() * S;
    ctx.moveTo(x0 - 140, y);
    ctx.bezierCurveTo(x0 - 50, y + (rnd() - 0.5) * 12, x0 + 40, y + (rnd() - 0.5) * 12, x0 + 150, y + (rnd() - 0.5) * 5);
    ctx.stroke();
  }
  // Anti-slip grooves across the board.
  ctx.strokeStyle = 'rgba(30,24,18,0.22)';
  ctx.lineWidth = 2;
  for (let y = 8; y < S; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y);
    ctx.stroke();
  }
  ctx.fillStyle = '#6f6152';
  ctx.fillRect(0, 0, S, 4);
  ctx.fillRect(0, S - 4, S, 4);
  ctx.fillStyle = '#5d5144';
  ctx.fillRect(0, 0, 4, S);
  ctx.fillRect(S - 4, 0, 4, S);
  return c;
}

/** Mottled coastal hillside texture: scrub, pine groves, rock and dry grass patches. */
export function makeTerrainCanvas(seed = 31): HTMLCanvasElement {
  const S = 512;
  const [c, ctx] = newCanvas(S, S);
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#4a5f45';
  ctx.fillRect(0, 0, S, S);
  const palette = [
    'rgba(38,62,44,0.95)',
    'rgba(56,78,50,0.9)',
    'rgba(72,88,58,0.85)',
    'rgba(92,98,70,0.75)',
    'rgba(110,108,86,0.62)',
    'rgba(84,88,86,0.55)',
    'rgba(124,116,94,0.5)',
    'rgba(45,70,50,0.95)',
  ];
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 6 + rnd() * 38;
    const col = palette[Math.floor(rnd() * palette.length)];
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        if (x + ox < -r || x + ox > S + r || y + oy < -r || y + oy > S + r) continue;
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }
  // Fine vegetation grain.
  for (let i = 0; i < 7000; i++) {
    const dark = rnd() > 0.5;
    ctx.fillStyle = dark ? 'rgba(16,30,20,0.16)' : 'rgba(190,190,140,0.09)';
    ctx.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2.4, 1 + rnd() * 3.2);
  }
  return c;
}
