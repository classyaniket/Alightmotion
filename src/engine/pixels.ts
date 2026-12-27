import type { Rgba } from './color';
import { clamp, hashRandom, smoothstep } from './utils';

const TAU = Math.PI * 2;

export const PIXEL_EFFECT_NAMES = new Set([
  'rgb_split',
  'glitch',
  'vignette',
  'mirror',
  'ripple',
  'pixelate',
  'chroma_key',
]);

export interface PixelCtx {
  width: number;
  height: number;
  /** Output pixels per project pixel (for example 1 at 1080x1920 export, 0.5 in preview). */
  scale: number;
  time: number;
}

type Data = Uint8ClampedArray;

function clampIndex(v: number, max: number): number {
  return v < 0 ? 0 : v > max ? max : v | 0;
}

/** Sample a pixel with clamped edge coordinates. */
function sample(src: Data, w: number, h: number, x: number, y: number, channel: number): number {
  const cx = clampIndex(x, w - 1);
  const cy = clampIndex(y, h - 1);
  return src[(cy * w + cx) * 4 + channel];
}

export function rgbSplit(data: Data, ctx: PixelCtx, params: { amount: number; angle: number }): void {
  const amountPx = Math.round(params.amount * ctx.scale);
  if (amountPx === 0) return;
  const rad = (params.angle * Math.PI) / 180;
  const dx = Math.round(Math.cos(rad) * amountPx);
  const dy = Math.round(Math.sin(rad) * amountPx);
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      data[i] = sample(src, w, h, x + dx, y + dy, 0);
      // green stays
      data[i + 2] = sample(src, w, h, x - dx, y - dy, 2);
    }
  }
}

export function glitch(
  data: Data,
  ctx: PixelCtx,
  params: { intensity: number; blockSize: number; rgbShift: number; speed: number; seed: number },
): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const band = Math.max(2, Math.round(params.blockSize * scale));
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) * 1.6 + params.seed * 0.37);
  const rgbShift = Math.round(params.rgbShift * scale);
  const maxShift = Math.max(2, Math.round(w * (0.012 + 0.055 * strength)));
  const slice = 0.08 + 0.14 * strength;

  for (let y0 = 0; y0 < h; y0 += band) {
    const y1 = Math.min(h, y0 + band);
    const bandIndex = Math.floor(y0 / band);
    const r1 = hashRandom(params.seed, bandIndex, frame);
    const shifted = r1 < strength * 0.9;
    const dx = shifted ? Math.round((hashRandom(params.seed + 1, bandIndex, frame) * 2 - 1) * maxShift) : 0;
    const colorBand = rgbShift > 0 && hashRandom(params.seed + 2, bandIndex, frame) < strength * 0.65;
    for (let y = y0; y < y1; y += 1) {
      const rowGlitch = colorBand && hashRandom(params.seed + 3, bandIndex, Math.floor(y / 3), frame) < 0.35;
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const sx = shifted ? x - dx : x;
        const r = sample(src, w, h, sx + (rowGlitch ? rgbShift : 0), y, 0);
        const g = sample(src, w, h, sx, y, 1);
        const b = sample(src, w, h, sx - (rowGlitch ? rgbShift : 0), y, 2);
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = sample(src, w, h, sx, y, 3);
      }
    }
  }

  // A few thin digital slices that cut across bands.
  const slices = Math.floor(strength * 5);
  for (let s = 0; s < slices; s += 1) {
    const sy = Math.floor(hashRandom(params.seed + 11, s, frame) * h);
    const sh = Math.max(1, Math.round(h * slice * (0.3 + hashRandom(params.seed + 12, s, frame))));
    const sxOffset = Math.round((hashRandom(params.seed + 13, s, frame) * 2 - 1) * maxShift * 1.5);
    const tint = hashRandom(params.seed + 14, s, frame) < 0.5 ? 1 : 2;
    for (let y = sy; y < Math.min(h, sy + sh); y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const srcX = x - sxOffset;
        const c = sample(src, w, h, srcX, y, tint);
        // Mix a single channel highlight to look like a digital tear.
        data[i + (tint === 1 ? 0 : 2)] = Math.min(255, Math.round(data[i + (tint === 1 ? 0 : 2)] * 0.55 + c * 0.75));
      }
    }
  }
}

