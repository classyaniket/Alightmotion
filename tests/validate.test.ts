import { describe, expect, it } from 'vitest';
import { createDemoProject } from '@/engine/demo';
import { addBeatMarkers, addEffect, addKeyframe, addLayer, createProject } from '@/engine/operations';
import type { Project } from '@/engine/schema';
import { describeKeyframeTarget, summarizeProject, validateProject } from '@/engine/validate';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sampleProject(): { project: Project; layerId: string } {
  let project = createProject({ name: 'Validate me', duration: 10 });
  const added = addLayer(project, { type: 'video', name: 'Clip', start: 0, end: 10 });
  project = added.project;
  const fx = addEffect(project, { layerId: added.layer.id, effect: 'zoom', params: { amount: 1.2 } });
  project = fx.project;
  project = addKeyframe(project, {
    layerId: added.layer.id,
    property: 'effect.fx_zoom.amount',
    time: 1,
    value: 2,
    easing: 'easeInOut',
  }).project;
  project = addKeyframe(project, { layerId: added.layer.id, property: 'x', time: 0, value: 0, easing: 'linear' }).project;
  project = addBeatMarkers(project, { bpm: 120 });
  return { project, layerId: added.layer.id };
}

describe('validateProject', () => {
  it('accepts a project built by operations', () => {
    const { project } = sampleProject();
    const result = validateProject(project);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.project).not.toBeNull();
    expect(result.project!.canvas.width).toBe(1080);
    expect(result.project!.canvas.height).toBe(1920);
  });

  it('accepts the built-in demo project as a valid project', () => {
    const result = validateProject(clone(createDemoProject()));
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.project!.timeline.length).toBeGreaterThan(3);
  });

  it('fills defaults and reports empty media and text as warnings, not errors', () => {
    const result = validateProject({
      id: 'Warn_1',
      name: 'Warnings',
      canvas: { width: 1080, height: 1920, duration: 5, fps: 30, background: '#000000' },
      timeline: [
        { id: 'vid_1', type: 'video', name: 'Clip', start: 0, end: 5 },
        { id: 'txt_1', type: 'text', name: 'Title', start: 0, end: 5, text: '   ' },
      ],
    });
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    const messages = result.warnings.map((w) => w.message).join('\n');
    expect(messages).toContain('has no media yet');
    expect(messages).toContain('is empty');
    const project = result.project!;
    expect(project.version).toBe(1);
    expect(project.timeline[0].opacity).toBe(1);
    expect(project.timeline[0].anchor).toEqual([0.5, 0.5]);
    expect(project.timeline[0].effects).toEqual([]);
    expect(project.timeline[0].keyframes).toEqual({});
  });

  it('accepts canvases at any aspect ratio', () => {
    const { project } = sampleProject();
    const wide = clone(project);
    wide.canvas.width = 1920;
    wide.canvas.height = 1080;
    const wideResult = validateProject(wide);
    expect(wideResult.valid).toBe(true);
    expect(wideResult.project!.canvas.width).toBe(1920);
    expect(wideResult.project!.canvas.height).toBe(1080);

    const square = clone(project);
    square.canvas.width = 1080;
    square.canvas.height = 1080;
    expect(validateProject(square).valid).toBe(true);
  });

  it('rejects a canvas with non-positive dimensions', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.canvas.width = 0;
    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    expect(result.project).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('rejects a layer that ends before it starts', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.timeline[0].start = 4;
    bad.timeline[0].end = 2;
    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('rejects a layer that ends after the project', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.canvas.duration = 8;
    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /past the project end/.test(e.message))).toBe(true);
  });

  it('rejects unknown effects and effects on the wrong layer type', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.timeline[0].effects.push({ id: 'fx_nope', name: 'not_an_effect', enabled: true, params: {} });
    const unknown = validateProject(bad);
    expect(unknown.valid).toBe(false);
    expect(unknown.errors.some((e) => /Unknown effect/.test(e.message))).toBe(true);

    const { project: second } = sampleProject();
    const wrong = clone(second);
    wrong.timeline[0].type = 'audio';
    wrong.timeline[0].effects = [{ id: 'fx_zoom', name: 'zoom', enabled: true, params: { amount: 1 } }];
    wrong.timeline[0].keyframes = {};
    const result = validateProject(wrong);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /does not work on audio layers/.test(e.message))).toBe(true);
  });

  it('rejects unknown effect params and bad param values', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.timeline[0].effects[0].params.bogus = 3;
    const unknown = validateProject(bad);
    expect(unknown.valid).toBe(false);
    expect(unknown.errors.some((e) => /Unknown param "bogus"/.test(e.message))).toBe(true);

    const { project: second } = sampleProject();
    const badValue = clone(second);
    badValue.timeline[0].effects[0].params.amount = 'big' as unknown as number;
    const result = validateProject(badValue);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /must be a number/.test(e.message))).toBe(true);
  });

  it('rejects keyframes on non-keyframable or missing targets', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.timeline[0].keyframes['not_a_prop'] = [{ time: 0, value: 1 }];
    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /not a keyframable property/.test(e.message))).toBe(true);

    const { project: second } = sampleProject();
    const missing = clone(second);
    missing.timeline[0].keyframes['effect.fx_missing.amount'] = [{ time: 0, value: 1 }];
    const missingResult = validateProject(missing);
    expect(missingResult.valid).toBe(false);
    expect(missingResult.errors.some((e) => /missing effect/.test(e.message))).toBe(true);
  });

  it('rejects out-of-range keyframe values and accepts anchor pairs', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.timeline[0].keyframes.x = [{ time: 0, value: 50000 }];
    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /must stay between/.test(e.message))).toBe(true);

    let good = createProject({ duration: 5 });
    const added = addLayer(good, { type: 'text', text: 'Hi' });
    good = added.project;
    good = addKeyframe(good, { layerId: added.layer.id, property: 'anchor', time: 0, value: [0.2, 0.8] }).project;
    good = addKeyframe(good, { layerId: added.layer.id, property: 'anchor', time: 1, value: [0.6, 0.4] }).project;
    expect(validateProject(good).valid).toBe(true);
  });

  it('rejects bad media sources and cleans beat markers', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    bad.timeline[0].src = 'javascript:alert(1)';
    const result = validateProject(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /src must start with/.test(e.message))).toBe(true);

    const { project: second } = sampleProject();
    const beats = clone(second);
    beats.beats = [3, 1, 1.005, 2, 1];
    const cleaned = validateProject(beats);
    expect(cleaned.valid).toBe(true);
    expect(cleaned.project!.beats).toEqual([1, 2, 3]);
    expect(cleaned.warnings.some((w) => /Beat markers were sorted and cleaned/.test(w.message))).toBe(true);
  });

  it('rejects unknown root fields', () => {
    const { project } = sampleProject();
    const bad = clone(project);
    (bad as unknown as Record<string, unknown>).extra = true;
    expect(validateProject(bad).valid).toBe(false);
  });
});

describe('describeKeyframeTarget and summarizeProject', () => {
  it('describes layer and effect keyframe targets', () => {
    const { project, layerId } = sampleProject();
    const layer = project.timeline.find((l) => l.id === layerId)!;
    expect(describeKeyframeTarget(layer, 'x')).toMatchObject({ kind: 'layer', valueType: 'number' });
    expect(describeKeyframeTarget(layer, 'effect.fx_zoom.amount')).toMatchObject({ kind: 'effect', valueType: 'number' });
    expect(describeKeyframeTarget(layer, 'effect.fx_missing.amount')).toBeNull();
    expect(describeKeyframeTarget(layer, 'text')).toBeNull();
  });

  it('summarizes layers, effects, keyframes, beats and missing media', () => {
    const { project } = sampleProject();
    const summary = summarizeProject(project);
    expect(summary.name).toBe('Validate me');
    expect(summary.canvas).toBe('1080x1920');
    expect(summary.duration).toBe(10);
    expect(summary.layers).toBe(1);
    expect(summary.effects).toBe(1);
    expect(summary.keyframes).toBe(2);
    expect(summary.beats).toBe(21);
    expect(summary.missingMedia).toEqual(['Clip']);
  });
});
