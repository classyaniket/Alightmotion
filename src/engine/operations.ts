import { mediaTimeAt } from './evaluate';
import { effectKey, parseEffectKey, removeKeyframeAt, sampleKeyframes, upsertKeyframe, findKeyframeAt } from './keyframes';
import {
  ASPECT_RATIO_PRESETS,
  EFFECT_MAP,
  LAYER_PROPS,
  LIMITS,
  TYPE_DEFAULTS,
  effectSupportsLayer,
  isLayerPropKeyframeable,
} from './registry';
import {
  EasingSchema,
  EffectSchema,
  IdSchema,
  KeyframeSchema,
  LayerSchema,
  MIN_LAYER_DURATION,
  type Easing,
  type Effect,
  type Keyframe,
  type KeyframeValue,
  type Layer,
  type LayerType,
  type Project,
} from './schema';
import { clamp, uid } from './utils';
import { describeKeyframeTarget, validateProject } from './validate';

export interface CreateProjectInput {
  id?: string;
  name?: string;
  width?: number;
  height?: number;
  fps?: 24 | 30 | 60;
  duration?: number;
  background?: string;
}

export function createProject(input: CreateProjectInput = {}): Project {
  const width = input.width ?? (input.height ? Math.round((input.height * 9) / 16) : 1080);
  const height = input.height ?? Math.round((width * 16) / 9);
  const raw = {
    version: 1,
    id: input.id ?? uid('prj'),
    name: input.name ?? 'Untitled Edit',
    canvas: {
      width,
      height,
      fps: input.fps ?? 30,
      duration: input.duration ?? 15,
      background: input.background ?? '#07080d',
    },
    timeline: [],
    beats: [],
    presets: [],
    meta: {},
  };
  return finalizeProject(raw);
}

export type CreateLayerInput = Partial<Omit<Layer, 'type' | 'id' | 'start' | 'end' | 'name' | 'keyframes' | 'effects'>> & {
  type: LayerType;
  id?: string;
  name?: string;
  start?: number;
  end?: number;
  keyframes?: Record<string, Keyframe[]>;
  effects?: Effect[];
};

const ID_PREFIX: Record<LayerType, string> = {
  video: 'vid',
  image: 'img',
  text: 'txt',
  shape: 'shp',
  solid: 'sld',
  audio: 'aud',
  adjustment: 'adj',
};

function uniqueLayerId(project: Project, prefix: string): string {
  let id = uid(prefix);
  let guard = 0;
  while (project.timeline.some((l) => l.id === id) && guard < 20) {
    id = uid(prefix);
    guard += 1;
  }
  return id;
}

