# Kine

Kine is a free motion graphics editor that runs in the phone browser. It makes
9:16 vertical videos: anime edits, reels, shorts and lyric videos. Add clips,
text, shapes and music. Put keyframes on values. Add effects and presets. Render
a 1080 × 1920 video on the phone.

There is no account, no database and no paid service. The server stores nothing.
Projects and media stay in the browser on the phone.

Claude can also build and change edits for you over MCP (Model Context Protocol,
a way for Claude to use tools). Claude sends back a link. Open the link on the
phone and the editor loads the project.

---

## 1. What works

- **Projects home** at `/`: project cards with thumbnails, open, copy, delete,
  download JSON, import JSON. The demo project is added on first load.
- **Editor** at `/editor?id=...`:
  - 9:16 preview with play, pause, loop, scrub bar and full screen.
  - Touch gestures on the preview: one finger moves the selected layer, two
    fingers scale and rotate it.
  - Timeline: layer rows, drag to move, drag edges to trim, split, copy, reorder,
    delete, zoom, beat markers, keyframe diamonds, snap to beat.
  - **Edit** tab: name, visibility, lock, copy, split, order, delete, transform
    (X, Y, scale, stretch, rotate, opacity, anchor), timing, text fields, shape
    fields, solid color, media fit and trim, music volume and fades.
  - **Media** tab: video (max 100 MB), image (max 25 MB), music (max 50 MB),
    text, shape, solid color. Empty clip layers are filled in one tap.
  - **FX** tab: 10 presets and 27 effects with editable parameters. Every number
    parameter has a keyframe diamond, copy and paste keys, and an easing picker.
  - **Export** tab: 1080 × 1920 at 30 or 60 fps, Auto / MP4 / WebM, progress bar,
    cancel, share sheet or download, result details, Save JSON, Import JSON,
    Copy for Claude.
  - Autosave to IndexedDB with rounded thumbnails.
- **Engine** (no React, shared by preview, export and tests):
  - Keyframes on every animatable numeric layer value, on anchor, and on every
    number effect parameter.
  - Easing: linear, ease in, ease out, ease in out, hold, and custom cubic
    bezier curves (`x1, y1, x2, y2`).
  - 27 effects, 10 presets, 6 text animations.
  - Music waveform, simple beat detection, beat markers, beat snap.
  - Speed change, speed ramp and freeze frame.
  - 1080 × 1920 export:
    - **MP4**: WebCodecs H.264 video + AAC sound, muxed with `mp4-muxer`.
    - **WebM**: MediaRecorder (VP9 or VP8 + Opus), real-time fallback with sound.
    - **Auto**: picks MP4 when H.264 works and AAC sound passes a real test
      encode; otherwise WebM with sound; otherwise MP4 video only.
- **Open link** at `/open#p=...`: decodes, validates, saves the project locally
  and opens the editor.
- **MCP server** at `/api/mcp` (stateless, Streamable HTTP): 20 tools, protected
  by `MCP_PASSPHRASE` with an OAuth flow (PKCE) or a direct bearer token.

---

## 2. Put Kine online for free (Vercel)

You need a GitHub account, a free Vercel account and this repository on GitHub.

1. **Push the code to GitHub.**
   Create an empty public repository `classyaniket/Alightmotion` (branch `main`)
   and push this project to it. Do not commit `.env` or `.env.local`.

   ```bash
   git remote add origin https://github.com/classyaniket/Alightmotion.git
   git push -u origin main
   ```

