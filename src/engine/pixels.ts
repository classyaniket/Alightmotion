import type { Rgba } from './color';
import { clamp, hashRandom, lerp, smoothstep } from './utils';

const TAU = Math.PI * 2;

export const PIXEL_EFFECT_NAMES = new Set([
  'rgb_split',
  'glitch',
  'vignette',
  'mirror',
  'ripple',
  'pixelate',
  'chroma_key',
  // Color & Light pixel effects
  'film_grain',
  'light_leak',
  'bloom',
  'radial_grad',
  'duotone',
  'posterize',
  'color_balance',
  'shadow_tone',
  'highlight_tone',
  'warm',
  'cool',
  'tint',
  'exposure',
  'gamma',
  // Glitch pixel effects
  'scanlines',
  'block_glitch',
  'wave_glitch',
  'pixel_glitch',
  'rgb_shift',
  'digital_noise',
  'tear',
  'chromatic',
  'datamosh',
  'signal_loss',
  // Distort pixel effects
  'swirl',
  'wave',
  'bulge',
  'pinch',
  'fisheye',
  'twirl',
  'displacement',
  'mosaic',
  'pixel_sort',
  'noise_distort',
  'turbulence',
  'fractal',
  'lens',
  'warp',
  // Additional color & glitch effects
  'slice_glitch',
  'bit_crush',
  'chroma_wave',
  'invert',
  'sepia',
  'grayscale',
  'edge_glow',
  'dream_blur',
  'light_rays',
  'sparkle',
  'lens_flare',
  'frost',
  'rgb_glitch',
  'digital_slice',
  'scan_glitch',
  'pixel_wave',
  'spiral',
  'neon_glow',
  'color_overlay',
  'soft_light',
]);

// ---------------------------------------------------------------------------
// New pixel effect implementations. Each takes RGBA data and mutates it.
// ---------------------------------------------------------------------------

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

export function filmGrain(data: Data, ctx: PixelCtx, params: { amount: number; seed: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const n = (Math.random() * 2 - 1) * amount * 90;
    data[p] = clamp255(data[p] + n);
    data[p + 1] = clamp255(data[p + 1] + n);
    data[p + 2] = clamp255(data[p + 2] + n);
  }
}

export function lightLeak(
  data: Data,
  ctx: PixelCtx,
  params: { color: Rgba; intensity: number; seed: number; speed: number },
): void {
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const { width: w, height: h } = ctx;
  const cx = w * (0.5 + 0.4 * Math.sin(ctx.time * params.speed * 0.6 + params.seed));
  const cy = h * (0.5 + 0.3 * Math.cos(ctx.time * params.speed * 0.5 + params.seed * 1.7));
  const maxD = Math.hypot(w, h) * 0.6;
  const { r, g, b } = params.color;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) / maxD;
      const k = Math.max(0, 1 - dist) ** 2 * intensity;
      if (k <= 0.001) continue;
      const i = (y * w + x) * 4;
      data[i] = clamp255(data[i] + r * k);
      data[i + 1] = clamp255(data[i + 1] + g * k);
      data[i + 2] = clamp255(data[i + 2] + b * k);
    }
  }
}

export function bloom(data: Data, ctx: PixelCtx, params: { threshold: number; radius: number; intensity: number }): void {
  const threshold = clamp(params.threshold, 0, 1);
  const intensity = clamp(params.intensity, 0, 4);
  if (intensity <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const r = Math.max(1, Math.round(params.radius * scale));
  // Box-blur a bright pass, then add it back.
  const bright = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const lum = (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255;
      const k = Math.max(0, lum - threshold) * intensity;
      bright[i] = src[i] * k;
      bright[i + 1] = src[i + 1] * k;
      bright[i + 2] = src[i + 2] * k;
      bright[i + 3] = 255;
    }
  }
  // Horizontal box blur
  const tmp = new Uint8ClampedArray(bright.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let dx = -r; dx <= r; dx += 1) {
        const sx = clampIndex(x + dx, w - 1);
        const si = (y * w + sx) * 4;
        sr += bright[si]; sg += bright[si + 1]; sb += bright[si + 2]; n += 1;
      }
      const i = (y * w + x) * 4;
      tmp[i] = sr / n; tmp[i + 1] = sg / n; tmp[i + 2] = sb / n; tmp[i + 3] = 255;
    }
  }
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let dy = -r; dy <= r; dy += 1) {
        const sy = clampIndex(y + dy, h - 1);
        const si = (sy * w + x) * 4;
        sr += tmp[si]; sg += tmp[si + 1]; sb += tmp[si + 2]; n += 1;
      }
      const i = (y * w + x) * 4;
      data[i] = clamp255(data[i] + sr / n * 0.7);
      data[i + 1] = clamp255(data[i + 1] + sg / n * 0.7);
      data[i + 2] = clamp255(data[i + 2] + sb / n * 0.7);
    }
  }
}