export function uniqueEffectId(layer: Layer, effect: string, wanted?: string): string {
  const base = (wanted ?? `fx_${effect}`).slice(0, 40);
  IdSchema.parse(base);
  if (!layer.effects.some((fx) => fx.id === base)) return base;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${base}_${i}`;
    if (!layer.effects.some((fx) => fx.id === candidate)) return candidate;
  }
  return `${base}_${Math.floor(Math.random() * 10000)}`;
}

function typeDefaults(type: LayerType): Record<string, unknown> {
  switch (type) {
    case 'text':
      return { ...TYPE_DEFAULTS.text };
    case 'shape':
      return { ...TYPE_DEFAULTS.shape, strokeWidth: 0 };
    case 'solid':
      return { ...TYPE_DEFAULTS.solid };
    case 'video':
      return { fit: TYPE_DEFAULTS.media.fit, trimStart: 0 };
    case 'image':
      return { fit: TYPE_DEFAULTS.media.fit };
    case 'audio':
      return { ...TYPE_DEFAULTS.audio, fadeIn: 0.2, fadeOut: 0.2 };
    case 'adjustment':
      return { blendMode: 'normal' as const };
  }
}

export function createLayer(project: Project, input: CreateLayerInput): Layer {
  const duration = project.canvas.duration;
  const type = input.type;
  const existingIds = new Set(project.timeline.map((l) => l.id));
  let id = input.id ?? uniqueLayerId(project, ID_PREFIX[type]);
  if (existingIds.has(id)) throw new Error(`Layer id "${id}" already exists.`);
  IdSchema.parse(id);

  const start = input.start ?? 0;
  if (start < 0 || start >= duration) {
    throw new Error(`start must be between 0 and ${duration}s (leave room for at least ${MIN_LAYER_DURATION}s).`);
  }
  const defaultLength = type === 'solid' ? 4 : type === 'audio' ? 8 : type === 'video' ? duration - start : 3;
  const end = input.end ?? Math.min(duration, start + defaultLength);
  if (end - start < MIN_LAYER_DURATION - 1e-6) {
    throw new Error(`end must be at least ${MIN_LAYER_DURATION}s after start (got start ${start}, end ${end}).`);
  }
  if (end > duration + 1e-6) {
    throw new Error(`end must be ${duration}s or less (got ${end}). Use canvas.duration for the project length.`);
  }

  const rawName: Record<LayerType, string> = {
    video: 'Video',
    image: 'Image',
    text: 'Text',
    shape: 'Shape',
    solid: 'Solid',
    audio: 'Audio',
    adjustment: 'Adjustment',
  };
  const base: Record<string, unknown> = {
    ...typeDefaults(type),
    ...input,
    name: input.name ?? rawName[type],
    keyframes: input.keyframes ?? {},
    effects: input.effects ?? [],
    id,
    type,
    start,
    end,
  };
  // Strip undefined keys so schema defaults apply cleanly.
  for (const key of Object.keys(base)) {
    if (base[key] === undefined) delete base[key];
  }

  const parsed = LayerSchema.safeParse(base);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => `${i.path.join('.') || 'layer'}: ${i.message}`).join('; '));
  }
  return parsed.data;
}

function findLayer(project: Project, layerId: string): Layer {
  const layer = project.timeline.find((l) => l.id === layerId);
  if (!layer) throw new Error(`Layer "${layerId}" was not found.`);
  return layer;
}

function finalizeProject(input: unknown): Project {
  const result = validateProject(input);
  if (!result.valid || !result.project) {
    const message = result.errors
      .slice(0, 4)
      .map((e) => `${e.path}: ${e.message}`)
      .join(' | ');
    throw new Error(message || 'Project is not valid.');
  }
  return result.project;
}

function withLayer(project: Project, layerId: string, updater: (layer: Layer) => Layer): Project {
  const index = project.timeline.findIndex((l) => l.id === layerId);
  if (index < 0) throw new Error(`Layer "${layerId}" was not found.`);
  const timeline = project.timeline.map((l, i) => (i === index ? updater(l) : l));
  return { ...project, timeline };
}

export function addLayer(project: Project, input: CreateLayerInput): { project: Project; layer: Layer } {
  if (project.timeline.length >= LIMITS.maxLayers) {
    throw new Error(`This project already has the maximum of ${LIMITS.maxLayers} layers.`);
  }
  const layer = createLayer(project, input);
  const next = finalizeProject({ ...project, timeline: [...project.timeline, layer] });
  return { project: next, layer: next.timeline[next.timeline.length - 1] };
}

/** Validate and normalize a changed project. Throws a readable error when invalid. */
export function commitProject(project: Project): Project {
  return finalizeProject(project);
}

/** Change the canvas to a preset aspect ratio, rescaling layer positions to fit. */
export function setCanvasAspect(project: Project, presetId: string): Project {
  const preset = ASPECT_RATIO_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    throw new Error(`Unknown aspect ratio preset "${presetId}".`);
  }
  return setCanvas(project, preset.width, preset.height);
}

/** Change the canvas to a custom size, remapping layer coordinates by the scale between old and new. */
export function setCanvas(project: Project, width: number, height: number): Project {
  const w = Math.max(180, Math.round(width));
  const h = Math.max(180, Math.round(height));
  const oldW = project.canvas.width;
  const oldH = project.canvas.height;
  // Scale layer x/y offsets so layers stay roughly in the same relative place.
  const sx = oldW > 0 ? w / oldW : 1;
  const sy = oldH > 0 ? h / oldH : 1;
  const remap = (v: number): number => Math.round(v);
  const timeline = project.timeline.map((layer) => ({
    ...layer,
    x: remap(layer.x * sx),
    y: remap(layer.y * sy),
  }));
  return finalizeProject({
    ...project,
    canvas: { ...project.canvas, width: w, height: h },
    timeline,
  });
}

/** Low-level layer edit for presets and the UI. Runs full validation.
 * Keyframes and effects are organized, structural fields (id, type) cannot change. */
export function mutateLayer(project: Project, layerId: string, updater: (layer: Layer) => Layer): Project {
  return finalizeProject(withLayer(project, layerId, (layer) => {
    const next = updater(layer);
    if (next.id !== layer.id || next.type !== layer.type) throw new Error('Layer id and type cannot be changed by mutateLayer.');
    return next;
  }));
}

export function removeLayer(project: Project, layerId: string): Project {
  findLayer(project, layerId);
  return finalizeProject({ ...project, timeline: project.timeline.filter((l) => l.id !== layerId) });
}

const UPDATEABLE_KEYS = new Set<string>([
  'name',
  'start',
  'end',
  'locked',
  'visible',
  'x',
  'y',
  'scale',
  'scaleX',
  'scaleY',
  'rotation',
  'opacity',
  'anchor',
  'text',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'align',
  'color',
  'strokeColor',
  'strokeWidth',
  'shadowColor',
  'shadowBlur',
  'shadowX',
  'shadowY',
  'lineHeight',
  'shape',
  'width',
  'height',
  'fill',
  'stroke',
  'radius',
  'src',
  'fit',
  'trimStart',
  'volume',
  'fadeIn',
  'fadeOut',
]);

export function updateLayer(project: Project, layerId: string, patch: Record<string, unknown>): Project {
  const layer = findLayer(project, layerId);
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id') throw new Error('Layer id cannot be changed.');
    if (key === 'type') throw new Error('Layer type cannot be changed. Remove the layer and add a new one.');
    if (key === 'keyframes' || key === 'effects') {
      throw new Error(`Use the keyframe and effect tools to change "${key}".`);
    }
    if (!UPDATEABLE_KEYS.has(key)) throw new Error(`"${key}" is not an editable layer field.`);
    if (value !== undefined) clean[key] = value;
  }
  // Remove undefined optional fields only when explicitly set to null.
  for (const [key, value] of Object.entries(clean)) {
    if (value === null) delete clean[key];
  }
  const candidate: Record<string, unknown> = { ...layer, ...clean };
  if (clean.name !== undefined) {
    const next = finalizeProject(withLayer(project, layerId, () => candidate as Layer));
    return next;
  }
  // LayerSchema cannot be parsed through finalizeProject without the full timeline, so it validates everything.
  return finalizeProject(withLayer(project, layerId, () => candidate as Layer));
}

function assertEasing(easing: Easing | undefined): Easing | undefined {
  if (easing === undefined) return undefined;
  const parsed = EasingSchema.safeParse(easing);
  if (!parsed.success) throw new Error(`Bad easing: ${parsed.error.issues[0]?.message ?? 'invalid value'}`);
  return parsed.data;
}

function assertTargetAndValue(layer: Layer, property: string, value: KeyframeValue): void {
  const target = describeKeyframeTarget(layer, property);
  if (!target) {
    throw new Error(`"${property}" is not a keyframable property on this ${layer.type} layer.`);
  }
  if (parseEffectKey(property)) {
    if (target.valueType === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
      throw new Error(`"${property}" needs a number value.`);
    }
    if (target.valueType !== 'number' && typeof value !== 'string') {
      throw new Error(`"${property}" needs a string value.`);
    }
    return;
  }
  const def = LAYER_PROPS.find((p) => p.key === property);
  if (!def) throw new Error(`Unknown property "${property}".`);
  if (def.kind === 'anchor') {
    if (!Array.isArray(value) || value.length !== 2 || !value.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      throw new Error('Anchor keyframes need two numbers, like [0.5, 0.5].');
    }
    if (value.some((v) => v < 0 || v > 1)) throw new Error('Anchor values must stay between 0 and 1.');
    return;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`"${property}" needs a number value.`);
  }
}

export interface AddKeyframeInput {
  layerId: string;
  property: string;
  time: number;
  value: KeyframeValue;
  easing?: Easing;
}

export function addKeyframe(project: Project, input: AddKeyframeInput): { project: Project; keyframe: Keyframe } {
  const layer = findLayer(project, input.layerId);
  assertTargetAndValue(layer, input.property, input.value);
  if (!Number.isFinite(input.time) || input.time < 0 || input.time > project.canvas.duration + 1e-9) {
    throw new Error(`time must be between 0 and ${project.canvas.duration}s.`);
  }
  const easing = assertEasing(input.easing);
  const incoming: Keyframe = { time: clamp(input.time, 0, project.canvas.duration), value: input.value, ...(easing ? { easing } : {}) };
  KeyframeSchema.parse(incoming);
  const list = upsertKeyframe(layer.keyframes[input.property], incoming);
  const next = finalizeProject(
    withLayer(project, input.layerId, (l) => ({
      ...l,
      keyframes: { ...l.keyframes, [input.property]: list },
    })),
  );
  const nextLayer = findLayer(next, input.layerId);
  const keyframe = findKeyframeAt(nextLayer.keyframes[input.property], incoming.time) ?? incoming;
  return { project: next, keyframe };
}

export function removeKeyframe(project: Project, input: { layerId: string; property: string; time: number }): { project: Project; removed: boolean } {
  const layer = findLayer(project, input.layerId);
  if (!describeKeyframeTarget(layer, input.property)) {
    throw new Error(`"${input.property}" is not a keyframable property on this layer.`);
  }
  const result = removeKeyframeAt(layer.keyframes[input.property], input.time);
  if (!result.removed) return { project, removed: false };
  const next = finalizeProject(
    withLayer(project, input.layerId, (l) => {
      const keyframes = { ...l.keyframes };
      if (result.keyframes.length === 0) delete keyframes[input.property];
      else keyframes[input.property] = result.keyframes;
      return { ...l, keyframes };
    }),
  );
  return { project: next, removed: true };
}

export function setEasing(project: Project, input: { layerId: string; property: string; time: number; easing: Easing }): Project {
  const layer = findLayer(project, input.layerId);
  const list = layer.keyframes[input.property];
  if (!list || list.length === 0) throw new Error(`No keyframes on "${input.property}".`);
  const easing = assertEasing(input.easing);
  if (!easing) throw new Error('easing is required.');
  const index = list.findIndex((kf) => Math.abs(kf.time - input.time) <= 0.001);
  if (index < 0) throw new Error(`No keyframe on "${input.property}" near ${input.time}s.`);
  const nextList = list.map((kf, i) => (i === index ? { ...kf, easing } : kf));
  return finalizeProject(
    withLayer(project, input.layerId, (l) => ({
      ...l,
      keyframes: { ...l.keyframes, [input.property]: nextList },
    })),
  );
}

function assertParamValue(def: { type: string; label: string; options?: { value: string }[] }, value: unknown): void {
  if (def.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${def.label} must be a number.`);
    return;
  }
  if (def.type === 'select') {
    if (typeof value !== 'string' || !def.options?.some((o) => o.value === value)) {
      throw new Error(`${def.label} must be one of: ${def.options?.map((o) => o.value).join(', ')}.`);
    }
    return;
  }
  if (typeof value !== 'string') throw new Error(`${def.label} must be a color string.`);
}

