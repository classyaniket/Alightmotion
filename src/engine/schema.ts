import { z } from 'zod';

export const PROJECT_VERSION = 1 as const;
export const MIN_DURATION = 0.5;
export const MAX_DURATION = 60;
export const MIN_LAYER_DURATION = 0.1;
export const MAX_LAYERS = 60;
export const MAX_BEATS = 1000;
export const MAX_KEYFRAMES_PER_PROP = 400;
export const MAX_EFFECTS_PER_LAYER = 20;

export const IdSchema = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[A-Za-z0-9_-]+$/, 'Use only letters, numbers, "_" and "-".');

export const EasingNameSchema = z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold']);
export const CubicBezierEasingSchema = z
  .object({
    type: z.literal('cubicBezier'),
    points: z.tuple([
      z.number().finite().min(0).max(1),
      z.number().finite().min(-5).max(5),
      z.number().finite().min(0).max(1),
      z.number().finite().min(-5).max(5),
    ]),
  })
  .strict();
export const EasingSchema = z.union([EasingNameSchema, CubicBezierEasingSchema]);

const COLOR_RE =
  /^(#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgb|rgba|hsl|hsla)\([0-9.,%/ \t+-]+\)|[a-zA-Z]{3,20}|linear-gradient\([#0-9a-zA-Z.,%() \t+-]+\))$/;

export const ColorSchema = z
  .string()
  .trim()
  .min(3)
  .max(180)
  .regex(COLOR_RE, 'Use a color like #ff3366, rgb(255, 50, 100), or a simple linear-gradient(...).');

export const KeyframeValueSchema = z.union([
  z.number().finite(),
  z.boolean(),
  z.array(z.number().finite()).min(1).max(8),
  z.string().max(180),
]);

export const KeyframeSchema = z
  .object({
    time: z.number().finite().min(0).max(MAX_DURATION),
    value: KeyframeValueSchema,
    easing: EasingSchema.optional(),
  })
  .strict();

export const KeyframesSchema = z
  .record(z.string().min(1).max(120), z.array(KeyframeSchema).max(MAX_KEYFRAMES_PER_PROP))
  .default({});

export const EffectSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1).max(40),
    enabled: z.boolean().default(true),
    params: z.record(z.string().min(1).max(40), KeyframeValueSchema).default({}),
  })
  .strict();

const UnitNumber = (min: number, max: number) => z.number().finite().min(min).max(max);

export const LayerTypeSchema = z.enum(['video', 'image', 'text', 'shape', 'solid', 'audio', 'adjustment']);
export const ShapeKindSchema = z.enum(['rect', 'circle', 'triangle', 'star', 'line', 'heart', 'hexagon', 'arrow', 'ring', 'plus']);
export const FitSchema = z.enum(['cover', 'contain', 'stretch']);
export const AlignSchema = z.enum(['left', 'center', 'right']);
export const BlendModeSchema = z.enum([
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
]);
export const MaskKindSchema = z.enum(['none', 'linear', 'radial', 'rectangle']);

export const GradientStopSchema = z
  .object({
    offset: z.number().finite().min(0).max(1),
    color: ColorSchema,
  })
  .strict();

export const GradientSchema = z
  .object({
    angle: UnitNumber(0, 360).default(0),
    stops: z.array(GradientStopSchema).min(2).max(6).default([
      { offset: 0, color: '#ff6b9d' },
      { offset: 1, color: '#7c5cff' },
    ]),
  })
  .strict();

export const MaskSchema = z
  .object({
    kind: MaskKindSchema.default('none'),
    // Mask center, relative to the layer's own box, in 0..1 of width/height.
    cx: UnitNumber(0, 1).default(0.5),
    cy: UnitNumber(0, 1).default(0.5),
    // Mask size, relative to the layer's own box.
    size: UnitNumber(0.05, 1).default(0.7),
    // Linear mask angle in degrees.
    angle: UnitNumber(0, 360).default(0),
    // Edge feather, 0..0.5 of the mask radius.
    feather: UnitNumber(0, 0.5).default(0.08),
    // Invert the mask.
    invert: z.boolean().default(false),
  })
  .strict();

