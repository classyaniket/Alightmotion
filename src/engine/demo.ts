import { addBeatMarkers, addLayer, commitProject, createProject } from './operations';
import { applyPreset } from './presets';
import type { Project } from './schema';

/**
 * Built-in 12 second 9:16 demo. It uses only vector shapes, gradients and text,
 * so it plays at once with no media files, network or API keys.
 */
export function createDemoProject(): Project {
  let p = createProject({
    id: 'demo',
    name: 'Neon Bloom · Demo',
    duration: 12,
    fps: 30,
    background: 'linear-gradient(160deg, #130821 0%, #251046 42%, #041421 100%)',
  });

  // 120 BPM grid: 0, 0.5, 1.0 ... 12.0
  p = addBeatMarkers(p, { bpm: 120, replace: true });

  // ---- Back glow blobs ----------------------------------------------------
  p = addLayer(p, {
    type: 'shape',
    name: 'Rose aurora',
    shape: 'circle',
    width: 980,
    height: 980,
    fill: 'linear-gradient(135deg, #ff4f8b 0%, #8b5cf6 55%, #2b1a66 100%)',
    x: -230,
    y: -330,
    opacity: 0.8,
    rotation: -20,
    start: 0,
    end: 12,
    effects: [
      { id: 'fx_trail', name: 'echo', enabled: true, params: { count: 3, delay: 0.09, decay: 0.48, offsetX: 0, offsetY: 0 } },
    ],
    keyframes: {
      rotation: [
        { time: 0, value: -20, easing: 'linear' },
        { time: 12, value: 100, easing: 'linear' },
      ],
      x: [
        { time: 0, value: -230, easing: 'easeInOut' },
        { time: 3, value: -170, easing: 'easeInOut' },
        { time: 6, value: -260, easing: 'easeInOut' },
        { time: 9, value: -190, easing: 'easeInOut' },
        { time: 12, value: -230, easing: 'linear' },
      ],
      y: [
        { time: 0, value: -330, easing: 'easeInOut' },
        { time: 3, value: -270, easing: 'easeInOut' },
        { time: 6, value: -360, easing: 'easeInOut' },
        { time: 9, value: -290, easing: 'easeInOut' },
        { time: 12, value: -330, easing: 'linear' },
      ],
      scale: [
        { time: 0, value: 1, easing: 'easeInOut' },
        { time: 2, value: 1.12, easing: 'easeInOut' },
        { time: 5, value: 0.96, easing: 'easeInOut' },
        { time: 8, value: 1.1, easing: 'easeInOut' },
        { time: 12, value: 1, easing: 'linear' },
      ],
    },
  }).project;

  p = addLayer(p, {
    type: 'shape',
    name: 'Cyan aurora',
    shape: 'circle',
    width: 820,
    height: 820,
    fill: 'linear-gradient(135deg, #4ee6ff 0%, #2b59ff 58%, #151a66 100%)',
    x: 260,
    y: 360,
    opacity: 0.72,
    rotation: 30,
    start: 0,
    end: 12,
    effects: [
      { id: 'fx_trail', name: 'echo', enabled: true, params: { count: 2, delay: 0.08, decay: 0.42, offsetX: -16, offsetY: 12 } },
    ],
    keyframes: {
      rotation: [
        { time: 0, value: 30, easing: 'linear' },
        { time: 12, value: -70, easing: 'linear' },
      ],
      x: [
        { time: 0, value: 260, easing: 'easeInOut' },
        { time: 3, value: 220, easing: 'easeInOut' },
        { time: 6, value: 300, easing: 'easeInOut' },
        { time: 9, value: 235, easing: 'easeInOut' },
        { time: 12, value: 260, easing: 'linear' },
      ],
      y: [
        { time: 0, value: 360, easing: 'easeInOut' },
        { time: 3, value: 420, easing: 'easeInOut' },
        { time: 6, value: 330, easing: 'easeInOut' },
        { time: 9, value: 400, easing: 'easeInOut' },
        { time: 12, value: 360, easing: 'linear' },
      ],
      scale: [
        { time: 0, value: 0.9, easing: 'easeInOut' },
        { time: 3, value: 1.05, easing: 'easeInOut' },
        { time: 6, value: 0.88, easing: 'easeInOut' },
        { time: 9, value: 1.08, easing: 'easeInOut' },
        { time: 12, value: 0.9, easing: 'linear' },
      ],
    },
  }).project;

  // ---- Orbit ring ---------------------------------------------------------
  p = addLayer(p, {
    type: 'shape',
    name: 'Orbit ring',
    shape: 'circle',
    width: 760,
    height: 760,
    fill: 'transparent',
    stroke: '#d6ff4b',
    strokeWidth: 5,
    x: 0,
    y: -10,
    opacity: 0.6,
    rotation: 0,
    start: 0,
    end: 12,
    effects: [
      { id: 'fx_wobble', name: 'rotation_shake', enabled: true, params: { angle: 1.4, speed: 2.4, seed: 7 } },
    ],
    keyframes: {
      rotation: [
        { time: 0, value: 0, easing: 'linear' },
        { time: 12, value: -140, easing: 'linear' },
      ],
      scale: [
        { time: 0, value: 0.78, easing: 'easeInOut' },
        { time: 3, value: 1.04, easing: 'easeInOut' },
        { time: 6, value: 0.86, easing: 'easeInOut' },
        { time: 9, value: 1.0, easing: 'easeInOut' },
        { time: 12, value: 0.78, easing: 'linear' },
      ],
    },
  }).project;

  // ---- Floating accents ---------------------------------------------------
  p = addLayer(p, {
    type: 'shape',
    name: 'Lime star',
    shape: 'star',
    width: 112,
    height: 112,
    fill: '#d6ff4b',
    x: 340,
    y: -650,
    start: 0,
    end: 12,
    effects: [
      { id: 'fx_star_glow', name: 'glow', enabled: true, params: { threshold: 0.25, radius: 12, intensity: 1.3, color: '#d6ff4b' } },
    ],
    keyframes: {
      rotation: [
        { time: 0, value: 0, easing: 'linear' },
        { time: 12, value: 360, easing: 'linear' },
      ],
      x: [
        { time: 0, value: 340, easing: 'easeInOut' },
        { time: 3, value: 320, easing: 'easeInOut' },
        { time: 6, value: 355, easing: 'easeInOut' },
        { time: 9, value: 325, easing: 'easeInOut' },
        { time: 12, value: 340, easing: 'linear' },
      ],
      y: [
        { time: 0, value: -650, easing: 'easeInOut' },
        { time: 3, value: -632, easing: 'easeInOut' },
        { time: 6, value: -664, easing: 'easeInOut' },
        { time: 9, value: -640, easing: 'easeInOut' },
        { time: 12, value: -650, easing: 'linear' },
      ],
      scale: [
        { time: 0, value: 1, easing: 'easeInOut' },
        { time: 3, value: 1.16, easing: 'easeInOut' },
        { time: 6, value: 0.94, easing: 'easeInOut' },
        { time: 9, value: 1.12, easing: 'easeInOut' },
        { time: 12, value: 1, easing: 'linear' },
      ],
    },
  }).project;

  p = addLayer(p, {
    type: 'shape',
    name: 'Cyan dot',
    shape: 'circle',
    width: 46,
    height: 46,
    fill: '#4ee6ff',
    x: -360,
    y: 640,
    opacity: 0.95,
    start: 0,
    end: 12,
    effects: [
      { id: 'fx_dot_glow', name: 'glow', enabled: true, params: { threshold: 0.3, radius: 10, intensity: 1.0, color: '#4ee6ff' } },
    ],
    keyframes: {
      y: [
        { time: 0, value: 640, easing: 'easeInOut' },
        { time: 4, value: 612, easing: 'easeInOut' },
        { time: 8, value: 650, easing: 'easeInOut' },
        { time: 12, value: 640, easing: 'linear' },
      ],
    },
  }).project;

  // ---- Progress line ------------------------------------------------------
  p = addLayer(p, {
    type: 'shape',
    name: 'Progress line',
    shape: 'rect',
    width: 760,
    height: 8,
    radius: 4,
    fill: '#d6ff4b',
    x: -380,
    y: 812,
    anchor: [0, 0.5],
    scaleX: 0.01,
    opacity: 0.85,
    start: 0,
    end: 12,
    keyframes: {
      scaleX: [
        { time: 0, value: 0.01, easing: 'linear' },
        { time: 12, value: 1, easing: 'linear' },
      ],
    },
  }).project;

  // ---- Kicker -------------------------------------------------------------
  p = addLayer(p, {
    type: 'text',
    name: 'Kicker',
    text: 'ANIME EDIT ENERGY',
    fontFamily: 'system-ui, sans-serif',
    fontSize: 36,
    fontWeight: 800,
    color: '#4ee6ff',
    strokeColor: '#07080d',
    strokeWidth: 3,
    shadowColor: '#4ee6ff',
    shadowBlur: 14,
    shadowY: 0,
    align: 'center',
    y: -560,
    opacity: 0.95,
    start: 0.15,
    end: 10.5,
    effects: [
      { id: 'fx_kick_pop', name: 'text_pop_in', enabled: true, params: { duration: 0.55, overshoot: 1.5, delay: 0 } },
      { id: 'fx_kick_wave', name: 'text_wave', enabled: true, params: { amplitude: 5, frequency: 0.35, speed: 1.3 } },
    ],
  }).project;

  // ---- Main title ---------------------------------------------------------
  const title = addLayer(p, {
    type: 'text',
    name: 'Title',
    text: 'NEON\nBLOOM',
    fontFamily: 'Impact, "Arial Black", sans-serif',
    fontSize: 212,
    fontWeight: 900,
    color: '#ffffff',
    strokeColor: '#080512',
    strokeWidth: 8,
    shadowColor: '#4ee6ff',
    shadowBlur: 30,
    shadowX: 0,
    shadowY: 0,
    align: 'center',
    y: -70,
    start: 0.35,
    end: 10.6,
    effects: [
      { id: 'fx_title_pop', name: 'text_pop_in', enabled: true, params: { duration: 0.55, overshoot: 2.1, delay: 0.05 } },
      { id: 'fx_title_neon', name: 'text_neon', enabled: true, params: { color: '#4ee6ff', radius: 24, intensity: 1.15, speed: 1.1 } },
      { id: 'fx_title_bounce', name: 'text_bounce', enabled: true, params: { amplitude: 10, speed: 1.2, stagger: 0.55 } },
    ],
  });
  p = title.project;
  p = applyPreset({
    project: p,
    preset: 'beat_zoom_pulse',
    layerId: title.layer.id,
    options: { strength: 1.055, pre: 0.05, post: 0.14 },
  }).project;

  // ---- Subtitle -----------------------------------------------------------
  p = addLayer(p, {
    type: 'text',
    name: 'Subtitle',
    text: 'KINE DEMO  •  TAP PLAY',
    fontFamily: 'system-ui, sans-serif',
    fontSize: 42,
    fontWeight: 800,
    color: '#d6ff4b',
    strokeColor: '#07080d',
    strokeWidth: 5,
    shadowColor: '#000000',
    shadowBlur: 12,
    shadowY: 6,
    align: 'center',
    y: 150,
    start: 0.9,
    end: 11.4,
    effects: [
      { id: 'fx_sub_type', name: 'text_typewriter', enabled: true, params: { charsPerSecond: 16, delay: 0.2, cursor: 'off' } },
      { id: 'fx_sub_wave', name: 'text_wave', enabled: true, params: { amplitude: 6, frequency: 0.4, speed: 1.5 } },
    ],
  }).project;

  // ---- Flash cuts on beats 0, 4 and 8 -------------------------------------
  p = addLayer(p, {
    type: 'solid',
    name: 'Flash cuts',
    fill: '#ffffff',
    opacity: 0,
    start: 0,
    end: 12,
    keyframes: {
      opacity: [
        { time: 0, value: 0.88, easing: 'easeOut' },
        { time: 0.32, value: 0, easing: 'linear' },
        { time: 3.96, value: 0, easing: 'linear' },
        { time: 4, value: 0.82, easing: 'easeOut' },
        { time: 4.32, value: 0, easing: 'linear' },
        { time: 7.96, value: 0, easing: 'linear' },
        { time: 8, value: 0.82, easing: 'easeOut' },
        { time: 8.32, value: 0, easing: 'linear' },
      ],
    },
  }).project;

  return commitProject({
    ...p,
    name: 'Neon Bloom · Demo',
    meta: { source: 'built-in demo', notes: 'A 12 second 9:16 demo with beats, beat zoom, neon text, trails and flash cuts. No media files needed.' },
  });
}
