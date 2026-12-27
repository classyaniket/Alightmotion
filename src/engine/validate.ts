import { parseColor } from './color';
import { effectKey, parseEffectKey } from './keyframes';
import { EFFECT_MAP, LAYER_PROP_MAP, effectSupportsLayer, isLayerPropKeyframeable } from './registry';
import { ProjectSchema, type Keyframe, type KeyframeValue, type Layer, type Project } from './schema';

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  project: Project | null;
}

const MAX_REPORTED_ERRORS = 40;

/** Sensible ranges for keyframed layer properties. Values outside are errors. */
export const KEYFRAME_LIMITS: Record<string, [number, number]> = {
  x: [-20000, 20000],
  y: [-20000, 20000],
  scale: [0.001, 20],
  scaleX: [0.001, 20],
  scaleY: [0.001, 20],
  rotation: [-3600, 3600],
  opacity: [0, 1],
  anchor: [0, 1],
  fontSize: [4, 500],
  strokeWidth: [0, 80],
  shadowBlur: [0, 120],
  shadowX: [-100, 100],
  shadowY: [-100, 100],
  width: [1, 10000],
  height: [1, 10000],
  radius: [0, 2000],
  volume: [0, 2],
  fadeIn: [0, 30],
  fadeOut: [0, 30],
};

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateParamValue(
  param: { type: string; min?: number; max?: number; options?: { value: string }[]; label: string },
  value: KeyframeValue,
  path: string,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): void {
  if (param.type === 'number') {
    if (!isFiniteNumber(value)) {
      errors.push({ path, message: `${param.label} must be a number.` });
      return;
    }
    if (param.min !== undefined && value < param.min - 1e-9) {
      warnings.push({ path, message: `${param.label} is below ${param.min}; it will be clamped when rendered.` });
    }
    if (param.max !== undefined && value > param.max + 1e-9) {
      warnings.push({ path, message: `${param.label} is above ${param.max}; it will be clamped when rendered.` });
    }
    return;
  }
  if (param.type === 'select') {
    if (typeof value !== 'string' || !param.options?.some((o) => o.value === value)) {
      errors.push({
        path,
        message: `${param.label} must be one of: ${param.options?.map((o) => o.value).join(', ')}.`,
      });
    }
    return;
  }
  if (typeof value !== 'string' || !parseColor(value)) {
    errors.push({ path, message: `${param.label} must be a color like #ff3366.` });
  }
}

