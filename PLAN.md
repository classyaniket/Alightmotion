# Kine — build plan

Kine is a free, phone-first motion graphics editor. Everything renders in the phone
browser. Claude edits the same plain JSON project through MCP tools and sends it
back as a compressed link.

## 1. Product shape

- **Phone app feel**: dark studio look, one centered phone-width editor, fixed bottom
  tab bar (Edit, Media, FX, Export) and 44px+ touch targets.
- **Project list** at `/`: cards with thumbnails, duplicate, delete, new, import JSON,
  demo project. Projects and media blobs live in IndexedDB. The server stores nothing.
- **Editor** at `/editor?id=...`: preview, transport, touch timeline, panels.
- **Open link** at `/open#p=...`: decode the project, validate it, save it locally, then
  open the editor.
- **MCP endpoint** at `/api/mcp`: stateless tools, bearer passphrase or OAuth token.

## 2. Engine (no React imports)

`src/engine/` holds the whole model and renderer so the preview, exporter and tests
use the same code.

| File | Job |
| --- | --- |
| `schema.ts` | Zod schemas and TypeScript types for the project JSON |
| `registry.ts` | One source of truth for capabilities: layer properties, effects, params, limits |
| `easing.ts` | Linear, ease in, ease out, ease in out, hold, cubic bezier solver |
| `keyframes.ts` | Sample/upsert/remove keyframes, value interpolation, beat snap |
| `operations.ts` | Project and layer edits used by UI and MCP tools |
| `presets.ts` | 10 AMV/anime style presets and transitions |
| `plan.ts` | `buildEditFromPlan`: compact plan in, full project out |
| `link.ts` | deflate + base64url project link encode/decode |
| `renderer.ts` | Canvas 2D renderer: media, text, shapes, effects, audio preview sync |
| `pixels.ts` | Pure pixel-data effects (RGB split, glitch, mirror, ripple, pixelate, chroma key, vignette) |
| `audio.ts` | Waveform peaks, simple beat detection, offline audio mix |
| `exporter.ts` | MP4 via WebCodecs + mp4-muxer, WebM fallback via MediaRecorder |
| `demo.ts` | Built-in 9:16 demo project |

### Project JSON

```
{ id, name, version, canvas{width,height,fps,duration,background}, timeline[], beats[], presets[], meta }
```

Every layer has a shared transform (x, y, scale, scaleX, scaleY, rotation, opacity,
anchor), timing (start, end, locked, visible), type fields, `keyframes` and `effects`.
Keyframes are stored on the layer by target: `\"x\"`, `\"rotation\"`,
`\"effect.<effectId>.<param>\"`, etc. Each keyframe is `{time, value, easing}`.

### Render order at time t

1. Fill background (color or simple linear gradient).
2. For each active visible layer, in timeline order (last is on top):
   - sample keyframes for all properties and effect params;
   - draw echo ghosts (time offset + decay + offset);
   - warp source time with speed / speed ramp / freeze frame;
   - draw layer content into a scratch canvas with transform + zoom, shake, rotation shake;
   - text effects (typewriter, pop in, bounce, neon, wave, shake) during text draw;
   - apply post effects in list order: blur, brightness, contrast, saturation, hue shift,
     glow, RGB split, glitch, mirror, ripple, pixelate, chroma key, vignette, flash;
   - composite scratch on main canvas with layer opacity.
3. Audio layers are non-visual and only drive preview audio / export audio.

## 3. Editor UI

- Preview canvas at 540x960 backing size; gestures: one finger drag = x/y, two fingers =
  scale + rotation. Space is kept for the 9:16 frame. Loop, play/pause, scrub, fullscreen.
- Timeline: fixed label column, horizontally scrollable ruler and bars. Drag bar to move,
  drag edge handles to trim, ruler to seek. Beat markers, snapped keyframe drag and zoom.
  Split, duplicate, delete and reorder actions.
- Edit tab: transform + timing + type fields, keyframe diamond, copy/paste keys, easing
  editor at the playhead.
- Media tab: import video (100 MB limit), image, audio; add text, shape, solid; waveform
  and \"Find beats\" for audio.
- FX tab: effect picker filtered for the layer type, param controls, keyframe buttons,
  preset cards (apply with one tap).
- Export tab: 1080x1920 at 30 or 60 fps, MP4/WebM auto path, progress, download/share,
  project JSON download/import, \"Copy for Claude\".
- Autosave to IndexedDB with rounded thumbnails.

## 4. MCP

- Route: `/api/mcp`, stateless. Tools take `project` JSON and return updated JSON.
- Auth: `Authorization: Bearer <MCP_PASSPHRASE>` or OAuth access token.
  `MCP_PASSPHRASE` is always required on the server. No env value, no access.
- OAuth: metadata + dynamic registration + passphrase authorize page + PKCE token
  endpoint. Signed codes/tokens with HMAC derived from the passphrase; no DB.
- Tools: `describe_capabilities`, `validate_project`, `create_project`, `add_layer`,
  `remove_layer`, `update_layer`, `add_keyframe`, `remove_keyframe`, `set_easing`,
  `add_effect`, `set_effect_param`, `remove_effect`, `add_audio`, `add_beat_markers`,
  `apply_preset`, `list_presets`, `add_text_animation`, `build_edit_from_plan`,
  `to_link`, `export_instructions`.
- Link loop: tool edits project JSON -> `to_link` compresses with deflate -> owner opens
  `https://<app>/open#p=<data>` on the phone -> editor loads -> owner checks preview and
  taps Render. No login or database for the link.

## 5. Quality gates

- Unit tests: easing curves, cubic bezier, keyframe sampling/upsert, beat snap, schema
  validation, operations, presets, plan builder, link round trip, beat detection.
- `npm run typecheck`, `npm test`, `npm run build`.
- README in simple English with free Vercel steps, Claude connector steps, link flow,
  every tool, every effect/preset param, honest limits and roadmap.

## 6. MVP limits (planned, stated in README)

- 9:16 portrait only; 1080x1920 export.
- No keyframed color or string values (numbers, anchor arrays and easing hold only).
- No true 3D camera; \"3D Shake\" layers 2D shake, rotation and zoom.
- Local media in `asset:` refs stays on the device; exported JSON and links do not
  carry the file bytes. Remote media URLs must allow CORS for export.
- Video decode is per-frame seeking on export (accurate but not real-time fast).
- Projects with big audio are decoded in memory for waveform and beats.
- No undo history, no cloud sync, no multi-user locks.
- MP4 audio needs browser AAC encode support; otherwise audio is in the WebM fallback
  or MP4 is video-only with a clear notice.

## 7. Roadmap (after MVP)

- Undo/redo, multi-select, snapping guides and gesture rotate handles.
- More text: fonts upload, letter spacing, per-word animation, stroke animation.
- Effects: directional blur, lens flare, light leaks, bokeh, cartoon/edge, feedback
  loop trails, displacement map, true 3D camera, mask shapes, blend modes.
- Timeline: ripple trim, rate stretch, markers, multi-track drag reorder, copy clips.
- Export: per-clip audio, GIF/PNG sequence, saved quality presets.
- PWA install and offline shell.
