import type { Easing, EasingName } from './schema';

export const EASING_NAMES: EasingName[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold'];

export const EASING_DEFS: Record<
  EasingName,
  { label: string; description: string; points?: [number, number, number, number] }
> = {
  linear: { label: 'Linear', description: 'Same speed from start to end.' },
  easeIn: {
    label: 'Ease in',
    description: 'Starts slow, ends fast.',
    points: [0.42, 0, 1, 1],
  },
  easeOut: {
    label: 'Ease out',
    description: 'Starts fast, ends slow.',
    points: [0, 0, 0.58, 1],
  },
  easeInOut: {
    label: 'Ease in out',
    description: 'Slow at both ends, fast in the middle.',
    points: [0.42, 0, 0.58, 1],
  },
  hold: { label: 'Hold', description: 'Keeps the value until the next keyframe.' },
};

export function makeCubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  return { type: 'cubicBezier', points: [x1, y1, x2, y2] };
}

export function isCubicBezier(easing: Easing): easing is { type: 'cubicBezier'; points: [number, number, number, number] } {
  return typeof easing === 'object' && easing.type === 'cubicBezier';
}

/** CSS-style cubic-bezier timing function. P0=(0,0), P3=(1,1). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (x1 === y1 && x2 === y2) return t;

  const ax = 1 - 3 * x2 + 3 * x1;
  const bx = 3 * x2 - 6 * x1;
  const cx = 3 * x1;
  const ay = 1 - 3 * y2 + 3 * y1;
  const by = 3 * y2 - 6 * y1;
  const cy = 3 * y1;

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  let u = t;
  for (let i = 0; i < 8; i += 1) {
    const x = sampleX(u) - t;
    if (Math.abs(x) < 1e-7) return sampleY(u);
    const dx = sampleDX(u);
    if (Math.abs(dx) < 1e-7) break;
    u -= x / dx;
  }

  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 24; i += 1) {
    const x = sampleX(u);
    if (Math.abs(x - t) < 1e-7) break;
    if (x < t) lo = u;
    else hi = u;
    u = (lo + hi) / 2;
  }
  return sampleY(u);
}

export function evaluateEasing(easing: Easing | undefined, t: number): number {
  const p = t <= 0 ? 0 : t >= 1 ? 1 : t;
  if (!easing || easing === 'linear') return p;
  if (easing === 'hold') return p >= 1 ? 1 : 0;
  if (isCubicBezier(easing)) {
    const [x1, y1, x2, y2] = easing.points;
    return cubicBezier(x1, y1, x2, y2, p);
  }
  const points = EASING_DEFS[easing].points;
  if (!points) return p;
  return cubicBezier(points[0], points[1], points[2], points[3], p);
}

/** Short label for UI and docs. */
export function easingLabel(easing: Easing | undefined): string {
  if (!easing) return 'Linear';
  if (typeof easing === 'string') return EASING_DEFS[easing].label;
  return 'Custom curve';
}