export interface AddEffectInput {
  layerId: string;
  effect: string;
  id?: string;
  enabled?: boolean;
  params?: Record<string, KeyframeValue>;
}

export function addEffect(project: Project, input: AddEffectInput): { project: Project; effectId: string } {
  const layer = findLayer(project, input.layerId);
  const def = EFFECT_MAP[input.effect];
  if (!def) throw new Error(`Unknown effect "${input.effect}". Use describe_capabilities to see effect names.`);
  if (!effectSupportsLayer(def, layer.type)) {
    throw new Error(`Effect "${input.effect}" does not work on ${layer.type} layers.`);
  }
  if (layer.effects.length >= LIMITS.maxEffectsPerLayer) {
    throw new Error(`A layer can have at most ${LIMITS.maxEffectsPerLayer} effects.`);
  }
  const id = uniqueEffectId(layer, input.effect, input.id);
  const params: Record<string, KeyframeValue> = {};
  for (const p of def.params) params[p.key] = p.defaultValue;
  for (const [key, value] of Object.entries(input.params ?? {})) {
    const p = def.params.find((item) => item.key === key);
    if (!p) throw new Error(`Effect "${input.effect}" has no param "${key}". Params: ${def.params.map((x) => x.key).join(', ')}.`);
    assertParamValue(p, value);
    params[key] = value;
  }
  const fx = EffectSchema.parse({ id, name: input.effect, enabled: input.enabled ?? true, params });
  const next = finalizeProject(withLayer(project, input.layerId, (l) => ({ ...l, effects: [...l.effects, fx] })));
  return { project: next, effectId: id };
}

