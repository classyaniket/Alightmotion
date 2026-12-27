import { describe, expect, it } from 'vitest';
import { createDemoProject } from '@/engine/demo';
import { effectKey, layerNumberAt } from '@/engine/keyframes';
import { buildProjectLink, decodeProjectData, encodeProjectData, extractLinkPayload } from '@/engine/link';
import { addBeatMarkers, addLayer, createProject } from '@/engine/operations';
import { buildEditFromPlan, EditPlanSchema } from '@/engine/plan';
import { applyPreset, listPresets, PRESET_MAP } from '@/engine/presets';
import type { Project } from '@/engine/schema';
import { validateProject } from '@/engine/validate';

function videoProject(duration = 12): { project: Project; layerId: string } {
  const added = addLayer(createProject({ duration }), { type: 'video', name: 'Clip', start: 0, end: duration });
  return { project: added.project, layerId: added.layer.id };
}

describe('presets', () => {
  it('lists all ten presets with ids and option info', () => {
    const presets = listPresets();
    expect(presets).toHaveLength(10);
    const ids = presets.map((p) => p.id);
    expect(ids).toEqual([
      'beat_zoom_pulse',
      'velocity_edit',
      'whip_pan',
      'slide',
      'zoom_blur',
      'shake_3d',
      'flash_cut',
      'shake_transition',
      'rgb_glitch_hit',
      'pop_title',
    ]);
    for (const preset of presets) {
      expect(preset.description.length).toBeGreaterThan(10);
      expect(Array.isArray(preset.options)).toBe(true);
      expect(Object.keys(PRESET_MAP)).toContain(preset.id);
    }
  });

  it('beat_zoom_pulse keyframes zoom on every beat and is valid', () => {
    const added = videoProject(12);
    const project = addBeatMarkers(added.project, { bpm: 120 });
    const result = applyPreset({ project, preset: 'beat_zoom_pulse', layerId: added.layerId });
    expect(result.layerId).toBe(added.layerId);
    const layer = result.project.timeline[0];
    const zoom = layer.effects.find((fx) => fx.name === 'zoom');
    expect(zoom).toBeDefined();
    const keys = layer.keyframes[effectKey(zoom!.id, 'amount')];
    expect(keys.length).toBeGreaterThan(6);
    expect(keys.some((k) => k.value !== 1)).toBe(true);
    expect(result.project.presets.some((p) => p.preset === 'beat_zoom_pulse')).toBe(true);
    expect(validateProject(result.project).valid).toBe(true);
  });

  it('beat_zoom_pulse needs beat markers', () => {
    const added = videoProject(6);
    expect(() => applyPreset({ project: added.project, preset: 'beat_zoom_pulse', layerId: added.layerId })).toThrow(/No beat markers/);
  });

  it('applies layer presets (velocity, whip pan, zoom blur, shake, glitch)', () => {
    const added = videoProject(8);
    const project = addBeatMarkers(added.project, { bpm: 120 });
    for (const preset of ['velocity_edit', 'whip_pan', 'zoom_blur', 'shake_3d', 'shake_transition', 'rgb_glitch_hit', 'slide']) {
      const result = applyPreset({ project, preset, layerId: added.layerId });
      expect(validateProject(result.project).valid).toBe(true);
      const layer = result.project.timeline[0];
      expect(layer.effects.length > 0 || Object.keys(layer.keyframes).length > 0).toBe(true);
    }
  });

  it('flash_cut adds a new top solid layer and needs no target layer', () => {
    const project = createProject({ duration: 8 });
    const result = applyPreset({ project, preset: 'flash_cut', start: 2 });
    expect(result.addedLayerIds).toHaveLength(1);
    expect(result.project.timeline).toHaveLength(1);
    const flash = result.project.timeline[0];
    expect(flash.type).toBe('solid');
    expect(flash.id).toBe(result.layerId);
    expect(flash.start).toBe(2);
    expect(flash.keyframes.opacity).toHaveLength(2);
    expect(layerNumberAt(flash, 'opacity', 2, 0)).toBe(1);
    expect(validateProject(result.project).valid).toBe(true);
  });

  it('pop_title works on text layers only', () => {
    const video = videoProject(6);
    expect(() => applyPreset({ project: video.project, preset: 'pop_title', layerId: video.layerId })).toThrow(/works on text layers/);
    expect(() => applyPreset({ project: video.project, preset: 'pop_title' })).toThrow(/needs a layer/);

    const text = addLayer(video.project, { type: 'text', text: 'TITLE', name: 'Title' });
    const result = applyPreset({ project: text.project, preset: 'pop_title', layerId: text.layer.id });
    const layer = result.project.timeline.find((l) => l.id === text.layer.id)!;
    expect(layer.effects.some((fx) => fx.name === 'text_pop_in')).toBe(true);
    expect(layer.effects.some((fx) => fx.name === 'text_bounce')).toBe(true);
    expect(validateProject(result.project).valid).toBe(true);
  });

  it('picks the top matching layer when layerId is omitted and rejects unknown presets', () => {
    const added = videoProject(6);
    const text = addLayer(added.project, { type: 'text', text: 'TOP', name: 'Top text' });
    const result = applyPreset({ project: text.project, preset: 'pop_title' });
    expect(result.layerId).toBe(text.layer.id);
    expect(() => applyPreset({ project: text.project, preset: 'not_real' })).toThrow(/Unknown preset/);
  });

  it('validates preset options', () => {
    const added = videoProject(8);
    const project = addBeatMarkers(added.project, { bpm: 120 });
    const result = applyPreset({ project, preset: 'beat_zoom_pulse', layerId: added.layerId, options: { strength: 1.3 } });
    expect(result.project.presets[0].options?.strength).toBe(1.3);
    expect(() => applyPreset({ project, preset: 'beat_zoom_pulse', layerId: added.layerId, options: { nope: 1 } })).toThrow(/no option "nope"/);
    expect(() => applyPreset({ project, preset: 'beat_zoom_pulse', layerId: added.layerId, options: { strength: 'big' } })).toThrow(/must be a number/);
  });
});

