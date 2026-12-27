import { describe, expect, it } from 'vitest';
import { effectKey, effectParamValueAt, layerNumberAt, sampleKeyframes } from '@/engine/keyframes';
import {
  addBeatMarkers,
  addEffect,
  addKeyframe,
  addLayer,
  addTextAnimation,
  createProject,
  duplicateLayer,
  moveKeyframe,
  removeEffect,
  removeKeyframe,
  removeLayer,
  reorderLayer,
  setEasing,
  setEffectParam,
  setLayerPropAt,
  splitLayerAt,
  updateLayer,
} from '@/engine/operations';
import type { Project } from '@/engine/schema';
import { validateProject } from '@/engine/validate';

function withText(project: Project = createProject({ duration: 10 })) {
  return addLayer(project, { type: 'text', name: 'Title', text: 'Hello', start: 0, end: 5 });
}

function withVideo(project: Project = createProject({ duration: 10 })) {
  return addLayer(project, { type: 'video', name: 'Clip', start: 0, end: 10 });
}

describe('createProject and addLayer', () => {
  it('creates a valid 9:16 project with defaults', () => {
    const project = createProject({ name: 'My edit' });
    expect(project.name).toBe('My edit');
    expect(project.canvas).toMatchObject({ width: 1080, height: 1920, fps: 30, duration: 15 });
    expect(project.timeline).toEqual([]);
    expect(project.version).toBe(1);
    expect(validateProject(project).valid).toBe(true);
  });

  it('adds layers with type defaults and timeline timing', () => {
    const project = createProject({ duration: 15 });
    const text = addLayer(project, { type: 'text', text: 'HELLO', start: 2 });
    expect(text.layer.type).toBe('text');
    expect(text.layer.name).toBe('Text');
    expect(text.layer.start).toBe(2);
    expect(text.layer.end).toBe(5);
    expect(text.layer.x).toBe(0);
    expect(text.layer.scale).toBe(1);
    expect(text.layer.opacity).toBe(1);
    expect(text.layer.anchor).toEqual([0.5, 0.5]);
    expect(text.layer.locked).toBe(false);
    expect(text.layer.visible).toBe(true);

    const audio = addLayer(text.project, { type: 'audio', name: 'Music' });
    expect(audio.layer.start).toBe(0);
    expect(audio.layer.end).toBe(8);
    expect(audio.layer.volume).toBe(1);
    expect(audio.layer.fadeIn).toBeCloseTo(0.2, 5);
    expect(validateProject(audio.project).valid).toBe(true);
  });

  it('rejects bad layer timing and duplicate ids', () => {
    const project = createProject({ duration: 10 });
    expect(() => addLayer(project, { type: 'text', start: 12 })).toThrow(/start must be/);
    expect(() => addLayer(project, { type: 'text', start: 0, end: 0.05 })).toThrow(/at least/);
    expect(() => addLayer(project, { type: 'text', start: 0, end: 12 })).toThrow(/end must be/);
    const first = addLayer(project, { type: 'text', id: 'txt_dup' });
    expect(() => addLayer(first.project, { type: 'shape', id: 'txt_dup' })).toThrow(/already exists/);
  });
});

