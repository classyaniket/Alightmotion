import type { KeyframeValue, Layer, LayerType } from './schema';
import { MAX_BEATS, MAX_DURATION, MAX_EFFECTS_PER_LAYER, MAX_KEYFRAMES_PER_PROP, MAX_LAYERS } from './schema';

export type VisualLayerType = Exclude<LayerType, 'audio'>;
export const VISUAL_LAYER_TYPES: VisualLayerType[] = ['video', 'image', 'text', 'shape', 'solid'];
export const LAYER_TYPES: LayerType[] = ['video', 'image', 'text', 'shape', 'solid', 'audio'];

export interface LayerPropDef {
  key: string;
  label: string;
  kind: 'number' | 'anchor';
  group: 'Transform' | 'Text' | 'Shape' | 'Audio';
  min: number;
  max: number;
  step: number;
  unit?: string;
  defaultValue: number | [number, number];
  keyframable: boolean;
  layerTypes?: LayerType[];
}

export const LAYER_PROPS: LayerPropDef[] = [
  { key: 'x', label: 'X', kind: 'number', group: 'Transform', min: -2000, max: 2000, step: 1, unit: 'px', defaultValue: 0, keyframable: true },
  { key: 'y', label: 'Y', kind: 'number', group: 'Transform', min: -2000, max: 2000, step: 1, unit: 'px', defaultValue: 0, keyframable: true },
  { key: 'scale', label: 'Scale', kind: 'number', group: 'Transform', min: 0.05, max: 8, step: 0.01, unit: 'x', defaultValue: 1, keyframable: true },
  { key: 'scaleX', label: 'Stretch X', kind: 'number', group: 'Transform', min: 0.05, max: 8, step: 0.01, unit: 'x', defaultValue: 1, keyframable: true },
  { key: 'scaleY', label: 'Stretch Y', kind: 'number', group: 'Transform', min: 0.05, max: 8, step: 0.01, unit: 'x', defaultValue: 1, keyframable: true },
  { key: 'rotation', label: 'Rotate', kind: 'number', group: 'Transform', min: -360, max: 360, step: 1, unit: '°', defaultValue: 0, keyframable: true },
  { key: 'opacity', label: 'Opacity', kind: 'number', group: 'Transform', min: 0, max: 1, step: 0.01, unit: '', defaultValue: 1, keyframable: true },
  { key: 'anchor', label: 'Anchor', kind: 'anchor', group: 'Transform', min: 0, max: 1, step: 0.01, unit: '', defaultValue: [0.5, 0.5], keyframable: true },
  { key: 'fontSize', label: 'Size', kind: 'number', group: 'Text', min: 8, max: 400, step: 1, unit: 'px', defaultValue: 96, keyframable: true, layerTypes: ['text'] },
  { key: 'strokeWidth', label: 'Stroke', kind: 'number', group: 'Text', min: 0, max: 40, step: 0.5, unit: 'px', defaultValue: 0, keyframable: true, layerTypes: ['text', 'shape'] },
  { key: 'shadowBlur', label: 'Shadow blur', kind: 'number', group: 'Text', min: 0, max: 80, step: 1, unit: 'px', defaultValue: 0, keyframable: true, layerTypes: ['text'] },
  { key: 'shadowX', label: 'Shadow X', kind: 'number', group: 'Text', min: -80, max: 80, step: 1, unit: 'px', defaultValue: 0, keyframable: true, layerTypes: ['text'] },
  { key: 'shadowY', label: 'Shadow Y', kind: 'number', group: 'Text', min: -80, max: 80, step: 1, unit: 'px', defaultValue: 0, keyframable: true, layerTypes: ['text'] },
  { key: 'width', label: 'Width', kind: 'number', group: 'Shape', min: 4, max: 4000, step: 1, unit: 'px', defaultValue: 420, keyframable: true, layerTypes: ['shape'] },
  { key: 'height', label: 'Height', kind: 'number', group: 'Shape', min: 4, max: 4000, step: 1, unit: 'px', defaultValue: 420, keyframable: true, layerTypes: ['shape'] },
  { key: 'radius', label: 'Corner', kind: 'number', group: 'Shape', min: 0, max: 1000, step: 1, unit: 'px', defaultValue: 36, keyframable: true, layerTypes: ['shape'] },
  { key: 'volume', label: 'Volume', kind: 'number', group: 'Audio', min: 0, max: 2, step: 0.01, unit: '', defaultValue: 1, keyframable: true, layerTypes: ['audio'] },
  { key: 'fadeIn', label: 'Fade in', kind: 'number', group: 'Audio', min: 0, max: 15, step: 0.05, unit: 's', defaultValue: 0, keyframable: true, layerTypes: ['audio'] },
  { key: 'fadeOut', label: 'Fade out', kind: 'number', group: 'Audio', min: 0, max: 15, step: 0.05, unit: 's', defaultValue: 0, keyframable: true, layerTypes: ['audio'] },
];

export const LAYER_PROP_MAP: Record<string, LayerPropDef> = Object.fromEntries(LAYER_PROPS.map((p) => [p.key, p]));

export const TRANSFORM_KEYS = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation', 'opacity', 'anchor'] as const;

export type EffectCategory = 'Transform' | 'Color & Light' | 'Glitch' | 'Distort' | 'Time' | 'Text';

export interface EffectParamOption {
  value: string;
  label: string;
}

export interface EffectParamDef {
  key: string;
  label: string;
  type: 'number' | 'color' | 'select';
  defaultValue: KeyframeValue;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: EffectParamOption[];
  keyframable: boolean;
  integer?: boolean;
  hint?: string;
}

export interface EffectDef {
  name: string;
  label: string;
  category: EffectCategory;
  description: string;
  layerTypes: LayerType[];
  params: EffectParamDef[];
}

const visual = VISUAL_LAYER_TYPES;
const num = (
  key: string,
  label: string,
  defaultValue: number,
  min: number,
  max: number,
  step: number,
  keyframable = true,
  extra: Partial<EffectParamDef> = {},
): EffectParamDef => ({ key, label, type: 'number', defaultValue, min, max, step, keyframable, ...extra });
const color = (key: string, label: string, defaultValue: string, keyframable = false): EffectParamDef => ({
  key,
  label,
  type: 'color',
  defaultValue,
  keyframable,
});
const select = (key: string, label: string, defaultValue: string, options: EffectParamOption[], keyframable = false): EffectParamDef => ({
  key,
  label,
  type: 'select',
  defaultValue,
  options,
  keyframable,
});

