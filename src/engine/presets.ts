import { effectKey, parseEffectKey, snapToNearestBeat } from './keyframes';
import { addLayer, commitProject, mutateLayer, uniqueEffectId } from './operations';
import { EFFECT_MAP, type EffectDef } from './registry';
import type { Easing, Effect, Keyframe, KeyframeValue, Layer, Project } from './schema';
import { clamp, roundTo, uid } from './utils';

export interface PresetOptionDef {
  key: string;
  label: string;
  type: 'number' | 'color' | 'select';
  defaultValue: KeyframeValue;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: { value: string; label: string }[];
}

export interface PresetContext {
  project: Project;
  layer: Layer | null;
  start: number;
  options: Record<string, KeyframeValue>;
  duration: number;
  width: number;
  height: number;
}

export interface PresetDef {
  id: string;
  name: string;
  category: 'Beat' | 'Transition' | 'Glitch' | 'Text';
  kind: 'layer' | 'overlay' | 'text';
  description: string;
  options: PresetOptionDef[];
  layerTypes: Layer['type'][] | null;
  layerOptional?: boolean;
  apply: (ctx: PresetContext) => { project: Project; layerId: string | null };
}

const optNum = (
  key: string,
  label: string,
  defaultValue: number,
  min: number,
  max: number,
  step = 0.01,
  unit?: string,
): PresetOptionDef => ({ key, label, type: 'number', defaultValue, min, max, step, unit });

const optColor = (key: string, label: string, defaultValue: string): PresetOptionDef => ({
  key,
  label,
  type: 'color',
  defaultValue,
});

const optSelect = (key: string, label: string, defaultValue: string, options: { value: string; label: string }[]): PresetOptionDef => ({
  key,
  label,
  type: 'select',
  defaultValue,
  options,
});

function numOpt(ctx: PresetContext, key: string): number {
  return Number(ctx.options[key] ?? 0);
}
function strOpt(ctx: PresetContext, key: string): string {
  return String(ctx.options[key] ?? '');
}

interface Point {
  t: number;
  v: KeyframeValue;
  e?: Easing;
}

function cloneLayer(layer: Layer): Layer {
  return JSON.parse(JSON.stringify(layer)) as Layer;
}

function editLayer(project: Project, layerId: string, mutate: (layer: Layer) => void): Project {
  return mutateLayer(project, layerId, (orig) => {
    const layer = cloneLayer(orig);
    mutate(layer);
    return layer;
  });
}

function getOrCreateEffect(layer: Layer, name: string, wantedId?: string): Effect {
  const existing = layer.effects.find((fx) => fx.name === name);
  if (existing) return existing;
  const def = EFFECT_MAP[name];
  if (!def) throw new Error(`Unknown effect "${name}" in preset.`);
  const id = uniqueEffectId(layer, name, wantedId);
  const fx: Effect = {
    id,
    name,
    enabled: true,
    params: Object.fromEntries(def.params.map((p) => [p.key, p.defaultValue])),
  };
  layer.effects.push(fx);
  return fx;
}

function setParams(fx: Effect, values: Record<string, KeyframeValue>): void {
  fx.params = { ...fx.params, ...values };
}

function deleteEffectKeys(layer: Layer, fxId: string): void {
  for (const key of Object.keys(layer.keyframes)) {
    const parsed = parseEffectKey(key);
    if (parsed && parsed.effectId === fxId) delete layer.keyframes[key];
  }
}

function setKeys(layer: Layer, target: string, points: Point[], projectDuration: number): void {
  const map = new Map<string, Keyframe>();
  for (const p of points) {
    const t = roundTo(clamp(p.t, 0, projectDuration), 3);
    map.set(t.toFixed(3), { time: t, value: p.v, easing: p.e ?? 'linear' });
  }
  const list = [...map.values()].sort((a, b) => a.time - b.time);
  layer.keyframes[target] = list;
}