describe('buildEditFromPlan', () => {
  it('builds a complete valid edit from a compact plan', () => {
    const result = buildEditFromPlan({
      title: 'Anime Velocity Edit',
      duration: 10,
      fps: 30,
      bpm: 120,
      beatEffect: 'zoom_pulse',
      cuts: [4, 7],
      transition: 'whip_pan',
      velocity: true,
      titleText: 'NIGHT DRIVE',
      subtitleText: 'anime edit',
      outroText: 'THE END',
      textAnimations: ['pop_in', 'neon'],
      styleEffects: ['rgb_split', 'vignette'],
    });
    const project = result.project;
    expect(project.name).toBe('Anime Velocity Edit');
    expect(project.canvas.duration).toBe(10);
    expect(project.beats).toHaveLength(21);
    expect(project.beats[0]).toBe(0);
    expect(project.beats[20]).toBe(10);

    const videos = project.timeline.filter((l) => l.type === 'video');
    const texts = project.timeline.filter((l) => l.type === 'text');
    expect(videos).toHaveLength(3);
    expect(texts.length).toBeGreaterThanOrEqual(3);
    expect(texts.some((t) => t.text === 'NIGHT DRIVE')).toBe(true);
    expect(videos.some((v) => v.effects.some((fx) => fx.name === 'rgb_split'))).toBe(true);
    expect(videos.some((v) => v.effects.some((fx) => fx.name === 'speed_ramp'))).toBe(true);
    expect(Array.isArray(result.warnings)).toBe(true);
    expect(result.summary.layers).toBe(project.timeline.length);
    expect(validateProject(project).valid).toBe(true);
    expect(validateProject(project).errors).toEqual([]);
  });

  it('adds an audio layer when audio is planned and warns when beats are guessed', () => {
    const result = buildEditFromPlan({
      duration: 6,
      beatEffect: 'zoom_pulse',
      audio: { src: 'https://example.com/music.mp3', volume: 0.8 },
      titleText: 'HELLO',
    });
    const project = result.project;
    const audio = project.timeline.find((l) => l.type === 'audio');
    expect(audio).toBeDefined();
    expect(audio!.src).toBe('https://example.com/music.mp3');
    expect(audio!.volume).toBe(0.8);
    expect(project.beats.length).toBeGreaterThan(5);
    expect(result.warnings.some((w) => /128 BPM/.test(w))).toBe(true);
    expect(validateProject(project).valid).toBe(true);
  });

  it('handles a minimal plan without beats, text or cuts', () => {
    const result = buildEditFromPlan({ duration: 3, beatEffect: 'none' });
    // One clip plus the three built-in decor shapes, and no text layers.
    expect(result.project.timeline).toHaveLength(4);
    expect(result.project.timeline.filter((l) => l.type === 'video')).toHaveLength(1);
    expect(result.project.timeline.filter((l) => l.type === 'text')).toHaveLength(0);
    expect(result.project.beats).toEqual([]);
    expect(validateProject(result.project).valid).toBe(true);
  });

  it('rejects invalid plan input', () => {
    expect(() => buildEditFromPlan({ duration: 0 })).toThrow();
    expect(EditPlanSchema.safeParse({ duration: 500 }).success).toBe(false);
    expect(EditPlanSchema.safeParse({ unknownField: true }).success).toBe(false);
  });
});

