import { mixColorString } from './color';
import { evaluateEasing } from './easing';
import type { Easing, Keyframe, KeyframeValue, Layer } from './schema';
import { clamp } from './utils';

const TIME_TOLERANCE = 0.001;

export function effectKey(effectId: string, param: string): string {
  return `effect.${effectId}.${param}`;
}

export function parseEffectKey(key: string): { effectId: string; param: string } | null {
  const match = key.match(/^effect\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_]+)$/);
  if (!match) return null;
  return { effectId: match[1], param: match[2] };
}

export function interpolateValues(a: KeyframeValue, b: KeyframeValue, t: number): KeyframeValue {
  if (t <= 0) return a;
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.map((v, i) => v + (b[i] - v) * t);
  }
  if (typeof a === 'string' && typeof b === 'string') {
    const mixed = mixColorString(a, b, t);
    if (mixed) return mixed;
  }
  return t >= 1 ? b : a;
}

/**
 * Sample a sorted keyframe list. Before the first key the first value is used.
 * After the last key the last value is used. Easing on key i shapes the segment i -> i+1.
 */
export function sampleKeyframes<T extends KeyframeValue>(
  keyframes: Keyframe[] | undefined,
  time: number,
  fallback: T,
): KeyframeValue {
  if (!keyframes || keyframes.length === 0) return fallback;
  if (keyframes.length === 1) return keyframes[0].value;
  if (time <= keyframes[0].time) return keyframes[0].value;
  const last = keyframes[keyframes.length - 1];
  if (time >= last.time) return last.value;

  for (let i = 0; i < keyframes.length - 1; i += 1) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (time >= a.time && time < b.time) {
      const span = b.time - a.time;
      const raw = span <= 0 ? 1 : (time - a.time) / span;
      const eased = evaluateEasing(a.easing, raw);
      if (a.easing === 'hold') {
        return a.value;
      }
      return interpolateValues(a.value, b.value, eased);
    }
  }
  return last.value;
}

/** Upsert a keyframe at `time`. Sorted output, existing easing is kept when the new one is omitted. */
export function upsertKeyframe(
  keyframes: Keyframe[] | undefined,
  incoming: Keyframe,
  tolerance = TIME_TOLERANCE,
): Keyframe[] {
  const list = [...(keyframes ?? [])];
  const index = list.findIndex((kf) => Math.abs(kf.time - incoming.time) <= tolerance);
  const kf: Keyframe = { ...incoming };
  if (index >= 0) {
    const old = list[index];
    kf.easing = incoming.easing ?? old.easing;
    kf.time = old.time;
    list[index] = kf;
  } else {
    list.push(kf);
  }
  list.sort((a, b) => a.time - b.time);
  return list;
}

export function removeKeyframeAt(
  keyframes: Keyframe[] | undefined,
  time: number,
  tolerance = TIME_TOLERANCE,
): { keyframes: Keyframe[]; removed: boolean } {
  if (!keyframes || keyframes.length === 0) return { keyframes: [], removed: false };
  let removed = false;
  const list = keyframes.filter((kf) => {
    if (Math.abs(kf.time - time) <= tolerance) {
      removed = true;
      return false;
    }
    return true;
  });
  return { keyframes: removed ? list : [...keyframes], removed };
}

export function findKeyframeAt(keyframes: Keyframe[] | undefined, time: number, tolerance = TIME_TOLERANCE): Keyframe | undefined {
  return keyframes?.find((kf) => Math.abs(kf.time - time) <= tolerance);
}

export function snapToNearestBeat(time: number, beats: number[] | undefined, threshold = 0.1): number {
  if (!beats || beats.length === 0) return time;
  let best = time;
  let bestDist = threshold + 1e-9;
  for (const beat of beats) {
    const d = Math.abs(beat - time);
    if (d < bestDist) {
      bestDist = d;
      best = beat;
    }
  }
  return best;
}

/** Value of a layer property at a time, using keyframes first and the base field second. */
export function layerValueAt(layer: Layer, property: string, time: number, fallback?: KeyframeValue): KeyframeValue {
  const base = (layer as unknown as Record<string, KeyframeValue | undefined>)[property];
  // The layer's own field wins. The fallback is only for optional fields that are not set.
  const value = base !== undefined ? base : fallback;
  const list = layer.keyframes[property];
  if (!list || list.length === 0) {
    if (value === undefined) throw new Error(`Layer "${layer.id}" has no value for "${property}".`);
    return value;
  }
  return sampleKeyframes(list, time, value ?? 0);
}

export function layerNumberAt(layer: Layer, property: string, time: number, fallback: number): number {
  const value = layerValueAt(layer, property, time, fallback);
  return typeof value === 'number' ? value : fallback;
}

export function layerAnchorAt(layer: Layer, time: number): [number, number] {
  const value = layerValueAt(layer, 'anchor', time, layer.anchor ?? [0.5, 0.5]);
  if (Array.isArray(value) && value.length >= 2) return [value[0], value[1]];
  return [0.5, 0.5];
}

export function effectParamValueAt(
  layer: Layer,
  effectId: string,
  param: string,
  time: number,
  fallback: KeyframeValue,
): KeyframeValue {
  const key = effectKey(effectId, param);
  const list = layer.keyframes[key];
  if (!list || list.length === 0) return fallback;
  return sampleKeyframes(list, time, fallback);
}

export function effectNumberAt(
  layer: Layer,
  effectId: string,
  param: string,
  time: number,
  fallback: number,
): number {
  const value = effectParamValueAt(layer, effectId, param, time, fallback);
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Shift keyframe times and clamp them into [minTime, maxTime]. */
export function shiftKeyframes(keyframes: Keyframe[], delta: number, minTime = 0, maxTime = Number.POSITIVE_INFINITY): Keyframe[] {
  return keyframes
    .map((kf) => ({ ...kf, time: clamp(kf.time + delta, minTime, maxTime) }))
    .sort((a, b) => a.time - b.time);
}

/** Show the easing used for a keyframe, including a cubicBezier with equal points (linear). */
export function keyframeEasing(easing: Easing | undefined): Easing {
  return easing ?? 'linear';
}

export function isSameEasing(a: Easing | undefined, b: Easing | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  return a.type === b.type && a.points.every((v, i) => v === b.points[i]);
}

/** Convert any keyframe target value to an easing object for the UI. */
export function easingKind(easing: Easing | undefined): string {
  if (!easing) return 'linear';
  return typeof easing === 'string' ? easing : 'cubicBezier';
}