function beatPulseEffect(
  layer: Layer,
  effectName: string,
  param: string,
  beats: number[],
  options: { pre: number; post: number; base: number; peak: number; curve: number },
  projectDuration: number,
): void {
  const fx = getOrCreateEffect(layer, effectName);
  deleteEffectKeys(layer, fx.id);
  setParams(fx, { [param]: options.base });
  const points: Point[] = [];
  for (const rawBeat of beats) {
    const beat = snapToNearestBeat(rawBeat, beats, 0.09);
    if (beat < layer.start - 0.005 || beat > layer.end - 0.04) continue;
    const b = clamp(beat, layer.start, layer.end);
    const pre = Math.max(layer.start, b - options.pre);
    const post = Math.min(layer.end, b + options.post);
    if (pre < b - 0.004) points.push({ t: pre, v: options.base });
    points.push({ t: b, v: options.peak });
    if (post > b + 0.004) points.push({ t: post, v: options.base });
  }
  if (points.length === 0) throw new Error('No beat markers fall inside this layer. Add beat markers or run Find beats first.');
  setKeys(layer, effectKey(fx.id, param), points, projectDuration);
}

const PRESET_DEFS: PresetDef[] = [
  {
    id: 'beat_zoom_pulse',
    name: 'Beat zoom pulse',
    category: 'Beat',
    kind: 'layer',
    description: 'Pulses zoom on every beat marker inside the layer. Classic AMV beat sync.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    options: [optNum('strength', 'Pulse zoom', 1.16, 1.01, 2, 0.01, 'x'), optNum('pre', 'Lead in', 0.06, 0, 0.2, 0.01, 's'), optNum('post', 'Settle', 0.14, 0.02, 0.4, 0.01, 's')],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const beats = ctx.project.beats.filter((b) => b >= layer.start - 0.01 && b <= layer.end).slice(0, 120);
      if (beats.length === 0) throw new Error('No beat markers fall inside this layer. Add beat markers first (add_beat_markers or Find beats).');
      const project = editLayer(ctx.project, layer.id, (l) => {
        beatPulseEffect(
          l,
          'zoom',
          'amount',
          beats,
          { pre: numOpt(ctx, 'pre'), post: numOpt(ctx, 'post'), base: 1, peak: numOpt(ctx, 'strength'), curve: 1 },
          ctx.duration,
        );
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'velocity_edit',
    name: 'Velocity edit',
    category: 'Beat',
    kind: 'layer',
    description: 'Fast-slow-fast speed ramp with a soft zoom punch in the slow part.',
    layerTypes: ['video', 'audio'],
    options: [
      optNum('startSpeed', 'Start speed', 2.2, 0.1, 8, 0.05, 'x'),
      optNum('slowSpeed', 'Slow speed', 0.35, 0.05, 4, 0.05, 'x'),
      optNum('endSpeed', 'End speed', 2.4, 0.1, 8, 0.05, 'x'),
      optNum('slowStart', 'Slow starts at', 0.35, 0.05, 0.85, 0.01),
      optNum('slowEnd', 'Slow ends at', 0.65, 0.15, 0.95, 0.01),
      optNum('zoom', 'Slow zoom punch', 0.08, 0, 0.5, 0.01, 'x'),
    ],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const slowStart = clamp(numOpt(ctx, 'slowStart'), 0.05, 0.85);
      const slowEnd = clamp(numOpt(ctx, 'slowEnd'), 0.15, 0.95);
      if (slowEnd - slowStart < 0.05) throw new Error('slowEnd must be at least 0.05 after slowStart.');
      const project = editLayer(ctx.project, layer.id, (l) => {
        const ramp = getOrCreateEffect(l, 'speed_ramp');
        deleteEffectKeys(l, ramp.id);
        setParams(ramp, {
          startSpeed: numOpt(ctx, 'startSpeed'),
          slowSpeed: numOpt(ctx, 'slowSpeed'),
          endSpeed: numOpt(ctx, 'endSpeed'),
          slowStart,
          slowEnd,
        });
        if (l.type !== 'audio') {
          const zoom = getOrCreateEffect(l, 'zoom');
          deleteEffectKeys(l, zoom.id);
          setParams(zoom, { amount: 1 });
          const span = l.end - l.start;
          const a = l.start + span * slowStart;
          const b = l.start + span * slowEnd;
          const mid = (a + b) / 2;
          const punch = numOpt(ctx, 'zoom');
          if (punch > 0 && span > 0.2) {
            setKeys(
              l,
              effectKey(zoom.id, 'amount'),
              [
                { t: a, v: 1, e: 'easeOut' },
                { t: mid, v: 1 + punch, e: 'easeInOut' },
                { t: b, v: 1 },
              ],
              ctx.duration,
            );
          }
        }
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'whip_pan',
    name: 'Whip pan',
    category: 'Transition',
    kind: 'layer',
    description: 'Fast sideways pan with motion blur at the start and end of the clip.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    options: [
      optSelect('direction', 'Pan to', 'right', [
        { value: 'right', label: 'Right' },
        { value: 'left', label: 'Left' },
      ]),
      optNum('blur', 'Edge blur', 24, 0, 60, 1, 'px'),
    ],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const project = editLayer(ctx.project, layer.id, (l) => {
        const dur = l.end - l.start;
        const edge = Math.min(0.24, dur * 0.3);
        const sign = strOpt(ctx, 'direction') === 'left' ? -1 : 1;
        const offset = ctx.width * 0.96;
        const blur = getOrCreateEffect(l, 'blur');
        deleteEffectKeys(l, blur.id);
        setParams(blur, { radius: numOpt(ctx, 'blur') });
        setKeys(
          l,
          'x',
          [
            { t: l.start, v: l.x - sign * offset, e: 'easeOut' },
            { t: l.start + edge, v: l.x, e: 'linear' },
            { t: l.end - edge, v: l.x, e: 'easeIn' },
            { t: l.end, v: l.x + sign * offset },
          ],
          ctx.duration,
        );
        setKeys(
          l,
          effectKey(blur.id, 'radius'),
          [
            { t: l.start, v: numOpt(ctx, 'blur'), e: 'easeOut' },
            { t: l.start + edge, v: 0, e: 'linear' },
            { t: l.end - edge, v: 0, e: 'easeIn' },
            { t: l.end, v: numOpt(ctx, 'blur') },
          ],
          ctx.duration,
        );
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'slide',
    name: 'Slide',
    category: 'Transition',
    kind: 'layer',
    description: 'Slides the clip in from one side and out the other with ease curves.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    options: [
      optSelect('from', 'Comes from', 'right', [
        { value: 'right', label: 'Right' },
        { value: 'left', label: 'Left' },
        { value: 'bottom', label: 'Bottom' },
        { value: 'top', label: 'Top' },
      ]),
    ],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const project = editLayer(ctx.project, layer.id, (l) => {
        const dur = l.end - l.start;
        const edge = Math.min(0.34, dur * 0.3);
        const from = strOpt(ctx, 'from');
        const horizontal = from === 'left' || from === 'right';
        const base = horizontal ? l.x : l.y;
        const half = horizontal ? ctx.width * 0.95 : ctx.height * 0.95;
        const sign = from === 'right' || from === 'bottom' ? 1 : -1;
        const prop = horizontal ? 'x' : 'y';
        setKeys(
          l,
          prop,
          [
            { t: l.start, v: base + sign * half, e: 'easeOut' },
            { t: l.start + edge, v: base, e: 'linear' },
            { t: l.end - edge, v: base, e: 'easeIn' },
            { t: l.end, v: base - sign * half },
          ],
          ctx.duration,
        );
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'zoom_blur',
    name: 'Zoom blur',
    category: 'Transition',
    kind: 'layer',
    description: 'Punches zoom in and out at the clip edges with blur for a smooth transition.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    options: [optNum('strength', 'Zoom punch', 0.42, 0.05, 2, 0.01, 'x'), optNum('blur', 'Edge blur', 22, 0, 70, 1, 'px')],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const project = editLayer(ctx.project, layer.id, (l) => {
        const dur = l.end - l.start;
        const edge = Math.min(0.28, dur * 0.3);
        const zoom = getOrCreateEffect(l, 'zoom');
        const blur = getOrCreateEffect(l, 'blur');
        deleteEffectKeys(l, zoom.id);
        deleteEffectKeys(l, blur.id);
        setParams(zoom, { amount: 1 });
        setParams(blur, { radius: numOpt(ctx, 'blur') });
        const s = numOpt(ctx, 'strength');
        setKeys(
          l,
          effectKey(zoom.id, 'amount'),
          [
            { t: l.start, v: 1 + s, e: 'easeOut' },
            { t: l.start + edge, v: 1, e: 'linear' },
            { t: l.end - edge, v: 1, e: 'easeIn' },
            { t: l.end, v: 1 + s },
          ],
          ctx.duration,
        );
        const b = numOpt(ctx, 'blur');
        setKeys(
          l,
          effectKey(blur.id, 'radius'),
          [
            { t: l.start, v: b, e: 'easeOut' },
            { t: l.start + edge, v: 0, e: 'linear' },
            { t: l.end - edge, v: 0, e: 'easeIn' },
            { t: l.end, v: b },
          ],
          ctx.duration,
        );
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'shake_3d',
    name: '3D shake',
    category: 'Transition',
    kind: 'layer',
    description: 'Fake 3D camera shake: position shake, rotation shake and a zoom punch at both edges. It is a 2D effect.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    options: [
      optNum('strength', 'Shake strength', 18, 0, 100, 1, 'px'),
      optNum('angle', 'Tilt angle', 2.5, 0, 20, 0.1, '°'),
      optNum('zoom', 'Zoom punch', 0.12, 0, 1, 0.01, 'x'),
    ],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const project = editLayer(ctx.project, layer.id, (l) => {
        const dur = l.end - l.start;
        const edge = Math.min(0.4, dur * 0.3);
        const strength = numOpt(ctx, 'strength');
        const angle = numOpt(ctx, 'angle');
        const shake = getOrCreateEffect(l, 'shake');
        const rot = getOrCreateEffect(l, 'rotation_shake');
        const zoom = getOrCreateEffect(l, 'zoom');
        deleteEffectKeys(l, shake.id);
        deleteEffectKeys(l, rot.id);
        deleteEffectKeys(l, zoom.id);
        setParams(shake, { intensity: 0 });
        setParams(rot, { angle: 0 });
        setParams(zoom, { amount: 1 });
        const times = [
          { t: l.start, hi: true, e: 'easeOut' as Easing },
          { t: l.start + edge, hi: false, e: 'linear' as Easing },
          { t: l.end - edge, hi: false, e: 'easeIn' as Easing },
          { t: l.end, hi: true, e: 'linear' as Easing },
        ];
        setKeys(l, effectKey(shake.id, 'intensity'), times.map((p) => ({ t: p.t, v: p.hi ? strength * 1.4 : 0, e: p.e })), ctx.duration);
        setKeys(l, effectKey(rot.id, 'angle'), times.map((p) => ({ t: p.t, v: p.hi ? angle * 1.4 : 0, e: p.e })), ctx.duration);
        setKeys(
          l,
          effectKey(zoom.id, 'amount'),
          times.map((p) => ({ t: p.t, v: p.hi ? 1 + numOpt(ctx, 'zoom') : 1, e: p.e })),
          ctx.duration,
        );
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'flash_cut',
    name: 'Flash cut',
    category: 'Transition',
    kind: 'overlay',
    description: 'Adds a full-frame solid flash on top of the edit that fades out fast.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    layerOptional: true,
    options: [optColor('color', 'Flash color', '#ffffff'), optNum('hold', 'Fade time', 0.32, 0.08, 1.5, 0.01, 's')],
    apply(ctx) {
      const duration = ctx.project.canvas.duration;
      const start = clamp(ctx.start, 0, Math.max(0, duration - 0.1));
      const fade = clamp(numOpt(ctx, 'hold'), 0.08, 1.5);
      const end = Math.min(duration, start + fade + 0.08);
      const { project, layer } = addLayer(ctx.project, {
        type: 'solid',
        name: 'Flash Cut',
        start,
        end,
        fill: strOpt(ctx, 'color'),
        opacity: 1,
        keyframes: {
          opacity: [
            { time: start, value: 1, easing: 'easeOut' },
            { time: end, value: 0, easing: 'linear' },
          ],
        },
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'shake_transition',
    name: 'Shake transition',
    category: 'Transition',
    kind: 'layer',
    description: 'Camera shake burst at the start and end of the clip.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    options: [optNum('strength', 'Shake strength', 26, 0, 120, 1, 'px'), optNum('speed', 'Shake speed', 12, 1, 30, 0.5)],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const project = editLayer(ctx.project, layer.id, (l) => {
        const dur = l.end - l.start;
        const edge = Math.min(0.4, dur * 0.3);
        const strength = numOpt(ctx, 'strength');
        const shake = getOrCreateEffect(l, 'shake');
        deleteEffectKeys(l, shake.id);
        setParams(shake, { intensity: 0, speed: numOpt(ctx, 'speed') });
        setKeys(
          l,
          effectKey(shake.id, 'intensity'),
          [
            { t: l.start, v: strength, e: 'easeOut' },
            { t: l.start + edge, v: 0, e: 'linear' },
            { t: l.end - edge, v: 0, e: 'easeIn' },
            { t: l.end, v: strength * 0.85 },
          ],
          ctx.duration,
        );
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'rgb_glitch_hit',
    name: 'RGB glitch hit',
    category: 'Glitch',
    kind: 'layer',
    description: 'RGB split and band glitch burst on the clip edges. Good for beat hits.',
    layerTypes: ['video', 'image', 'text', 'shape', 'solid'],
    options: [
      optNum('strength', 'Glitch strength', 0.85, 0, 1, 0.01),
      optNum('rgb', 'RGB split', 18, 0, 80, 1, 'px'),
      optNum('edge', 'Burst time', 0.35, 0.08, 1, 0.01, 's'),
    ],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const project = editLayer(ctx.project, layer.id, (l) => {
        const dur = l.end - l.start;
        const edge = Math.min(numOpt(ctx, 'edge'), dur * 0.3);
        const strength = numOpt(ctx, 'strength');
        const rgb = numOpt(ctx, 'rgb');
        const split = getOrCreateEffect(l, 'rgb_split');
        const glitch = getOrCreateEffect(l, 'glitch');
        deleteEffectKeys(l, split.id);
        deleteEffectKeys(l, glitch.id);
        setParams(split, { amount: 0, angle: 0 });
        setParams(glitch, { intensity: 0 });
        setKeys(
          l,
          effectKey(split.id, 'amount'),
          [
            { t: l.start, v: rgb, e: 'easeOut' },
            { t: l.start + edge, v: 0, e: 'linear' },
            { t: l.end - edge, v: 0, e: 'easeOut' },
            { t: l.end, v: rgb * 0.7 },
          ],
          ctx.duration,
        );
        setKeys(
          l,
          effectKey(glitch.id, 'intensity'),
          [
            { t: l.start, v: strength, e: 'easeOut' },
            { t: l.start + edge, v: 0, e: 'linear' },
            { t: l.end - edge, v: 0, e: 'easeOut' },
            { t: l.end, v: strength * 0.7 },
          ],
          ctx.duration,
        );
      });
      return { project, layerId: layer.id };
    },
  },
  {
    id: 'pop_title',
    name: 'Anime pop title',
    category: 'Text',
    kind: 'text',
    description: 'Pops the text in with overshoot, then adds a light bounce. Text layers only.',
    layerTypes: ['text'],
    options: [optNum('overshoot', 'Pop overshoot', 1.9, 0, 5, 0.05), optNum('bounce', 'Bounce height', 8, 0, 60, 1, 'px')],
    apply(ctx) {
      const layer = ctx.layer as Layer;
      const project = editLayer(ctx.project, layer.id, (l) => {
        const pop = getOrCreateEffect(l, 'text_pop_in');
        setParams(pop, { duration: 0.45, overshoot: numOpt(ctx, 'overshoot'), delay: 0 });
        const bounce = getOrCreateEffect(l, 'text_bounce');
        deleteEffectKeys(l, bounce.id);
        setParams(bounce, { amplitude: numOpt(ctx, 'bounce'), speed: 2, stagger: 0.5 });
      });
      return { project, layerId: layer.id };
    },
  },
];

export const PRESET_MAP: Record<string, PresetDef> = Object.fromEntries(PRESET_DEFS.map((p) => [p.id, p]));

export function presetInfo(def: PresetDef) {
  return {
    id: def.id,
    name: def.name,
    category: def.category,
    kind: def.kind,
    description: def.description,
    options: def.options,
    layerTypes: def.layerTypes,
    layerOptional: Boolean(def.layerOptional),
  };
}

export function listPresets() {
  return PRESET_DEFS.map(presetInfo);
}

function validateOptions(def: PresetDef, incoming: Record<string, unknown> | undefined): Record<string, KeyframeValue> {
  const allowed = new Set(def.options.map((o) => o.key));
  for (const key of Object.keys(incoming ?? {})) {
    if (!allowed.has(key)) {
      throw new Error(`Preset "${def.id}" has no option "${key}". Options: ${def.options.map((o) => o.key).join(', ') || 'none'}.`);
    }
  }
  const merged: Record<string, KeyframeValue> = {};
  for (const option of def.options) {
    const raw = incoming?.[option.key] ?? option.defaultValue;
    if (option.type === 'number') {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new Error(`Option "${option.key}" must be a number.`);
      merged[option.key] = clamp(raw, option.min ?? -Infinity, option.max ?? Infinity);
    } else if (option.type === 'select') {
      if (typeof raw !== 'string' || !option.options?.some((o) => o.value === raw)) {
        throw new Error(`Option "${option.key}" must be one of: ${option.options?.map((o) => o.value).join(', ')}.`);
      }
      merged[option.key] = raw;
    } else {
      if (typeof raw !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(raw)) throw new Error(`Option "${option.key}" must be a hex color.`);
      merged[option.key] = raw;
    }
  }
  return merged;
}

export interface ApplyPresetInput {
  project: Project;
  preset: string;
  layerId?: string;
  options?: Record<string, unknown>;
  start?: number;
}

export interface ApplyPresetResult {
  project: Project;
  preset: string;
  layerId: string | null;
  addedLayerIds: string[];
}

export function applyPreset(input: ApplyPresetInput): ApplyPresetResult {
  const def = PRESET_MAP[input.preset];
  if (!def) throw new Error(`Unknown preset "${input.preset}". Use list_presets to see ids.`);
  let project = input.project;
  let target: Layer | null = null;

  if (input.layerId) {
    target = project.timeline.find((l) => l.id === input.layerId) ?? null;
    if (!target) throw new Error(`Layer "${input.layerId}" was not found.`);
  } else {
    target = [...project.timeline].reverse().find((l) => def.layerTypes?.includes(l.type)) ?? null;
  }

  if (!target && !def.layerOptional) {
    throw new Error(`Preset "${def.id}" needs a layer. Pass layerId of a ${def.layerTypes?.join(', ') ?? 'visual'} layer, or add one first.`);
  }
  if (target && def.layerTypes && !def.layerTypes.includes(target.type)) {
    throw new Error(`Preset "${def.id}" works on ${def.layerTypes.join(', ')} layers, not ${target.type}.`);
  }

  const options = validateOptions(def, input.options);
  const start = clamp(input.start ?? target?.start ?? 0, 0, project.canvas.duration);
  const prevLayerIds = new Set(project.timeline.map((l) => l.id));
  const ctx: PresetContext = {
    project,
    layer: target,
    start,
    options,
    duration: project.canvas.duration,
    width: project.canvas.width,
    height: project.canvas.height,
  };
  const result = def.apply(ctx);
  project = result.project;
  const addedLayerIds = project.timeline.filter((l) => !prevLayerIds.has(l.id)).map((l) => l.id);
  project = commitProject({
    ...project,
    presets: [...project.presets, { id: uid('pre'), name: def.name, preset: def.id, options }].slice(-100),
  });
  return { project, preset: def.id, layerId: result.layerId, addedLayerIds };
}

/** Compact reference text used by docs and tool descriptions. */
export function presetSummary(): { id: string; name: string; params: string[] }[] {
  return PRESET_DEFS.map((def) => ({
    id: def.id,
    name: def.name,
    params: def.options.map((o) => `${o.key}=${String(o.defaultValue)}`),
  }));
}

export type { EffectDef };