export function validateProject(input: unknown): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const parsed = ProjectSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, MAX_REPORTED_ERRORS)) {
      errors.push({ path: issue.path.join('.') || '(root)', message: issue.message });
    }
    return { valid: false, errors, warnings, project: null };
  }

  const project = parsed.data;
  const duration = project.canvas.duration;

  // Normalize beats: sort, dedupe, clamp drops.
  const rawBeats = project.beats;
  const sortedBeats = [...rawBeats].sort((a, b) => a - b);
  const dedupedBeats: number[] = [];
  for (const beat of sortedBeats) {
    if (beat > duration + 1e-6) {
      warnings.push({ path: 'beats', message: `Beat at ${beat.toFixed(2)}s is past the end and was removed.` });
      continue;
    }
    if (dedupedBeats.length === 0 || beat - dedupedBeats[dedupedBeats.length - 1] > 0.02) dedupedBeats.push(beat);
  }
  if (sortedBeats.some((b, i) => rawBeats[i] !== b) || dedupedBeats.length !== rawBeats.length) {
    warnings.push({ path: 'beats', message: 'Beat markers were sorted and cleaned.' });
  }
  project.beats = dedupedBeats;

  project.timeline.forEach((layer, li) => {
    const lp = `timeline.${li}`;
    if (layer.end > duration + 1e-6) {
      errors.push({ path: `${lp}.end`, message: `Layer \"${layer.name}\" ends at ${layer.end}s, past the project end (${duration}s).` });
    }
    if ((layer.type === 'video' || layer.type === 'image' || layer.type === 'audio') && !layer.src) {
      warnings.push({ path: `${lp}.src`, message: `Layer \"${layer.name}\" has no media yet. Pick a file on the phone before export.` });
    }
    if (layer.src && !/^(asset:[A-Za-z0-9-]+|https?:\\/\\/|\\/)/.test(layer.src)) {
      errors.push({ path: `${lp}.src`, message: 'src must start with asset:, http://, https://, or /.' });
    }
    if (layer.type === 'text' && !(layer.text ?? '').trim()) {
      warnings.push({ path: `${lp}.text`, message: `Text layer \"${layer.name}\" is empty.` });
    }

    layer.effects.forEach((fx, fi) => {
      const fp = `${lp}.effects.${fi}`;
      const def = EFFECT_MAP[fx.name];
      if (!def) {
        errors.push({
          path: `${fp}.name`,
          message: `Unknown effect \"${fx.name}\". Use describe_capabilities for the list.`,
        });
        return;
      }
      if (!effectSupportsLayer(def, layer.type)) {
        errors.push({ path: `${fp}.name`, message: `Effect \"${fx.name}\" does not work on ${layer.type} layers.` });
      }
      const paramKeys = new Set(def.params.map((p) => p.key));
      for (const key of Object.keys(fx.params)) {
        if (!paramKeys.has(key)) {
          errors.push({ path: `${fp}.params.${key}`, message: `Unknown param \"${key}\" for effect \"${fx.name}\".` });
        }
      }
      for (const param of def.params) {
        if (fx.params[param.key] !== undefined) {
          validateParamValue(param, fx.params[param.key], `${fp}.params.${param.key}`, errors, warnings);
        }
        const target = effectKey(fx.id, param.key);
        const list = layer.keyframes[target];
        if (!list) continue;
        if (list.length > 0 && !param.keyframable) {
          errors.push({ path: `${lp}.keyframes.${target}`, message: `Param \"${param.key}\" of effect \"${fx.name}\" cannot be keyframed.` });
        }
        list.forEach((kf, ki) => {
          const kp = `${lp}.keyframes.${target}.${ki}`;
          if (kf.time > duration + 1e-6) errors.push({ path: `${kp}.time`, message: `Keyframe time ${kf.time}s is past the project end.` });
          validateParamValue(param, kf.value, `${kp}.value`, errors, warnings);
        });
      }
    });

    for (const [target, list] of Object.entries(layer.keyframes)) {
      const kp = `${lp}.keyframes.${target}`;
      const eff = parseEffectKey(target);
      if (eff) {
        const fx = layer.effects.find((e) => e.id === eff.effectId);
        if (!fx) {
          errors.push({ path: kp, message: `Keyframes point to missing effect \"${eff.effectId}\".` });
          continue;
        }
        const def = EFFECT_MAP[fx.name];
        if (def && !def.params.some((p) => p.key === eff.param)) {
          errors.push({ path: kp, message: `Effect \"${fx.name}\" has no param \"${eff.param}\".` });
        }
      } else {
        if (!isLayerPropKeyframeable(layer.type, target)) {
          errors.push({
            path: kp,
            message: `\"${target}\" is not a keyframable property for ${layer.type} layers.`,
          });
          continue;
        }
        const def = LAYER_PROP_MAP[target];
        list.forEach((kf, ki) => {
          const item = `${kp}.${ki}`;
          if (kf.time > duration + 1e-6) errors.push({ path: `${item}.time`, message: `Keyframe time ${kf.time}s is past the project end.` });
          if (def.kind === 'anchor') {
            if (!Array.isArray(kf.value) || kf.value.length !== 2 || !kf.value.every(isFiniteNumber)) {
              errors.push({ path: `${item}.value`, message: 'Anchor keyframes need two numbers, like [0.5, 0.5].' });
            } else if (kf.value.some((v) => v < 0 || v > 1)) {
              errors.push({ path: `${item}.value`, message: 'Anchor keyframe values must stay between 0 and 1.' });
            }
          } else if (!isFiniteNumber(kf.value)) {
            errors.push({ path: `${item}.value`, message: `${def.label} keyframes need a number.` });
          } else {
            const limit = KEYFRAME_LIMITS[target];
            if (limit && (kf.value < limit[0] || kf.value > limit[1])) {
              errors.push({
                path: `${item}.value`,
                message: `${def.label} must stay between ${limit[0]} and ${limit[1]}.`,
              });
            }
          }
        });
      }

      if (list.length > 0) {
        const wasSorted = list.every((kf, i) => i === 0 || kf.time >= list[i - 1].time - 1e-9);
        list.sort((a, b) => a.time - b.time);
        if (!wasSorted) warnings.push({ path: kp, message: `Keyframes for \"${target}\" were sorted by time.` });
        for (let i = 1; i < list.length; i += 1) {
          if (Math.abs(list[i].time - list[i - 1].time) <= 0.001) {
            warnings.push({ path: kp, message: `Two keyframes for \"${target}\" share a time near ${list[i].time.toFixed(2)}s.` });
          }
        }
      }
    }
  });

  return {
    valid: errors.length === 0,
    errors: errors.slice(0, MAX_REPORTED_ERRORS),
    warnings: warnings.slice(0, MAX_REPORTED_ERRORS),
    project: errors.length === 0 ? project : null,
  };
}

