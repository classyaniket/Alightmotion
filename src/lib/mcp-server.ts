import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { buildProjectLink } from '@/engine/link';
import { snapToNearestBeat } from '@/engine/keyframes';
import {
  addBeatMarkers,
  addEffect,
  addKeyframe,
  addLayer,
  addTextAnimation,
  createProject,
  removeEffect,
  removeKeyframe,
  removeLayer,
  setCanvasAspect,
  setEasing,
  setEffectParam,
  updateLayer,
  type CreateLayerInput,
} from '@/engine/operations';
import { buildEditFromPlan, EditPlanSchema } from '@/engine/plan';
import { applyPreset, listPresets, presetSummary } from '@/engine/presets';
import { ASPECT_RATIO_PRESETS, buildCapabilities, LIMITS } from '@/engine/registry';
import { ColorSchema, EasingSchema, IdSchema, KeyframeValueSchema, LayerTypeSchema } from '@/engine/schema';
import { normalizeProject, summarizeProject, validateProject } from '@/engine/validate';

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

function jsonResult(value: unknown, isError = false): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError ? { isError: true } : {}) };
}

function textResult(text: string, isError = false): ToolResult {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) };
}

function errorResult(err: unknown): ToolResult {
  return jsonResult({ ok: false, error: err instanceof Error ? err.message : String(err) }, true);
}

const PROJECT_FIELD = z
  .record(z.unknown())
  .describe('The full project JSON. Pass the project returned by the previous call every time. The server stores nothing.');

const EASING_FIELD = EasingSchema.describe(
  'linear | easeIn | easeOut | easeInOut | hold | {type:"cubicBezier", points:[x1,y1,x2,y2]}. Shapes the segment from this keyframe to the next.',
);

const layerFields = {
  type: LayerTypeSchema,
  id: IdSchema.optional(),
  name: z.string().optional(),
  start: z.number().optional(),
  end: z.number().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  scale: z.number().optional(),
  scaleX: z.number().optional(),
  scaleY: z.number().optional(),
  rotation: z.number().optional(),
  opacity: z.number().optional(),
  anchor: z.tuple([z.number(), z.number()]).optional(),
  locked: z.boolean().optional(),
  visible: z.boolean().optional(),
  text: z.string().optional(),
  fontFamily: z.string().optional(),
  fontSize: z.number().optional(),
  fontWeight: z.number().optional(),
  italic: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  color: z.string().optional(),
  strokeColor: z.string().optional(),
  strokeWidth: z.number().optional(),
  shadowColor: z.string().optional(),
  shadowBlur: z.number().optional(),
  shadowX: z.number().optional(),
  shadowY: z.number().optional(),
  lineHeight: z.number().optional(),
  shape: z.enum(['rect', 'circle', 'triangle', 'star', 'line']).optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  fill: z.string().optional(),
  stroke: z.string().optional(),
  radius: z.number().optional(),
  src: z.string().optional(),
  fit: z.enum(['cover', 'contain', 'stretch']).optional(),
  trimStart: z.number().optional(),
  volume: z.number().optional(),
  fadeIn: z.number().optional(),
  fadeOut: z.number().optional(),
};

const LayerFieldsSchema = z.object(layerFields);