describe('keyframe operations', () => {
  it('adds, replaces and removes keyframes on a layer property', () => {
    const added = withText();
    const layerId = added.layer.id;
    let project = addKeyframe(added.project, { layerId, property: 'x', time: 0, value: 0, easing: 'linear' }).project;
    const second = addKeyframe(project, { layerId, property: 'x', time: 2, value: 100, easing: 'linear' });
    project = second.project;
    const layer = project.timeline[0];
    expect(layer.keyframes.x).toHaveLength(2);
    expect(layerNumberAt(layer, 'x', 1, 0)).toBe(50);
    expect(second.keyframe).toMatchObject({ time: 2, value: 100 });

    // Replacing a key at the same time keeps its easing when omitted.
    project = addKeyframe(project, { layerId, property: 'x', time: 1, value: 20, easing: 'hold' }).project;
    project = addKeyframe(project, { layerId, property: 'x', time: 1, value: 30 }).project;
    const replaced = project.timeline[0].keyframes.x.find((k) => Math.abs(k.time - 1) < 1e-6);
    expect(replaced).toMatchObject({ time: 1, value: 30, easing: 'hold' });

    const removed = removeKeyframe(project, { layerId, property: 'x', time: 1 });
    expect(removed.removed).toBe(true);
    expect(removed.project.timeline[0].keyframes.x.map((k) => k.time)).toEqual([0, 2]);
    const missed = removeKeyframe(removed.project, { layerId, property: 'x', time: 8 });
    expect(missed.removed).toBe(false);
  });

  it('changes easing on the keyframe at a time', () => {
    const added = withText();
    const layerId = added.layer.id;
    let project = addKeyframe(added.project, { layerId, property: 'opacity', time: 0, value: 0, easing: 'easeInOut' }).project;
    project = addKeyframe(project, { layerId, property: 'opacity', time: 1, value: 1, easing: 'linear' }).project;
    expect(sampleKeyframes(project.timeline[0].keyframes.opacity, 0.5, 0) as number).toBeCloseTo(0.5, 4);

    project = setEasing(project, { layerId, property: 'opacity', time: 0, easing: 'hold' });
    expect(project.timeline[0].keyframes.opacity[0].easing).toBe('hold');
    expect(sampleKeyframes(project.timeline[0].keyframes.opacity, 0.5, 0)).toBe(0);

    project = setEasing(project, { layerId, property: 'opacity', time: 0, easing: { type: 'cubicBezier', points: [0.1, 0.9, 0.2, 1] } });
    expect(sampleKeyframes(project.timeline[0].keyframes.opacity, 0.5, 0) as number).toBeGreaterThan(0.5);
    expect(() => setEasing(project, { layerId, property: 'opacity', time: 0.5, easing: 'linear' })).toThrow(/No keyframe/);
    expect(() => setEasing(project, { layerId, property: 'y', time: 0, easing: 'linear' })).toThrow(/No keyframes/);
  });

  it('validates keyframe targets and values', () => {
    const added = withText();
    const layerId = added.layer.id;
    expect(() => addKeyframe(added.project, { layerId, property: 'nope', time: 0, value: 1 })).toThrow(/not a keyframable/);
    expect(() => addKeyframe(added.project, { layerId, property: 'x', time: 0, value: 'big' as unknown as number })).toThrow(/needs a number/);
    expect(() => addKeyframe(added.project, { layerId, property: 'anchor', time: 0, value: [2, 0.5] })).toThrow(/between 0 and 1/);
    expect(() => addKeyframe(added.project, { layerId, property: 'x', time: 20, value: 0 })).toThrow(/time must be/);
    expect(() => addKeyframe(added.project, { layerId, property: 'text', time: 0, value: 'x' })).toThrow(/not a keyframable/);
  });

  it('setLayerPropAt changes the base value without keys and adds a key when keys exist', () => {
    const added = withText();
    const layerId = added.layer.id;
    let project = setLayerPropAt(added.project, layerId, 'x', 30, 1);
    expect(project.timeline[0].x).toBe(30);
    expect(project.timeline[0].keyframes.x).toBeUndefined();

    project = addKeyframe(project, { layerId, property: 'x', time: 0, value: 0, easing: 'linear' }).project;
    project = setLayerPropAt(project, layerId, 'x', 100, 2);
    expect(project.timeline[0].keyframes.x).toHaveLength(2);
    expect(layerNumberAt(project.timeline[0], 'x', 1, 0)).toBe(50);
    expect(project.timeline[0].x).toBe(30);
  });

  it('moves a keyframe and clamps it to the project length', () => {
    const added = withText();
    const layerId = added.layer.id;
    let project = addKeyframe(added.project, { layerId, property: 'x', time: 1, value: 10, easing: 'linear' }).project;
    project = addKeyframe(project, { layerId, property: 'x', time: 3, value: 30, easing: 'linear' }).project;
    project = moveKeyframe(project, { layerId, property: 'x', fromTime: 1, toTime: 4, value: 12 });
    expect(project.timeline[0].keyframes.x.map((k) => k.time)).toEqual([3, 4]);
    expect(project.timeline[0].keyframes.x[1].value).toBe(12);
    project = moveKeyframe(project, { layerId, property: 'x', fromTime: 4, toTime: 99 });
    expect(project.timeline[0].keyframes.x[1].time).toBe(10);
    expect(() => moveKeyframe(project, { layerId, property: 'x', fromTime: 0.2, toTime: 1 })).toThrow(/No keyframe/);
  });
});