export const EFFECT_LIST: EffectDef[] = [
  {
    name: 'zoom',
    label: 'Zoom',
    category: 'Transform',
    description: 'Scales the layer around its anchor. Keyframe "amount" for beat zooms and pulses.',
    layerTypes: visual,
    params: [num('amount', 'Zoom', 1, 0.2, 6, 0.01, true, { unit: 'x', hint: '1 is normal size.' })],
  },
  {
    name: 'shake',
    label: 'Camera shake',
    category: 'Transform',
    description: 'Handheld camera shake. Moves the layer on X and Y with smooth noise.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 18, 0, 150, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 8, 0.1, 30, 0.1, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'rotation_shake',
    label: 'Rotation shake',
    category: 'Transform',
    description: 'Wobbles rotation with smooth noise, like a handheld camera tilt.',
    layerTypes: visual,
    params: [
      num('angle', 'Angle', 2.5, 0, 45, 0.1, true, { unit: '°' }),
      num('speed', 'Speed', 10, 0.1, 30, 0.1, true),
      num('seed', 'Seed', 2, 0, 999, 1, false),
    ],
  },
  {
    name: 'rgb_split',
    label: 'RGB split',
    category: 'Glitch',
    description: 'Shifts red and blue color channels apart from green.',
    layerTypes: visual,
    params: [
      num('amount', 'Split', 10, 0, 120, 1, true, { unit: 'px' }),
      num('angle', 'Angle', 0, -180, 180, 1, true, { unit: '°' }),
    ],
  },
  {
    name: 'glitch',
    label: 'Glitch',
    category: 'Glitch',
    description: 'Moves random horizontal bands and adds digital color errors.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.45, 0, 1, 0.01, true),
      num('blockSize', 'Band size', 24, 4, 200, 1, true, { unit: 'px' }),
      num('rgbShift', 'Color error', 6, 0, 60, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 7, 0, 30, 0.1, false),
      num('seed', 'Seed', 3, 0, 999, 1, false),
    ],
  },
  {
    name: 'blur',
    label: 'Blur',
    category: 'Distort',
    description: 'Softens the layer. Also good for whip pans and zoom blur looks.',
    layerTypes: visual,
    params: [num('radius', 'Radius', 10, 0, 80, 0.5, true, { unit: 'px' })],
  },
  {
    name: 'brightness',
    label: 'Brightness',
    category: 'Color & Light',
    description: 'Makes the layer darker or brighter. 1 is normal.',
    layerTypes: visual,
    params: [num('amount', 'Brightness', 1.1, 0, 3, 0.01, true)],
  },
  {
    name: 'contrast',
    label: 'Contrast',
    category: 'Color & Light',
    description: 'Adds or removes contrast. 1 is normal.',
    layerTypes: visual,
    params: [num('amount', 'Contrast', 1.1, 0, 3, 0.01, true)],
  },
  {
    name: 'saturation',
    label: 'Saturation',
    category: 'Color & Light',
    description: 'Changes color strength. 0 is gray, 1 is normal.',
    layerTypes: visual,
    params: [num('amount', 'Saturation', 1.2, 0, 3, 0.01, true)],
  },
  {
    name: 'hue_shift',
    label: 'Hue shift',
    category: 'Color & Light',
    description: 'Rotates all colors around the color wheel.',
    layerTypes: visual,
    params: [num('degrees', 'Hue', 30, -180, 180, 1, true, { unit: '°' })],
  },
  {
    name: 'glow',
    label: 'Glow',
    category: 'Color & Light',
    description: 'Adds a soft light bloom around bright parts of the layer.',
    layerTypes: visual,
    params: [
      num('threshold', 'Threshold', 0.55, 0, 1, 0.01, true),
      num('radius', 'Radius', 18, 0, 100, 1, true, { unit: 'px' }),
      num('intensity', 'Intensity', 1, 0, 4, 0.05, true),
      color('color', 'Glow color', '#ffffff'),
    ],
  },
  {
    name: 'vignette',
    label: 'Vignette',
    category: 'Color & Light',
    description: 'Darkens the corners of the layer.',
    layerTypes: visual,
    params: [
      num('amount', 'Strength', 0.55, 0, 1, 0.01, true),
      num('softness', 'Softness', 0.65, 0.05, 1, 0.01, true),
      color('color', 'Corner color', '#000000'),
    ],
  },
  {
    name: 'echo',
    label: 'Echo / trail',
    category: 'Time',
    description: 'Draws earlier copies of the layer behind it for motion trails.',
    layerTypes: visual,
    params: [
      num('count', 'Copies', 3, 1, 8, 1, false, { integer: true }),
      num('delay', 'Time gap', 0.06, 0.01, 0.5, 0.01, true, { unit: 's' }),
      num('decay', 'Fade', 0.55, 0.05, 0.95, 0.01, true),
      num('offsetX', 'Offset X', 0, -200, 200, 1, true, { unit: 'px' }),
      num('offsetY', 'Offset Y', 0, -200, 200, 1, true, { unit: 'px' }),
    ],
  },
  {
    name: 'mirror',
    label: 'Mirror',
    category: 'Distort',
    description: 'Flips the layer, or reflects one half to make a kaleidoscope.',
    layerTypes: visual,
    params: [
      select(
        'mode',
        'Mode',
        'kaleido_h',
        [
          { value: 'flip_h', label: 'Flip left / right' },
          { value: 'flip_v', label: 'Flip top / bottom' },
          { value: 'kaleido_h', label: 'Kaleidoscope left to right' },
          { value: 'kaleido_v', label: 'Kaleidoscope top to bottom' },
          { value: 'quad', label: 'Kaleidoscope four ways' },
        ],
        false,
      ),
      num('center', 'Center', 0.5, 0.15, 0.85, 0.01, true),
    ],
  },
  {
    name: 'ripple',
    label: 'Ripple',
    category: 'Distort',
    description: 'Waves the picture in rings from the center.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Size', 16, 0, 120, 1, true, { unit: 'px' }),
      num('frequency', 'Density', 0.008, 0.002, 0.06, 0.001, true, { hint: 'Waves per project pixel. Higher is tighter.' }),
      num('speed', 'Speed', 4, -20, 20, 0.1, true),
    ],
  },
  {
    name: 'pixelate',
    label: 'Pixelate',
    category: 'Distort',
    description: 'Turns the layer into big square blocks.',
    layerTypes: visual,
    params: [num('size', 'Block size', 16, 2, 120, 1, true, { unit: 'px' })],
  },
  {
    name: 'chroma_key',
    label: 'Chroma key',
    category: 'Color & Light',
    description: 'Removes a color, usually green, to make it transparent.',
    layerTypes: ['video', 'image'],
    params: [
      color('color', 'Key color', '#00ff00'),
      num('tolerance', 'Tolerance', 0.28, 0, 1, 0.01, true),
      num('softness', 'Edge softness', 0.12, 0, 0.5, 0.01, true),
    ],
  },
  {
    name: 'speed',
    label: 'Speed change',
    category: 'Time',
    description: 'Plays the source faster or slower. Keyframe "speed" to make your own ramp.',
    layerTypes: ['video', 'audio'],
    params: [num('speed', 'Speed', 1.5, 0.05, 8, 0.05, true, { unit: 'x', hint: '0.5 is half speed, 2 is double speed.' })],
  },
  {
    name: 'speed_ramp',
    label: 'Speed ramp',
    category: 'Time',
    description: 'Fast-slow-fast velocity curve over the layer. The classic anime edit ramp.',
    layerTypes: ['video', 'audio'],
    params: [
      num('startSpeed', 'Start speed', 2.2, 0.05, 8, 0.05, true, { unit: 'x' }),
      num('slowSpeed', 'Slow speed', 0.35, 0.05, 8, 0.05, true, { unit: 'x' }),
      num('endSpeed', 'End speed', 2.4, 0.05, 8, 0.05, true, { unit: 'x' }),
      num('slowStart', 'Slow part starts', 0.35, 0, 0.9, 0.01, false),
      num('slowEnd', 'Slow part ends', 0.65, 0.1, 1, 0.01, false),
    ],
  },
  {
    name: 'freeze_frame',
    label: 'Freeze frame',
    category: 'Time',
    description: 'Holds the frame at a local time for a set number of seconds, then continues.',
    layerTypes: ['video'],
    params: [
      num('at', 'Freeze at', 1, 0, 60, 0.01, false, { unit: 's', hint: 'Seconds after the layer starts.' }),
      num('duration', 'Hold for', 1, 0.05, 10, 0.05, false, { unit: 's' }),
    ],
  },
  {
    name: 'flash',
    label: 'Flash',
    category: 'Color & Light',
    description: 'Covers the layer in a color. Keyframe "amount" for flash cuts.',
    layerTypes: visual,
    params: [color('color', 'Flash color', '#ffffff'), num('amount', 'Flash', 0.6, 0, 1, 0.01, true)],
  },
  {
    name: 'text_typewriter',
    label: 'Typewriter',
    category: 'Text',
    description: 'Reveals the text one letter at a time.',
    layerTypes: ['text'],
    params: [
      num('charsPerSecond', 'Letters per second', 18, 1, 200, 1, false),
      num('delay', 'Start delay', 0, 0, 30, 0.05, false, { unit: 's' }),
      select('cursor', 'Cursor', 'off', [
        { value: 'off', label: 'No cursor' },
        { value: 'on', label: 'Show cursor' },
      ]),
    ],
  },
  {
    name: 'text_pop_in',
    label: 'Pop in',
    category: 'Text',
    description: 'Pops the text in with a springy overshoot at the start of the layer.',
    layerTypes: ['text'],
    params: [
      num('duration', 'Duration', 0.45, 0.05, 5, 0.05, false, { unit: 's' }),
      num('overshoot', 'Overshoot', 1.7, 0, 5, 0.05, false),
      num('delay', 'Start delay', 0, 0, 30, 0.05, false, { unit: 's' }),
    ],
  },
  {
    name: 'text_bounce',
    label: 'Bounce',
    category: 'Text',
    description: 'Makes letters bounce up and down in a wave.',
    layerTypes: ['text'],
    params: [
      num('amplitude', 'Height', 14, 0, 120, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 1.6, 0.1, 10, 0.1, true),
      num('stagger', 'Letter spread', 0.6, 0, 3, 0.05, false),
    ],
  },
  {
    name: 'text_neon',
    label: 'Neon glow',
    category: 'Text',
    description: 'Adds a pulsing neon halo around the text.',
    layerTypes: ['text'],
    params: [
      color('color', 'Neon color', '#65f7ff'),
      num('radius', 'Halo size', 22, 0, 100, 1, true, { unit: 'px' }),
      num('intensity', 'Intensity', 1.2, 0, 3, 0.05, true),
      num('speed', 'Pulse speed', 1.5, 0, 10, 0.1, true),
    ],
  },
  {
    name: 'text_wave',
    label: 'Wave',
    category: 'Text',
    description: 'Makes each letter ride a smooth wave.',
    layerTypes: ['text'],
    params: [
      num('amplitude', 'Wave height', 14, 0, 120, 1, true, { unit: 'px' }),
      num('frequency', 'Wave spacing', 0.55, 0, 4, 0.05, false),
      num('speed', 'Speed', 1.2, 0, 10, 0.1, true),
    ],
  },
  {
    name: 'text_shake',
    label: 'Shake',
    category: 'Text',
    description: 'Jitters letters for an energetic title.',
    layerTypes: ['text'],
    params: [
      num('intensity', 'Strength', 6, 0, 100, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 10, 0, 30, 0.1, true),
      num('stagger', 'Letter spread', 0.8, 0, 3, 0.05, false),
    ],
  },
  // -------------------------------- New Color & Light effects -------------
  {
    name: 'film_grain',
    label: 'Film grain',
    category: 'Color & Light',
    description: 'Adds cinematic film grain noise to the layer.',
    layerTypes: visual,
    params: [
      num('amount', 'Grain', 0.4, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'light_leak',
    label: 'Light leak',
    category: 'Color & Light',
    description: 'Soft moving light leak for a warm analog look.',
    layerTypes: visual,
    params: [
      color('color', 'Leak color', '#ff7a1a'),
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('speed', 'Speed', 1, 0, 10, 0.1, true),
    ],
  },
  {
    name: 'bloom',
    label: 'Bloom',
    category: 'Color & Light',
    description: 'Soft glow bloom around bright areas of the layer.',
    layerTypes: visual,
    params: [
      num('threshold', 'Threshold', 0.6, 0, 1, 0.01, true),
      num('radius', 'Radius', 30, 0, 100, 1, true, { unit: 'px' }),
      num('intensity', 'Intensity', 1, 0, 4, 0.05, true),
    ],
  },
  {
    name: 'radial_grad',
    label: 'Radial gradient',
    category: 'Color & Light',
    description: 'Overlays a radial color gradient from the center.',
    layerTypes: visual,
    params: [
      color('color', 'Color', '#3b6bff'),
      num('inner', 'Inner', 0, 0, 1, 0.01, true),
      num('outer', 'Outer', 0.8, 0, 1, 0.01, true),
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'duotone',
    label: 'Duotone',
    category: 'Color & Light',
    description: 'Maps the layer to a two-color gradient by luminance.',
    layerTypes: visual,
    params: [
      color('color1', 'Shadow color', '#1a1a2e'),
      color('color2', 'Highlight color', '#ff6b9d'),
    ],
  },
  {
    name: 'posterize',
    label: 'Posterize',
    category: 'Color & Light',
    description: 'Reduces color levels for a poster look.',
    layerTypes: visual,
    params: [num('levels', 'Levels', 5, 2, 16, 1, true)],
  },
  {
    name: 'color_balance',
    label: 'Color balance',
    category: 'Color & Light',
    description: 'Adjusts red, green and blue channel gains independently.',
    layerTypes: visual,
    params: [
      num('red', 'Red', 1, 0, 3, 0.01, true),
      num('green', 'Green', 1, 0, 3, 0.01, true),
      num('blue', 'Blue', 1, 0, 3, 0.01, true),
    ],
  },
  {
    name: 'shadow_tone',
    label: 'Shadow tone',
    category: 'Color & Light',
    description: 'Tints the dark areas of the layer.',
    layerTypes: visual,
    params: [
      color('color', 'Shadow color', '#1a1aff'),
      num('amount', 'Strength', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'highlight_tone',
    label: 'Highlight tone',
    category: 'Color & Light',
    description: 'Tints the bright areas of the layer.',
    layerTypes: visual,
    params: [
      color('color', 'Highlight color', '#fff2a8'),
      num('amount', 'Strength', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'warm',
    label: 'Warm tone',
    category: 'Color & Light',
    description: 'Shifts colors toward warm orange/yellow.',
    layerTypes: visual,
    params: [num('amount', 'Strength', 0.5, 0, 1, 0.01, true)],
  },
  {
    name: 'cool',
    label: 'Cool tone',
    category: 'Color & Light',
    description: 'Shifts colors toward cool blue.',
    layerTypes: visual,
    params: [num('amount', 'Strength', 0.5, 0, 1, 0.01, true)],
  },
  {
    name: 'tint',
    label: 'Tint',
    category: 'Color & Light',
    description: 'Blends a flat color over the layer.',
    layerTypes: visual,
    params: [
      color('color', 'Tint color', '#00ffff'),
      num('amount', 'Strength', 0.4, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'exposure',
    label: 'Exposure',
    category: 'Color & Light',
    description: 'Brightens or darkens the whole layer like a camera exposure.',
    layerTypes: visual,
    params: [num('amount', 'Exposure', 0.3, -2, 2, 0.01, true)],
  },
  {
    name: 'gamma',
    label: 'Gamma',
    category: 'Color & Light',
    description: 'Adjusts the gamma curve of the layer.',
    layerTypes: visual,
    params: [num('amount', 'Gamma', 1.2, 0.2, 3, 0.01, true)],
  },
  {
    name: 'invert',
    label: 'Invert',
    category: 'Color & Light',
    description: 'Inverts the colors of the layer.',
    layerTypes: visual,
    params: [num('amount', 'Amount', 1, 0, 1, 0.01, true)],
  },
  {
    name: 'sepia',
    label: 'Sepia',
    category: 'Color & Light',
    description: 'Applies a vintage sepia tone.',
    layerTypes: visual,
    params: [num('amount', 'Amount', 1, 0, 1, 0.01, true)],
  },
  {
    name: 'grayscale',
    label: 'Grayscale',
    category: 'Color & Light',
    description: 'Desaturates the layer to gray.',
    layerTypes: visual,
    params: [num('amount', 'Amount', 1, 0, 1, 0.01, true)],
  },
  {
    name: 'edge_glow',
    label: 'Edge glow',
    category: 'Color & Light',
    description: 'Adds a colored glow along the edges of the layer.',
    layerTypes: visual,
    params: [
      color('color', 'Glow color', '#65f7ff'),
      num('intensity', 'Strength', 0.7, 0, 1, 0.01, true),
      num('threshold', 'Edge threshold', 40, 0, 200, 1, true),
    ],
  },
  {
    name: 'dream_blur',
    label: 'Dream blur',
    category: 'Color & Light',
    description: 'Softens and tints the layer for a dreamy look.',
    layerTypes: visual,
    params: [
      num('amount', 'Amount', 0.6, 0, 1, 0.01, true),
      color('tint', 'Tint', '#ff8fc7'),
    ],
  },
  {
    name: 'light_rays',
    label: 'Light rays',
    category: 'Color & Light',
    description: 'Radial light rays emanating from the center.',
    layerTypes: visual,
    params: [
      color('color', 'Ray color', '#fff2a8'),
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('angle', 'Angle', 0, 0, 360, 1, true, { unit: '°' }),
      num('softness', 'Softness', 0.8, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'sparkle',
    label: 'Sparkle',
    category: 'Color & Light',
    description: 'Adds twinkling sparkle particles over the layer.',
    layerTypes: visual,
    params: [
      color('color', 'Sparkle color', '#ffffff'),
      num('intensity', 'Strength', 0.7, 0, 1, 0.01, true),
      num('count', 'Count', 15, 1, 100, 1, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'lens_flare',
    label: 'Lens flare',
    category: 'Color & Light',
    description: 'Adds a camera lens flare overlay.',
    layerTypes: visual,
    params: [
      color('color', 'Flare color', '#a8d8ff'),
      num('intensity', 'Strength', 0.6, 0, 1, 0.01, true),
      num('offset', 'Offset', 0.4, -1, 1, 0.01, true),
    ],
  },
  {
    name: 'frost',
    label: 'Frost',
    category: 'Color & Light',
    description: 'Adds a cold frosty texture overlay.',
    layerTypes: visual,
    params: [
      num('amount', 'Amount', 0.5, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'neon_glow',
    label: 'Neon glow',
    category: 'Color & Light',
    description: 'Strong neon bloom around bright areas.',
    layerTypes: visual,
    params: [
      color('color', 'Neon color', '#65f7ff'),
      num('intensity', 'Intensity', 1.5, 0, 4, 0.05, true),
      num('threshold', 'Threshold', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'color_overlay',
    label: 'Color overlay',
    category: 'Color & Light',
    description: 'Overlays a color blended by the layer luminance.',
    layerTypes: visual,
    params: [
      color('color', 'Overlay color', '#ff3366'),
      num('amount', 'Strength', 0.5, 0, 1, 0.01, true),
      num('blend', 'Blend', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'soft_light',
    label: 'Soft light',
    category: 'Color & Light',
    description: 'Soft light blend with a color for a gentle tint.',
    layerTypes: visual,
    params: [
      color('color', 'Light color', '#ffd86b'),
      num('amount', 'Strength', 0.5, 0, 1, 0.01, true),
    ],
  },
  // -------------------------------- New Glitch effects ---------------------
  {
    name: 'scanlines',
    label: 'Scanlines',
    category: 'Glitch',
    description: 'Adds CRT-style horizontal scanlines.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('thickness', 'Thickness', 4, 1, 20, 1, true),
      num('speed', 'Speed', 0.5, 0, 10, 0.1, true),
    ],
  },
  {
    name: 'block_glitch',
    label: 'Block glitch',
    category: 'Glitch',
    description: 'Shifts random horizontal blocks for a digital glitch.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('blockSize', 'Block size', 30, 4, 200, 1, true, { unit: 'px' }),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('speed', 'Speed', 7, 0, 30, 0.1, true),
    ],
  },
  {
    name: 'wave_glitch',
    label: 'Wave glitch',
    category: 'Glitch',
    description: 'Wavy horizontal displacement glitch.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('amplitude', 'Amplitude', 20, 0, 100, 1, true, { unit: 'px' }),
      num('frequency', 'Frequency', 5, 0.5, 20, 0.1, true),
      num('speed', 'Speed', 6, 0, 30, 0.1, true),
    ],
  },
  {
    name: 'pixel_glitch',
    label: 'Pixel glitch',
    category: 'Glitch',
    description: 'Random digital pixel errors across the layer.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.4, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('speed', 'Speed', 10, 0, 30, 0.1, true),
    ],
  },
  {
    name: 'rgb_shift',
    label: 'RGB shift',
    category: 'Glitch',
    description: 'Shifts red and blue channels by an angle.',
    layerTypes: visual,
    params: [
      num('amount', 'Shift', 12, 0, 80, 1, true, { unit: 'px' }),
      num('angle', 'Angle', 0, -180, 180, 1, true, { unit: '°' }),
    ],
  },
  {
    name: 'digital_noise',
    label: 'Digital noise',
    category: 'Glitch',
    description: 'Random digital noise overlay.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.3, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'tear',
    label: 'Tear',
    category: 'Glitch',
    description: 'Horizontal tear slices across the layer.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('speed', 'Speed', 7, 0, 30, 0.1, true),
    ],
  },
  {
    name: 'chromatic',
    label: 'Chromatic aberration',
    category: 'Glitch',
    description: 'Radial chromatic aberration at the edges.',
    layerTypes: visual,
    params: [num('amount', 'Amount', 8, 0, 40, 0.5, true, { unit: 'px' })],
  },
  {
    name: 'datamosh',
    label: 'Datamosh',
    category: 'Glitch',
    description: 'Blocky datamosh displacement glitch.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('speed', 'Speed', 5, 0, 30, 0.1, true),
    ],
  },
  {
    name: 'signal_loss',
    label: 'Signal loss',
    category: 'Glitch',
    description: 'Random horizontal signal loss bands.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.4, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'slice_glitch',
    label: 'Slice glitch',
    category: 'Glitch',
    description: 'Random horizontal slice displacements with flips.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('count', 'Slices', 5, 1, 20, 1, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('speed', 'Speed', 7, 0, 30, 0.1, true),
    ],
  },
  {
    name: 'bit_crush',
    label: 'Bit crush',
    category: 'Glitch',
    description: 'Reduces color bit depth for a digital crunch.',
    layerTypes: visual,
    params: [
      num('bits', 'Bits', 4, 1, 8, 1, true),
      num('intensity', 'Strength', 0.8, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'chroma_wave',
    label: 'Chroma wave',
    category: 'Glitch',
    description: 'Wavy chromatic channel displacement.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 15, 0, 60, 1, true, { unit: 'px' }),
      num('frequency', 'Frequency', 5, 0.5, 20, 0.1, true),
      num('speed', 'Speed', 4, 0, 20, 0.1, true),
    ],
  },
  {
    name: 'rgb_glitch',
    label: 'RGB glitch',
    category: 'Glitch',
    description: 'Combined RGB split and glitch displacement.',
    layerTypes: visual,
    params: [
      num('amount', 'Split', 10, 0, 60, 1, true, { unit: 'px' }),
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('speed', 'Speed', 7, 0, 30, 0.1, true),
    ],
  },
  {
    name: 'digital_slice',
    label: 'Digital slice',
    category: 'Glitch',
    description: 'Random digital slice displacements.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('count', 'Slices', 6, 1, 20, 1, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'scan_glitch',
    label: 'Scan glitch',
    category: 'Glitch',
    description: 'Scanlines combined with glitch displacement.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('speed', 'Speed', 5, 0, 30, 0.1, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  // -------------------------------- New Distort effects -------------------
  {
    name: 'swirl',
    label: 'Swirl',
    category: 'Distort',
    description: 'Twirls the layer around a center point.',
    layerTypes: visual,
    params: [
      num('angle', 'Angle', 180, -720, 720, 1, true, { unit: '°' }),
      num('radius', 'Radius', 0.7, 0.1, 1, 0.01, true),
      num('cx', 'Center X', 0.5, 0, 1, 0.01, true),
      num('cy', 'Center Y', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'wave',
    label: 'Wave distort',
    category: 'Distort',
    description: 'Waves the layer horizontally.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 20, 0, 100, 1, true, { unit: 'px' }),
      num('frequency', 'Frequency', 5, 0.5, 20, 0.1, true),
      num('speed', 'Speed', 4, 0, 20, 0.1, true),
    ],
  },
  {
    name: 'bulge',
    label: 'Bulge',
    category: 'Distort',
    description: 'Bulges the layer outward from a point.',
    layerTypes: visual,
    params: [
      num('radius', 'Radius', 0.6, 0.1, 1, 0.01, true),
      num('strength', 'Strength', 0.5, -1, 1, 0.01, true),
      num('cx', 'Center X', 0.5, 0, 1, 0.01, true),
      num('cy', 'Center Y', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'pinch',
    label: 'Pinch',
    category: 'Distort',
    description: 'Pinches the layer inward from a point.',
    layerTypes: visual,
    params: [
      num('radius', 'Radius', 0.6, 0.1, 1, 0.01, true),
      num('strength', 'Strength', 0.5, -1, 1, 0.01, true),
      num('cx', 'Center X', 0.5, 0, 1, 0.01, true),
      num('cy', 'Center Y', 0.5, 0, 1, 0.01, true),
    ],
  },
  {
    name: 'fisheye',
    label: 'Fisheye',
    category: 'Distort',
    description: 'Fisheye lens distortion.',
    layerTypes: visual,
    params: [num('strength', 'Strength', 0.5, -1, 1, 0.01, true)],
  },
  {
    name: 'displacement',
    label: 'Displacement',
    category: 'Distort',
    description: 'Turbulent displacement distortion.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
      num('scale', 'Scale', 8, 1, 30, 0.1, true),
    ],
  },
  {
    name: 'mosaic',
    label: 'Mosaic',
    category: 'Distort',
    description: 'Mosaic blocks with averaged colors.',
    layerTypes: visual,
    params: [num('size', 'Block size', 30, 2, 120, 1, true, { unit: 'px' })],
  },
  {
    name: 'pixel_sort',
    label: 'Pixel sort',
    category: 'Distort',
    description: 'Sorts pixels by brightness in bands.',
    layerTypes: visual,
    params: [
      num('intensity', 'Strength', 0.5, 0, 1, 0.01, true),
      num('direction', 'Direction', 0, 0, 1, 1, false),
    ],
  },
  {
    name: 'noise_distort',
    label: 'Noise distort',
    category: 'Distort',
    description: 'Distorts the layer with per-pixel noise.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 20, 0, 100, 1, true, { unit: 'px' }),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'turbulence',
    label: 'Turbulence',
    category: 'Distort',
    description: 'Turbulent flow distortion.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 20, 0, 100, 1, true, { unit: 'px' }),
      num('frequency', 'Frequency', 8, 1, 30, 0.1, true),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'fractal',
    label: 'Fractal distort',
    category: 'Distort',
    description: 'Fractal noise-based distortion.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 20, 0, 100, 1, true, { unit: 'px' }),
      num('seed', 'Seed', 1, 0, 999, 1, false),
    ],
  },
  {
    name: 'lens',
    label: 'Lens distort',
    category: 'Distort',
    description: 'Barrel/pincushion lens distortion.',
    layerTypes: visual,
    params: [num('strength', 'Strength', 0.5, -1, 1, 0.01, true)],
  },
  {
    name: 'warp',
    label: 'Warp',
    category: 'Distort',
    description: 'Wavy warp distortion in both axes.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 20, 0, 100, 1, true, { unit: 'px' }),
      num('frequency', 'Frequency', 5, 0.5, 20, 0.1, true),
      num('speed', 'Speed', 3, 0, 20, 0.1, true),
    ],
  },
  {
    name: 'pixel_wave',
    label: 'Pixel wave',
    category: 'Distort',
    description: 'Blocky pixelated wave distortion.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 20, 0, 100, 1, true, { unit: 'px' }),
      num('frequency', 'Frequency', 5, 0.5, 20, 0.1, true),
      num('speed', 'Speed', 4, 0, 20, 0.1, true),
      num('blockSize', 'Block size', 12, 2, 60, 1, true, { unit: 'px' }),
    ],
  },
  {
    name: 'spiral',
    label: 'Spiral',
    category: 'Distort',
    description: 'Spiral twirl distortion from center.',
    layerTypes: visual,
    params: [
      num('angle', 'Angle', 270, -720, 720, 1, true, { unit: '°' }),
      num('radius', 'Radius', 0.8, 0.1, 1, 0.01, true),
    ],
  },
  // -------------------------------- New Transform effects -----------------
  {
    name: 'pulse',
    label: 'Pulse',
    category: 'Transform',
    description: 'Pulses the layer scale over time.',
    layerTypes: visual,
    params: [
      num('amount', 'Amount', 0.15, 0, 0.5, 0.01, true),
      num('speed', 'Speed', 2, 0.1, 20, 0.1, true),
    ],
  },
  {
    name: 'wobble',
    label: 'Wobble',
    category: 'Transform',
    description: 'Wobbles the layer rotation over time.',
    layerTypes: visual,
    params: [
      num('angle', 'Angle', 4, 0, 45, 0.1, true, { unit: '°' }),
      num('speed', 'Speed', 3, 0.1, 20, 0.1, true),
    ],
  },
  {
    name: 'drift',
    label: 'Drift',
    category: 'Transform',
    description: 'Slow directional drift movement.',
    layerTypes: visual,
    params: [
      num('distance', 'Distance', 40, 0, 500, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 0.5, 0.1, 10, 0.1, true),
      num('angle', 'Angle', 0, 0, 360, 1, true, { unit: '°' }),
    ],
  },
  {
    name: 'float',
    label: 'Float',
    category: 'Transform',
    description: 'Gentle vertical floating motion.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 20, 0, 200, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 1.5, 0.1, 10, 0.1, true),
    ],
  },
  {
    name: 'sway',
    label: 'Sway',
    category: 'Transform',
    description: 'Gentle side-to-side sway motion.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 25, 0, 200, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 1.2, 0.1, 10, 0.1, true),
    ],
  },
  {
    name: 'bounce',
    label: 'Bounce',
    category: 'Transform',
    description: 'Bouncing vertical motion.',
    layerTypes: visual,
    params: [
      num('amplitude', 'Amplitude', 40, 0, 300, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 2, 0.1, 10, 0.1, true),
    ],
  },
  {
    name: 'zoom_pulse',
    label: 'Zoom pulse',
    category: 'Transform',
    description: 'Beat-style zoom pulse.',
    layerTypes: visual,
    params: [
      num('amount', 'Amount', 0.2, 0, 0.5, 0.01, true),
      num('speed', 'Speed', 3, 0.1, 20, 0.1, true),
    ],
  },
  {
    name: 'rotate_spin',
    label: 'Rotate spin',
    category: 'Transform',
    description: 'Continuous rotation spin.',
    layerTypes: visual,
    params: [
      num('speed', 'Speed', 30, 1, 360, 1, true, { unit: '°/s' }),
      num('direction', 'Direction', 1, 0, 2, 1, false),
    ],
  },
  {
    name: 'scale_bounce',
    label: 'Scale bounce',
    category: 'Transform',
    description: 'Springy scale bounce animation.',
    layerTypes: visual,
    params: [
      num('amount', 'Amount', 0.2, 0, 0.5, 0.01, true),
      num('speed', 'Speed', 4, 0.1, 20, 0.1, true),
    ],
  },
  {
    name: 'slide_in',
    label: 'Slide in',
    category: 'Transform',
    description: 'Slides the layer in from a direction.',
    layerTypes: visual,
    params: [
      num('distance', 'Distance', 500, 0, 2000, 1, true, { unit: 'px' }),
      num('speed', 'Speed', 2, 0.1, 10, 0.1, true),
      select('from', 'From', 'left', [
        { value: 'left', label: 'Left' },
        { value: 'right', label: 'Right' },
        { value: 'top', label: 'Top' },
        { value: 'bottom', label: 'Bottom' },
      ]),
    ],
  },
  {
    name: 'fade_in',
    label: 'Fade in',
    category: 'Transform',
    description: 'Fades the layer in at the start.',
    layerTypes: visual,
    params: [num('duration', 'Duration', 1, 0.05, 5, 0.05, true, { unit: 's' })],
  },
  {
    name: 'fade_out',
    label: 'Fade out',
    category: 'Transform',
    description: 'Fades the layer out at the end.',
    layerTypes: visual,
    params: [num('duration', 'Duration', 1, 0.05, 5, 0.05, true, { unit: 's' })],
  },
  {
    name: 'pulse_opacity',
    label: 'Pulse opacity',
    category: 'Transform',
    description: 'Pulses the layer opacity over time.',
    layerTypes: visual,
    params: [
      num('amount', 'Amount', 0.3, 0, 1, 0.01, true),
      num('speed', 'Speed', 2, 0.1, 20, 0.1, true),
    ],
  },
  // -------------------------------- New Text effects ----------------------
  {
    name: 'text_fade',
    label: 'Text fade',
    category: 'Text',
    description: 'Fades the text in and out.',
    layerTypes: ['text'],
    params: [num('duration', 'Duration', 0.5, 0.05, 3, 0.05, true, { unit: 's' })],
  },
  {
    name: 'text_slide',
    label: 'Text slide',
    category: 'Text',
    description: 'Slides the text in from a direction.',
    layerTypes: ['text'],
    params: [
      num('distance', 'Distance', 100, 0, 1000, 1, true, { unit: 'px' }),
      num('duration', 'Duration', 0.5, 0.05, 3, 0.05, true, { unit: 's' }),
      select('from', 'From', 'left', [
        { value: 'left', label: 'Left' },
        { value: 'right', label: 'Right' },
        { value: 'top', label: 'Top' },
        { value: 'bottom', label: 'Bottom' },
      ]),
    ],
  },
  {
    name: 'text_zoom',
    label: 'Text zoom',
    category: 'Text',
    description: 'Zooms the text in from small to full size.',
    layerTypes: ['text'],
    params: [
      num('from', 'Start scale', 0.2, 0, 1, 0.01, true),
      num('duration', 'Duration', 0.5, 0.05, 3, 0.05, true, { unit: 's' }),
    ],
  },
];

export const EFFECT_MAP: Record<string, EffectDef> = Object.fromEntries(EFFECT_LIST.map((fx) => [fx.name, fx]));

export function getEffectDef(name: string): EffectDef | undefined {
  return EFFECT_MAP[name];
}

export function effectSupportsLayer(def: EffectDef, type: LayerType): boolean {
  return def.layerTypes.includes(type);
}

export function isTextEffect(name: string): boolean {
  return name.startsWith('text_');
}

export function isTimeEffect(name: string): boolean {
  return name === 'speed' || name === 'speed_ramp' || name === 'freeze_frame';
}

export function isLayerPropKeyframeable(layerType: LayerType, prop: string): boolean {
  const def = LAYER_PROP_MAP[prop];
  if (!def || !def.keyframable) return false;
  if (!def.layerTypes) return true;
  return def.layerTypes.includes(layerType);
}

export function layerPropKeysForType(layerType: LayerType): string[] {
  return LAYER_PROPS.filter((p) => p.keyframable && (!p.layerTypes || p.layerTypes.includes(layerType))).map((p) => p.key);
}

export function effectParamKeys(def: EffectDef, keyframableOnly = false): string[] {
  return def.params.filter((p) => !keyframableOnly || p.keyframable).map((p) => p.key);
}

/** Defaults for optional, type-specific layer fields. Used by UI, renderer and helpers. */
export const TYPE_DEFAULTS = {
  text: {
    text: 'TEXT',
    fontFamily: 'system-ui, sans-serif',
    fontSize: 110,
    fontWeight: 800,
    italic: false,
    align: 'center' as const,
    color: '#ffffff',
    strokeColor: '#000000',
    strokeWidth: 0,
    shadowColor: '#000000',
    shadowBlur: 0,
    shadowX: 0,
    shadowY: 0,
    lineHeight: 1.12,
  },
  shape: {
    shape: 'rect' as const,
    width: 420,
    height: 420,
    fill: '#d6ff4b',
    stroke: '#000000',
    strokeWidth: 0,
    radius: 36,
  },
  solid: {
    fill: '#ff4f8b',
  },
  media: {
    fit: 'cover' as const,
    trimStart: 0,
  },
  audio: {
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    trimStart: 0,
  },
};

export const FONT_OPTIONS = [
  { value: 'system-ui, sans-serif', label: 'Phone sans' },
  { value: 'Impact, "Arial Black", sans-serif', label: 'Impact' },
  { value: '"Arial Black", Impact, sans-serif', label: 'Heavy sans' },
  { value: 'Georgia, serif', label: 'Georgia serif' },
  { value: '"Courier New", monospace', label: 'Mono' },
  { value: '"Comic Sans MS", cursive, sans-serif', label: 'Comic' },
];

export const FONT_WEIGHT_OPTIONS = [400, 500, 600, 700, 800, 900];

export const LIMITS = {
  minDuration: 0.5,
  maxDuration: MAX_DURATION,
  minLayerDuration: 0.1,
  maxLayers: MAX_LAYERS,
  maxBeats: MAX_BEATS,
  maxKeyframesPerProp: MAX_KEYFRAMES_PER_PROP,
  maxEffectsPerLayer: MAX_EFFECTS_PER_LAYER,
  maxVideoMb: 100,
  maxImageMb: 25,
  maxAudioMb: 50,
  maxLinkedUrlLength: 7000,
  canvas: 'Any aspect ratio. Pick from the Aspect Ratio menu in Edit.',
  export: 'Exports at the project canvas resolution. MP4 via WebCodecs + mp4-muxer; WebM via MediaRecorder fallback.',
  remotes: 'Local media uses asset:<id> refs and stays on the phone. Remote http(s) media must allow CORS for export.',
  link: 'Links are compressed JSON, not encrypted. Anyone with the link can read the project. The MCP server stores nothing.',
};

export interface AspectRatioPreset {
  id: string;
  label: string;
  ratio: string;
  width: number;
  height: number;
}

/** Common layout presets. The renderer, exporter and preview all use these dimensions. */
export const ASPECT_RATIO_PRESETS: AspectRatioPreset[] = [
  { id: 'vertical', label: 'Vertical', ratio: '9:16', width: 1080, height: 1920 },
  { id: 'square', label: 'Square', ratio: '1:1', width: 1080, height: 1080 },
  { id: 'landscape', label: 'Landscape', ratio: '16:9', width: 1920, height: 1080 },
  { id: 'photo_landscape', label: 'Photo landscape', ratio: '3:2', width: 1800, height: 1200 },
  { id: 'photo_portrait', label: 'Photo portrait', ratio: '2:3', width: 1200, height: 1800 },
  { id: 'classic_photo', label: '4:3 photo', ratio: '4:3', width: 1440, height: 1080 },
  { id: 'classic_photo_portrait', label: '3:4 photo', ratio: '3:4', width: 1080, height: 1440 },
  { id: 'cinema', label: 'Cinematic 21:9', ratio: '21:9', width: 2160, height: 914 },
  { id: 'widescreen', label: '2.35:1 wide', ratio: '2.35:1', width: 2160, height: 919 },
  { id: 'social_portrait', label: 'Social portrait', ratio: '4:5', width: 1080, height: 1350 },
  { id: 'social_landscape', label: 'Social landscape', ratio: '5:4', width: 1500, height: 1200 },
  { id: 'tall_vertical', label: 'Tall vertical', ratio: '9:20', width: 1080, height: 2400 },
];

export function findAspectRatioPreset(id: string): AspectRatioPreset | undefined {
  return ASPECT_RATIO_PRESETS.find((p) => p.id === id);
}

export function aspectRatioLabel(width: number, height: number): string {
  if (!width || !height) return 'Custom';
  const gcdVal = (a: number, b: number): number => (b === 0 ? a : gcdVal(b, a % b));
  const g = gcdVal(Math.round(width), Math.round(height));
  const rw = Math.round(width / g);
  const rh = Math.round(height / g);
  // Show decimals when the ratio is not a clean small fraction.
  if (rw > 20 || rh > 20) {
    const ratio = width / height;
    return `${ratio.toFixed(2)}:1`;
  }
  return `${rw}:${rh}`;
}

/** Preview canvas dimensions that match the project aspect ratio, scaled to fit the UI. */
export function previewDimensions(width: number, height: number): { width: number; height: number } {
  const maxW = 540;
  const maxH = 960;
  const ratio = width / height;
  if (ratio >= 1) {
    // Landscape / square: width is the constraint.
    const w = Math.min(maxW, maxH * ratio);
    return { width: Math.round(w), height: Math.round(w / ratio) };
  }
  // Portrait: height is the constraint.
  const h = Math.min(maxH, maxW / ratio);
  return { width: Math.round(h * ratio), height: Math.round(h) };
}

/** Read a type-specific value with its default. */
export function textValue<K extends keyof typeof TYPE_DEFAULTS.text>(layer: Layer, key: K): (typeof TYPE_DEFAULTS.text)[K] {
  const value = layer[key as keyof Layer];
  return (value === undefined ? TYPE_DEFAULTS.text[key] : value) as (typeof TYPE_DEFAULTS.text)[K];
}

export type Capabilities = ReturnType<typeof buildCapabilities>;

export function buildCapabilities() {
  return {
    app: 'Kine',
    version: 1,
    workflow: [
      'Call describe_capabilities or list_presets when you need exact names and params.',
      'Start with create_project or build_edit_from_plan, then edit the returned project with the tool calls. Always send the full project back on the next call.',
      'Call validate_project before to_link.',
      'Call to_link with the final project. Give the owner the returned URL. The owner opens it on the phone, checks the preview and taps Render.',
      'Call export_instructions when the owner needs export help.',
    ],
    layerTypes: LAYER_TYPES,
    layerProperties: LAYER_PROPS,
    easingTypes: {
      names: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold'],
      custom: { type: 'cubicBezier', points: ['x1 (0..1)', 'y1 (-5..5)', 'x2 (0..1)', 'y2 (-5..5)'] },
    },
    effects: EFFECT_LIST,
    keyframeTargets: {
      layerProperty: 'Use a layer property key from layerProperties where keyframable is true, for example "x" or "opacity" or "anchor".',
      effectParam: 'Use "effect.<effectId>.<paramKey>", for example "effect.zoom1.amount".',
    },
    coordinateSystem: {
      x: 'Horizontal offset from canvas center in project px. Positive moves right.',
      y: 'Vertical offset from canvas center in project px. Positive moves down.',
      anchor: '[ax, ay] in 0..1 inside the layer box. [0.5, 0.5] is the center.',
      mediaFit: 'Video and image layers fit the full 9:16 frame with cover by default. Scale 1 means fitted.',
      text: 'fontSize is in project px. Text is auto-measured. Use \\n for line breaks.',
    },
    limits: LIMITS,
    planGuide: {
      description: 'build_edit_from_plan takes this compact plan and returns a full project.',
      fields: {
        title: 'string, optional',
        duration: 'seconds, 1..60, default 15',
        fps: '30 or 60, default 30',
        background: 'CSS color or linear-gradient, optional',
        palette: '{ background, primary, secondary, accent, text } colors',
        media: '{ videoSrc?, audioSrc? } remote URL or empty. If empty the owner picks a phone clip in the editor.',
        audio: '{ src?, volume?, fadeIn?, fadeOut?, beats?: number[], bpm?: number, beatOffset?: number }',
        bpm: 'number, used when no explicit beats are given',
        beats: 'explicit beat times in seconds',
        beatEffect: '"zoom_pulse" | "glitch" | "shake" | "pulse_all" | "none"',
        cuts: 'array of cut times in seconds. Splits the clip into pieces.',
        transition: '"whip_pan" | "zoom_blur" | "flash_cut" | "shake" | "shake_3d" | "slide" | "rgb_glitch_hit" | "none"',
        velocity: 'true or { startSpeed, slowSpeed, endSpeed, slowStart, slowEnd }',
        titleText: 'main title, optional',
        subtitleText: 'small subtitle, optional',
        outroText: 'text shown in the last 2.5 seconds, optional',
        textAnimations: '["typewriter","pop_in","bounce","neon","wave","shake"]',
        styleEffects: '["rgb_split","vignette","glow","contrast", ...] extra effects on the clip',
      },
      example: {
        title: 'Anime Velocity Edit',
        duration: 15,
        beatEffect: 'zoom_pulse',
        cuts: [5, 10],
        transition: 'whip_pan',
        velocity: true,
        titleText: 'NIGHT DRIVE',
        subtitleText: 'anime edit',
        textAnimations: ['pop_in', 'neon'],
        styleEffects: ['rgb_split', 'vignette'],
      },
    },
  };
}