export interface SetEffectParamInput {
  layerId: string;
  effectId: string;
  param: string;
  value: KeyframeValue;
  time?: number;
  easing?: Easing;
}

export function setEffectParam(project: Project, input: SetEffectParamInput): Project {
  const layer = findLayer(project, input.layerId);
  const fx = layer.effects.find((e) => e.id === input.effectId);
  if (!fx) throw new Error(`Effect "${input.effectId}" was not found on layer "${layer.name}".`);
  const def = EFFECT_MAP[fx.name];
  const param = def?.params.find((p) => p.key === input.param);
  if (!def || !param) {
    throw new Error(`Effect "${fx.name}" has no param "${input.param}". Params: ${def?.params.map((p) => p.key).join(', ') ?? 'none'}.`);
  }
  assertParamValue(param, input.value);
  const key = effectKey(fx.id, param.key);

  if (input.time !== undefined) {
    if (!param.keyframable) throw new Error(`Param "${param.key}" of "${fx.name}" cannot be keyframed. Set it without time.`);
    if (input.time < 0 || input.time > project.canvas.duration + 1e-9) {
      throw new Error(`time must be between 0 and ${project.canvas.duration}s.`);
    }
    const easing = assertEasing(input.easing);
    const list = upsertKeyframe(layer.keyframes[key], {
      time: clamp(input.time, 0, project.canvas.duration),
      value: input.value,
      ...(easing ? { easing } : {}),
    });
    return finalizeProject(
      withLayer(project, input.layerId, (l) => ({
        ...l,
        keyframes: { ...l.keyframes, [key]: list },
      })),
    );
  }

  const existingKeys = layer.keyframes[key];
  if (existingKeys && existingKeys.length > 0) {
    throw new Error(`"${key}" has keyframes. Pass time to change a keyframe, or remove those keyframes first.`);
  }
  return finalizeProject(
    withLayer(project, input.layerId, (l) => ({
      ...l,
      effects: l.effects.map((e) => (e.id === fx.id ? { ...e, params: { ...e.params, [param.key]: input.value } } : e)),
    })),
  );
}