describe('project links', () => {
  it('encodes to URL-safe text and decodes back to the same project', () => {
    let project = createProject({ name: 'Link test', duration: 6, background: 'linear-gradient(160deg, #130821 0%, #041421 100%)' });
    const text = addLayer(project, { type: 'text', name: 'Title', text: 'HELLO\nWORLD', start: 0, end: 5 });
    project = text.project;
    const video = addLayer(project, { type: 'video', name: 'Clip', start: 0, end: 6 });
    project = addBeatMarkers(video.project, { bpm: 120 });

    const payload = encodeProjectData(project);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(payload.length).toBeLessThan(JSON.stringify(project).length);

    const decoded = decodeProjectData(payload);
    expect(decoded.id).toBe(project.id);
    expect(decoded.name).toBe('Link test');
    expect(decoded.timeline).toHaveLength(2);
    expect(decoded.beats).toEqual(project.beats);
    expect(decoded.canvas.background).toBe(project.canvas.background);
    expect(decoded.timeline.find((l) => l.type === 'text')!.text).toBe('HELLO\nWORLD');
  });

  it('builds /open#p= links and extracts the payload', () => {
    const { project, layerId } = videoProject(4);
    void layerId;
    const payload = encodeProjectData(project);
    const link = buildProjectLink(project, 'https://kine-test.vercel.app/');
    expect(link).toBe(`https://kine-test.vercel.app/open#p=${payload}`);
    expect(extractLinkPayload(link)).toBe(payload);
    expect(extractLinkPayload(`#p=${payload}`)).toBe(payload);
    expect(extractLinkPayload('https://kine-test.vercel.app/open')).toBeNull();
    expect(extractLinkPayload('#other=1')).toBeNull();

    const fromLink = decodeProjectData(link);
    expect(fromLink.id).toBe(project.id);
    expect(decodeProjectData(`#p=${payload}`).id).toBe(project.id);
  });

  it('rejects damaged, empty and invalid links with readable errors', () => {
    expect(() => decodeProjectData('')).toThrow(/no project data/);
    expect(() => decodeProjectData('#p=')).toThrow(/no project data/);
    expect(() => decodeProjectData('AAAA')).toThrow(/damaged or incomplete/);

    const payload = encodeProjectData(createProject({ name: 'Shorten me' }));
    expect(() => decodeProjectData(payload.slice(0, 16))).toThrow(/damaged or incomplete/);

    // Valid compression, but not a valid project.
    const notAProject = encodeProjectData({ hello: 'world' } as unknown as Project);
    expect(() => decodeProjectData(notAProject)).toThrow(/not valid/);
  });

  it('round-trips the built-in demo project through a link', () => {
    const demo = createDemoProject();
    const link = buildProjectLink(demo, 'https://kine-test.vercel.app');
    const decoded = decodeProjectData(link);
    expect(decoded.name).toBe(demo.name);
    expect(decoded.timeline.length).toBe(demo.timeline.length);
    expect(decoded.beats).toEqual(demo.beats);
    expect(validateProject(decoded).valid).toBe(true);
  });
});