export function radialGrad(data: Data, ctx: PixelCtx, params: { color: Rgba; inner: number; outer: number; intensity: number }): void {
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const { width: w, height: h } = ctx;
  const cx = w / 2;
  const cy = h / 2;
  const maxD = Math.hypot(cx, cy);
  const { r, g, b } = params.color;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dist = Math.hypot(x - cx, y - cy) / maxD;
      const k = smoothstep(params.inner, params.outer, dist) * intensity;
      if (k <= 0.001) continue;
      const i = (y * w + x) * 4;
      data[i] = clamp255(data[i] + r * k);
      data[i + 1] = clamp255(data[i + 1] + g * k);
      data[i + 2] = clamp255(data[i + 2] + b * k);
    }
  }
}

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function duotone(data: Data, ctx: PixelCtx, params: { color1: Rgba; color2: Rgba }): void {
  const total = ctx.width * ctx.height;
  const { r: r1, g: g1, b: b1 } = params.color1;
  const { r: r2, g: g2, b: b2 } = params.color2;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const lum = luminance(data[p], data[p + 1], data[p + 2]) / 255;
    data[p] = lerp(r1, r2, lum);
    data[p + 1] = lerp(g1, g2, lum);
    data[p + 2] = lerp(b1, b2, lum);
  }
}

export function posterize(data: Data, ctx: PixelCtx, params: { levels: number }): void {
  const levels = Math.max(2, Math.round(params.levels));
  const step = 255 / (levels - 1);
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    data[p] = Math.round(data[p] / step) * step;
    data[p + 1] = Math.round(data[p + 1] / step) * step;
    data[p + 2] = Math.round(data[p + 2] / step) * step;
  }
}

export function colorBalance(data: Data, ctx: PixelCtx, params: { red: number; green: number; blue: number }): void {
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    data[p] = clamp255(data[p] * params.red);
    data[p + 1] = clamp255(data[p + 1] * params.green);
    data[p + 2] = clamp255(data[p + 2] * params.blue);
  }
}

export function shadowTone(data: Data, ctx: PixelCtx, params: { color: Rgba; amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  const { r, g, b } = params.color;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const lum = luminance(data[p], data[p + 1], data[p + 2]) / 255;
    if (lum < 0.5) {
      const k = (0.5 - lum) * 2 * amount;
      data[p] = clamp255(data[p] + (r - data[p]) * k);
      data[p + 1] = clamp255(data[p + 1] + (g - data[p + 1]) * k);
      data[p + 2] = clamp255(data[p + 2] + (b - data[p + 2]) * k);
    }
  }
}

export function highlightTone(data: Data, ctx: PixelCtx, params: { color: Rgba; amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  const { r, g, b } = params.color;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const lum = luminance(data[p], data[p + 1], data[p + 2]) / 255;
    if (lum > 0.5) {
      const k = (lum - 0.5) * 2 * amount;
      data[p] = clamp255(data[p] + (r - data[p]) * k);
      data[p + 1] = clamp255(data[p + 1] + (g - data[p + 1]) * k);
      data[p + 2] = clamp255(data[p + 2] + (b - data[p + 2]) * k);
    }
  }
}

export function warm(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    data[p] = clamp255(data[p] + amount * 40);
    data[p + 1] = clamp255(data[p + 1] + amount * 12);
    data[p + 2] = clamp255(data[p + 2] - amount * 30);
  }
}

export function cool(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    data[p] = clamp255(data[p] - amount * 25);
    data[p + 1] = clamp255(data[p + 1] + amount * 5);
    data[p + 2] = clamp255(data[p + 2] + amount * 45);
  }
}

export function tint(data: Data, ctx: PixelCtx, params: { color: Rgba; amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  const { r, g, b } = params.color;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    data[p] = clamp255(data[p] * (1 - amount) + r * amount);
    data[p + 1] = clamp255(data[p + 1] * (1 - amount) + g * amount);
    data[p + 2] = clamp255(data[p + 2] * (1 - amount) + b * amount);
  }
}

export function exposure(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const amount = clamp(params.amount, -2, 2);
  if (Math.abs(amount) <= 0.001) return;
  const gain = 1 + amount;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    data[p] = clamp255(data[p] * gain);
    data[p + 1] = clamp255(data[p + 1] * gain);
    data[p + 2] = clamp255(data[p + 2] * gain);
  }
}

export function gamma(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const g = clamp(params.amount, 0.2, 3);
  if (Math.abs(g - 1) <= 0.001) return;
  const total = ctx.width * ctx.height;
  const inv = 1 / g;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    data[p] = clamp255(255 * Math.pow(data[p] / 255, inv));
    data[p + 1] = clamp255(255 * Math.pow(data[p + 1] / 255, inv));
    data[p + 2] = clamp255(255 * Math.pow(data[p + 2] / 255, inv));
  }
}

// --------------------------- Glitch pixel effects ---------------------------

export function scanlines(data: Data, ctx: PixelCtx, params: { intensity: number; thickness: number; speed: number }): void {
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const { width: w, height: h, scale } = ctx;
  const period = Math.max(2, Math.round((params.thickness * 2) * scale));
  const phase = (ctx.time * params.speed) % 1;
  for (let y = 0; y < h; y += 1) {
    if (((y / period + phase) % 1) < 0.5) {
      const k = 1 - intensity * 0.6;
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        data[i] *= k;
        data[i + 1] *= k;
        data[i + 2] *= k;
      }
    }
  }
}

