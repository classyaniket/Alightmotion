import { clamp, lerp } from './utils';

const NAMED: Record<string, [number, number, number, number]> = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  lime: [0, 255, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  yellow: [255, 255, 0, 1],
  cyan: [0, 255, 255, 1],
  aqua: [0, 255, 255, 1],
  magenta: [255, 0, 255, 1],
  fuchsia: [255, 0, 255, 1],
  orange: [255, 165, 0, 1],
  purple: [128, 0, 128, 1],
  pink: [255, 192, 203, 1],
  gray: [128, 128, 128, 1],
  grey: [128, 128, 128, 1],
};

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function hueToRgb(p: number, q: number, t: number): number {
  let x = t;
  if (x < 0) x += 1;
  if (x > 1) x -= 1;
  if (x < 1 / 6) return p + (q - p) * 6 * x;
  if (x < 1 / 2) return q;
  if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
  return p;
}

/** Parse common CSS colors to 0-255 RGB and 0-1 alpha. Returns null for gradients and unknown names. */
export function parseColor(input: string | undefined | null): Rgba | null {
  if (!input) return null;
  const s = input.trim().toLowerCase();
  if (NAMED[s]) {
    const [r, g, b, a] = NAMED[s];
    return { r, g, b, a };
  }
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
      return null;
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
      return null;
    }
    return null;
  }
  const rgb = s.match(/^rgba?\\(([^)]+)\\)$/);
  if (rgb) {
    const parts = rgb[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.slice(0, 4).every((n) => Number.isFinite(n))) {
      return {
        r: clamp(parts[0], 0, 255),
        g: clamp(parts[1], 0, 255),
        b: clamp(parts[2], 0, 255),
        a: clamp(parts.length > 3 ? parts[3] : 1, 0, 1),
      };
    }
    return null;
  }
  const hsl = s.match(/^hsla?\\(([^)]+)\\)$/);
  if (hsl) {
    const raw = hsl[1].replace(/\\//g, ' ').split(/[,\\s]+/).filter(Boolean);
    const h = ((Number(raw[0]) % 360) + 360) % 360 / 360;
    const sat = clamp(parseFloat(raw[1]) / 100, 0, 1);
    const l = clamp(parseFloat(raw[2]) / 100, 0, 1);
    const a = clamp(raw.length > 3 ? parseFloat(raw[3]) : 1, 0, 1);
    if ([h, sat, l, a].every(Number.isFinite)) {
      if (sat === 0) {
        const v = Math.round(l * 255);
        return { r: v, g: v, b: v, a };
      }
      const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
      const p = 2 * l - q;
      return {
        r: Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
        g: Math.round(hueToRgb(p, q, h) * 255),
        b: Math.round(hueToRgb(p, q, h - 1 / 3) * 255),
        a,
      };
    }
    return null;
  }
  return null;
}

export function rgbaToCss(c: Rgba): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${clamp(c.a, 0, 1)})`;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function mixColorString(a: string, b: string, t: number): string | null {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return null;
  return rgbToHex(lerp(ca.r, cb.r, t), lerp(ca.g, cb.g, t), lerp(ca.b, cb.b, t));
}

export function mixRgb(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
  t: number,
): { r: number; g: number; b: number } {
  return { r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) };
}

export function isGradient(input: string): boolean {
  return /^\\s*(linear|radial)-gradient\\(/i.test(input);
}

function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of input) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseStop(raw: string, fallbackPosition?: number, defaultPosition = 0): { color: string; position?: number } | null {
  const match = raw.trim().match(/^((?:rgba?|hsla?)\\([^)]*\\)|#[0-9a-fA-F]{3,8}|[a-zA-Z]+)(?:\\s+([0-9.]+)%|\\s+([0-9.]+))?$/);
  if (!match) return null;
  const color = match[1];
  let position: number | undefined = fallbackPosition ?? defaultPosition;
  if (match[2] !== undefined) position = Number(match[2]) / 100;
  else if (match[3] !== undefined) position = Number(match[3]);
  return { color, position };
}

export interface GradientSpec {
  angleDeg: number;
  stops: { color: Rgba; position: number }[];
}

/** Parse `linear-gradient(135deg, #111, #222 60%, rgba(...))`. Radial gradients are not supported. */
export function parseLinearGradient(input: string): GradientSpec | null {
  const match = input.trim().match(/^linear-gradient\\((.*)\\)$/i);
  if (!match) return null;
  const parts = splitTopLevel(match[1]);
  if (parts.length < 2) return null;
  let angleDeg = 180;
  let stopStart = 0;
  const angleMatch = parts[0].match(/^(-?[0-9.]+)deg$/i);
  if (angleMatch) {
    angleDeg = Number(angleMatch[1]);
    stopStart = 1;
  } else if (/^to\\s+/i.test(parts[0])) {
    const dir = parts[0].toLowerCase();
    angleDeg = dir.includes('right') && dir.includes('bottom') ? 135 : dir.includes('left') && dir.includes('bottom') ? 225 : dir.includes('right') ? 90 : dir.includes('left') ? 270 : 180;
    stopStart = 1;
  }
  const rawStops = parts.slice(stopStart);
  const parsed: { color: Rgba; position?: number }[] = [];
  for (let i = 0; i < rawStops.length; i += 1) {
    const isFirst = i === 0;
    const isLast = i === rawStops.length - 1;
    const stop = parseStop(rawStops[i], undefined, isFirst ? 0 : isLast ? 1 : undefined as unknown as number);
    if (!stop) return null;
    const color = parseColor(stop.color);
    if (!color) return null;
    parsed.push({ color, position: stop.position });
  }
  // Fill missing positions by even spacing.
  parsed.forEach((stop, i) => {
    if (stop.position === undefined || Number.isNaN(stop.position)) {
      stop.position = parsed.length === 1 ? 0 : i / (parsed.length - 1);
    }
    stop.position = clamp(stop.position, 0, 1);
  });
  // Enforce non-decreasing positions.
  for (let i = 1; i < parsed.length; i += 1) {
    if ((parsed[i].position as number) < (parsed[i - 1].position as number)) {
      parsed[i].position = parsed[i - 1].position;
    }
  }
  return { angleDeg, stops: parsed as { color: Rgba; position: number }[] };
}

/** Make a canvas fill style from a color or simple linear gradient. Returns null when unreadable. */
export function resolveCanvasFill(
  ctx: CanvasRenderingContext2D,
  css: string,
  x: number,
  y: number,
  w: number,
  h: number,
): string | CanvasGradient | null {
  if (!isGradient(css)) return parseColor(css) ? css : null;
  const grad = parseLinearGradient(css);
  if (!grad) return null;
  const angle = (grad.angleDeg * Math.PI) / 180;
  const vx = Math.sin(angle);
  const vy = -Math.cos(angle);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const half = (Math.abs(w * vx) + Math.abs(h * vy)) / 2;
  const canvasGrad = ctx.createLinearGradient(cx - vx * half, cy - vy * half, cx + vx * half, cy + vy * half);
  for (const stop of grad.stops) canvasGrad.addColorStop(stop.position, rgbaToCss(stop.color));
  return canvasGrad;
}

/**
 * Fill a rectangle with a color or a simple linear gradient.
 * Returns false when the string cannot be parsed, so callers can use a fallback.
 */
export function fillRectWithCss(
  ctx: CanvasRenderingContext2D,
  css: string,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  const style = resolveCanvasFill(ctx, css, x, y, w, h);
  if (!style) return false;
  ctx.fillStyle = style;
  ctx.fillRect(x, y, w, h);
  return true;
}