export function createKineMcpServer(origin: string): McpServer {
  const server = new McpServer(
    { name: 'kine-motion', version: '0.1.0' },
    {
      instructions:
        'Kine is a free, phone-first motion graphics editor. You control every option through these tools. ' +
        'The server stores NOTHING. Every editing tool takes the full project JSON and returns the new full project JSON, so always pass that project back on the next call. ' +
        'Normal loop: create_project or build_edit_from_plan -> edit with tools -> validate_project -> to_link -> give the returned URL to the owner -> the owner opens it on the Android phone in Chrome, checks the preview, and taps Render. ' +
        'Call describe_capabilities and list_presets first to get exact effect, param, preset, easing, property and plan names. ' +
        'Call export_instructions when the owner needs export help. ' +
        'Links are compressed project JSON, not encrypted. Remote media URLs must allow CORS for export. Local phone files cannot be uploaded to you; leave src empty and the owner picks the clip in the editor.',
    },
  );

  // ------------------------------------------------------------ discovery ---

  server.registerTool(
    'describe_capabilities',
    {
      title: 'Describe Kine capabilities',
      description: 'Return the full list of layer types, properties, effects and params, presets, easing types, limits, coordinate system and the build_edit_from_plan guide. Call this first.',
      inputSchema: {},
    },
    async () =>
      jsonResult({
        ...buildCapabilities(),
        presets: listPresets(),
        presetQuickList: presetSummary(),
      }),
  );

  server.registerTool(
    'list_presets',
    {
      title: 'List presets',
      description: 'List the AMV/anime transition presets with their ids, categories, options and defaults.',
      inputSchema: {},
    },
    async () => jsonResult({ presets: listPresets() }),
  );

  server.registerTool(
    'validate_project',
    {
      title: 'Validate project',
      description: 'Validate and normalize a project JSON. Returns valid, errors, warnings and a short summary. Use before to_link. Never throws for bad project data.',
      inputSchema: { project: PROJECT_FIELD },
    },
    async ({ project }) => {
      const result = validateProject(project);
      return jsonResult({
        valid: result.valid,
        errors: result.errors,
        warnings: result.warnings,
        summary: result.project ? summarizeProject(result.project) : null,
      });
    },
  );

  // ------------------------------------------------------------- projects ---

  server.registerTool(
    'create_project',
    {
      title: 'Create project',
      description: 'Create an empty 9:16 project. Defaults: 1080x1920, 30 fps, 15s, dark background. Returns the full project JSON to pass to later tools.',
      inputSchema: {
        name: z.string().max(70).optional(),
        width: z.number().int().min(180).max(2160).optional(),
        height: z.number().int().min(320).max(3840).optional(),
        fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).optional(),
        duration: z.number().min(LIMITS.minDuration).max(LIMITS.maxDuration).optional(),
        background: ColorSchema.optional(),
      },
    },
    async (args) => {
      try {
        const project = createProject({
          name: args.name ?? 'Claude Edit',
          width: args.width,
          height: args.height,
          fps: args.fps,
          duration: args.duration,
          background: args.background,
        });
        return jsonResult({ ok: true, project, summary: summarizeProject(project) });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // --------------------------------------------------------------- layers ---

  server.registerTool(
    'add_layer',
    {
      title: 'Add layer',
      description:
        'Add one layer to the timeline (last layer is on top). Pass the full project. Returns the new project and layerId. Media layers can omit src; the owner picks the file on the phone. Slots: video, image, text, shape, solid, audio.',
      inputSchema: {
        project: PROJECT_FIELD,
        layer: LayerFieldsSchema.describe(
          'Layer fields. type is required. start defaults to 0s, end to 3s (video: rest of project, audio: 8s, solid: 4s). For text: text, fontFamily, fontSize, fontWeight, color, strokeColor, strokeWidth, shadow*. For shape: shape, width, height, fill, stroke, strokeWidth, radius. Media: src, fit, trimStart. Audio: src, volume, fadeIn, fadeOut.',
        ),
      },
    },
    async ({ project, layer }) => {
      try {
        const result = addLayer(normalizeProject(project), layer as CreateLayerInput);
        return jsonResult({
          ok: true,
          project: result.project,
          layerId: result.layer.id,
          summary: summarizeProject(result.project),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'remove_layer',
    {
      title: 'Remove layer',
      description: 'Remove one layer by layerId. Pass the full project and get the new project back.',
      inputSchema: { project: PROJECT_FIELD, layerId: z.string() },
    },
    async ({ project, layerId }) => {
      try {
        const next = removeLayer(normalizeProject(project), layerId);
        return jsonResult({ ok: true, project: next, removedLayerId: layerId, summary: summarizeProject(next) });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'update_layer',
    {
      title: 'Update layer',
      description:
        'Change layer fields by layerId. Editable: name, start, end, locked, visible, x, y, scale, scaleX, scaleY, rotation, opacity, anchor and type fields (text, font*, color, stroke*, shadow*, shape, width, height, fill, stroke, radius, src, fit, trimStart, volume, fadeIn, fadeOut). Set an optional field to null to clear it. Use effect and keyframe tools for effects/keyframes. Pass the full project.',
      inputSchema: {
        project: PROJECT_FIELD,
        layerId: z.string(),
        patch: z.record(z.unknown()).describe('Fields to change, for example {"x": 40, "opacity": 0.8, "text": "NEW TITLE"}.'),
      },
    },
    async ({ project, layerId, patch }) => {
      try {
        const next = updateLayer(normalizeProject(project), layerId, patch);
        const layer = next.timeline.find((l) => l.id === layerId);
        return jsonResult({ ok: true, project: next, layerId, layerName: layer?.name, summary: summarizeProject(next) });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'set_canvas_aspect',
    {
      title: 'Set canvas aspect ratio',
      description:
        'Change the project canvas to a preset layout. Layers and effects rescale to the new canvas. Presets: ' +
        ASPECT_RATIO_PRESETS.map((p) => `${p.id} (${p.ratio}, ${p.width}x${p.height})`).join(', ') +
        '. Pass the full project and get the new project back.',
      inputSchema: {
        project: PROJECT_FIELD,
        presetId: z.string().describe('One of the preset ids listed above, e.g. "square" or "landscape".'),
      },
    },
    async ({ project, presetId }) => {
      try {
        const next = setCanvasAspect(normalizeProject(project), presetId);
        return jsonResult({ ok: true, project: next, presetId, summary: summarizeProject(next) });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ----------------------------------------------------------- keyframes ----

  server.registerTool(
    'add_keyframe',
    {
      title: 'Add or update keyframe',
      description:
        'Add or replace a keyframe on a layer property or effect param. property examples: "x", "y", "scale", "rotation", "opacity", "anchor", "fontSize", or "effect.<effectId>.<param>" like "effect.fx_zoom.amount". Keyframes are stored on the layer and shared across tools. time is in timeline seconds (not layer-local).',
      inputSchema: {
        project: PROJECT_FIELD,
        layerId: z.string(),
        property: z.string().describe('Layer property key or effect.<effectId>.<param>.'),
        time: z.number().describe('Timeline time in seconds.'),
        value: KeyframeValueSchema.describe('A number, two-number anchor [x,y], or a hold value that fits the target.'),
        easing: EASING_FIELD.optional(),
        snapToBeat: z.boolean().optional().describe('When true, move time to the nearest beat marker within 0.12s.'),
      },
    },
    async (args) => {
      try {
        const project = normalizeProject(args.project);
        const time = args.snapToBeat ? snapToNearestBeat(args.time, project.beats, 0.12) : args.time;
        const result = addKeyframe(project, {
          layerId: args.layerId,
          property: args.property,
          time,
          value: args.value,
          easing: args.easing,
        });
        return jsonResult({ ok: true, project: result.project, keyframe: result.keyframe, summary: summarizeProject(result.project) });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'remove_keyframe',
    {
      title: 'Remove keyframe',
      description: 'Remove the keyframe nearest to time (within 0.001s) on a layer property or effect.<effectId>.<param>.',
      inputSchema: {
        project: PROJECT_FIELD,
        layerId: z.string(),
        property: z.string(),
        time: z.number(),
      },
    },
    async ({ project, layerId, property, time }) => {
      try {
        const result = removeKeyframe(normalizeProject(project), { layerId, property, time });
        return jsonResult({ ok: true, project: result.project, removed: result.removed });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'set_easing',
    {
      title: 'Set keyframe easing',
      description:
        'Set the easing curve of an existing keyframe. Easing controls the segment from that keyframe to the next. Use "hold" for a step. Custom curve example: {"type":"cubicBezier","points":[0.2,0.9,0.3,1.2]}.',
      inputSchema: {
        project: PROJECT_FIELD,
        layerId: z.string(),
        property: z.string(),
        time: z.number(),
        easing: EASING_FIELD,
      },
    },
    async ({ project, layerId, property, time, easing }) => {
      try {
        const next = setEasing(normalizeProject(project), { layerId, property, time, easing });
        return jsonResult({ ok: true, project: next, keyframe: { layerId, property, time, easing } });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // -------------------------------------------------------------- effects ---

  server.registerTool(
    'add_effect',
    {
      title: 'Add effect',
      description:
        'Add an effect to a layer. Call describe_capabilities for effect names and params. Unlisted params get their defaults. Returns effectId for keyframes (effect.<effectId>.<param>) and set_effect_param.',
      inputSchema: {
        project: PROJECT_FIELD,
        layerId: z.string(),
        effect: z.string().describe('Effect name, for example zoom, shake, rgb_split, glitch, text_neon, speed_ramp.'),
        id: z.string().optional().describe('Optional effect id. Auto-made when omitted.'),
        params: z.record(KeyframeValueSchema).optional().describe('Optional param values, for example {"amount": 1.2}.'),
        enabled: z.boolean().optional(),
      },
    },
    async ({ project, layerId, effect, id, params, enabled }) => {
      try {
        const result = addEffect(normalizeProject(project), { layerId, effect, id, params, enabled });
        return jsonResult({ ok: true, project: result.project, effectId: result.effectId, effect, summary: summarizeProject(result.project) });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'set_effect_param',
    {
      title: 'Set effect param',
      description:
        'Set an effect param. Without time: set the base value (fails if that param has keyframes). With time: add or replace a keyframe for that param at timeline time. Use effectId from add_effect or read it from the project JSON.',
      inputSchema: {
        project: PROJECT_FIELD,
        layerId: z.string(),
        effectId: z.string(),
        param: z.string(),
        value: KeyframeValueSchema,
        time: z.number().optional().describe('Timeline time in seconds. Omit for a static base value.'),
        easing: EASING_FIELD.optional(),
      },
    },
    async ({ project, layerId, effectId, param, value, time, easing }) => {
      try {
        const next = setEffectParam(normalizeProject(project), { layerId, effectId, param, value, time, easing });
        return jsonResult({
          ok: true,
          project: next,
          layerId,
          effectId,
          param,
          mode: time === undefined ? 'base' : 'keyframe',
          summary: summarizeProject(next),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'remove_effect',
    {
      title: 'Remove effect',
      description: 'Remove an effect and its keyframes from a layer.',
      inputSchema: { project: PROJECT_FIELD, layerId: z.string(), effectId: z.string() },
    },
    async ({ project, layerId, effectId }) => {
      try {
        const next = removeEffect(normalizeProject(project), { layerId, effectId });
        return jsonResult({ ok: true, project: next, layerId, removedEffectId: effectId });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'add_text_animation',
    {
      title: 'Add text animation',
      description:
        'Add or update a text animation on a text layer: typewriter, pop_in, bounce, neon, wave, shake. Params are optional and use the text effect params. Example: {"animation":"typewriter","params":{"charsPerSecond":18}}.',
      inputSchema: {
        project: PROJECT_FIELD,
        layerId: z.string().describe('A text layer id.'),
        animation: z.enum(['typewriter', 'pop_in', 'bounce', 'neon', 'wave', 'shake']),
        params: z.record(KeyframeValueSchema).optional(),
        enabled: z.boolean().optional(),
      },
    },
    async ({ project, layerId, animation, params, enabled }) => {
      try {
        const result = addTextAnimation(normalizeProject(project), { layerId, animation, params, enabled });
        return jsonResult({ ok: true, project: result.project, layerId, animation, effectId: result.effectId });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // --------------------------------------------------------- audio/beats ----

  server.registerTool(
    'add_audio',
    {
      title: 'Add audio layer',
      description:
        'Add a music layer spanning the project (or start..end). src can be a remote URL or omitted; when omitted the owner picks a music file on the phone. Use add_beat_markers for beat times (the server cannot listen to audio).',
      inputSchema: {
        project: PROJECT_FIELD,
        src: z.string().max(2048).optional(),
        name: z.string().max(80).optional(),
        start: z.number().min(0).optional(),
        end: z.number().min(0.1).optional(),
        volume: z.number().min(0).max(2).optional(),
        fadeIn: z.number().min(0).max(15).optional(),
        fadeOut: z.number().min(0).max(15).optional(),
        trimStart: z.number().min(0).optional(),
      },
    },
    async (args) => {
      try {
        const project = normalizeProject(args.project);
        const added = addLayer(project, {
          type: 'audio',
          name: args.name ?? 'Music',
          start: args.start ?? 0,
          end: args.end ?? project.canvas.duration,
          src: args.src || undefined,
          volume: args.volume ?? 1,
          fadeIn: args.fadeIn ?? 0.2,
          fadeOut: args.fadeOut ?? 0.4,
          trimStart: args.trimStart ?? 0,
        });
        return jsonResult({
          ok: true,
          project: added.project,
          layerId: added.layer.id,
          summary: summarizeProject(added.project),
          note: args.src ? undefined : 'No src was given. Ask the owner to pick a music file in Media, then tap Find beats to place real beat markers.',
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'add_beat_markers',
    {
      title: 'Add beat markers',
      description:
        'Add beat times for beat-synced presets (beat_zoom_pulse and plan edits). Pass explicit times[] (seconds) or bpm (+ offset, count). Beats are deduped and sorted. The server cannot analyze audio; on the phone the owner can tap Find beats on an audio layer.',
      inputSchema: {
        project: PROJECT_FIELD,
        times: z.array(z.number()).max(1000).optional(),
        bpm: z.number().min(20).max(300).optional(),
        offset: z.number().min(0).max(10).optional(),
        count: z.number().int().min(1).max(1000).optional(),
        replace: z.boolean().optional().describe('True replaces all old markers. False (default) appends and dedupes.'),
      },
    },
    async ({ project, times, bpm, offset, count, replace }) => {
      try {
        const next = addBeatMarkers(normalizeProject(project), { times, bpm, offset, count, replace });
        return jsonResult({ ok: true, project: next, beats: next.beats, beatCount: next.beats.length });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // -------------------------------------------------------------- presets ---

  server.registerTool(
    'apply_preset',
    {
      title: 'Apply preset',
      description:
        'Apply an AMV/anime preset to a layer. Beat presets place keyframes on beat markers. flash_cut adds a new top solid layer and returns its id. Call list_presets for ids and options. If layerId is omitted, the top matching visual layer is used.',
      inputSchema: {
        project: PROJECT_FIELD,
        preset: z.string().describe('Preset id, for example beat_zoom_pulse, velocity_edit, whip_pan, slide, zoom_blur, shake_3d, flash_cut, shake_transition, rgb_glitch_hit, pop_title.'),
        layerId: z.string().optional(),
        options: z.record(z.union([z.number(), z.string(), z.boolean()])).optional(),
        start: z.number().optional().describe('Timeline start for flash_cut (defaults to the target layer start).'),
      },
    },
    async ({ project, preset, layerId, options, start }) => {
      try {
        const result = applyPreset({ project: normalizeProject(project), preset, layerId, options, start });
        return jsonResult({
          ok: true,
          project: result.project,
          preset: result.preset,
          layerId: result.layerId,
          addedLayerIds: result.addedLayerIds,
          summary: summarizeProject(result.project),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ---------------------------------------------------------- plan builder ---

  server.registerTool(
    'build_edit_from_plan',
    {
      title: 'Build edit from plan',
      description:
        'Build a complete, valid 9:16 edit from a compact plan. Returns the full project. Use this for "make a 15 second anime style velocity edit with beat zoom and RGB glitch". Media src can be empty; the owner picks the phone clip. Call describe_capabilities -> planGuide for all fields and an example.',
      inputSchema: {
        plan: EditPlanSchema.describe(
          'Plan fields: title, duration, fps, background, palette{background,primary,secondary,accent,text}, media{videoSrc,audioSrc}, audio{src,volume,fadeIn,fadeOut,beats,bpm,beatOffset}, bpm, beats, beatOffset, beatEffect ("zoom_pulse"|"glitch"|"shake"|"pulse_all"|"none"), cuts[], transition ("whip_pan"|"zoom_blur"|"flash_cut"|"shake"|"shake_3d"|"slide"|"rgb_glitch_hit"|"none"), velocity, titleText, subtitleText, outroText, textAnimations[], styleEffects[].',
        ),
      },
    },
    async ({ plan }) => {
      try {
        const result = buildEditFromPlan(plan);
        return jsonResult({ ok: true, project: result.project, warnings: result.warnings, summary: result.summary });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // ------------------------------------------------------------ link/help ---

  server.registerTool(
    'to_link',
    {
      title: 'Make phone link',
      description:
        'Validate the project and compress it into an open link: <app>/open#p=<compressed data>. No server storage, login or key is needed. Give the link to the owner; opening it on the phone loads the project into the editor. Links are compressed JSON, not encrypted.',
      inputSchema: { project: PROJECT_FIELD },
    },
    async ({ project }) => {
      try {
        const result = validateProject(project);
        if (!result.valid || !result.project) {
          return jsonResult(
            {
              ok: false,
              error: 'Project is not valid. Fix the errors and call to_link again.',
              errors: result.errors,
              warnings: result.warnings,
            },
            true,
          );
        }
        const url = buildProjectLink(result.project, origin);
        const warnings = [...result.warnings.map((w) => `${w.path}: ${w.message}`)];
        if (url.length > LIMITS.maxLinkedUrlLength) {
          warnings.push(
            `The link is ${url.length} characters. Some chat apps cut long links around 7000 characters. If it breaks, remove unused layers/effects, shorten the project, or send the project JSON file instead.`,
          );
        }
        return jsonResult({
          ok: true,
          url,
          length: url.length,
          warnings,
          next: [
            'Give this URL to the owner. Do not wrap or shorten it.',
            'The owner opens it in Chrome on the Android phone.',
            'In the editor, pick a phone clip if the preview says "Pick a video", check the preview, then tap Export and Render.',
            'Call export_instructions if the owner needs export help.',
          ],
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'export_instructions',
    {
      title: 'Phone export instructions',
      description: 'Step-by-step instructions for the owner to open a link, pick a clip if needed, render MP4/WebM and keep the file on an Android phone in Chrome.',
      inputSchema: {
        format: z.enum(['auto', 'mp4', 'webm']).optional().describe('Export format the owner plans to use. Default auto.'),
      },
    },
    async ({ format }) => {
      const chosen = format ?? 'auto';
      return textResult(`# Export your Kine edit on the phone

1. Open the Kine link from Claude in **Chrome on Android**. The project loads straight into the editor. Nothing is saved on a server.
2. If the preview says **Pick a video** or **Pick a photo**, tap the **Media** tab and tap the button again to choose a file from your phone. Use one clip under 100 MB.
3. Check the preview: tap **Play**, drag the timeline, and edit layers in **Edit**, **Media** and **FX**.
4. Optional: add music in **Media**, then tap **Find beats** on the audio layer. The beat markers show on the timeline.
5. Tap the **Export** tab. Keep size at **1080x1920**. Pick **30 fps** (smaller file) or **60 fps** (smoother).
6. Keep format on **Auto** (recommended) for ${chosen === 'auto' ? 'MP4 first, WebM fallback' : chosen === 'mp4' ? 'MP4 (WebCodecs). Use Auto if MP4 is not supported' : 'WebM (browser recorder)'}. Auto uses MP4 with sound when the phone supports AAC, and WebM with sound when it does not.
7. Tap **Render video** and keep Chrome open on this tab. The progress bar shows frame count. Do not lock the screen.
8. When it finishes, tap **Share or save** to send the file to Gallery, Files, WhatsApp or Drive. If sharing is not offered, tap **Download**.
9. The file is named after the project, with .mp4 or .webm at the end. It also stays in the Export tab until you close or reload the page.

## If Render is slow or fails
- 60 fps at 1080x1920 is about twice the work of 30 fps. Use 30 fps first.
- A 15 second clip with many pixel effects (glitch, mirror, ripple, chroma key, echo) can take several minutes on a phone. Wait for the progress bar.
- MP4 needs WebCodecs H.264. If it is not available, Auto switches to WebM. Share the result as WebM, or play it in Chrome.
- Missing media shows as a dashed placeholder. Pick the file again before export.
- Remote media URLs must allow CORS, or the canvas export fails. Phone files do not have this problem.
- If the MP4 has no sound, this browser has no AAC encoder. Use **Auto** or **WebM** to keep music.

## What the export contains
- Video: ${format === 'webm' ? 'WebM' : 'MP4 when supported, otherwise WebM'} at 1080x1920, 30 or 60 fps.
- Sound: music layers with volume, fade in, fade out, trim start, and one constant speed effect. Keyframed speed/speed ramp on audio is ignored in export.
- Local media stays on this phone. Imported project JSON files do not carry video, image or audio bytes.`);
    },
  );

  return server;
}