export const TEXT_ANIMATIONS = ['typewriter', 'pop_in', 'bounce', 'neon', 'wave', 'shake'] as const;
export type TextAnimation = (typeof TEXT_ANIMATIONS)[number];
export const TEXT_ANIMATION_EFFECT: Record<TextAnimation, string> = {
  typewriter: 'text_typewriter',
  pop_in: 'text_pop_in',
  bounce: 'text_bounce',
  neon: 'text_neon',
  wave: 'text_wave',
  shake: 'text_shake',
};

export interface AddTextAnimationInput {
  layerId: string;
  animation: TextAnimation | string;
  params?: Record<string, KeyframeValue>;
  enabled?: boolean;
}

/** Add (or update) a named text animation on a text layer. */
export function addTextAnimation(project: Project, input: AddTextAnimationInput): { project: Project; effectId: string } {
  const effectName = TEXT_ANIMATION_EFFECT[input.animation as TextAnimation];
  if (!effectName) {
    throw new Error(`Unknown text animation "${input.animation}". Use one of: ${TEXT_ANIMATIONS.join(', ')}.`);
  }
  const layer = findLayer(project, input.layerId);
  if (layer.type !== 'text') throw new Error('Text animations only work on text layers.');
  const def = EFFECT_MAP[effectName];
  const params = input.params ?? {};
  for (const [key, value] of Object.entries(params)) {
    const param = def.params.find((p) => p.key === key);
    if (!param) throw new Error(`Animation "${input.animation}" has no param "${key}". Params: ${def.params.map((p) => p.key).join(', ')}.`);
    assertParamValue(param, value);
  }
  const existing = layer.effects.find((fx) => fx.name === effectName);
  if (existing) {
    const next = mutateLayer(project, input.layerId, (l) => ({
      ...l,
      effects: l.effects.map((fx) =>
        fx.id === existing.id
          ? { ...fx, params: { ...fx.params, ...params }, enabled: input.enabled ?? fx.enabled }
          : fx,
      ),
    }));
    return { project: next, effectId: existing.id };
  }
  const result = addEffect(project, {
    layerId: input.layerId,
    effect: effectName,
    params,
    enabled: input.enabled ?? true,
  });
  return { project: result.project, effectId: result.effectId };
}

