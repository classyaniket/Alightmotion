export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic pseudo random in [0, 1) from a seed and one or more numbers. */
export function hashRandom(seed: number, ...values: number[]): number {
  let h = Math.floor(seed * 374761393 + 668265263) | 0;
  for (const value of values) {
    const v = Math.floor(value * 1274126177) | 0;
    h = Math.imul(h ^ v, 1274126177);
    h = (h ^ (h >>> 15)) | 0;
    h = Math.imul(h, 2246822519);
    h = (h ^ (h >>> 13)) | 0;
  }
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth signed noise in [-1, 1] built from deterministic sine waves. */
export function smoothNoise(time: number, seed: number, channel = 0): number {
  const t = time + seed * 13.37 + channel * 7.13;
  return (
    Math.sin(t * 1.0 + Math.sin(t * 0.37 + channel) * 2.1) * 0.55 +
    Math.sin(t * 2.31 + 1.7 + channel * 1.3) * 0.3 +
    Math.sin(t * 4.73 + 0.4 + seed) * 0.15
  );
}

export function roundTo(value: number, decimals = 3): number {
  const p = 10 ** decimals;
  return Math.round(value * p) / p;
}

export function uid(prefix: string): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') {
    return `${prefix}_${c.randomUUID().replace(/-/g, '').slice(0, 10)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
}

export function formatTime(seconds: number, fps = 30): string {
  const safe = Math.max(0, seconds);
  const total = Math.floor(safe);
  const frames = Math.floor((safe - total) * fps + 1e-6);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(frames).padStart(2, '0')}`;
}