describe('effect operations', () => {
  it('adds effects with defaults, unique ids and sets base params', () => {
    const added = withVideo();
    const layerId = added.layer.id;
    const first = addEffect(added.project, { layerId, effect: 'zoom' });
    expect(first.effectId).toBe('fx_zoom');
    const layer1 = first.project.timeline[0];
    expect(layer1.effects[0]).toMatchObject({ id: 'fx_zoom', name: 'zoom', enabled: true, params: { amount: 1 } });

    const second = addEffect(first.project, { layerId, effect: 'zoom', params: { amount: 1.4 } });
    expect(second.effectId).toBe('fx_zoom_2');
    expect(second.project.timeline[0].effects).toHaveLength(2);
    expect(second.project.timeline[0].effects[1].params.amount).toBe(1.4);

    const updated = setEffectParam(second.project, { layerId, effectId: 'fx_zoom', param: 'amount', value: 1.8 });
    expect(updated.timeline[0].effects[0].params.amount).toBe(1.8);
  });

  it('keyframes effect params when time is given', () => {
    const added = withVideo();
    const layerId = added.layer.id;
    const fx = addEffect(added.project, { layerId, effect: 'zoom' });
    const effectId = fx.effectId;
    let project = setEffectParam(fx.project, { layerId, effectId, param: 'amount', value: 1.5 });
    project = setEffectParam(project, { layerId, effectId, param: 'amount', value: 1, time: 0, easing: 'linear' });
    project = setEffectParam(project, { layerId, effectId, param: 'amount', value: 2, time: 2, easing: 'linear' });

    const layer = project.timeline[0];
    const key = effectKey(effectId, 'amount');
    expect(layer.keyframes[key]).toHaveLength(2);
    expect(effectParamValueAt(layer, effectId, 'amount', 1, 1.5)).toBeCloseTo(1.5, 5);
    expect(layer.effects[0].params.amount).toBe(1.5);
    expect(() => setEffectParam(project, { layerId, effectId, param: 'amount', value: 1.2 })).toThrow(/has keyframes/);
    expect(validateProject(project).valid).toBe(true);
  });

  it('rejects unknown effects, wrong layer types and unknown params', () => {
    const video = withVideo();
    const layerId = video.layer.id;
    expect(() => addEffect(video.project, { layerId, effect: 'nope' })).toThrow(/Unknown effect/);
    expect(() => addEffect(video.project, { layerId, effect: 'zoom', params: { nope: 1 } })).toThrow(/no param "nope"/);
    expect(() => addEffect(video.project, { layerId, effect: 'zoom', params: { amount: 'loud' as unknown as number } })).toThrow(/must be a number/);
    expect(() => addEffect(video.project, { layerId, effect: 'text_neon' })).toThrow(/does not work on video layers/);

    const audio = addLayer(createProject(), { type: 'audio' });
    expect(() => addEffect(audio.project, { layerId: audio.layer.id, effect: 'zoom' })).toThrow(/does not work on audio layers/);
    expect(() => addEffect(audio.project, { layerId: audio.layer.id, effect: 'speed' }).project.timeline[0].effects[0].params.speed).not.toThrow;
  });

  it('removes an effect together with its keyframes', () => {
    const added = withVideo();
    const layerId = added.layer.id;
    const fx = addEffect(added.project, { layerId, effect: 'rgb_split' });
    let project = setEffectParam(fx.project, { layerId, effectId: fx.effectId, param: 'amount', value: 30, time: 1 });
    project = addKeyframe(project, { layerId, property: 'x', time: 0, value: 10 }).project;
    expect(project.timeline[0].keyframes[effectKey(fx.effectId, 'amount')]).toHaveLength(1);

    const next = removeEffect(project, { layerId, effectId: fx.effectId });
    expect(next.timeline[0].effects).toHaveLength(0);
    expect(next.timeline[0].keyframes[effectKey(fx.effectId, 'amount')]).toBeUndefined();
    expect(next.timeline[0].keyframes.x).toHaveLength(1);
    expect(() => removeEffect(next, { layerId, effectId: fx.effectId })).toThrow(/was not found/);
  });
});