export function vignette(data: Data, ctx: PixelCtx, params: { amount: number; softness: number; color: Rgba }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const { width: w, height: h } = ctx;
  const inner = 1 - clamp(params.softness, 0.05, 1) * 0.95;
  const invSqrt2 = 1 / Math.SQRT2;
  const { r: cr, g: cg, b: cb } = params.color;
  for (let y = 0; y < h; y += 1) {
    const ny = ((y + 0.5) / h) * 2 - 1;
    for (let x = 0; x < w; x += 1) {
      const nx = ((x + 0.5) / w) * 2 - 1;
      const dist = Math.sqrt(nx * nx + ny * ny) * invSqrt2;
      const k = smoothstep(inner, 1, dist) * amount;
      if (k <= 0.001) continue;
      const i = (y * w + x) * 4;
      data[i] = data[i] + (cr - data[i]) * k;
      data[i + 1] = data[i + 1] + (cg - data[i + 1]) * k;
      data[i + 2] = data[i + 2] + (cb - data[i + 2]) * k;
    }
  }
}

export function mirror(data: Data, ctx: PixelCtx, params: { mode: string; center: number }): void {
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const center = clamp(params.center, 0.05, 0.95);
  const cx = Math.round(center * (w - 1));
  const cy = Math.round(center * (h - 1));
  const mode = params.mode;
  const doH = mode === 'flip_h' || mode === 'kaleido_h' || mode === 'quad';
  const doV = mode === 'flip_v' || mode === 'kaleido_v' || mode === 'quad';
  const kaleido = mode === 'kaleido_h' || mode === 'kaleido_v' || mode === 'quad';
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sx = x;
      let sy = y;
      if (doH) sx = kaleido ? clampIndex(x <= cx ? x : 2 * cx - x, w - 1) : w - 1 - x;
      if (doV) sy = kaleido ? clampIndex(y <= cy ? y : 2 * cy - y, h - 1) : h - 1 - y;
      const di = (y * w + x) * 4;
      const si = (sy * w + sx) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function pixelate(data: Data, ctx: PixelCtx, params: { size: number }): void {
  const block = Math.max(1, Math.round(params.size * ctx.scale));
  if (block <= 1) return;
  const { width: w, height: h } = ctx;
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      const si = (by * w + bx) * 4;
      const r = data[si];
      const g = data[si + 1];
      const b = data[si + 2];
      const a = data[si + 3];
      const yEnd = Math.min(h, by + block);
      const xEnd = Math.min(w, bx + block);
      for (let y = by; y < yEnd; y += 1) {
        for (let x = bx; x < xEnd; x += 1) {
          const i = (y * w + x) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = a;
        }
      }
    }
  }
}

export function ripple(data: Data, ctx: PixelCtx, params: { amplitude: number; frequency: number; speed: number }): void {
  if (params.amplitude <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale, time } = ctx;
  const cx = w / 2;
  const cy = h / 2;
  const phase = time * params.speed * TAU;
  for (let y = 0; y < h; y += 1) {
    const dy = (y - cy) / scale;
    for (let x = 0; x < w; x += 1) {
      const dx = (x - cx) / scale;
      const dist = Math.sqrt(dx * dx + dy * dy);
      let ox = 0;
      let oy = 0;
      if (dist > 0.5) {
        const wave = Math.sin(dist * params.frequency * TAU - phase) * params.amplitude;
        ox = (dx / dist) * wave * scale;
        oy = (dy / dist) * wave * scale;
      }
      const sx = Math.round(x + ox);
      const sy = Math.round(y + oy);
      const di = (y * w + x) * 4;
      const cx2 = clampIndex(sx, w - 1);
      const cy2 = clampIndex(sy, h - 1);
      const si = (cy2 * w + cx2) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function chromaKey(data: Data, ctx: PixelCtx, params: { color: Rgba; tolerance: number; softness: number }): void {
  const { r: kr, g: kg, b: kb } = params.color;
  const tolerance = clamp(params.tolerance, 0, 1);
  const softness = clamp(params.softness, 0, 0.5);
  const inner = tolerance;
  const outer = Math.min(1, tolerance + softness);
  const maxD = Math.sqrt(3) * 255;
  const key = tolerance === 0 && softness === 0;
  if (key) return;
  const total = ctx.width * ctx.height;
  for (let p = 0; p < total; p += 1) {
    const i = p * 4;
    const a = data[i + 3];
    if (a === 0) continue;
    const dr = data[i] - kr;
    const dg = data[i + 1] - kg;
    const db = data[i + 2] - kb;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db) / maxD;
    if (dist <= inner) {
      data[i + 3] = 0;
    } else if (softness > 0 && dist < outer) {
      const k = smoothstep(inner, outer, dist);
      data[i + 3] = Math.round(a * k);
    }
  }
}