export function removeEffect(project: Project, input: { layerId: string; effectId: string }): Project {
  const layer = findLayer(project, input.layerId);
  if (!layer.effects.some((e) => e.id === input.effectId)) {
    throw new Error(`Effect "${input.effectId}" was not found on layer "${layer.name}".`);
  }
  return finalizeProject(
    withLayer(project, input.layerId, (l) => {
      const keyframes: Record<string, Keyframe[]> = {};
      for (const [key, list] of Object.entries(l.keyframes)) {
        const parsed = parseEffectKey(key);
        if (parsed && parsed.effectId === input.effectId) continue;
        keyframes[key] = list;
      }
      return { ...l, effects: l.effects.filter((e) => e.id !== input.effectId), keyframes };
    }),
  );
}

export interface BeatMarkerInput {
  times?: number[];
  bpm?: number;
  offset?: number;
  count?: number;
  replace?: boolean;
}

export function addBeatMarkers(project: Project, input: BeatMarkerInput): Project {
  const duration = project.canvas.duration;
  let incoming: number[] = [];
  if (input.times && input.times.length > 0) {
    incoming = input.times.filter((t) => Number.isFinite(t)).map((t) => clamp(t, 0, duration));
  } else if (input.bpm !== undefined) {
    if (!Number.isFinite(input.bpm) || input.bpm < 20 || input.bpm > 300) throw new Error('bpm must be between 20 and 300.');
    const step = 60 / input.bpm;
    const offset = input.offset ?? 0;
    const limit = input.count ?? Math.floor((duration - offset) / step) + 1;
    for (let i = 0; i < Math.min(limit, LIMITS.maxBeats); i += 1) {
      const t = offset + i * step;
      if (t > duration + 1e-6) break;
      incoming.push(Number(t.toFixed(4)));
    }
  } else {
    throw new Error('Pass times[] or bpm.');
  }
  const merged = input.replace ? incoming : [...project.beats, ...incoming];
  merged.sort((a, b) => a - b);
  const deduped: number[] = [];
  for (const t of merged) {
    if (deduped.length === 0 || t - deduped[deduped.length - 1] > 0.02) deduped.push(Number(t.toFixed(4)));
  }
  if (deduped.length > LIMITS.maxBeats) throw new Error(`A project can have at most ${LIMITS.maxBeats} beat markers.`);
  return finalizeProject({ ...project, beats: deduped });
}