describe('text animations', () => {
  it('adds, updates and validates text animations', () => {
    const added = withText();
    const layerId = added.layer.id;
    const first = addTextAnimation(added.project, { layerId, animation: 'typewriter', params: { charsPerSecond: 30 } });
    expect(first.effectId).toBe('fx_text_typewriter');
    let layer = first.project.timeline[0];
    expect(layer.effects[0]).toMatchObject({ name: 'text_typewriter', params: { charsPerSecond: 30 } });

    const update = addTextAnimation(first.project, { layerId, animation: 'typewriter', params: { delay: 0.5 } });
    layer = update.project.timeline[0];
    expect(layer.effects).toHaveLength(1);
    expect(layer.effects[0].params.charsPerSecond).toBe(30);
    expect(layer.effects[0].params.delay).toBe(0.5);

    const second = addTextAnimation(update.project, { layerId, animation: 'pop_in' });
    expect(second.project.timeline[0].effects).toHaveLength(2);
    expect(second.project.timeline[0].effects[1].name).toBe('text_pop_in');

    expect(() => addTextAnimation(added.project, { layerId, animation: 'explode' })).toThrow(/Unknown text animation/);
    expect(() => addTextAnimation(added.project, { layerId, animation: 'typewriter', params: { nope: 1 } })).toThrow(/no param "nope"/);
    const video = withVideo();
    expect(() => addTextAnimation(video.project, { layerId: video.layer.id, animation: 'pop_in' })).toThrow(/only work on text layers/);
  });
});

describe('beat markers', () => {
  it('creates a bpm grid, offset grid and explicit times', () => {
    const project = createProject({ duration: 4 });
    const grid = addBeatMarkers(project, { bpm: 120 });
    expect(grid.beats).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);

    const offset = addBeatMarkers(project, { bpm: 60, offset: 0.25, count: 3 });
    expect(offset.beats).toEqual([0.25, 1.25, 2.25]);

    const times = addBeatMarkers(project, { times: [3.2, -1, 0.5, 99], replace: true });
    expect(times.beats).toEqual([0, 0.5, 3.2, 4]);
  });

  it('merges, sorts and dedupes markers and rejects bad input', () => {
    const project = createProject({ duration: 5 });
    let next = addBeatMarkers(project, { times: [2, 1] });
    next = addBeatMarkers(next, { times: [1.005, 2.5, 3] });
    expect(next.beats).toEqual([1, 2, 2.5, 3]);

    const replaced = addBeatMarkers(next, { times: [4, 4.005], replace: true });
    expect(replaced.beats).toEqual([4]);

    expect(() => addBeatMarkers(project, { bpm: 5 })).toThrow(/bpm must be/);
    expect(() => addBeatMarkers(project, {})).toThrow(/Pass times/);
  });
});