export function blockGlitch(data: Data, ctx: PixelCtx, params: { intensity: number; blockSize: number; seed: number; speed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const band = Math.max(2, Math.round(params.blockSize * scale));
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) + params.seed);
  for (let y0 = 0; y0 < h; y0 += band) {
    const y1 = Math.min(h, y0 + band);
    if (hashRandom(params.seed, Math.floor(y0 / band), frame) < strength) {
      const dx = Math.round((hashRandom(params.seed + 1, Math.floor(y0 / band), frame) * 2 - 1) * w * 0.15);
      for (let y = y0; y < y1; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const i = (y * w + x) * 4;
          const si = (y * w + clampIndex(x + dx, w - 1)) * 4;
          data[i] = src[si];
          data[i + 1] = src[si + 1];
          data[i + 2] = src[si + 2];
        }
      }
    }
  }
}

export function waveGlitch(data: Data, ctx: PixelCtx, params: { intensity: number; amplitude: number; frequency: number; speed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const amp = params.amplitude * scale * strength;
  for (let y = 0; y < h; y += 1) {
    const off = Math.round(Math.sin(ctx.time * params.speed + y * params.frequency * 0.01) * amp);
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const si = (y * w + clampIndex(x + off, w - 1)) * 4;
      data[i] = src[si];
      data[i + 1] = src[si + 1];
      data[i + 2] = src[si + 2];
    }
  }
}

export function pixelGlitch(data: Data, ctx: PixelCtx, params: { intensity: number; seed: number; speed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const { width: w, height: h } = ctx;
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) + params.seed);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (hashRandom(params.seed, x, y, frame) < strength * 0.1) {
        const i = (y * w + x) * 4;
        const r = data[i] > 128 ? 0 : 255;
        data[i] = r;
        data[i + 1] = r;
        data[i + 2] = r;
      }
    }
  }
}

export function rgbShift(data: Data, ctx: PixelCtx, params: { amount: number; angle: number }): void {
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
      data[i + 2] = sample(src, w, h, x - dx, y - dy, 2);
    }
  }
}

export function digitalNoise(data: Data, ctx: PixelCtx, params: { intensity: number; seed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const { width: w, height: h } = ctx;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (Math.random() < strength * 0.3) {
        const i = (y * w + x) * 4;
        const r = Math.random() * 255;
        data[i] = r;
        data[i + 1] = r;
        data[i + 2] = r;
      }
    }
  }
}

export function tear(data: Data, ctx: PixelCtx, params: { intensity: number; seed: number; speed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) + params.seed);
  const slices = Math.floor(strength * 6);
  for (let s = 0; s < slices; s += 1) {
    const sy = Math.floor(hashRandom(params.seed, s, frame) * h);
    const sh = Math.max(1, Math.round(h * 0.05));
    const dx = Math.round((hashRandom(params.seed + 1, s, frame) * 2 - 1) * w * 0.12);
    for (let y = sy; y < Math.min(h, sy + sh); y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const si = (y * w + clampIndex(x + dx, w - 1)) * 4;
        data[i] = src[si];
        data[i + 1] = src[si + 1];
        data[i + 2] = src[si + 2];
      }
    }
  }
}

export function chromatic(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const amountPx = Math.round(params.amount * ctx.scale);
  if (amountPx === 0) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      data[i] = sample(src, w, h, x + amountPx, y, 0);
      data[i + 1] = sample(src, w, h, x, y, 1);
      data[i + 2] = sample(src, w, h, x - amountPx, y, 2);
    }
  }
}

export function datamosh(data: Data, ctx: PixelCtx, params: { intensity: number; seed: number; speed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const band = Math.max(4, Math.round(24 * scale));
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) + params.seed);
  for (let y0 = 0; y0 < h; y0 += band) {
    if (hashRandom(params.seed, Math.floor(y0 / band), frame) < strength) {
      const y1 = Math.min(h, y0 + band);
      const dy = Math.round((hashRandom(params.seed + 1, Math.floor(y0 / band), frame) * 2 - 1) * 30);
      for (let y = y0; y < y1; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const i = (y * w + x) * 4;
          const sy = clampIndex(y + dy, h - 1);
          const si = (sy * w + x) * 4;
          data[i] = src[si];
          data[i + 1] = src[si + 1];
          data[i + 2] = src[si + 2];
        }
      }
    }
  }
}

export function signalLoss(data: Data, ctx: PixelCtx, params: { intensity: number; seed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const { width: w, height: h } = ctx;
  const frame = Math.floor(ctx.time * 8 + params.seed);
  for (let y = 0; y < h; y += 1) {
    if (hashRandom(params.seed, Math.floor(y / 8), frame) < strength * 0.4) {
      const tint = hashRandom(params.seed + 1, Math.floor(y / 8), frame) < 0.5 ? 0 : 255;
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        data[i] = tint;
        data[i + 1] = tint;
        data[i + 2] = tint;
      }
    }
  }
}