function remapEffectIds(layer: Layer): { layer: Layer; idMap: Map<string, string> } {
  const stub: Layer = { ...layer, effects: [] };
  const idMap = new Map<string, string>();
  const effects = layer.effects.map((fx) => {
    const newId = uniqueEffectId({ ...stub, effects: [...stub.effects] }, fx.name);
    stub.effects.push({ ...fx, id: newId });
    idMap.set(fx.id, newId);
    return { ...fx, id: newId };
  });
  const keyframes: Record<string, Keyframe[]> = {};
  for (const [key, list] of Object.entries(layer.keyframes)) {
    const parsed = parseEffectKey(key);
    if (parsed) {
      const newId = idMap.get(parsed.effectId);
      if (!newId) continue;
      keyframes[effectKey(newId, parsed.param)] = list.map((kf) => ({ ...kf }));
    } else {
      keyframes[key] = list.map((kf) => ({ ...kf }));
    }
  }
  return { layer: { ...layer, effects, keyframes }, idMap };
}

export function duplicateLayer(project: Project, layerId: string): { project: Project; layer: Layer } {
  const index = project.timeline.findIndex((l) => l.id === layerId);
  if (index < 0) throw new Error(`Layer "${layerId}" was not found.`);
  if (project.timeline.length >= LIMITS.maxLayers) throw new Error(`This project already has ${LIMITS.maxLayers} layers.`);
  const original = project.timeline[index];
  const newId = uniqueLayerId(project, ID_PREFIX[original.type]);
  const { layer: remapped } = remapEffectIds(original);
  const copy: Layer = {
    ...remapped,
    id: newId,
    name: `${original.name} copy`.slice(0, 80),
    keyframes: Object.fromEntries(Object.entries(remapped.keyframes).map(([k, v]) => [k, v.map((kf) => ({ ...kf }))])),
  };
  const timeline = [...project.timeline];
  timeline.splice(index + 1, 0, copy);
  const next = finalizeProject({ ...project, timeline });
  return { project: next, layer: next.timeline[index + 1] };
}

function boundaryKeyframe(list: Keyframe[], time: number): { keyframe: Keyframe; incomingEasing: Easing | undefined } {
  const exact = findKeyframeAt(list, time, 0.0005);
  if (exact) return { keyframe: { ...exact }, incomingEasing: exact.easing };
  const value = sampleKeyframes(list, time, 0);
  let incoming: Easing | undefined;
  for (const kf of list) {
    if (kf.time < time) incoming = kf.easing;
    else break;
  }
  return { keyframe: { time, value, easing: 'linear' }, incomingEasing: incoming ?? 'linear' };
}