const LayerObjectSchema = z
  .object({
    id: IdSchema,
    name: z.string().trim().min(1).max(80),
    type: LayerTypeSchema,
    start: UnitNumber(0, MAX_DURATION),
    end: UnitNumber(MIN_LAYER_DURATION, MAX_DURATION),
    locked: z.boolean().default(false),
    visible: z.boolean().default(true),

    // Shared transform. x and y are offsets from the canvas center, in project pixels.
    x: UnitNumber(-20000, 20000).default(0),
    y: UnitNumber(-20000, 20000).default(0),
    scale: UnitNumber(0.001, 20).default(1),
    scaleX: UnitNumber(0.01, 20).default(1),
    scaleY: UnitNumber(0.01, 20).default(1),
    rotation: UnitNumber(-3600, 3600).default(0),
    opacity: UnitNumber(0, 1).default(1),
    anchor: z.tuple([UnitNumber(0, 1), UnitNumber(0, 1)]).default([0.5, 0.5]),

    // Text
    text: z.string().max(2000).optional(),
    fontFamily: z.string().max(120).optional(),
    fontSize: UnitNumber(4, 500).optional(),
    fontWeight: UnitNumber(100, 900).optional(),
    italic: z.boolean().optional(),
    align: AlignSchema.optional(),
    color: ColorSchema.optional(),
    strokeColor: ColorSchema.optional(),
    strokeWidth: UnitNumber(0, 80).optional(),
    shadowColor: ColorSchema.optional(),
    shadowBlur: UnitNumber(0, 120).optional(),
    shadowX: UnitNumber(-100, 100).optional(),
    shadowY: UnitNumber(-100, 100).optional(),
    lineHeight: UnitNumber(0.6, 3).optional(),

    // Shape and solid
    shape: ShapeKindSchema.optional(),
    width: UnitNumber(1, 10000).optional(),
    height: UnitNumber(1, 10000).optional(),
    fill: ColorSchema.optional(),
    stroke: ColorSchema.optional(),
    radius: UnitNumber(0, 2000).optional(),

    // Media and audio
    src: z.string().max(2048).optional(),
    fit: FitSchema.optional(),
    trimStart: UnitNumber(0, 7200).optional(),
    volume: UnitNumber(0, 2).optional(),
    fadeIn: UnitNumber(0, 30).optional(),
    fadeOut: UnitNumber(0, 30).optional(),

    keyframes: KeyframesSchema,
    effects: z.array(EffectSchema).max(MAX_EFFECTS_PER_LAYER).default([]),
  })
  .strict();

export const LayerSchema = LayerObjectSchema.superRefine((layer, ctx) => {
  if (layer.end - layer.start < MIN_LAYER_DURATION - 1e-6) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end'],
      message: `Layer must be at least ${MIN_LAYER_DURATION}s long (end must be after start).`,
    });
  }
  const seen = new Set<string>();
  layer.effects.forEach((fx, i) => {
    if (seen.has(fx.id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['effects', i, 'id'],
        message: `Duplicate effect id "${fx.id}".`,
      });
    }
    seen.add(fx.id);
  });
});

export const CanvasSchema = z
  .object({
    width: z.number().int().min(180).max(2160).default(1080),
    height: z.number().int().min(320).max(3840).default(1920),
    fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).default(30),
    duration: UnitNumber(MIN_DURATION, MAX_DURATION).default(15),
    background: ColorSchema.default('#07080d'),
  })
  .strict()
  .superRefine((canvas, ctx) => {
    if (Math.abs(canvas.width / canvas.height - 9 / 16) > 0.012) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['width'],
        message: 'Canvas must be portrait 9:16 (for example 1080x1920).',
      });
    }
  });

export const AppliedPresetSchema = z
  .object({
    id: IdSchema,
    name: z.string().trim().min(1).max(80),
    preset: z.string().min(1).max(40),
    options: z.record(KeyframeValueSchema).optional(),
  })
  .strict();

export const MetaSchema = z
  .object({
    source: z.string().max(80).optional(),
    notes: z.string().max(1000).optional(),
  })
  .strict()
  .default({});

export const ProjectSchema = z
  .object({
    version: z.literal(PROJECT_VERSION).default(PROJECT_VERSION),
    id: IdSchema,
    name: z.string().trim().min(1).max(80),
    canvas: CanvasSchema,
    timeline: z.array(LayerSchema).max(MAX_LAYERS).default([]),
    beats: z.array(UnitNumber(0, MAX_DURATION)).max(MAX_BEATS).default([]),
    presets: z.array(AppliedPresetSchema).max(100).default([]),
    meta: MetaSchema,
  })
  .strict();

export type EasingName = z.infer<typeof EasingNameSchema>;
export type CubicBezierEasing = z.infer<typeof CubicBezierEasingSchema>;
export type Easing = z.infer<typeof EasingSchema>;
export type KeyframeValue = z.infer<typeof KeyframeValueSchema>;
export type Keyframe = z.infer<typeof KeyframeSchema>;
export type LayerType = z.infer<typeof LayerTypeSchema>;
export type ShapeKind = z.infer<typeof ShapeKindSchema>;
export type FitMode = z.infer<typeof FitSchema>;
export type AlignMode = z.infer<typeof AlignSchema>;
export type Effect = z.infer<typeof EffectSchema>;
export type Layer = z.infer<typeof LayerSchema>;
export type CanvasConfig = z.infer<typeof CanvasSchema>;
export type AppliedPreset = z.infer<typeof AppliedPresetSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type ProjectInput = z.input<typeof ProjectSchema>;
export type LayerInput = z.input<typeof LayerSchema>;