// ------------------------------ Distort pixel effects -----------------------

export function swirl(data: Data, ctx: PixelCtx, params: { angle: number; radius: number; cx: number; cy: number }): void {
  if (Math.abs(params.angle) < 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const cx = params.cx * w;
  const cy = params.cy * h;
  const radius = Math.max(1, params.radius * Math.hypot(w, h) / 2);
  const rad = (params.angle * Math.PI) / 180;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const t = Math.min(1, dist / radius);
      const a = rad * (1 - t);
      const ca = Math.cos(a), sa = Math.sin(a);
      const sx = Math.round(cx + dx * ca - dy * sa);
      const sy = Math.round(cy + dx * sa + dy * ca);
      const di = (y * w + x) * 4;
      const si = (clampIndex(sy, h - 1) * w + clampIndex(sx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function wave(data: Data, ctx: PixelCtx, params: { amplitude: number; frequency: number; speed: number }): void {
  if (params.amplitude <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const amp = params.amplitude * scale;
  for (let y = 0; y < h; y += 1) {
    const off = Math.round(Math.sin(ctx.time * params.speed + y * params.frequency * 0.01) * amp);
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const si = (y * w + clampIndex(x + off, w - 1)) * 4;
      data[i] = src[si];
      data[i + 1] = src[si + 1];
      data[i + 2] = src[si + 2];
      data[i + 3] = src[si + 3];
    }
  }
}

export function bulge(data: Data, ctx: PixelCtx, params: { radius: number; strength: number; cx: number; cy: number }): void {
  if (Math.abs(params.strength) < 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const cx = params.cx * w;
  const cy = params.cy * h;
  const radius = Math.max(1, params.radius * Math.min(w, h) / 2);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > radius) continue;
      const t = 1 - dist / radius;
      const f = params.strength * t * t;
      const factor = 1 - f;
      const sx = Math.round(cx + dx * factor);
      const sy = Math.round(cy + dy * factor);
      const di = (y * w + x) * 4;
      const si = (clampIndex(sy, h - 1) * w + clampIndex(sx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function pinch(data: Data, ctx: PixelCtx, params: { radius: number; strength: number; cx: number; cy: number }): void {
  bulge(data, ctx, { radius: params.radius, strength: -params.strength, cx: params.cx, cy: params.cy });
}

export function fisheye(data: Data, ctx: PixelCtx, params: { strength: number }): void {
  if (Math.abs(params.strength) < 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(cx, cy);
  const k = params.strength;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 1e-4) continue;
      const r = dist / maxR;
      const factor = 1 + k * (1 - r) * r * 2;
      const mx = cx + (dx / dist) * (dist * factor);
      const my = cy + (dy / dist) * (dist * factor);
      const di = (y * w + x) * 4;
      const si = (clampIndex(my, h - 1) * w + clampIndex(mx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function twirl(data: Data, ctx: PixelCtx, params: { angle: number; radius: number }): void {
  swirl(data, ctx, { angle: params.angle, radius: params.radius, cx: 0.5, cy: 0.5 });
}

export function displacement(data: Data, ctx: PixelCtx, params: { intensity: number; seed: number; scale: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const freq = params.scale;
  const amp = strength * 30 * scale;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const nx = x / w;
      const ny = y / h;
      const dx = Math.sin(ny * freq * TAU + params.seed) * amp;
      const dy = Math.cos(nx * freq * TAU + params.seed * 1.3) * amp;
      const di = (y * w + x) * 4;
      const si = (clampIndex(y + dy, h - 1) * w + clampIndex(x + dx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function mosaic(data: Data, ctx: PixelCtx, params: { size: number }): void {
  const block = Math.max(2, Math.round(params.size * ctx.scale));
  const { width: w, height: h } = ctx;
  for (let by = 0; by < h; by += block) {
    for (let bx = 0; bx < w; bx += block) {
      let sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
      for (let y = by; y < Math.min(h, by + block); y += 1) {
        for (let x = bx; x < Math.min(w, bx + block); x += 1) {
          const i = (y * w + x) * 4;
          sr += data[i]; sg += data[i + 1]; sb += data[i + 2]; sa += data[i + 3]; n += 1;
        }
      }
      const r = sr / n, g = sg / n, b = sb / n, a = sa / n;
      for (let y = by; y < Math.min(h, by + block); y += 1) {
        for (let x = bx; x < Math.min(w, bx + block); x += 1) {
          const i = (y * w + x) * 4;
          data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
        }
      }
    }
  }
}

export function pixelSort(data: Data, ctx: PixelCtx, params: { intensity: number; direction: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const { width: w, height: h } = ctx;
  const vert = params.direction > 0.5;
  const seg = Math.max(4, Math.round(20 * ctx.scale));
  const bands = vert ? Math.ceil(h / seg) : Math.ceil(w / seg);
  for (let b = 0; b < bands; b += 1) {
    const coords: number[] = [];
    if (vert) {
      const x = b * seg;
      for (let y = 0; y < h; y += 1) coords.push(y * w + x);
    } else {
      const y = b * seg;
      for (let x = 0; x < w; x += 1) coords.push(y * w + x);
    }
    coords.sort((a, b2) => {
      const ia = a * 4, ib = b2 * 4;
      return luminance(data[ia], data[ia + 1], data[ia + 2]) - luminance(data[ib], data[ib + 1], data[ib + 2]);
    });
    for (let i = 0; i < coords.length; i += 1) {
      const srcIdx = coords[Math.floor(i * (1 - strength) + (strength > 0 ? 0 : 0))];
      const dstIdx = coords[i];
      if (srcIdx === dstIdx) continue;
      data[dstIdx * 4] = data[srcIdx * 4];
      data[dstIdx * 4 + 1] = data[srcIdx * 4 + 1];
      data[dstIdx * 4 + 2] = data[srcIdx * 4 + 2];
      data[dstIdx * 4 + 3] = data[srcIdx * 4 + 3];
    }
  }
}

export function noiseDistort(data: Data, ctx: PixelCtx, params: { amplitude: number; seed: number }): void {
  const amp = params.amplitude * ctx.scale;
  if (amp <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = (hashRandom(params.seed, x * 0.02, y * 0.02) - 0.5) * 2 * amp;
      const dy = (hashRandom(params.seed + 1, x * 0.02, y * 0.02) - 0.5) * 2 * amp;
      const di = (y * w + x) * 4;
      const si = (clampIndex(y + dy, h - 1) * w + clampIndex(x + dx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function turbulence(data: Data, ctx: PixelCtx, params: { amplitude: number; frequency: number; seed: number }): void {
  const amp = params.amplitude * ctx.scale;
  if (amp <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const f = params.frequency;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const nx = x / w;
      const ny = y / h;
      const dx = Math.sin(ny * f * TAU + params.seed) * Math.cos(nx * f * TAU) * amp;
      const dy = Math.cos(nx * f * TAU + params.seed) * Math.sin(ny * f * TAU) * amp;
      const di = (y * w + x) * 4;
      const si = (clampIndex(y + dy, h - 1) * w + clampIndex(x + dx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function fractal(data: Data, ctx: PixelCtx, params: { amplitude: number; seed: number }): void {
  const amp = params.amplitude * ctx.scale;
  if (amp <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const nx = x / w;
      const ny = y / h;
      let n = 0;
      for (let o = 1; o <= 4; o += 1) {
        n += Math.sin(nx * o * 6.28 + params.seed) * Math.cos(ny * o * 6.28 + params.seed * 1.5) / o;
      }
      const dx = n * amp;
      const dy = Math.cos(nx * 6.28 + params.seed) * amp;
      const di = (y * w + x) * 4;
      const si = (clampIndex(y + dy, h - 1) * w + clampIndex(x + dx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function lens(data: Data, ctx: PixelCtx, params: { strength: number }): void {
  if (Math.abs(params.strength) < 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(cx, cy);
  const k = params.strength;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 1e-4) continue;
      const r = dist / maxR;
      const factor = 1 + k * r * r;
      const mx = cx + (dx / dist) * (dist * factor);
      const my = cy + (dy / dist) * (dist * factor);
      const di = (y * w + x) * 4;
      const si = (clampIndex(my, h - 1) * w + clampIndex(mx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function warp(data: Data, ctx: PixelCtx, params: { amplitude: number; frequency: number; speed: number }): void {
  if (params.amplitude <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const amp = params.amplitude * scale;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = Math.sin(y * params.frequency * 0.01 + ctx.time * params.speed) * amp;
      const dy = Math.cos(x * params.frequency * 0.01 + ctx.time * params.speed) * amp * 0.5;
      const di = (y * w + x) * 4;
      const si = (clampIndex(y + dy, h - 1) * w + clampIndex(x + dx, w - 1)) * 4;
      data[di] = src[si];
      data[di + 1] = src[si + 1];
      data[di + 2] = src[si + 2];
      data[di + 3] = src[si + 3];
    }
  }
}

export function sliceGlitch(data: Data, ctx: PixelCtx, params: { intensity: number; count: number; seed: number; speed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) + params.seed);
  const count = Math.max(1, Math.round(params.count));
  for (let s = 0; s < count; s += 1) {
    if (hashRandom(params.seed, s, frame) > strength) continue;
    const sy = Math.floor(hashRandom(params.seed + 1, s, frame) * h);
    const sh = Math.max(1, Math.round(h * (0.02 + hashRandom(params.seed + 2, s, frame) * 0.08)));
    const dx = Math.round((hashRandom(params.seed + 3, s, frame) * 2 - 1) * w * 0.2);
    const flip = hashRandom(params.seed + 4, s, frame) < 0.3;
    for (let y = sy; y < Math.min(h, sy + sh); y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        let srcX = x + dx;
        if (flip) srcX = w - 1 - x;
        const si = (y * w + clampIndex(srcX, w - 1)) * 4;
        data[i] = src[si];
        data[i + 1] = src[si + 1];
        data[i + 2] = src[si + 2];
      }
    }
  }
}

export function bitCrush(data: Data, ctx: PixelCtx, params: { bits: number; intensity: number }): void {
  const bits = Math.max(1, Math.round(params.bits));
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const levels = Math.pow(2, bits);
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    const crush = Math.round(data[p] / levels) * levels;
    data[p] = lerp(data[p], crush, intensity);
    data[p + 1] = lerp(data[p + 1], Math.round(data[p + 1] / levels) * levels, intensity);
    data[p + 2] = lerp(data[p + 2], Math.round(data[p + 2] / levels) * levels, intensity);
  }
}

export function chromaWave(data: Data, ctx: PixelCtx, params: { amplitude: number; frequency: number; speed: number }): void {
  if (params.amplitude <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const amp = params.amplitude * scale;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const wave = Math.sin(y * params.frequency * 0.01 + ctx.time * params.speed) * amp;
      const i = (y * w + x) * 4;
      data[i] = sample(src, w, h, x + wave, y, 0);
      data[i + 2] = sample(src, w, h, x - wave, y, 2);
    }
  }
}

// ---- Additional color effects using canvas filters are handled in renderer ----
// (invert, sepia, grayscale, etc. use ctx.filter)

export function invert(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    data[p] = lerp(data[p], 255 - data[p], amount);
    data[p + 1] = lerp(data[p + 1], 255 - data[p + 1], amount);
    data[p + 2] = lerp(data[p + 2], 255 - data[p + 2], amount);
  }
}

export function sepia(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    const r = data[p], g = data[p + 1], b = data[p + 2];
    const tr = 0.393 * r + 0.769 * g + 0.189 * b;
    const tg = 0.349 * r + 0.686 * g + 0.168 * b;
    const tb = 0.272 * r + 0.534 * g + 0.131 * b;
    data[p] = lerp(r, tr, amount);
    data[p + 1] = lerp(g, tg, amount);
    data[p + 2] = lerp(b, tb, amount);
  }
}

export function grayscale(data: Data, ctx: PixelCtx, params: { amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    const lum = luminance(data[p], data[p + 1], data[p + 2]);
    data[p] = lerp(data[p], lum, amount);
    data[p + 1] = lerp(data[p + 1], lum, amount);
    data[p + 2] = lerp(data[p + 2], lum, amount);
  }
}

export function edgeGlow(data: Data, ctx: PixelCtx, params: { color: Rgba; intensity: number; threshold: number }): void {
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const { r, g, b } = params.color;
  const threshold = clamp(params.threshold, 0, 1) * 255;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (src[i + 3] === 0) continue;
      const lum = luminance(src[i], src[i + 1], src[i + 2]);
      // Detect edges via luminance difference with neighbors.
      let edge = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const sx = clampIndex(x + dx, w - 1);
          const sy = clampIndex(y + dy, h - 1);
          const si = (sy * w + sx) * 4;
          edge += Math.abs(lum - luminance(src[si], src[si + 1], src[si + 2]));
        }
      }
      if (edge > threshold) {
        data[i] = clamp255(data[i] + r * intensity * 0.7);
        data[i + 1] = clamp255(data[i + 1] + g * intensity * 0.7);
        data[i + 2] = clamp255(data[i + 2] + b * intensity * 0.7);
      }
    }
  }
}

export function dreamBlur(data: Data, ctx: PixelCtx, params: { amount: number; tint: Rgba }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const { r, g, b } = params.tint;
  // Blur via box average, then blend with tinted version.
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sr = 0, sg = 0, sb = 0, n = 0;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const si = (clampIndex(y + dy, h - 1) * w + clampIndex(x + dx, w - 1)) * 4;
          sr += src[si]; sg += src[si + 1]; sb += src[si + 2]; n += 1;
        }
      }
      const i = (y * w + x) * 4;
      const br = sr / n, bg = sg / n, bb = sb / n;
      data[i] = lerp(src[i], lerp(br, r, 0.3), amount);
      data[i + 1] = lerp(src[i + 1], lerp(bg, g, 0.3), amount);
      data[i + 2] = lerp(src[i + 2], lerp(bb, b, 0.3), amount);
    }
  }
}

export function lightRays(data: Data, ctx: PixelCtx, params: { color: Rgba; intensity: number; angle: number; softness: number }): void {
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const { width: w, height: h } = ctx;
  const cx = w / 2;
  const cy = h / 2;
  const maxD = Math.hypot(cx, cy);
  const rad = (params.angle * Math.PI) / 180;
  const { r, g, b } = params.color;
  const rays = 6;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy) / maxD;
      const ang = Math.atan2(dy, dx) - rad;
      const ray = Math.abs(Math.sin(ang * rays));
      const k = Math.pow(1 - ray, 4) * Math.max(0, 1 - dist) * intensity * params.softness;
      if (k <= 0.001) continue;
      const i = (y * w + x) * 4;
      data[i] = clamp255(data[i] + r * k);
      data[i + 1] = clamp255(data[i + 1] + g * k);
      data[i + 2] = clamp255(data[i + 2] + b * k);
    }
  }
}

export function sparkle(data: Data, ctx: PixelCtx, params: { color: Rgba; intensity: number; count: number; seed: number }): void {
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const { width: w, height: h } = ctx;
  const { r, g, b } = params.color;
  const count = Math.max(1, Math.round(params.count));
  for (let s = 0; s < count; s += 1) {
    const px = Math.floor(hashRandom(params.seed, s, Math.floor(ctx.time * 2)) * w);
    const py = Math.floor(hashRandom(params.seed + 1, s, Math.floor(ctx.time * 2)) * h);
    const tw = Math.pow(hashRandom(params.seed + 2, s, Math.floor(ctx.time * 4) * 0.1), 2);
    if (tw < 0.2) continue;
    const size = Math.max(1, Math.round(2 + hashRandom(params.seed + 3, s) * 3));
    for (let dy = -size; dy <= size; dy += 1) {
      for (let dx = -size; dx <= size; dx += 1) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > size) continue;
        const x = clampIndex(px + dx, w - 1);
        const y = clampIndex(py + dy, h - 1);
        const i = (y * w + x) * 4;
        const k = (1 - dist / size) * tw * intensity;
        data[i] = clamp255(data[i] + r * k);
        data[i + 1] = clamp255(data[i + 1] + g * k);
        data[i + 2] = clamp255(data[i + 2] + b * k);
      }
    }
  }
}

export function lensFlare(data: Data, ctx: PixelCtx, params: { color: Rgba; intensity: number; offset: number }): void {
  const intensity = clamp(params.intensity, 0, 1);
  if (intensity <= 0.001) return;
  const { width: w, height: h } = ctx;
  const cx = w / 2;
  const cy = h / 2;
  const ox = cx + params.offset * w;
  const oy = cy + params.offset * h;
  const { r, g, b } = params.color;
  const maxD = Math.hypot(w, h);
  // Bright source glow.
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dist = Math.hypot(x - cx, y - cy) / maxD;
      const k = Math.max(0, 1 - dist * 2) ** 2 * intensity * 0.4;
      if (k <= 0.001) continue;
      const i = (y * w + x) * 4;
      data[i] = clamp255(data[i] + r * k);
      data[i + 1] = clamp255(data[i + 1] + g * k);
      data[i + 2] = clamp255(data[i + 2] + b * k);
    }
  }
  // Flare rings along the offset direction.
  for (let ring = 1; ring <= 4; ring += 1) {
    const rx = cx + params.offset * w * ring * 0.4;
    const ry = cy + params.offset * h * ring * 0.4;
    const rad = Math.max(2, (w + h) * 0.03 / ring);
    for (let y = Math.max(0, Math.floor(ry - rad)); y < Math.min(h, ry + rad); y += 1) {
      for (let x = Math.max(0, Math.floor(rx - rad)); x < Math.min(w, rx + rad); x += 1) {
        const dist = Math.hypot(x - rx, y - ry);
        if (dist > rad) continue;
        const k = (1 - dist / rad) * intensity * 0.25 / ring;
        const i = (y * w + x) * 4;
        data[i] = clamp255(data[i] + r * k);
        data[i + 1] = clamp255(data[i + 1] + g * k);
        data[i + 2] = clamp255(data[i + 2] + b * k);
      }
    }
  }
}

export function frost(data: Data, ctx: PixelCtx, params: { amount: number; seed: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const n = (Math.random() * 2 - 1) * amount * 60;
    data[p] = clamp255(data[p] + n + amount * 15);
    data[p + 1] = clamp255(data[p + 1] + n + amount * 15);
    data[p + 2] = clamp255(data[p + 2] + n + amount * 30);
  }
}

export function rgbGlitch(data: Data, ctx: PixelCtx, params: { amount: number; intensity: number; seed: number; speed: number }): void {
  rgbSplit(data, ctx, { amount: params.amount, angle: 0 });
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) + params.seed);
  for (let y = 0; y < h; y += 1) {
    if (hashRandom(params.seed, Math.floor(y / 16), frame) < strength * 0.3) {
      const dx = Math.round((hashRandom(params.seed + 1, Math.floor(y / 16), frame) * 2 - 1) * w * 0.1);
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const si = (y * w + clampIndex(x + dx, w - 1)) * 4;
        data[i] = src[si];
      }
    }
  }
}

export function digitalSlice(data: Data, ctx: PixelCtx, params: { intensity: number; count: number; seed: number }): void {
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const count = Math.max(1, Math.round(params.count));
  for (let s = 0; s < count; s += 1) {
    if (hashRandom(params.seed, s, Math.floor(ctx.time * 10)) > strength) continue;
    const sy = Math.floor(hashRandom(params.seed + 1, s) * h);
    const sh = Math.max(1, Math.round(h * 0.03));
    const dx = Math.round((hashRandom(params.seed + 2, s) * 2 - 1) * w * 0.15);
    for (let y = sy; y < Math.min(h, sy + sh); y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const si = (y * w + clampIndex(x + dx, w - 1)) * 4;
        data[i] = src[si];
        data[i + 1] = src[si + 1];
        data[i + 2] = src[si + 2];
      }
    }
  }
}

export function scanGlitch(data: Data, ctx: PixelCtx, params: { intensity: number; speed: number; seed: number }): void {
  scanlines(data, ctx, { intensity: params.intensity, thickness: 3, speed: params.speed });
  const strength = clamp(params.intensity, 0, 1);
  if (strength <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h } = ctx;
  const frame = Math.floor(ctx.time * Math.max(1, params.speed) + params.seed);
  for (let y = 0; y < h; y += 1) {
    if (hashRandom(params.seed, Math.floor(y / 24), frame) < strength * 0.3) {
      const dx = Math.round((hashRandom(params.seed + 1, Math.floor(y / 24), frame) * 2 - 1) * w * 0.08);
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const si = (y * w + clampIndex(x + dx, w - 1)) * 4;
        data[i] = src[si];
        data[i + 1] = src[si + 1];
        data[i + 2] = src[si + 2];
      }
    }
  }
}

export function pixelWave(data: Data, ctx: PixelCtx, params: { amplitude: number; frequency: number; speed: number; blockSize: number }): void {
  if (params.amplitude <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const amp = params.amplitude * scale;
  const block = Math.max(2, Math.round(params.blockSize * scale));
  for (let by = 0; by < h; by += block) {
    const off = Math.round(Math.sin(ctx.time * params.speed + by * params.frequency * 0.01) * amp);
    for (let y = by; y < Math.min(h, by + block); y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        const si = (y * w + clampIndex(x + off, w - 1)) * 4;
        data[i] = src[si];
        data[i + 1] = src[si + 1];
        data[i + 2] = src[si + 2];
        data[i + 3] = src[si + 3];
      }
    }
  }
}

export function spiral(data: Data, ctx: PixelCtx, params: { angle: number; radius: number }): void {
  swirl(data, ctx, { angle: params.angle, radius: params.radius, cx: 0.5, cy: 0.5 });
}

export function neonGlow(data: Data, ctx: PixelCtx, params: { color: Rgba; intensity: number; threshold: number }): void {
  const intensity = clamp(params.intensity, 0, 4);
  if (intensity <= 0.001) return;
  const src = new Uint8ClampedArray(data);
  const { width: w, height: h, scale } = ctx;
  const { r, g, b } = params.color;
  const threshold = clamp(params.threshold, 0, 1);
  const radius = Math.max(1, Math.round(12 * scale));
  // Build a bright mask, blur it, and add it back in the neon color.
  const mask = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const lum = (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255;
    if (lum > threshold) {
      mask[i] = (lum - threshold) * 255;
      mask[i + 1] = (lum - threshold) * 255;
      mask[i + 2] = (lum - threshold) * 255;
      mask[i + 3] = 255;
    }
  }
  // Box blur the mask.
  const tmp = new Uint8ClampedArray(mask.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let s = 0, n = 0;
      for (let dx = -radius; dx <= radius; dx += 1) {
        const si = (y * w + clampIndex(x + dx, w - 1)) * 4;
        s += mask[si]; n += 1;
      }
      const i = (y * w + x) * 4;
      tmp[i] = s / n;
    }
  }
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let s = 0, n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const si = (clampIndex(y + dy, h - 1) * w + x) * 4;
        s += tmp[si]; n += 1;
      }
      const i = (y * w + x) * 4;
      const k = (s / n) / 255 * intensity;
      data[i] = clamp255(data[i] + r * k);
      data[i + 1] = clamp255(data[i + 1] + g * k);
      data[i + 2] = clamp255(data[i + 2] + b * k);
    }
  }
}