2. **Import the repository in Vercel.**
   Go to [vercel.com](https://vercel.com), sign in with GitHub and pick the free
   **Hobby** plan. Tap **Add New… → Project**, then **Import** the repository.
   Vercel detects **Next.js** on its own. Do not change the build settings.

3. **Add the environment variable.**
   Before you tap Deploy, open **Environment Variables** and add one variable:

   | Name | Value | Where |
   | --- | --- | --- |
   | `MCP_PASSPHRASE` | a long random phrase (30+ characters) | Production (and Preview if you want) |

   `MCP_PASSPHRASE` is the only required variable. It protects `/api/mcp` and the
   OAuth sign-in page. Keep it secret. Keep it long. If you do not set it, the
   MCP route answers 503 "not configured".

4. **Deploy.** Tap **Deploy** and wait. You get a link like
   `https://your-project.vercel.app`. That is your Kine app.

5. **Open it on the phone.** Open the link in Chrome on Android, tap
   **Open demo** and press play. You can also use Chrome's menu →
   **Add to Home screen** for an app icon.

You do not need a database, storage bucket, domain, credit card or any paid
add-on. The free Hobby plan has usage limits for one person's personal use. See
the Vercel docs for the current fair-use limits.

### Run it on your computer (for development)

```bash
npm ci
cp .env.example .env.local     # then edit MCP_PASSPHRASE in .env.local
npm run dev                    # http://localhost:3000
```

`.env` and `.env.local` are ignored by git. Only `.env.example` is committed.

Scripts:

| Command | Job |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run typecheck` | TypeScript check |
| `npm test` | Run unit tests with Vitest |
| `npm run demo:json` | Rebuild `public/demo-project.json` from the demo engine |

---

## 3. Use Kine on the phone

1. Open the app. You see **Your projects** with the demo project already in it.
2. Tap **Open demo** or tap **Open** on a card. Tap the big play button.
3. Tap a layer name in the timeline to select it. Drag the layer on the preview
   to move it. Pinch with two fingers to scale and rotate.
4. Open **Media** and tap **Video clip** to add a file from the phone. The clip
   starts at the playhead and lasts as long as the video file.
5. Open **Edit** to change values. Tap the **diamond** next to a value to add a
   keyframe at the playhead. Move the playhead (or drag on the ruler), change the
   value again, and Kine adds the next keyframe. Tap a diamond that is already
   full to remove that key.
6. Under a keyed value, pick the easing: **Linear**, **Ease in**, **Ease out**,
   **Ease in out**, **Hold** or **Custom curve** (enter `x1 y1 x2 y2`). Easing on
   a key shapes the move from that key to the next one.
7. Use the copy and paste buttons next to the diamond to copy keyframes of one
   value and paste them on another value at the playhead.
8. Open **FX** for presets and effects. Tap a preset card to apply it. Pick an
   effect from the list and tap **Add**. Change its numbers; use a diamond to key
   a number at the playhead.
9. Add music in **Media**, select the audio layer in **Edit** and tap
   **Find beats**. Beat marks appear in the timeline. **Snap keys** moves new
   keys to the nearest beat.
10. Open **Export**, pick 30 or 60 fps and **Auto**, then tap **Render video**.
    Keep Chrome open on this screen. When it finishes, tap **Share or save**.
11. To ask Claude for changes, open **Export**, tap **Copy for Claude**, and
    paste the JSON in Claude chat.

Tips:

- **Save JSON** downloads the project structure. It does not include video,
  image or music bytes. **Import JSON** loads such a file again.
- **Lock** a layer in Edit so you cannot move or delete it by mistake.
- The timeline holds layers in paint order: the top row is the top layer.
- **Split** cuts the selected layer at the playhead. **Copy** duplicates it.
- Tap a keyframe diamond on the timeline to jump the playhead to that key.

---

## 4. Connect Claude to Kine (MCP)

**Server URL:** `https://<your-app>.vercel.app/api/mcp`
Transport: Streamable HTTP, stateless. Each request is complete on its own.

### Option A: OAuth (recommended for Claude apps with custom connectors)

Kine has its own small OAuth server, built from the same passphrase. No database
is needed: codes and tokens are signed with a key derived from `MCP_PASSPHRASE`.

1. In Claude, open **Settings → Connectors** (the name can differ a little by
   app version) and add a **custom connector** with the URL
   `https://<your-app>.vercel.app/api/mcp`.
2. Claude uses the discovery documents at
   `/.well-known/oauth-protected-resource` and
   `/.well-known/oauth-authorization-server`, and registers itself at
   `/api/oauth/register`.
3. Kine opens a sign-in page. Type your `MCP_PASSPHRASE` there. Tap **Approve**.
4. Claude receives an access token (30 days) and a refresh token (90 days) and
   can now call the tools.
5. If Claude requires a manual client id or secret: there is no separate secret.
   The passphrase is the only sign-in.

### Option B: Bearer token (for clients that let you set headers)

Send this HTTP header on every request to `/api/mcp`:

```
Authorization: Bearer <MCP_PASSPHRASE>
```

Example check with curl:

```bash
curl -s https://<your-app>.vercel.app/api/mcp \
  -H "Authorization: Bearer <MCP_PASSPHRASE>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

Without a valid header the route returns 401 and points to the OAuth metadata.
If `MCP_PASSPHRASE` is not set, it returns 503. Change the passphrase in Vercel
to cancel all old tokens (redeploy or wait for the new environment to apply).

### The link loop (how Claude and the phone work together)

1. In Kine tap **Copy for Claude** (or **Save JSON**).
2. Paste the JSON in Claude chat and say what you want.
3. Claude calls tools: `create_project` or `build_edit_from_plan`, then edits,
   then `validate_project`, then `to_link`.
4. `to_link` compresses the project with deflate and base64url and returns
   `https://<your-app>/open#p=<compressed data>`.
5. Open the link in Chrome on the phone. `/open` decodes it, checks it, saves it
   to IndexedDB and opens the editor.
6. If the plan has empty clip or music layers, pick files from the phone in
   **Media**. Check the preview.
7. Tap **Export → Render video**, then **Share or save**.

The MCP server stores nothing. Every editing tool takes the full project JSON
and returns the new full project JSON. Links are **compressed JSON, not
encrypted**: anyone with a link can read the text and settings in it. Do not put
private text in a project you share. A link longer than about 7000 characters
can be cut by chat apps; remove unused layers or send the JSON file instead.

### MCP tools (20)

All editing tools take `project` (the full project JSON) and return
`project` (the new full project JSON). Call `describe_capabilities` first to get
the exact effect, parameter, preset, property and plan names.

| Tool | What it does |
| --- | --- |
| `describe_capabilities` | Layer types, layer properties, effects with params, easing types, keyframe target rules, limits, coordinate system, `build_edit_from_plan` guide, preset list. |
| `list_presets` | All presets with ids, categories, options, defaults, layers and descriptions. |
| `validate_project` | Checks and normalizes a project. Returns valid, errors, warnings and a summary. Does not throw on bad data. |
| `create_project` | Makes a new empty 9:16 project (name, size, fps, duration, background). |
| `add_layer` | Adds one layer: `video`, `image`, `text`, `shape`, `solid` or `audio`. Returns `layerId`. |
| `remove_layer` | Removes a layer by `layerId`. |
| `update_layer` | Changes layer fields by `layerId` (name, timing, transform, text, shape, fill, src, fit, trim, volume, fades, visible, locked). `null` clears an optional field. |
| `add_keyframe` | Adds or replaces a keyframe on a layer property or `effect.<effectId>.<param>`. Optional `easing` and `snapToBeat`. |
| `remove_keyframe` | Removes the keyframe near `time` on a property. |
| `set_easing` | Sets the easing of one existing keyframe (`linear`, `easeIn`, `easeOut`, `easeInOut`, `hold`, or `{type:"cubicBezier", points:[x1,y1,x2,y2]}`). |
| `add_effect` | Adds an effect to a layer with optional `params` and `id`. Returns `effectId`. |
| `set_effect_param` | Sets a param. Without `time`: base value. With `time`: adds or replaces a keyframe for that param. |
| `remove_effect` | Removes an effect and its keyframes. |
| `add_text_animation` | Adds or updates `typewriter`, `pop_in`, `bounce`, `neon`, `wave` or `shake` on a text layer. |
| `add_audio` | Adds a music layer over the project or `start..end`. `src` can be a URL or empty (owner picks a phone file). |
| `add_beat_markers` | Adds beat times from `times[]` or `bpm` (+ `offset`, `count`). Sorted and deduped. `replace` swaps old marks. |
| `apply_preset` | Applies a preset by id, with optional `layerId`, `options` and `start` (for flash cut). Returns `layerId` and `addedLayerIds`. |
| `build_edit_from_plan` | Builds a whole edit from a short plan: title, duration, BPM/beats, cuts, transitions, velocity ramp, title/subtitle/outro text, text animations and style effects. |
| `to_link` | Validates and returns the `/open#p=...` phone link, with warnings. |
| `export_instructions` | Step-by-step phone export help for the owner. |

Key facts for tool calls:

- `time` is in **timeline seconds**, not layer-local seconds.
- `x` and `y` are offsets from the canvas center in project pixels.
- `anchor` is `[x, y]` from 0 to 1; default `[0.5, 0.5]`.
- Layer keyframe targets: `x`, `y`, `scale`, `scaleX`, `scaleY`, `rotation`,
  `opacity`, `anchor`, `fontSize`, `strokeWidth`, `shadowBlur`, `shadowX`,
  `shadowY`, `width`, `height`, `radius`, `volume`, `fadeIn`, `fadeOut`
  (only on layer types where the field exists).
- Effect keyframe target: `effect.<effectId>.<param>` (number params marked
  keyframable).
- Audio and video speed in export: one constant `speed` effect is applied;
  keyframed speed and speed ramps on audio are not applied to exported sound.

### Example prompts for Claude

- "Make a 15 second anime style velocity edit. 120 BPM, cuts at 5 and 10, whip
  pan between clips, beat zoom on every beat, RGB split and a vignette. Title
  NIGHT DRIVE, subtitle anime edit, pop in title. Then send the link."
- "Here is my project JSON. Add a neon typewriter subtitle at 1 second, a soft
  vignette, make the beat zoom stronger, and validate it."
- "Use build_edit_from_plan for a 12 second edit with beatEffect glitch at 128
  BPM, flash_cut transitions at 4 and 8, and an outro text THE END."
- "Send me export instructions for MP4 on Android Chrome."

---

## 5. Keyframes and easing

- A keyframe stores `time` (seconds), `value` and optional `easing`.
- Easing on a key shapes the segment from that key to the next key.
- Easing names: `linear`, `easeIn`, `easeOut`, `easeInOut`, `hold`, and custom
  `{ "type": "cubicBezier", "points": [x1, y1, x2, y2] }` with `x1`, `x2` from
  0 to 1 and `y1`, `y2` from −5 to 5. Overshoot above 1 is allowed.
- `hold` keeps the value until the next key, then jumps.
- Anchor keys interpolate two numbers. Number keys interpolate numbers.
- Before the first key the first value is used. After the last key the last
  value is used.
- Keyframes work on numbers, anchor pairs and keyframable number effect params.
  Text strings, colors and select options are not keyframed in this version.
- `Snap keys` moves new keys to the nearest beat marker within 0.12 s.

---

## 6. Effects (27)

Format: **name** = label [category] on layers :: params with default value and
range. "static" means the param cannot be keyed.

- **zoom** = Zoom [Transform] on visual layers :: `amount` (1, 0.2–6)
- **shake** = Camera shake [Transform] on visual layers :: `intensity` (18, 0–150), `speed` (8, 0.1–30), `seed` (1, 0–999, static)
- **rotation_shake** = Rotation shake [Transform] on visual layers :: `angle` (2.5, 0–45), `speed` (10, 0.1–30), `seed` (2, 0–999, static)
- **rgb_split** = RGB split [Glitch] on visual layers :: `amount` (10, 0–120), `angle` (0, −180–180)
- **glitch** = Glitch [Glitch] on visual layers :: `intensity` (0.45, 0–1), `blockSize` (24, 4–200), `rgbShift` (6, 0–60), `speed` (7, 0–30, static), `seed` (3, 0–999, static)
- **blur** = Blur [Distort] on visual layers :: `radius` (10, 0–80)
- **brightness** = Brightness [Color & Light] on visual layers :: `amount` (1.1, 0–3)
- **contrast** = Contrast [Color & Light] on visual layers :: `amount` (1.1, 0–3)
- **saturation** = Saturation [Color & Light] on visual layers :: `amount` (1.2, 0–3)
- **hue_shift** = Hue shift [Color & Light] on visual layers :: `degrees` (30, −180–180)
- **glow** = Glow [Color & Light] on visual layers :: `threshold` (0.55, 0–1), `radius` (18, 0–100), `intensity` (1, 0–4), `color` (color, #ffffff)
- **vignette** = Vignette [Color & Light] on visual layers :: `amount` (0.55, 0–1), `softness` (0.65, 0.05–1), `color` (color, #000000)
- **echo** = Echo / trail [Time] on visual layers :: `count` (3, 1–8, static), `delay` (0.06, 0.01–0.5), `decay` (0.55, 0.05–0.95), `offsetX` (0, −200–200), `offsetY` (0, −200–200)
- **mirror** = Mirror [Distort] on visual layers :: `mode` (flip_h | flip_v | kaleido_h | kaleido_v | quad, default kaleido_h), `center` (0.5, 0.15–0.85)
- **ripple** = Ripple [Distort] on visual layers :: `amplitude` (16, 0–120), `frequency` (0.008, 0.002–0.06), `speed` (4, −20–20)
- **pixelate** = Pixelate [Distort] on visual layers :: `size` (16, 2–120)
- **chroma_key** = Chroma key [Color & Light] on video and image :: `color` (color, #00ff00), `tolerance` (0.28, 0–1), `softness` (0.12, 0–0.5)
- **speed** = Speed change [Time] on video and audio :: `speed` (1.5, 0.05–8)
- **speed_ramp** = Speed ramp [Time] on video and audio :: `startSpeed` (2.2, 0.05–8), `slowSpeed` (0.35, 0.05–8), `endSpeed` (2.4, 0.05–8), `slowStart` (0.35, 0–0.9, static), `slowEnd` (0.65, 0.1–1, static)
- **freeze_frame** = Freeze frame [Time] on video :: `at` (1, 0–60, static, seconds after the layer starts), `duration` (1, 0.05–10, static)
- **flash** = Flash [Color & Light] on visual layers :: `color` (color, #ffffff), `amount` (0.6, 0–1)
- **text_typewriter** = Typewriter [Text] on text :: `charsPerSecond` (18, 1–200, static), `delay` (0, 0–30, static), `cursor` (off | on, default off)
- **text_pop_in** = Pop in [Text] on text :: `duration` (0.45, 0.05–5, static), `overshoot` (1.7, 0–5, static), `delay` (0, 0–30, static)
- **text_bounce** = Bounce [Text] on text :: `amplitude` (14, 0–120), `speed` (1.6, 0.1–10), `stagger` (0.6, 0–3, static)
- **text_neon** = Neon glow [Text] on text :: `color` (color, #65f7ff), `radius` (22, 0–100), `intensity` (1.2, 0–3), `speed` (1.5, 0–10)
- **text_wave** = Wave [Text] on text :: `amplitude` (14, 0–120), `frequency` (0.55, 0–4, static), `speed` (1.2, 0–10)
- **text_shake** = Shake [Text] on text :: `intensity` (6, 0–100), `speed` (10, 0–30), `stagger` (0.8, 0–3, static)

"Visual layers" means video, image, text, shape and solid. Audio has only
`speed` and `speed_ramp` effects.

---

## 7. Presets (10)

Format: **id** = name [category] on layers :: description. Options are listed
with default value and range.

- **beat_zoom_pulse** = Beat zoom pulse [Beat] on video, image, text, shape, solid :: pulses zoom on every beat marker inside the layer. Options: `strength` (1.16, 1.01–2), `pre` (0.06, 0–0.2 s), `post` (0.14, 0.02–0.4 s). Needs beat markers.
- **velocity_edit** = Velocity edit [Beat] on video, audio :: fast-slow-fast speed ramp with a soft zoom punch in the slow part. Options: `startSpeed` (2.2, 0.1–8), `slowSpeed` (0.35, 0.05–4), `endSpeed` (2.4, 0.1–8), `slowStart` (0.35, 0.05–0.85), `slowEnd` (0.65, 0.15–0.95), `zoom` (0.08, 0–0.5).
- **whip_pan** = Whip pan [Transition] on visual layers :: fast sideways pan with motion blur at the start and end of the clip. Options: `direction` (right | left, default right), `blur` (24, 0–60).
- **slide** = Slide [Transition] on visual layers :: slides the clip in from one side and out the other with ease curves. Options: `from` (right | left | bottom | top, default right).
- **zoom_blur** = Zoom blur [Transition] on visual layers :: punches zoom in and out at the clip edges with blur. Options: `strength` (0.42, 0.05–2), `blur` (22, 0–70).
- **shake_3d** = 3D shake [Transition] on visual layers :: fake 3D camera shake: position shake, rotation shake and a zoom punch at both edges. It is a 2D effect. Options: `strength` (18, 0–100), `angle` (2.5, 0–20), `zoom` (0.12, 0–1).
- **flash_cut** = Flash cut [Transition] overlay :: adds a new full-frame solid layer on top that fades out fast. Needs no selected layer. Options: `color` (color, #ffffff), `hold` (0.32, 0.08–1.5 s).
- **shake_transition** = Shake transition [Transition] on visual layers :: camera shake burst at the start and end of the clip. Options: `strength` (26, 0–120), `speed` (12, 1–30).
- **rgb_glitch_hit** = RGB glitch hit [Glitch] on visual layers :: RGB split and band glitch burst on the clip edges. Good for beat hits. Options: `strength` (0.85, 0–1), `rgb` (18, 0–80), `edge` (0.35, 0.08–1).
- **pop_title** = Anime pop title [Text] on text layers only :: pops the text in with overshoot, then adds a light bounce. Options: `overshoot` (1.9, 0–5), `bounce` (8, 0–60).

Text animations also have short names for `add_text_animation` and plans:
`typewriter`, `pop_in`, `bounce`, `neon`, `wave`, `shake`.

Text fonts in this version: Phone sans (system UI), Impact, Heavy sans, Georgia
serif, Mono and Comic. Text weight is 400–900. There is no font upload.

---

## 8. Export

- Size: 1080 × 1920, 9:16. Frame rate: 30 or 60 fps.
- **Auto** picks the best working path:
  - MP4 with sound when WebCodecs H.264 works and AAC passes a real one-frame
    test encode.
  - WebM with sound when MP4 or AAC is not usable here.
  - MP4 video only when WebM is not usable.
- **MP4**: every frame is drawn on a 1080 × 1920 canvas, encoded with WebCodecs
  (`VideoEncoder`), and muxed with `mp4-muxer`. Sound is mixed offline to 48 kHz
  stereo and encoded to AAC with `AudioEncoder`.
- **WebM**: plays the project in real time into `canvas.captureStream()` and
  records it with `MediaRecorder`. Keep the tab open and the screen on until it
  finishes. This path is slower in wall-clock time because it lasts as long as
  the video.
- If MP4 fails during Auto, Kine falls back to WebM and adds a note in the
  result. Tap **Cancel** to stop.
- When it is done, tap **Share or save** to open the Android share sheet (when
  Chrome allows file sharing) or **Save file** to download.
- MP4 files play in Gallery, WhatsApp and most players. WebM files play in
  Chrome and many players; some gallery apps do not list WebM.
- The result card lists notes and warnings (for example missing phone files).

---

## 9. Data, privacy and safety

- Projects, thumbnails and media blobs are stored in IndexedDB in this browser
  on this device. The server has no database and receives no projects.
- A phone file gets a local reference `asset:<id>`. Exported JSON and `/open`
  links keep only that reference, never the file bytes. After you import a
  project on another device, pick the media files again in **Media**.
- Clearing site data or uninstalling Chrome removes local projects and media.
  Use **Save JSON** for a backup of the project structure.
- Remote `http(s)` media URLs must allow CORS, or the canvas export fails. Local
  phone files do not have this problem.
- `/api/mcp` is protected by `MCP_PASSPHRASE`. OAuth tokens, codes and client
  ids are HMAC-signed with a key derived from the passphrase. Changing the
  passphrase cancels all tokens.
- Links are compressed JSON, not encrypted. Do not share links that contain
  private text.
- OAuth allows redirect URIs that are `https`, or `http` on localhost, with no
  `#fragment`.

---

## 10. Honest limits

- 9:16 portrait only. Export is 1080 × 1920 only; the preview canvas is
  540 × 960.
- Project length: 0.5–60 seconds. Up to 60 layers, 20 effects per layer,
  400 keyframes per property, 1000 beat markers.
- Media limits: video 100 MB, image 25 MB, music 50 MB. Files are decoded in
  memory and can be slow or fail on a low-RAM phone.
- Keyframes: numbers, anchor pairs and keyframable number effect params only.
  Text, colors and select options cannot be keyframed in this version.
- Keyframed speed and speed ramps on audio are not applied to exported sound.
  Export applies volume, fade in, fade out, trim start and one constant `speed`
  effect.
- No true 3D camera. "3D shake" is layered 2D movement.
- Video export decodes by seeking each frame. It is accurate but not real-time
  fast. Pixel effects (glitch, RGB split, mirror, ripple, pixelate, chroma key,
  echo) and 60 fps add a lot of work on a phone.
- MP4 sound needs a browser AAC encoder. Chrome on Android may not have one.
  Kine tests AAC with a real encode and Auto falls back to WebM with sound. MP4
  video only is the last option.
- WebM from MediaRecorder may show no duration in some players until it is
  played to the end. This is a browser recorder limit.
- Beat detection is a simple low-end energy detector. It works on clear kicks
  and snares in pop, rock and AMV music. It is not a full music transcription
  tool. When it finds nothing clear, it places a simple tempo grid.
- Preview audio sync is approximate. Exported sound is mixed offline and is
  accurate.
- No undo/redo history. No multi-select. No snapping guides. No cloud sync or
  account. Do not edit the same project in two tabs at once.
- Fonts are limited to the phone's system fonts listed above. No font upload.
- Built for Chrome on Android. Desktop Chrome also works. Firefox, Safari and
  iOS are not tested, and WebCodecs/MediaRecorder support differs by browser.
- Claude can only make a plan with empty media layers for phone files; it cannot
  upload files from your phone.
- Free Vercel Hobby plan limits apply. There is no paid service and no warranty.

---

## 11. Roadmap

- Undo/redo history, multi-select, snapping guides and gesture rotate handles.
- Per-word and per-letter text animation, letter spacing, stroke animation,
  custom font upload.
- More effects: directional blur, lens flare, light leaks, bokeh, cartoon and
  edge lines, feedback trails, displacement, true 3D camera, masks, blend modes.
- Timeline: multi-track drag, ripple trim, markers, copy clips, keyframe scale.
- Export: quality presets, PNG frames, GIF, per-clip audio, keyed audio speed.
- PWA install and offline app shell.
- Optional project sharing without long links.

---

## 12. Tests and project layout

Checks run before release:

```bash
npm run typecheck   # TypeScript, no errors
npm test            # Vitest: 92 tests in 6 files
npm run build       # Next.js production build
```

Tests cover easing curves and cubic bezier, keyframe sampling/upsert/remove,
beat snap, project validation, operations (layers, keyframes, effects, presets,
split, duplicate, beats, text animations), plan builder, link encode/decode,
and audio waveform/beat detection/envelope.

```
src/
  app/                 layout, pages (/ /editor /open), globals.css, API routes
    api/mcp/           stateless MCP endpoint (auth check)
    api/oauth/         metadata, register, authorize, token
  components/editor/   EditorApp, PreviewStage, Timeline, panels, fields
  engine/              schema, registry, easing, keyframes, operations, presets,
                       plan, validate, link, audio, pixels, renderer, exporter,
                       demo (no React imports)
  lib/                 IndexedDB, media manager, OAuth signing, MCP server, utils
scripts/export-demo.ts builds public/demo-project.json
tests/                 Vitest unit tests
public/demo-project.json  demo project copy
```

`.env.example` lists the one required variable, `MCP_PASSPHRASE`. `.env` is
never committed. `package-lock.json` is committed for repeatable installs.