/** Parse and normalize a project, or throw a short readable error. */
export function normalizeProject(input: unknown): Project {
  const result = validateProject(input);
  if (!result.valid || !result.project) {
    const first = result.errors[0];
    throw new Error(first ? `${first.path}: ${first.message}` : 'Project is not valid.');
  }
  return result.project;
}

export interface ProjectSummary {
  name: string;
  canvas: string;
  duration: number;
  fps: number;
  layers: number;
  layerTypes: Record<string, number>;
  effects: number;
  keyframes: number;
  beats: number;
  presets: number;
  missingMedia: string[];
}

export function summarizeProject(project: Project): ProjectSummary {
  const layerTypes: Record<string, number> = {};
  const missingMedia: string[] = [];
  let effects = 0;
  let keyframes = 0;
  for (const layer of project.timeline) {
    layerTypes[layer.type] = (layerTypes[layer.type] ?? 0) + 1;
    effects += layer.effects.length;
    keyframes += Object.values(layer.keyframes).reduce((n, list) => n + list.length, 0);
    if ((layer.type === 'video' || layer.type === 'image' || layer.type === 'audio') && !layer.src) missingMedia.push(layer.name);
  }
  return {
    name: project.name,
    canvas: `${project.canvas.width}x${project.canvas.height}`,
    duration: project.canvas.duration,
    fps: project.canvas.fps,
    layers: project.timeline.length,
    layerTypes,
    effects,
    keyframes,
    beats: project.beats.length,
    presets: project.presets.length,
    missingMedia,
  };
}

/** True when a value fits a keyframe target. Used by UI and tools before editing. */
export function describeKeyframeTarget(layer: Layer, property: string): { kind: 'layer' | 'effect'; valueType: 'number' | 'select' | 'color'; label: string } | null {
  const eff = parseEffectKey(property);
  if (eff) {
    const fx = layer.effects.find((e) => e.id === eff.effectId);
    if (!fx) return null;
    const def = EFFECT_MAP[fx.name];
    const param = def?.params.find((p) => p.key === eff.param);
    if (!def || !param || !param.keyframable) return null;
    return { kind: 'effect', valueType: param.type === 'number' ? 'number' : param.type, label: `${def.label}: ${param.label}` };
  }
  if (!isLayerPropKeyframeable(layer.type, property)) return null;
  const def = LAYER_PROP_MAP[property];
  return { kind: 'layer', valueType: def.kind === 'anchor' ? 'number' : 'number', label: def.label };
}

export type { Keyframe };
