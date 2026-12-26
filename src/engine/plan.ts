import { z } from 'zod';
import { mediaTimeAt } from './evaluate';
import { effectKey, parseEffectKey, sampleKeyframes } from './keyframes';
import {
  addEffect,
  addLayer,
  addTextAnimation,
  commitProject,
  createProject,
  mutateLayer,
  uniqueEffectId,
  type CreateLayerInput,
} from './operations';
import { applyPreset } from './presets';
import { EFFECT_MAP } from './registry';
import { ColorSchema, type Easing, type Effect, type Keyframe, type KeyframeValue, type Layer, type LayerType, type Project } from './schema';
import { clamp, roundTo } from './utils';
import { summarizeProject, validateProject } from './validate';

const VelocitySchema = z
  .object({
    startSpeed: z.number().min(0.1).max(8).optional(),
    slowSpeed: z.number().min(0.05).max(4).optional(),
    endSpeed: z.number().min(0.1).max(8).optional(),
    slowStart: z.number().min(0.05).max(0.85).optional(),
    slowEnd: z.number().min(0.15).max(0.95).optional(),
    zoom: z.number().min(0).max(0.5).optional(),
  })
  .strict();

export const EditPlanSchema = z
  .object({
    title: z.string().max(70).optional(),
    duration: z.number().min(1).max(60).optional(),
    fps: z.union([z.literal(30), z.literal(60)]).optional(),
    background: ColorSchema.optional(),
    palette: z
      .object({
        background: ColorSchema.optional(),
        primary: ColorSchema.optional(),
        secondary: ColorSchema.optional(),
        accent: ColorSchema.optional(),
        text: ColorSchema.optional(),
      })
      .strict()
      .optional(),
    media: z
      .object({
        videoSrc: z.string().max(2048).optional(),
        audioSrc: z.string().max(2048).optional(),
      })
      .strict()
      .optional(),
    audio: z
      .object({
        src: z.string().max(2048).optional(),
        volume: z.number().min(0).max(2).optional(),
        fadeIn: z.number().min(0).max(15).optional(),
        fadeOut: z.number().min(0).max(15).optional(),
        beats: z.array(z.number().min(0).max(60)).max(1000).optional(),
        bpm: z.number().min(20).max(300).optional(),
        beatOffset: z.number().min(0).max(10).optional(),
      })
      .strict()
      .optional(),
    bpm: z.number().min(20).max(300).optional(),
    beats: z.array(z.number().min(0).max(60)).max(1000).optional(),
    beatOffset: z.number().min(0).max(10).optional(),
    beatEffect: z.enum(['zoom_pulse', 'glitch', 'shake', 'pulse_all', 'none']).optional(),
    cuts: z.array(z.number().min(0.1).max(59.9)).max(8).optional(),
    transition: z.enum(['whip_pan', 'zoom_blur', 'flash_cut', 'shake', 'shake_3d', 'slide', 'rgb_glitch_hit', 'none']).optional(),
    velocity: z.union([z.boolean(), VelocitySchema]).optional(),
    titleText: z.string().max(120).optional(),
    subtitleText: z.string().max(160).optional(),
    outroText: z.string().max(120).optional(),
    textAnimations: z.array(z.enum(['typewriter', 'pop_in', 'bounce', 'neon', 'wave', 'shake'])).max(6).optional(),
    styleEffects: z.array(z.string().max(40)).max(12).optional(),
  })
  .strict();

export type EditPlan = z.infer<typeof EditPlanSchema>;
export type EditPlanInput = z.input<typeof EditPlanSchema>;

export interface BuildEditResult {
  project: Project;
  warnings: string[];
  summary: ReturnType<typeof summarizeProject>;
}

const PALETTE_DEFAULT = {
  background: '#07080d',
  primary: '#d6ff4b',
  secondary: '#ff4f8b',
  accent: '#4ee6ff',
  text: '#ffffff',
};

const TRANSITION_PRESET: Record<string, string> = {
  whip_pan: 'whip_pan',
  zoom_blur: 'zoom_blur',
  flash_cut: 'flash_cut',
  shake: 'shake_transition',
  shake_3d: 'shake_3d',
  slide: 'slide',
  rgb_glitch_hit: 'rgb_glitch_hit',
};