export function colorOverlay(data: Data, ctx: PixelCtx, params: { color: Rgba; amount: number; blend: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  const { r, g, b } = params.color;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const lum = luminance(data[p], data[p + 1], data[p + 2]) / 255;
    const blend = lum * params.blend;
    data[p] = clamp255(data[p] * (1 - amount) + r * amount * (0.5 + blend));
    data[p + 1] = clamp255(data[p + 1] * (1 - amount) + g * amount * (0.5 + blend));
    data[p + 2] = clamp255(data[p + 2] * (1 - amount) + b * amount * (0.5 + blend));
  }
}

export function softLight(data: Data, ctx: PixelCtx, params: { color: Rgba; amount: number }): void {
  const amount = clamp(params.amount, 0, 1);
  if (amount <= 0.001) return;
  const total = ctx.width * ctx.height;
  const { r, g, b } = params.color;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const lum = luminance(data[p], data[p + 1], data[p + 2]) / 255;
    const blend = lum > 0.5 ? 1 : 0;
    const k = amount * 0.4;
    data[p] = clamp255(data[p] + (r / 255 - 0.5) * k * (blend ? 1 : -1) * 60);
    data[p + 1] = clamp255(data[p + 1] + (g / 255 - 0.5) * k * (blend ? 1 : -1) * 60);
    data[p + 2] = clamp255(data[p + 2] + (b / 255 - 0.5) * k * (blend ? 1 : -1) * 60);
  }
}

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
