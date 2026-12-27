import { evaluateEasing } from './easing';
import { effectKey, effectNumberAt, effectParamValueAt } from './keyframes';
import { EFFECT_MAP } from './registry';
import type { Effect, KeyframeValue, Layer } from './schema';
import { clamp } from './utils';

export interface EvaluatedEffect {
  id: string;
  name: string;
  enabled: boolean;
  params: Record<string, KeyframeValue>;
}

/** Sample every effect param at a timeline time. Numeric params are clamped to their allowed range. */
export function evaluateEffectsAt(layer: Layer, time: number): EvaluatedEffect[] {
  return layer.effects.map((fx) => {
    const def = EFFECT_MAP[fx.name];
    const params: Record<string, KeyframeValue> = { ...fx.params };
    if (!def) return { id: fx.id, name: fx.name, enabled: fx.enabled, params };
    for (const p of def.params) {
      const base = fx.params[p.key] ?? p.defaultValue;
      let value = effectParamValueAt(layer, fx.id, p.key, time, base);
      if (p.type === 'number') {
        if (typeof value !== 'number' || !Number.isFinite(value)) value = Number(p.defaultValue);
        let n = value as number;
        if (p.min !== undefined) n = Math.max(p.min, n);
        if (p.max !== undefined) n = Math.min(p.max, n);
        if (p.integer) n = Math.round(n);
        value = n;
      } else if (p.type === 'select') {
        if (typeof value !== 'string' || !p.options?.some((o) => o.value === value)) value = String(p.defaultValue);
      }
      params[p.key] = value;
    }
    return { id: fx.id, name: fx.name, enabled: fx.enabled, params };
  });
}

export function fxNumber(fx: EvaluatedEffect | undefined, key: string, fallback: number): number {
  const value = fx?.params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function fxString(fx: EvaluatedEffect | undefined, key: string, fallback: string): string {
  const value = fx?.params[key];
  return typeof value === 'string' ? value : fallback;
}

export function findEffect(effects: EvaluatedEffect[], name: string): EvaluatedEffect | undefined {
  return effects.find((fx) => fx.enabled && fx.name === name);
}

function rawEffectNumber(layer: Layer, fx: Effect, key: string, fallback: number): number {
  const def = EFFECT_MAP[fx.name];
  const param = def?.params.find((p) => p.key === key);
  const raw = fx.params[key] ?? param?.defaultValue ?? fallback;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

/** Speed multiplier from `speed` and `speed_ramp` effects at a local time. */
export function effectiveSpeedAt(layer: Layer, localTime: number, layerDuration: number): number {
  let factor = 1;
  const dur = Math.max(0.001, layerDuration);
  const p = clamp(localTime / dur, 0, 1);
  for (const fx of layer.effects) {
    if (!fx.enabled) continue;
    if (fx.name === 'speed') {
      const speed = effectNumberAt(layer, fx.id, 'speed', layer.start + localTime, rawEffectNumber(layer, fx, 'speed', 1.5));
      factor *= clamp(speed, 0.05, 8);
    } else if (fx.name === 'speed_ramp') {
      const startSpeed = effectNumberAt(layer, fx.id, 'startSpeed', layer.start + localTime, rawEffectNumber(layer, fx, 'startSpeed', 2.2));
      const slowSpeed = effectNumberAt(layer, fx.id, 'slowSpeed', layer.start + localTime, rawEffectNumber(layer, fx, 'slowSpeed', 0.35));
      const endSpeed = effectNumberAt(layer, fx.id, 'endSpeed', layer.start + localTime, rawEffectNumber(layer, fx, 'endSpeed', 2.4));
      const slowStart = clamp(rawEffectNumber(layer, fx, 'slowStart', 0.35), 0, 0.9);
      const slowEnd = clamp(Math.max(rawEffectNumber(layer, fx, 'slowEnd', 0.65), slowStart + 0.02), slowStart + 0.02, 1);
      let speed: number;
      if (p < slowStart) {
        const u = slowStart <= 0 ? 1 : p / slowStart;
        speed = startSpeed + (slowSpeed - startSpeed) * evaluateEasing('easeInOut', u);
      } else if (p <= slowEnd) {
        speed = slowSpeed;
      } else {
        const u = (p - slowEnd) / Math.max(0.001, 1 - slowEnd);
        speed = slowSpeed + (endSpeed - slowSpeed) * evaluateEasing('easeInOut', u);
      }
      factor *= clamp(speed, 0.05, 8);
    }
  }
  return clamp(factor, 0.05, 8);
}

function hasSpeedEffects(layer: Layer): boolean {
  return layer.effects.some((fx) => fx.enabled && (fx.name === 'speed' || fx.name === 'speed_ramp'));
}

function integrateSpeed(layer: Layer, localTime: number, layerDuration: number): number {
  if (localTime <= 0) return 0;
  if (!hasSpeedEffects(layer)) return localTime;

  // Fast path: one constant speed effect and no keyframes on it.
  const enabledSpeed = layer.effects.filter((fx) => fx.enabled && (fx.name === 'speed' || fx.name === 'speed_ramp'));
  if (enabledSpeed.length === 1 && enabledSpeed[0].name === 'speed') {
    const fx = enabledSpeed[0];
    const keys = layer.keyframes[effectKey(fx.id, 'speed')];
    if (!keys || keys.length === 0) {
      return localTime * clamp(rawEffectNumber(layer, fx, 'speed', 1.5), 0.05, 8);
    }
  }

  const steps = clamp(Math.ceil(localTime * 60), 1, 720);
  const dt = localTime / steps;
  let sum = 0;
  for (let i = 0; i < steps; i += 1) {
    const mid = (i + 0.5) * dt;
    sum += effectiveSpeedAt(layer, mid, layerDuration);
  }
  return sum * dt;
}

/**
 * Source time (seconds into the source file) for a layer at a timeline time.
 * Applies trimStart, speed, speed ramp, and freeze frame.
 */
export function mediaTimeAt(layer: Layer, layerLocalTime: number): number {
  const trimStart = layer.trimStart ?? 0;
  const local = Math.max(0, layerLocalTime);
  const layerDuration = Math.max(0.001, layer.end - layer.start);
  let effectiveLocal = local;

  const freeze = layer.effects.find((fx) => fx.enabled && fx.name === 'freeze_frame');
  if (freeze) {
    const at = Math.max(0, rawEffectNumber(layer, freeze, 'at', 1));
    const hold = Math.max(0, rawEffectNumber(layer, freeze, 'duration', 1));
    if (local > at) {
      if (local < at + hold) effectiveLocal = at;
      else effectiveLocal = local - hold;
    }
  }

  return trimStart + integrateSpeed(layer, effectiveLocal, layerDuration);
}

export function layerDuration(layer: Layer): number {
  return Math.max(0.001, layer.end - layer.start);
}

/** Simple rule used by renderer and inspector: audio fade multiplier at a local time. */
export function audioGainAt(layer: Layer, layerLocalTime: number): number {
  const dur = layerDuration(layer);
  const t = clamp(layerLocalTime, 0, dur);
  let gain = layer.volume ?? 1;
  const fadeIn = layer.fadeIn ?? 0;
  const fadeOut = layer.fadeOut ?? 0;
  if (fadeIn > 0 && t < fadeIn) gain *= clamp(t / fadeIn, 0, 1);
  if (fadeOut > 0 && t > dur - fadeOut) gain *= clamp((dur - t) / fadeOut, 0, 1);
  return clamp(gain, 0, 2);
}