/** Split a layer at a timeline time. Keyframes and echo/speed state carry over. */
export function splitLayerAt(project: Project, layerId: string, time: number): { project: Project; left: Layer; right: Layer } {
  const index = project.timeline.findIndex((l) => l.id === layerId);
  if (index < 0) throw new Error(`Layer "${layerId}" was not found.`);
  const layer = project.timeline[index];
  if (time <= layer.start + MIN_LAYER_DURATION || time >= layer.end - MIN_LAYER_DURATION) {
    throw new Error(`Move the playhead inside the layer (at least ${MIN_LAYER_DURATION}s from each edge) to split it.`);
  }
  const newId = uniqueLayerId(project, ID_PREFIX[layer.type]);
  const { layer: rightBase, idMap } = remapEffectIds(layer);
  const rightTrim = mediaTimeAt(layer, time - layer.start);

  const leftKeys: Record<string, Keyframe[]> = {};
  const rightKeys: Record<string, Keyframe[]> = {};
  for (const [key, list] of Object.entries(layer.keyframes)) {
    if (!list || list.length === 0) continue;
    const { keyframe, incomingEasing } = boundaryKeyframe(list, time);
    const before = list.filter((kf) => kf.time < time - 0.0005);
    const after = list.filter((kf) => kf.time > time + 0.0005);
    const isExact = Math.abs(keyframe.time - time) <= 0.0005;
    leftKeys[key] = [...before, { ...keyframe, easing: 'linear' }];
    const parsed = parseEffectKey(key);
    const rightKey = parsed ? effectKey(idMap.get(parsed.effectId) ?? parsed.effectId, parsed.param) : key;
    rightKeys[rightKey] = [{ ...keyframe, easing: isExact ? (keyframe.easing ?? incomingEasing) : incomingEasing }, ...after];
  }

  const left: Layer = { ...layer, end: time, keyframes: leftKeys };
  const right: Layer = {
    ...rightBase,
    id: newId,
    name: `${layer.name} B`.slice(0, 80),
    start: time,
    end: layer.end,
    trimStart: layer.type === 'video' || layer.type === 'audio' ? rightTrim : layer.trimStart,
    keyframes: rightKeys,
  };
  const timeline = [...project.timeline];
  timeline.splice(index, 1, left, right);
  const next = finalizeProject({ ...project, timeline });
  return { project: next, left: next.timeline[index], right: next.timeline[index + 1] };
}

export type ReorderDirection = 'up' | 'down' | 'top' | 'bottom';

/** Move a layer in paint order. "up" means closer to the top (later in the array). */
export function reorderLayer(project: Project, layerId: string, direction: ReorderDirection): Project {
  const index = project.timeline.findIndex((l) => l.id === layerId);
  if (index < 0) throw new Error(`Layer "${layerId}" was not found.`);
  const timeline = [...project.timeline];
  const [layer] = timeline.splice(index, 1);
  let target = index;
  if (direction === 'up') target = Math.min(timeline.length, index + 1);
  if (direction === 'down') target = Math.max(0, index - 1);
  if (direction === 'top') target = timeline.length;
  if (direction === 'bottom') target = 0;
  timeline.splice(target, 0, layer);
  return finalizeProject({ ...project, timeline });
}

/** Add or replace a layer value at the playhead: keyed properties get a new keyframe. */
export function setLayerPropAt(
  project: Project,
  layerId: string,
  property: string,
  value: KeyframeValue,
  time: number,
): Project {
  const layer = findLayer(project, layerId);
  const list = layer.keyframes[property];
  if (list && list.length > 0) {
    return addKeyframe(project, { layerId, property, time, value }).project;
  }
  return updateLayer(project, layerId, { [property]: value });
}

/** Move or scale a keyframe by drag. Time is clamped to 0..duration and kept sorted. */
export function moveKeyframe(
  project: Project,
  input: { layerId: string; property: string; fromTime: number; toTime: number; value?: KeyframeValue },
): Project {
  const layer = findLayer(project, input.layerId);
  const list = layer.keyframes[input.property];
  if (!list || list.length === 0) throw new Error(`No keyframes on "${input.property}".`);
  const index = list.findIndex((kf) => Math.abs(kf.time - input.fromTime) <= 0.001);
  if (index < 0) throw new Error(`No keyframe near ${input.fromTime}s on "${input.property}".`);
  const moved: Keyframe = { ...list[index], time: clamp(input.toTime, 0, project.canvas.duration) };
  if (input.value !== undefined) moved.value = input.value;
  const nextList = list.filter((_, i) => i !== index);
  const merged = upsertKeyframe(nextList, moved, 0.001);
  return finalizeProject(
    withLayer(project, input.layerId, (l) => ({ ...l, keyframes: { ...l.keyframes, [input.property]: merged } })),
  );
}