describe('layer structure operations', () => {
  it('duplicates a layer with independent effects and keyframes', () => {
    const added = withVideo();
    const layerId = added.layer.id;
    let project = addEffect(added.project, { layerId, effect: 'zoom' }).project;
    project = addEffect(project, { layerId, effect: 'zoom' }).project;
    project = setEffectParam(project, { layerId, effectId: 'fx_zoom', param: 'amount', value: 2, time: 1 });
    project = addKeyframe(project, { layerId, property: 'x', time: 0, value: 5 }).project;

    const copy = duplicateLayer(project, layerId);
    expect(copy.project.timeline).toHaveLength(2);
    expect(copy.layer.id).not.toBe(layerId);
    expect(copy.layer.name).toBe('Clip copy');
    expect(copy.layer.effects).toHaveLength(2);
    expect(copy.layer.keyframes.x).toHaveLength(1);
    expect(Object.keys(copy.layer.keyframes).some((k) => k.startsWith('effect.'))).toBe(true);
    expect(copy.project.timeline[1].id).toBe(copy.layer.id);
    expect(validateProject(copy.project).valid).toBe(true);

    // Changing the copy does not change the original.
    const changed = updateLayer(copy.project, copy.layer.id, { x: 99 });
    expect(changed.timeline[0].x).toBe(0);
    expect(changed.timeline[1].x).toBe(99);
  });

  it('splits a layer at the playhead and carries keyframes and source trim', () => {
    const added = withVideo();
    const layerId = added.layer.id;
    let project = addKeyframe(added.project, { layerId, property: 'x', time: 0, value: 0, easing: 'linear' }).project;
    project = addKeyframe(project, { layerId, property: 'x', time: 10, value: 100, easing: 'linear' }).project;

    const split = splitLayerAt(project, layerId, 4);
    expect(split.project.timeline).toHaveLength(2);
    expect(split.left.id).toBe(layerId);
    expect(split.left.end).toBe(4);
    expect(split.right.id).not.toBe(layerId);
    expect(split.right.start).toBe(4);
    expect(split.right.end).toBe(10);
    expect(split.right.trimStart).toBeCloseTo(4, 5);
    expect(split.left.keyframes.x.map((k) => k.time)).toEqual([0, 4]);
    expect(split.right.keyframes.x.map((k) => k.time)).toEqual([4, 10]);
    expect(split.left.keyframes.x[1].value).toBeCloseTo(40, 3);
    expect(split.right.keyframes.x[0].value).toBeCloseTo(40, 3);
    expect(layerNumberAt(split.right, 'x', 7, 0)).toBeCloseTo(70, 3);
    expect(validateProject(split.project).valid).toBe(true);

    expect(() => splitLayerAt(project, layerId, 0.05)).toThrow(/inside the layer/);
    expect(() => splitLayerAt(project, layerId, 9.95)).toThrow(/inside the layer/);
  });

  it('reorders layers up, down, to top and to bottom', () => {
    let project = createProject({ duration: 5 });
    const a = addLayer(project, { type: 'text', name: 'A' });
    project = a.project;
    const b = addLayer(project, { type: 'text', name: 'B' });
    project = b.project;
    const c = addLayer(project, { type: 'text', name: 'C' });
    project = c.project;
    const names = (p: Project) => p.timeline.map((l) => l.name);
    expect(names(project)).toEqual(['A', 'B', 'C']);

    project = reorderLayer(project, c.layer.id, 'down');
    expect(names(project)).toEqual(['A', 'C', 'B']);
    project = reorderLayer(project, c.layer.id, 'up');
    expect(names(project)).toEqual(['A', 'B', 'C']);
    project = reorderLayer(project, c.layer.id, 'bottom');
    expect(names(project)).toEqual(['C', 'A', 'B']);
    project = reorderLayer(project, c.layer.id, 'top');
    expect(names(project)).toEqual(['A', 'B', 'C']);
  });

  it('updates editable fields and rejects protected ones', () => {
    const added = withText();
    const layerId = added.layer.id;
    let project = updateLayer(added.project, layerId, { x: 40, rotation: 15, opacity: 0.5, text: 'New words', visible: false });
    const layer = project.timeline[0];
    expect(layer).toMatchObject({ x: 40, rotation: 15, opacity: 0.5, text: 'New words', visible: false });

    project = updateLayer(project, layerId, { name: 'Renamed' });
    expect(project.timeline[0].name).toBe('Renamed');

    expect(() => updateLayer(project, layerId, { id: 'other' })).toThrow(/id cannot be changed/);
    expect(() => updateLayer(project, layerId, { type: 'shape' })).toThrow(/type cannot be changed/);
    expect(() => updateLayer(project, layerId, { keyframes: {} })).toThrow(/keyframe and effect tools/);
    expect(() => updateLayer(project, layerId, { effects: [] })).toThrow(/keyframe and effect tools/);
    expect(() => updateLayer(project, layerId, { bogus: 1 })).toThrow(/not an editable layer field/);
    expect(() => updateLayer(project, layerId, { opacity: 5 })).toThrow();
  });

  it('removes a layer', () => {
    const added = withText();
    const removed = removeLayer(added.project, added.layer.id);
    expect(removed.timeline).toEqual([]);
    expect(() => removeLayer(removed, 'missing')).toThrow(/was not found/);
  });
});