function hexOr(color: string, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : fallback;
}

function generateBeats(duration: number, bpm: number, offset = 0): number[] {
  const step = 60 / bpm;
  const beats: number[] = [];
  for (let t = offset; t <= duration + 1e-6 && beats.length < 1000; t += step) beats.push(roundTo(t, 4));
  return beats;
}

function cloneLayer(layer: Layer): Layer {
  return JSON.parse(JSON.stringify(layer)) as Layer;
}

interface Point {
  t: number;
  v: KeyframeValue;
  e?: Easing;
}

/** Add or replace a beat-synced curve on one effect param of a layer. */
function addBeatCurve(
  project: Project,
  layerId: string,
  effectName: string,
  baseParams: Record<string, KeyframeValue>,
  param: string,
  baseValue: number,
  peakValue: number,
  pre: number,
  post: number,
): Project {
  const layer = project.timeline.find((l) => l.id === layerId);
  if (!layer) return project;
  const beats = project.beats.filter((b) => b >= layer.start - 0.005 && b <= layer.end - 0.03).slice(0, 100);
  if (beats.length === 0) return project;
  return mutateLayer(project, layerId, (orig) => {
    const l = cloneLayer(orig);
    let fx = l.effects.find((e) => e.name === effectName);
    if (!fx) {
      const def = EFFECT_MAP[effectName];
      fx = {
        id: uniqueEffectId(l, effectName),
        name: effectName,
        enabled: true,
        params: Object.fromEntries(def.params.map((p) => [p.key, p.defaultValue])),
      } satisfies Effect;
      l.effects.push(fx);
    }
    for (const key of Object.keys(l.keyframes)) {
      const parsed = parseEffectKey(key);
      if (parsed && parsed.effectId === fx.id) delete l.keyframes[key];
    }
    fx.params = { ...fx.params, ...baseParams };
    const map = new Map<string, Keyframe>();
    const put = (t: number, v: number) => {
      const time = roundTo(clamp(t, 0, project.canvas.duration), 3);
      map.set(time.toFixed(3), { time, value: v, easing: 'linear' });
    };
    for (const beat of beats) {
      const b = clamp(beat, layer.start, layer.end);
      const a = Math.max(layer.start, b - pre);
      const c = Math.min(layer.end, b + post);
      if (a < b - 0.004) put(a, baseValue);
      put(b, peakValue);
      if (c > b + 0.004) put(c, baseValue);
    }
    l.keyframes[effectKey(fx.id, param)] = [...map.values()].sort((x, y) => x.time - y.time);
    return l;
  });
}

function applyTextAnimations(
  project: Project,
  layerId: string,
  animations: string[],
  palette: typeof PALETTE_DEFAULT,
  role: 'title' | 'subtitle' | 'outro',
): Project {
  let p = project;
  for (const animation of animations) {
    let params: Record<string, KeyframeValue> = {};
    if (animation === 'typewriter') params = { charsPerSecond: role === 'subtitle' ? 26 : 16, delay: 0, cursor: 'off' };
    if (animation === 'pop_in') params = { duration: role === 'subtitle' ? 0.3 : 0.45, overshoot: 1.8, delay: 0 };
    if (animation === 'bounce') params = { amplitude: role === 'title' ? 10 : 5, speed: 1.8, stagger: 0.6 };
    if (animation === 'neon') params = { color: hexOr(palette.accent, '#4ee6ff'), radius: 24, intensity: 1.2, speed: 1.5 };
    if (animation === 'wave') params = { amplitude: 10, frequency: 0.55, speed: 1.2 };
    if (animation === 'shake') params = { intensity: 6, speed: 10, stagger: 0.8 };
    p = addTextAnimation(p, { layerId, animation, params }).project;
  }
  return p;
}

