import { describe, expect, it } from 'vitest';
import { parseColor } from '@/engine/color';
import {
  effectKey,
  effectParamValueAt,
  findKeyframeAt,
  layerAnchorAt,
  layerNumberAt,
  layerValueAt,
  parseEffectKey,
  removeKeyframeAt,
  sampleKeyframes,
  snapToNearestBeat,
  upsertKeyframe,
} from '@/engine/keyframes';
import { addEffect, addKeyframe, addLayer, createProject } from '@/engine/operations';
import type { Keyframe, Layer } from '@/engine/schema';

function linearKeys(points: [number, number][]): Keyframe[] {
  return points.map(([time, value]) => ({ time, value, easing: 'linear' }));
}

describe('sampleKeyframes', () => {
  it('returns the fallback when there are no keyframes', () => {
    expect(sampleKeyframes(undefined, 1, 42)).toBe(42);
    expect(sampleKeyframes([], 1, 42)).toBe(42);
  });

  it('returns the only value for a single keyframe', () => {
    expect(sampleKeyframes([{ time: 3, value: 7 }], 0, 0)).toBe(7);
    expect(sampleKeyframes([{ time: 3, value: 7 }], 10, 0)).toBe(7);
  });

  it('interpolates linearly between two keyframes', () => {
    const keys = linearKeys([
      [0, 0],
      [2, 10],
    ]);
    expect(sampleKeyframes(keys, 0, 0)).toBe(0);
    expect(sampleKeyframes(keys, 1, 0)).toBe(5);
    expect(sampleKeyframes(keys, 2, 0)).toBe(10);
  });

  it('keeps the first value before the first key and the last value after the last key', () => {
    const keys = linearKeys([
      [2, 20],
      [4, 40],
    ]);
    expect(sampleKeyframes(keys, 0, 0)).toBe(20);
    expect(sampleKeyframes(keys, 1, 0)).toBe(20);
    expect(sampleKeyframes(keys, 9, 0)).toBe(40);
  });

  it('uses the easing on the left keyframe for each segment', () => {
    const keys: Keyframe[] = [
      { time: 0, value: 0, easing: 'easeIn' },
      { time: 2, value: 100, easing: 'hold' },
      { time: 4, value: 200, easing: 'linear' },
    ];
    const atHalf = sampleKeyframes(keys, 1, 0) as number;
    expect(atHalf).toBeGreaterThan(0);
    expect(atHalf).toBeLessThan(50);
    // Hold keeps the second key value until the third key.
    expect(sampleKeyframes(keys, 2.5, 0)).toBe(100);
    expect(sampleKeyframes(keys, 3.99, 0)).toBe(100);
    expect(sampleKeyframes(keys, 4, 0)).toBe(200);
  });

  it('supports a custom cubic bezier on a keyframe', () => {
    const keys: Keyframe[] = [
      { time: 0, value: 0, easing: { type: 'cubicBezier', points: [0.1, 0.9, 0.2, 1] } },
      { time: 1, value: 100 },
    ];
    const value = sampleKeyframes(keys, 0.5, 0) as number;
    expect(value).toBeGreaterThan(50);
    expect(value).toBeLessThan(100);
  });

  it('interpolates anchor arrays and colors', () => {
    const anchors: Keyframe[] = [
      { time: 0, value: [0, 0], easing: 'linear' },
      { time: 2, value: [10, 20], easing: 'linear' },
    ];
    expect(sampleKeyframes(anchors, 1, [0, 0])).toEqual([5, 10]);

    const colors: Keyframe[] = [
      { time: 0, value: '#000000', easing: 'linear' },
      { time: 2, value: '#ffffff', easing: 'linear' },
    ];
    const mixed = sampleKeyframes(colors, 1, '#000000');
    expect(typeof mixed).toBe('string');
    const rgb = parseColor(mixed as string);
    expect(rgb).not.toBeNull();
    expect(rgb!.r).toBeGreaterThan(100);
    expect(rgb!.r).toBeLessThan(160);
  });

  it('holds discrete values until the next keyframe', () => {
    const keys: Keyframe[] = [
      { time: 0, value: 'on', easing: 'linear' },
      { time: 2, value: 'off', easing: 'linear' },
    ];
    expect(sampleKeyframes(keys, 0.5, 'off')).toBe('on');
    expect(sampleKeyframes(keys, 2, 'on')).toBe('off');
  });
});

