import * as THREE from 'three';
import type { BoatSpec } from './specs';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function toTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

function rgb(hex: string, alpha = 1): string {
  const c = new THREE.Color(hex);
  return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${alpha})`;
}

function rng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Sail cloth drawing helpers. Sail canvases are 1024 x 1536 (u = chord from
// luff to leech, v = height from foot to head). Everything is drawn as plain
// white Dacron sail cloth with the class's real insignia, panel layout, window
// and battens - no sail numbers, since clubs assign their own.
// ---------------------------------------------------------------------------

const SAIL_W = 1024;
const SAIL_H = 1536;
type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

function fillPoly(ctx: Ctx, pts: Pt[], style: string): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = style;
  ctx.fill();
}

/** Double-stitched panel seam. */
function seamLine(
  ctx: Ctx,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  o: { width?: number; dark?: string; light?: string; stitch?: number } = {},
): void {
  const w = o.width ?? 3;
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.strokeStyle = o.dark ?? 'rgba(74, 90, 104, 0.26)';
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  // Cloth overlap highlight on the upper panel.
  ctx.strokeStyle = o.light ?? 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = Math.max(1.2, w * 0.6);
  ctx.beginPath();
  ctx.moveTo(x1, y1 - w * 0.95);
  ctx.lineTo(x2, y2 - w * 0.95);
  ctx.stroke();
  // Top-stitching just below the seam.
  ctx.setLineDash([9, 8]);
  ctx.strokeStyle = `rgba(70, 86, 100, ${o.stitch ?? 0.3})`;
  ctx.lineWidth = Math.max(1.3, w * 0.55);
  ctx.beginPath();
  ctx.moveTo(x1, y1 + w * 0.9);
  ctx.lineTo(x2, y2 + w * 0.9);
  ctx.stroke();
  ctx.restore();
}

/** White Dacron base with soft translucency shading and woven flecks. */
function clothBase(ctx: Ctx, W: number, H: number, base: string, seed = 3): void {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);
  // Cloth lets more sky through towards the head; slightly darker at the foot.
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.02)');
  g.addColorStop(1, 'rgba(26, 40, 56, 0.10)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Broad mottling so the surface never looks like flat paper.
  const rnd = rng(seed);
  for (let i = 0; i < 30; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 110 + rnd() * 230;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    const light = rnd() > 0.45;
    rg.addColorStop(0, light ? 'rgba(255,255,255,0.06)' : 'rgba(36, 54, 72, 0.05)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Woven flecks.
  ctx.save();
  ctx.globalAlpha = 0.035;
  for (let i = 0; i < 900; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    ctx.fillStyle = i % 2 ? '#ffffff' : '#22364a';
    ctx.fillRect(x, y, 4 + rnd() * 14, 1);
  }
  ctx.restore();
}

/** A few soft tension wrinkles pulled towards the corners. */
function wrinkles(ctx: Ctx, W: number, H: number, seed = 11): void {
  const rnd = rng(seed);
  ctx.save();
  for (let i = 0; i < 7; i++) {
    const y = H * (0.2 + rnd() * 0.66);
    const x = W * (0.05 + rnd() * 0.25);
    ctx.strokeStyle = i % 2 ? 'rgba(40, 58, 76, 0.05)' : 'rgba(255,255,255,0.10)';
    ctx.lineWidth = 5 + rnd() * 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + W * 0.28, y + (rnd() - 0.5) * 90, x + W * (0.5 + rnd() * 0.35), y + (rnd() - 0.5) * 60);
    ctx.stroke();
  }
  ctx.restore();
}

/** Triangular corner reinforcement with double stitching. */
function cornerReinforce(
  ctx: Ctx,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sx: number,
  sy: number,
  tone = 'rgba(252, 251, 245, 0.55)',
  stitch = 'rgba(78, 94, 108, 0.42)',
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + sx * rx, cy);
  ctx.quadraticCurveTo(cx + sx * rx * 0.64, cy + sy * ry * 0.64, cx, cy + sy * ry);
  ctx.closePath();
  ctx.fillStyle = tone;
  ctx.fill();
  ctx.strokeStyle = stitch;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.setLineDash([8, 7]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx + sx * rx * 0.84, cy + sy * ry * 0.1);
  ctx.quadraticCurveTo(cx + sx * rx * 0.53, cy + sy * ry * 0.53, cx + sx * rx * 0.1, cy + sy * ry * 0.84);
  ctx.stroke();
  ctx.restore();
}

/** Stainless eyelet / grommet. */
function grommet(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(40, 52, 62, 0.28)';
  ctx.beginPath();
  ctx.arc(x + 1.5, y + 2.5, r + 1.5, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#f6f8fa');
  g.addColorStop(0.55, '#b8c2c8');
  g.addColorStop(1, '#73818a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(32, 42, 50, 0.88)';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.46, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Tapered batten pocket between two points. */
function battenPocket(
  ctx: Ctx,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  halfA: number,
  halfB: number,
  o: { fill?: string; edge?: string } = {},
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * 1;
  const ny = (dx / len) * 1;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ax + nx * halfA, ay + ny * halfA);
  ctx.lineTo(bx + nx * halfB, by + ny * halfB);
  ctx.lineTo(bx - nx * halfB, by - ny * halfB);
  ctx.lineTo(ax - nx * halfA, ay - ny * halfA);
  ctx.closePath();
  ctx.fillStyle = o.fill ?? 'rgba(236, 236, 228, 0.5)';
  ctx.fill();
  ctx.strokeStyle = o.edge ?? 'rgba(78, 92, 106, 0.42)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.setLineDash([7, 6]);
  ctx.lineWidth = 1.8;
  for (const k of [-0.5, 0.5]) {
    ctx.beginPath();
    ctx.moveTo(ax + nx * halfA * k, ay + ny * halfA * k);
    ctx.lineTo(bx + nx * halfB * k, by + ny * halfB * k);
    ctx.stroke();
  }
  ctx.restore();
}

/** Wool tell-tale with its little ring. */
function telltale(ctx: Ctx, x: number, y: number, color: string, len = 50): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + 4, y);
  ctx.quadraticCurveTo(x + len * 0.5, y + 5, x + len, y - 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(36, 46, 56, 0.72)';
  ctx.beginPath();
  ctx.arc(x, y, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Semi-transparent mesh window (Dacron window) with a stitched border. */
function sailWindow(ctx: Ctx, pts: Pt[]): void {
  ctx.save();
  ctx.beginPath();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(70, 86, 100, 0.58)';
  ctx.stroke();
  ctx.fillStyle = 'rgba(128, 150, 162, 0.42)';
  ctx.fill();
  // Mesh grid inside the window.
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(58, 78, 94, 0.38)';
  ctx.lineWidth = 1.6;
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const span = maxY - minY + (maxX - minX);
  for (let d = -span; d < span; d += 11) {
    ctx.beginPath();
    ctx.moveTo(minX + d, minY);
    ctx.lineTo(minX + d + (maxY - minY), maxY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(maxX - d, minY);
    ctx.lineTo(maxX - d - (maxY - minY), maxY);
    ctx.stroke();
  }
  ctx.restore();
  // Inner top-stitch.
  ctx.setLineDash([8, 7]);
  ctx.strokeStyle = 'rgba(250, 250, 246, 0.62)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function bottomGrime(ctx: Ctx, W: number, H: number): void {
  const g = ctx.createLinearGradient(0, H * 0.84, 0, H);
  g.addColorStop(0, 'rgba(40, 46, 52, 0)');
  g.addColorStop(1, 'rgba(40, 46, 52, 0.14)');
  ctx.fillStyle = g;
  ctx.fillRect(0, H * 0.84, W, H * 0.16);
}

// ---------------------------------------------------------------------------
// Optimist - white cross-cut Dacron, trapezoid window, two leech battens,
// navy "IO" class monogram. Texture rectangle maps bilinearly onto the
// four-sided sprit sail: x = luff->leech, y = foot->sprit edge (head).
// ---------------------------------------------------------------------------

/**
 * The IODA "IO" monogram: the serif letter I standing through the middle of a
 * bold ring O, with the small red tick under the foot of the I. `d` is the
 * outer diameter of the O in canvas pixels.
 */
function drawIoMonogram(ctx: Ctx, cx: number, cy: number, d: number, color: string): void {
  const r = d * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  // O — heavy ring.
  ctx.strokeStyle = color;
  ctx.lineWidth = d * 0.15;
  ctx.beginPath();
  ctx.arc(0, 0, r - d * 0.075, 0, Math.PI * 2);
  ctx.stroke();
  // I — slab-serif capital sitting just inside the ring, the foot poking out
  // below it with a small red tail.
  const barW = d * 0.105;
  const serifW = d * 0.36;
  const serifH = d * 0.085;
  const halfH = d * 0.405;
  ctx.fillStyle = color;
  ctx.fillRect(-barW / 2, -halfH, barW, halfH * 2);
  ctx.fillRect(-serifW / 2, -halfH, serifW, serifH);
  ctx.fillRect(-serifW / 2, halfH - serifH, serifW, serifH);
  ctx.fillStyle = '#c22a2c';
  ctx.fillRect(-barW * 0.42, halfH, barW * 0.84, d * 0.115);
  ctx.restore();
}

function makeOpSailTexture(spec: BoatSpec): THREE.CanvasTexture {
  const W = SAIL_W;
  const H = SAIL_H;
  const [canvas, ctx] = makeCanvas(W, H);

  clothBase(ctx, W, H, spec.palette.sail, 5);

  // Radial cut: five seams fanning out from the tack across to the leech.
  const leechStops = [0.2, 0.37, 0.53, 0.68, 0.81];
  for (const h of leechStops) seamLine(ctx, W * 0.015, H * 0.985, W, H * (1 - h), { width: 2.8, stitch: 0.26 });

  wrinkles(ctx, W, H, 9);

  // Small optional mesh window low in the sail, close to the foot.
  sailWindow(ctx, [
    [W * 0.55, H * 0.872],
    [W * 0.775, H * 0.862],
    [W * 0.77, H * 0.818],
    [W * 0.548, H * 0.828],
  ]);

  // Two batten pockets in the leech (upper ~460 mm, lower ~550 mm), ending in
  // round reinforcement patches with a velcro tab at the leech.
  const opBatten = (u: number, len: number): void => {
    const y = H * (1 - u);
    battenPocket(ctx, W - len, y - 4, W, y + 2, H * 0.0072, H * 0.0085, {
      fill: 'rgba(240, 240, 233, 0.6)',
    });
    ctx.fillStyle = 'rgba(32, 42, 52, 0.55)';
    ctx.fillRect(W - 6, y - 9, 6, 17);
    ctx.beginPath();
    ctx.arc(W - len, y - 4, W * 0.021, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(250, 249, 244, 0.66)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(78, 92, 106, 0.42)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  };
  opBatten(0.72, W * 0.24);
  opBatten(0.55, W * 0.27);

  // Reinforced corners: tack (bottom-left), clew (bottom-right), throat
  // (top-left) and peak (top-right).
  cornerReinforce(ctx, 0, H, W * 0.2, H * 0.1, 1, -1);
  cornerReinforce(ctx, W, H, W * 0.2, H * 0.1, -1, -1);
  cornerReinforce(ctx, 0, 0, W * 0.2, H * 0.09, 1, 1);
  cornerReinforce(ctx, W, 0, W * 0.2, H * 0.09, -1, 1);

  // Eight eyelets in the luff (ties to the mast) and eight along the foot.
  for (let k = 0; k < 8; k++) grommet(ctx, W * 0.024, H * (0.06 + k * 0.125), 6.5);
  for (let k = 0; k < 8; k++) grommet(ctx, W * (0.04 + k * 0.134), H * 0.972, 6.5);

  // Class monogram high on the sail, centred on the chord.
  drawIoMonogram(ctx, W * 0.475, H * 0.135, W * 0.24, rgb(spec.palette.sailInk, 0.94));

  // Sail button / class label near the tack.
  ctx.save();
  ctx.translate(W * 0.13, H * 0.918);
  ctx.fillStyle = 'rgba(248, 248, 244, 0.82)';
  ctx.strokeStyle = 'rgba(70, 86, 100, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-30, -13);
  ctx.lineTo(30, -13);
  ctx.quadraticCurveTo(34, -13, 34, -9);
  ctx.lineTo(34, 9);
  ctx.quadraticCurveTo(34, 13, 30, 13);
  ctx.lineTo(-30, 13);
  ctx.quadraticCurveTo(-34, 13, -34, 9);
  ctx.lineTo(-34, -9);
  ctx.quadraticCurveTo(-34, -13, -30, -13);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = rgb(spec.palette.sailInk, 0.82);
  ctx.font = '700 13px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('OPTIMIST', 0, 1);
  ctx.restore();

  // Blue tell-tales on the leech.
  telltale(ctx, W * 0.925, H * (1 - 0.44), '#22a7cc', 46);
  telltale(ctx, W * 0.915, H * (1 - 0.58), '#22a7cc', 46);

  bottomGrime(ctx, W, H);
  return toTexture(canvas);
}

// ---------------------------------------------------------------------------
// Topper - white cross-cut sail with the red head wedge, red + blue panels at
// the foot and the black Top Hat class insignia.
// ---------------------------------------------------------------------------

function drawTopHat(ctx: Ctx, cx: number, cy: number, s: number, color: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.12);
  ctx.fillStyle = color;
  // Crown (slightly flared towards the top).
  ctx.beginPath();
  ctx.moveTo(-0.3 * s, 0);
  ctx.bezierCurveTo(-0.36 * s, -0.2 * s, -0.43 * s, -0.42 * s, -0.41 * s, -0.6 * s);
  ctx.quadraticCurveTo(0, -0.71 * s, 0.41 * s, -0.6 * s);
  ctx.bezierCurveTo(0.43 * s, -0.42 * s, 0.36 * s, -0.2 * s, 0.3 * s, 0);
  ctx.closePath();
  ctx.fill();
  // Brim: swept band with the up-turned left tip.
  ctx.beginPath();
  ctx.moveTo(-0.82 * s, 0.0);
  ctx.bezierCurveTo(-0.52 * s, 0.12 * s, -0.12 * s, 0.15 * s, 0.2 * s, 0.13 * s);
  ctx.bezierCurveTo(0.44 * s, 0.11 * s, 0.64 * s, 0.05 * s, 0.76 * s, -0.05 * s);
  ctx.bezierCurveTo(0.68 * s, 0.15 * s, 0.44 * s, 0.24 * s, 0.1 * s, 0.25 * s);
  ctx.bezierCurveTo(-0.26 * s, 0.26 * s, -0.64 * s, 0.2 * s, -0.82 * s, 0.0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function makeTopperSailTexture(spec: BoatSpec): THREE.CanvasTexture {
  const W = SAIL_W;
  const H = SAIL_H;
  const [canvas, ctx] = makeCanvas(W, H);
  const pal = spec.palette;
  const red = rgb(pal.sailAccent, 0.97);
  const blue = rgb(pal.sailPanel, 0.97);

  clothBase(ctx, W, H, pal.sail, 7);

  // Polygon between two height boundaries expressed as functions of chord v.
  const band = (uLow: (v: number) => number, uHigh: (v: number) => number): Pt[] => {
    const steps = 16;
    const pts: Pt[] = [];
    for (let i = 0; i <= steps; i++) {
      const v = i / steps;
      pts.push([v * W, H * (1 - uHigh(v))]);
    }
    for (let i = steps; i >= 0; i--) {
      const v = i / steps;
      pts.push([v * W, H * (1 - uLow(v))]);
    }
    return pts;
  };

  // Red head wedge.
  fillPoly(ctx, band((v) => 0.752 + 0.05 * v, () => 1.02), red);
  // Blue foot band, then the red diagonal band above it.
  fillPoly(
    ctx,
    band(
      () => -0.02,
      (v) => 0.028 + 0.175 * v,
    ),
    blue,
  );
  fillPoly(
    ctx,
    band(
      (v) => 0.028 + 0.175 * v,
      (v) => 0.095 + 0.2 * v,
    ),
    red,
  );
  // Shaded corner at the clew.
  fillPoly(
    ctx,
    [
      [W * 0.84, H],
      [W * 0.865, H * 0.8],
      [W, H * 0.81],
      [W, H],
    ],
    'rgba(9, 22, 78, 0.34)',
  );

  // Cross-cut seams continue through the coloured panels.
  const seamU = [0.125, 0.245, 0.365, 0.485, 0.605, 0.71];
  for (const u of seamU) {
    seamLine(ctx, 0, H * (1 - u), W, H * (1 - (u + 0.05)), { width: 3 });
  }

  // Top hat insignia in the first white panel below the red head.
  drawTopHat(ctx, W * 0.56, H * (1 - 0.672), W * 0.092, pal.sailInk);

  // Short batten pockets along the leech.
  const topperBatten = (u: number): void => {
    const y = H * (1 - u);
    battenPocket(ctx, W * 0.82, y + 3, W, y - 2, H * 0.006, H * 0.0075, {
      fill: 'rgba(240, 240, 234, 0.42)',
      edge: 'rgba(78, 92, 106, 0.36)',
    });
    ctx.fillStyle = 'rgba(26, 34, 42, 0.45)';
    ctx.fillRect(W - 6, y - 14, 6, 15);
  };
  topperBatten(0.455);
  topperBatten(0.555);
  topperBatten(0.645);

  // Head, tack and clew reinforcement; luff sleeve band along the mast.
  ctx.fillStyle = 'rgba(252, 251, 245, 0.5)';
  ctx.fillRect(0, 0, W, H * 0.02);
  seamLine(ctx, 0, H * 0.02, W, H * 0.02, { width: 2.5 });
  // Corner stitching at the tack and clew (the coloured cloth panels stay visible).
  ctx.save();
  ctx.setLineDash([8, 7]);
  ctx.strokeStyle = 'rgba(250, 249, 244, 0.5)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, H, W * 0.15, -Math.PI / 2, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W, H, W * 0.15, Math.PI, Math.PI * 1.5);
  ctx.stroke();
  ctx.restore();
  const sleeve = ctx.createLinearGradient(0, 0, W * 0.06, 0);
  sleeve.addColorStop(0, 'rgba(255,255,255,0.55)');
  sleeve.addColorStop(0.6, 'rgba(255,255,255,0.22)');
  sleeve.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sleeve;
  ctx.fillRect(0, 0, W * 0.06, H);
  seamLine(ctx, W * 0.03, 0, W * 0.03, H, { width: 2.5 });

  telltale(ctx, W * 0.1, H * (1 - 0.6), '#28c76f');
  telltale(ctx, W * 0.1, H * (1 - 0.38), '#ef3b30');

  wrinkles(ctx, W, H, 13);
  bottomGrime(ctx, W, H);
  return toTexture(canvas);
}

// ---------------------------------------------------------------------------
// ILCA 6 / ILCA 7 - white bi-radial Dacron, window towards the clew, three
// tapered batten pockets, red ILCA wordmark. The ILCA 6 additionally carries
// the red rhombus above the top batten used to tell the women's rig apart.
// ---------------------------------------------------------------------------

function ilcaWordmark(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 148;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 512, 148);
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 900 120px "Barlow Condensed", "Arial Narrow", "Arial Black", sans-serif';
  g.save();
  g.transform(1, 0, -0.2, 1, 26, 0);
  g.fillText('ILCA', 256, 68);
  g.restore();
  // Signature underline of the ILCA logo.
  g.save();
  g.transform(1, 0, -0.2, 1, 18, 0);
  g.fillRect(44, 118, 470, 8);
  g.restore();
  return c;
}

function makeIlcaSailTexture(spec: BoatSpec): THREE.CanvasTexture {
  const W = SAIL_W;
  const H = SAIL_H;
  const [canvas, ctx] = makeCanvas(W, H);
  const pal = spec.palette;
  const rig = spec.rig;
  const is6 = spec.id === 'ilca6';

  clothBase(ctx, W, H, pal.sail, is6 ? 21 : 17);

  const chordAt = (u: number): number =>
    rig.foot * (1 - u) + rig.head * u + rig.roach * Math.sin(Math.PI * u) * (1 - 0.12 * u);

  // Bi-radial seams: one fan from the tack, one from the clew.
  const leechStops = [0.22, 0.33, 0.44, 0.55, 0.65, 0.74, 0.83];
  for (const u of leechStops) seamLine(ctx, 0, H, W, H * (1 - u), { width: 2.6, stitch: 0.26 });
  const luffStops = [0.16, 0.3, 0.43, 0.55];
  for (const u of luffStops) seamLine(ctx, W, H, 0, H * (1 - u), { width: 2.6, stitch: 0.26 });

  wrinkles(ctx, W, H, is6 ? 31 : 29);

  // Mesh window low near the clew.
  sailWindow(ctx, [
    [W * 0.6, H * 0.955],
    [W * 0.885, H * 0.892],
    [W * 0.862, H * 0.772],
    [W * 0.612, H * 0.836],
  ]);

  // Three tapered battens: top, middle, bottom.
  const battens: Array<[number, number]> = [
    [0.782, 0.5],
    [0.552, 0.4],
    [0.282, 0.3],
  ];
  for (const [u, vStart] of battens) {
    const ay = H * (1 - (u + 0.008));
    const by = H * (1 - (u - 0.004));
    battenPocket(ctx, vStart * W, ay, W * 0.988, by, H * 0.0062, H * 0.0078, {
      fill: 'rgba(240, 240, 234, 0.5)',
    });
    // Pocket reinforcement at the leech end and a round patch at the inner end.
    ctx.fillStyle = 'rgba(248, 247, 242, 0.65)';
    ctx.fillRect(W * 0.945, ay - H * 0.012, W * 0.055, H * 0.024);
    ctx.strokeStyle = 'rgba(78, 92, 106, 0.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(W * 0.945, ay - H * 0.012, W * 0.055, H * 0.024);
    ctx.beginPath();
    ctx.arc(vStart * W, ay, W * 0.017, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(250, 249, 244, 0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(78, 92, 106, 0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Corners, head band and luff sleeve.
  cornerReinforce(ctx, 0, H, W * 0.16, H * 0.075, 1, -1);
  cornerReinforce(ctx, W, H, W * 0.16, H * 0.075, -1, -1);
  ctx.fillStyle = 'rgba(252, 251, 245, 0.5)';
  ctx.fillRect(0, 0, W, H * 0.018);
  seamLine(ctx, 0, H * 0.018, W, H * 0.018, { width: 2.4 });
  const sleeve = ctx.createLinearGradient(0, 0, W * 0.055, 0);
  sleeve.addColorStop(0, 'rgba(255,255,255,0.5)');
  sleeve.addColorStop(0.65, 'rgba(255,255,255,0.18)');
  sleeve.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sleeve;
  ctx.fillRect(0, 0, W * 0.055, H);
  seamLine(ctx, W * 0.03, 0, W * 0.03, H, { width: 2.4 });

  // Class sail button near the tack (orange for ILCA 7 MkII, red for ILCA 6).
  const btnColor = is6 ? '#d42c2c' : '#f08a1c';
  ctx.beginPath();
  ctx.arc(W * 0.075, H * 0.958, 11, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40, 50, 60, 0.35)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(W * 0.071, H * 0.954, 10, 0, Math.PI * 2);
  ctx.fillStyle = btnColor;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // ILCA wordmark near the head, squashed vertically to suit the texture aspect.
  const mark = ilcaWordmark(rgb(pal.sailInk, 0.95));
  const logoU = is6 ? 0.9 : 0.86;
  {
    const wFrac = is6 ? 0.74 : 0.78;
    const realW = wFrac * chordAt(logoU);
    const realH = realW / 3.18;
    const wpx = wFrac * W;
    const hpx = (realH / rig.luff) * H;
    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.drawImage(mark, W * 0.5 - wpx / 2, H * (1 - logoU) - hpx / 2, wpx, hpx);
    ctx.restore();
  }

  // ILCA 6: red rhombus above the top batten (180 mm wide, 240 mm tall).
  if (is6) {
    const u = 0.846;
    const chord = chordAt(u);
    const hw = (0.09 / chord) * W;
    const hh = (0.12 / rig.luff) * H;
    const cx = W * 0.5;
    const cy = H * (1 - u);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
    ctx.fillStyle = '#d8232b';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  telltale(ctx, W * 0.095, H * (1 - 0.66), '#28c76f');
  telltale(ctx, W * 0.095, H * (1 - 0.45), '#ef3b30');
  bottomGrime(ctx, W, H);
  return toTexture(canvas);
}

/**
 * Sail cloth texture for each class. UV layout:
 * u (texture x) = chord from luff (0) to leech (1),
 * v (texture y, flipped) = height from foot (0) to head (1).
 */
export function makeSailTexture(spec: BoatSpec): THREE.CanvasTexture {
  if (spec.id === 'optimist') return makeOpSailTexture(spec);
  if (spec.id === 'topper') return makeTopperSailTexture(spec);
  return makeIlcaSailTexture(spec);
}

/** Small hull identification decal with just the class mark, transparent background. */
export function makeHullDecalTexture(spec: BoatSpec): THREE.CanvasTexture {
  const W = 512;
  const H = 128;
  const [canvas, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = spec.palette.hullAccent;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = '700 78px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.fillText(spec.classMark.toUpperCase(), W / 2, H * 0.46);
  ctx.fillStyle = rgb(spec.palette.hullAccent, 0.8);
  ctx.fillRect(W * 0.18, H - 26, W * 0.64, 5);
  return toTexture(canvas);
}

/** Chinese flag patch for the PFD. */
export function makeFlagPatchTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 84);
  ctx.fillStyle = '#de2910';
  ctx.fillRect(0, 0, 128, 84);
  const star = (cx: number, cy: number, r: number, rot = 0) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.38;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffde00';
    ctx.fill();
    ctx.restore();
  };
  star(24, 20, 15);
  star(46, 10, 5, 0.3);
  star(56, 24, 5, 0.9);
  star(56, 42, 5, 0.1);
  star(46, 56, 5, -0.5);
  return toTexture(canvas);
}

/** Soft, slightly fibrous round sprite for spray droplets. */
export function makeSprayTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(245,250,255,0.8)');
  g.addColorStop(1, 'rgba(240,248,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return toTexture(canvas);
}

/** Bump/roughness speckle map for GRP and polyethylene hulls. */
export function makeSurfaceNoiseTexture(seed = 1): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  const img = ctx.createImageData(256, 256);
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (rand() - 0.5) * 42;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