export function buildEditFromPlan(planInput: EditPlanInput): BuildEditResult {
  const plan = EditPlanSchema.parse(planInput);
  const warnings: string[] = [];
  const duration = plan.duration ?? 15;
  const palette = { ...PALETTE_DEFAULT, ...(plan.palette ?? {}) };
  const background = plan.background ?? palette.background;
  const width = 1080;
  const height = 1920;

  let project = createProject({
    name: plan.title ?? 'Claude Edit',
    duration,
    fps: plan.fps ?? 30,
    background,
  });

  const audioPlan = plan.audio;
  const audioSrc = audioPlan?.src ?? plan.media?.audioSrc;

  // ---- Beats -------------------------------------------------------------
  const explicitBeats = (plan.beats && plan.beats.length > 0 ? plan.beats : audioPlan?.beats) ?? null;
  const bpm = plan.bpm ?? audioPlan?.bpm;
  const beatOffset = plan.beatOffset ?? audioPlan?.beatOffset ?? 0;
  const wantsBeatEffect = (plan.beatEffect ?? 'zoom_pulse') !== 'none';
  let beats: number[] = [];
  if (explicitBeats) {
    beats = explicitBeats.filter((b) => b >= 0 && b <= duration);
  } else if (bpm !== undefined) {
    beats = generateBeats(duration, bpm, beatOffset);
  } else if (wantsBeatEffect) {
    beats = generateBeats(duration, 128, 0);
    warnings.push('No beats or BPM were given, so the plan uses a 128 BPM placeholder grid. On the phone, add music and tap Find beats for real sync.');
  }
  project = commitProject({ ...project, beats });

  // ---- Audio layer -------------------------------------------------------
  const wantsAudioLayer = Boolean(audioSrc) || Boolean(audioPlan && (audioPlan.volume !== undefined || audioPlan.fadeIn !== undefined || audioPlan.fadeOut !== undefined));
  if (wantsAudioLayer) {
    const result = addLayer(project, {
      type: 'audio',
      name: 'Music',
      start: 0,
      end: duration,
      src: audioSrc || undefined,
      volume: audioPlan?.volume ?? 1,
      fadeIn: audioPlan?.fadeIn ?? 0.2,
      fadeOut: audioPlan?.fadeOut ?? 0.4,
      trimStart: 0,
    });
    project = result.project;
  }

  // ---- Cuts and clip layers ---------------------------------------------
  const rawCuts = [...new Set((plan.cuts ?? []).filter((c) => c > 0.6 && c < duration - 0.6).map((c) => roundTo(c, 3)))].sort((a, b) => a - b);
  const cuts = rawCuts.filter((c, i) => c - (i === 0 ? 0 : rawCuts[i - 1]) >= 0.5 && duration - c >= 0.5).slice(0, 8);
  if ((plan.cuts?.length ?? 0) !== cuts.length) warnings.push('Some cuts were too close to an edge or each other and were removed.');
  const segments: { start: number; end: number }[] = [];
  let prev = 0;
  for (const c of cuts) {
    segments.push({ start: prev, end: c });
    prev = c;
  }
  segments.push({ start: prev, end: duration });

  const transition = plan.transition ?? (cuts.length > 0 ? 'whip_pan' : 'none');
  const beatEffect = plan.beatEffect ?? (beats.length > 0 ? 'zoom_pulse' : 'none');
  const velocity = plan.velocity ?? false;
  const flashStarts: number[] = [];
  let trimStart = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const added = addLayer(project, {
      type: 'video',
      name: segments.length > 1 ? `Clip ${i + 1}` : 'Clip',
      start: seg.start,
      end: seg.end,
      src: plan.media?.videoSrc || undefined,
      fit: 'cover',
      trimStart,
    });
    project = added.project;
    const clipId = added.layer.id;

    // Style effects first, so beat curves can still layer on top.
    for (const effectName of plan.styleEffects ?? []) {
      project = addEffect(project, { layerId: clipId, effect: effectName }).project;
    }

    // Beat effects.
    if (beats.length > 0 && beatEffect !== 'none') {
      const clip = project.timeline.find((l) => l.id === clipId) as Layer;
      const hasBeats = beats.some((b) => b >= clip.start - 0.005 && b <= clip.end - 0.03);
      if (hasBeats) {
        if (beatEffect === 'zoom_pulse' || beatEffect === 'pulse_all') {
          const strength = beatEffect === 'pulse_all' ? 1.18 : 1.14;
          project = applyPreset({ project, preset: 'beat_zoom_pulse', layerId: clipId, options: { strength, pre: 0.05, post: 0.13 } }).project;
        }
        if (beatEffect === 'pulse_all') {
          project = addBeatCurve(project, clipId, 'glow', { threshold: 0.5, radius: 22, intensity: 0.15, color: '#ffffff' }, 'intensity', 0.15, 1.4, 0.05, 0.16);
        }
        if (beatEffect === 'shake') {
          project = addBeatCurve(project, clipId, 'shake', { intensity: 0, speed: 11, seed: 4 }, 'intensity', 0, 24, 0.05, 0.14);
        }
        if (beatEffect === 'glitch') {
          project = addBeatCurve(project, clipId, 'glitch', { intensity: 0, blockSize: 26, rgbShift: 8, speed: 9, seed: 5 }, 'intensity', 0, 0.8, 0.05, 0.15);
          project = addBeatCurve(project, clipId, 'rgb_split', { amount: 0, angle: 0 }, 'amount', 0, 16, 0.05, 0.15);
        }
      }
    }

    // Velocity ramp.
    if (velocity) {
      const options = velocity === true ? {} : { ...velocity };
      project = applyPreset({ project, preset: 'velocity_edit', layerId: clipId, options }).project;
    }

    // Transition at the clip edges. Flash overlays are added last so they stay on top.
    if (transition !== 'none') {
      if (transition === 'flash_cut') {
        if (i > 0) flashStarts.push(seg.start);
        else flashStarts.push(0);
      } else {
        project = applyPreset({
          project,
          preset: TRANSITION_PRESET[transition],
          layerId: clipId,
          options: transition === 'whip_pan' ? { direction: i % 2 === 0 ? 'right' : 'left', blur: 24 } : undefined,
        }).project;
      }
    }

    // Source time for the next clip carries on from this clip's media time.
    const finalClip = project.timeline.find((l) => l.id === clipId) as Layer;
    trimStart = mediaTimeAt(finalClip, finalClip.end - finalClip.start);
  }

  // ---- Decor overlays (above clips, below text) --------------------------
  const barWidth = Math.round(width * 0.2);
  project = addLayer(project, {
    type: 'shape',
    name: 'Top accent',
    start: 0,
    end: duration,
    shape: 'rect',
    width: barWidth,
    height: 14,
    radius: 7,
    fill: palette.primary,
    x: roundTo(-width * 0.34, 2),
    y: roundTo(-height * 0.452, 2),
    opacity: 0.95,
    keyframes: {
      x: [
        { time: 0, value: roundTo(-width * 0.66, 2), easing: 'easeOut' },
        { time: Math.min(0.55, duration), value: roundTo(-width * 0.34, 2), easing: 'linear' },
      ],
    },
  }).project;

  project = addLayer(project, {
    type: 'shape',
    name: 'Corner dot',
    start: 0,
    end: duration,
    shape: 'circle',
    width: 26,
    height: 26,
    fill: palette.accent,
    x: roundTo(width * 0.36, 2),
    y: roundTo(-height * 0.452, 2),
    scale: 0.01,
    keyframes: {
      scale: [
        { time: 0, value: 0.01, easing: 'linear' },
        { time: Math.min(0.6, duration), value: 0.01, easing: 'easeOut' },
        { time: Math.min(0.95, duration), value: 1, easing: 'linear' },
      ],
    },
  }).project;

  project = addLayer(project, {
    type: 'shape',
    name: 'Progress line',
    start: 0,
    end: duration,
    shape: 'rect',
    width: Math.round(width * 0.72),
    height: 8,
    radius: 4,
    fill: palette.secondary,
    x: roundTo(-width * 0.36, 2),
    y: roundTo(height * 0.446, 2),
    anchor: [0, 0.5],
    opacity: 0.9,
    scaleX: 0.02,
    keyframes: {
      scaleX: [
        { time: 0, value: 0.02, easing: 'linear' },
        { time: duration, value: 1, easing: 'linear' },
      ],
    },
  }).project;

  // ---- Text layers -------------------------------------------------------
  const titleAnims = plan.textAnimations ?? ['pop_in', 'neon'];
  const subAnims = titleAnims.includes('typewriter') ? ['typewriter'] : titleAnims.length > 0 ? ['pop_in'] : [];

  if (plan.titleText) {
    const start = roundTo(Math.min(0.35, duration * 0.15), 3);
    const tEnd = roundTo(Math.min(duration - 0.05, start + Math.max(0.35, Math.min(duration - start - 0.05, Math.max(1.8, duration * 0.36)))), 3);
    const end = Math.max(start + 0.3, tEnd > start ? tEnd : Math.min(duration, start + 0.3));
    const size = clamp(Math.round(width * (plan.titleText.length > 12 ? 0.086 : plan.titleText.length > 8 ? 0.105 : 0.14)), 48, 190);
    const added = addLayer(project, {
      type: 'text',
      name: 'Title',
      start,
      end: Math.min(duration, end),
      text: plan.titleText,
      fontFamily: 'Impact, "Arial Black", sans-serif',
      fontSize: size,
      fontWeight: 900,
      color: palette.text,
      strokeColor: '#000000',
      strokeWidth: 7,
      shadowColor: '#000000',
      shadowBlur: 26,
      shadowX: 0,
      shadowY: 12,
      align: 'center',
      y: roundTo(-height * 0.055, 2),
    });
    project = applyTextAnimations(added.project, added.layer.id, titleAnims, palette, 'title');
  }

  if (plan.subtitleText) {
    const baseStart = roundTo(Math.min(0.6, duration * 0.18), 3);
    const start = Math.min(baseStart, Math.max(0, duration - 0.35));
    const end = Math.min(duration, start + Math.max(0.3, Math.min(1.8, duration - start)));
    if (end - start >= 0.15) {
      const added = addLayer(project, {
        type: 'text',
        name: 'Subtitle',
        start,
        end,
        text: plan.subtitleText,
        fontFamily: 'system-ui, sans-serif',
        fontSize: clamp(Math.round(width * 0.04), 24, 64),
        fontWeight: 700,
        color: palette.primary,
        strokeColor: '#000000',
        strokeWidth: 3,
        shadowColor: '#000000',
        shadowBlur: 12,
        shadowY: 6,
        align: 'center',
        y: roundTo(height * 0.09, 2),
      });
      project = applyTextAnimations(added.project, added.layer.id, subAnims, palette, 'subtitle');
    }
  }

  if (plan.outroText) {
    const start = roundTo(Math.max(0.05, duration - Math.min(2.4, duration * 0.3)), 3);
    const added = addLayer(project, {
      type: 'text',
      name: 'Outro',
      start,
      end: duration,
      text: plan.outroText,
      fontFamily: 'Impact, "Arial Black", sans-serif',
      fontSize: clamp(Math.round(width * 0.115), 44, 160),
      fontWeight: 900,
      color: palette.text,
      strokeColor: '#000000',
      strokeWidth: 6,
      shadowColor: '#000000',
      shadowBlur: 22,
      shadowY: 10,
      align: 'center',
      y: roundTo(height * 0.02, 2),
    });
    project = applyTextAnimations(added.project, added.layer.id, titleAnims, palette, 'outro');
  }

  // ---- Flash cut overlays (always on top) --------------------------------
  if (transition === 'flash_cut') {
    for (const cutStart of [...new Set(flashStarts)]) {
      project = applyPreset({
        project,
        preset: 'flash_cut',
        start: cutStart,
        options: { color: hexOr(palette.text, '#ffffff'), hold: 0.3 },
      }).project;
    }
  }

  // ---- Final project fields ----------------------------------------------
  project = commitProject({
    ...project,
    name: plan.title ?? 'Claude Edit',
    meta: {
      source: 'build_edit_from_plan',
      notes: `Plan edit: beat=${beatEffect}, transition=${transition}, cuts=${segments.length - 1}, velocity=${velocity ? 'yes' : 'no'}`.slice(0, 1000),
    },
  });

  const check = validateProject(project);
  if (!check.valid) {
    warnings.push(...check.errors.map((e) => `${e.path}: ${e.message}`));
  }
  warnings.push(...check.warnings.map((w) => `${w.path}: ${w.message}`));
  return { project, warnings, summary: summarizeProject(project) };
}

/** Unused helper kept for tests: the value at the first beat for a keyed target. */
export function firstBeatValue(layer: Layer, target: string, beats: number[]): KeyframeValue | null {
  if (beats.length === 0) return null;
  return sampleKeyframes(layer.keyframes[target], beats[0], 0) ?? null;
}

export type { LayerType, CreateLayerInput };