describe('upsertKeyframe, removeKeyframeAt, findKeyframeAt', () => {
  it('inserts keyframes sorted by time', () => {
    let list = upsertKeyframe(undefined, { time: 2, value: 20 });
    list = upsertKeyframe(list, { time: 0, value: 0 });
    list = upsertKeyframe(list, { time: 1, value: 10 });
    expect(list.map((k) => k.time)).toEqual([0, 1, 2]);
  });

  it('replaces a keyframe at the same time and keeps its easing when omitted', () => {
    const start: Keyframe[] = [{ time: 1, value: 10, easing: 'hold' }];
    const replaced = upsertKeyframe(start, { time: 1, value: 99 });
    expect(replaced).toHaveLength(1);
    expect(replaced[0].value).toBe(99);
    expect(replaced[0].easing).toBe('hold');

    const overridden = upsertKeyframe(replaced, { time: 1.0005, value: 5, easing: 'linear' });
    expect(overridden).toHaveLength(1);
    expect(overridden[0].easing).toBe('linear');
  });

  it('finds and removes keyframes within tolerance', () => {
    const list = linearKeys([
      [0, 0],
      [1, 10],
      [2, 20],
    ]);
    expect(findKeyframeAt(list, 1.02, 0.035)?.value).toBe(10);
    expect(findKeyframeAt(list, 1.2, 0.035)).toBeUndefined();

    const removed = removeKeyframeAt(list, 1.01, 0.035);
    expect(removed.removed).toBe(true);
    expect(removed.keyframes.map((k) => k.time)).toEqual([0, 2]);

    const missed = removeKeyframeAt(list, 5);
    expect(missed.removed).toBe(false);
    expect(missed.keyframes).toHaveLength(3);
  });
});

describe('beat snapping', () => {
  const beats = [0, 0.5, 1, 1.5];

  it('snaps to the nearest beat inside the threshold', () => {
    expect(snapToNearestBeat(0.47, beats, 0.12)).toBe(0.5);
    expect(snapToNearestBeat(0.93, beats, 0.12)).toBe(1);
    expect(snapToNearestBeat(0.5, beats, 0.12)).toBe(0.5);
  });

  it('leaves the time alone when no beat is close enough', () => {
    expect(snapToNearestBeat(0.75, beats, 0.12)).toBe(0.75);
    expect(snapToNearestBeat(0.2, beats, 0.12)).toBe(0.2);
  });

  it('returns the time when there are no beats', () => {
    expect(snapToNearestBeat(0.47, [], 0.5)).toBe(0.47);
    expect(snapToNearestBeat(0.47, undefined, 0.5)).toBe(0.47);
  });
});

describe('effect key helpers and layer value lookup', () => {
  it('builds and parses effect keyframe targets', () => {
    expect(effectKey('fx_zoom', 'amount')).toBe('effect.fx_zoom.amount');
    expect(parseEffectKey('effect.fx_zoom.amount')).toEqual({ effectId: 'fx_zoom', param: 'amount' });
    expect(parseEffectKey('x')).toBeNull();
    expect(parseEffectKey('effect.fx.amount.bad')).toBeNull();
    expect(parseEffectKey('effect.fx-1.amount')).toEqual({ effectId: 'fx-1', param: 'amount' });
    expect(parseEffectKey('effect.fx-1.amount_x')).toEqual({ effectId: 'fx-1', param: 'amount_x' });
  });

  it('reads layer values from keyframes first and base fields second', () => {
    const base = addLayer(createProject(), { type: 'shape', x: 12 }).project;
    const layer = base.timeline[0];
    expect(layerNumberAt(layer, 'x', 1, 0)).toBe(12);
    expect(layerValueAt(layer, 'scale', 1)).toBe(1);
    expect(layerAnchorAt(layer, 0)).toEqual([0.5, 0.5]);
  });

  it('samples keyed layer values and keyed effect params', () => {
    let project = createProject();
    const added = addLayer(project, { type: 'shape' });
    project = added.project;
    const layerId = added.layer.id;
    project = addKeyframe(project, { layerId, property: 'x', time: 0, value: 0, easing: 'linear' }).project;
    project = addKeyframe(project, { layerId, property: 'x', time: 2, value: 100, easing: 'linear' }).project;
    const layer = project.timeline[0];
    expect(layerNumberAt(layer, 'x', 1, 0)).toBe(50);

    const fx = addEffect(project, { layerId, effect: 'zoom' });
    project = fx.project;
    project = addKeyframe(project, {
      layerId,
      property: effectKey(fx.effectId, 'amount'),
      time: 0,
      value: 1,
      easing: 'linear',
    }).project;
    project = addKeyframe(project, {
      layerId,
      property: effectKey(fx.effectId, 'amount'),
      time: 2,
      value: 2,
      easing: 'linear',
    }).project;
    const keyedLayer = project.timeline[0];
    expect(effectParamValueAt(keyedLayer, fx.effectId, 'amount', 1, 1)).toBeCloseTo(1.5, 5);
  });

  it('keeps type-specific fallbacks for missing fields', () => {
    const layer = { keyframes: {} } as unknown as Layer;
    expect(layerNumberAt(layer, 'opacity', 0, 1)).toBe(1);
  });
});
