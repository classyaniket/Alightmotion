import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { effectKey } from './keyframes';
import type { Renderer } from './renderer';
import type { Layer, Project } from './schema';
import { clamp } from './utils';

export const EXPORT_WIDTH = 1080;
export const EXPORT_HEIGHT = 1920;
export const EXPORT_AUDIO_RATE = 48000;

export type ExportFormat = 'auto' | 'mp4' | 'webm';
export type ExportPhase = 'prepare' | 'audio' | 'render' | 'finish' | 'record' | 'done';

export interface ExportProgress {
  phase: ExportPhase;
  /** 0..1 */
  progress: number;
  message: string;
}

export interface ExportOptions {
  fps: 30 | 60;
  width?: number;
  height?: number;
  format?: ExportFormat;
  videoBitrate?: number;
  audioBitrate?: number;
  signal?: AbortSignal;
  onProgress?: (progress: ExportProgress) => void;
}

export interface ExportContext {
  /** Make a Renderer for an off-screen export canvas. It must draw with the same project JSON. */
  createRenderer(canvas: HTMLCanvasElement, width: number, height: number): Renderer;
  /** Resolve and load media for all layers. Missing media should be skipped, not fatal. */
  prepare(project: Project): Promise<void>;
  /** Decode one audio layer to an AudioBuffer, or null when it cannot be loaded. */
  getAudioBuffer(layer: Layer): Promise<AudioBuffer | null>;
}

export interface ExportResult {
  blob: Blob;
  extension: 'mp4' | 'webm';
  mimeType: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  hasAudio: boolean;
  notes: string[];
  warnings: string[];
}

export interface ExportSupport {
  usesAudio: boolean;
  mp4: boolean;
  mp4Codec: string | null;
  aac: boolean;
  webm: boolean;
  webmMime: string | null;
  recommended: 'mp4' | 'webm' | 'none';
  message: string;
}

interface Mp4Support {
  codec: string;
  config: VideoEncoderConfig;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('Export cancelled.');
    err.name = 'AbortError';
    throw err;
  }
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}

export function projectUsesAudio(project: Project): boolean {
  return project.timeline.some((l) => l.type === 'audio' && Boolean(l.src) && (l.volume ?? 1) > 0);
}

function mp4CodecCandidates(fps: number): string[] {
  if (fps >= 60) return ['avc1.64002A', 'avc1.4D402A', 'avc1.42002A', 'avc1.640028', 'avc1.42E01E'];
  return ['avc1.640028', 'avc1.4D4028', 'avc1.420028', 'avc1.640020', 'avc1.42E01E'];
}

async function pickMp4Codec(width: number, height: number, fps: number, bitrate: number): Promise<Mp4Support | null> {
  const VE = (globalThis as { VideoEncoder?: typeof VideoEncoder }).VideoEncoder;
  if (typeof VE === 'undefined' || typeof VE.isConfigSupported !== 'function') return null;
  for (const codec of mp4CodecCandidates(fps)) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      avc: { format: 'avc' },
      latencyMode: 'quality',
    };
    try {
      const support = await VE.isConfigSupported(config);
      if (support.supported) return { codec, config };
    } catch {
      // Try the next codec string.
    }
  }
  return null;
}

const aacProbeCache = new Map<number, Promise<boolean>>();

/**
 * Some browsers answer isConfigSupported with true for AAC but then fail on the
 * first real encode ("Unsupported codec type"). Run one tiny silent encode to be sure.
 */
async function probeAacEncode(AE: typeof AudioEncoder, AD: typeof AudioData, bitrate: number): Promise<boolean> {
  try {
    const support = await AE.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate: EXPORT_AUDIO_RATE,
      numberOfChannels: 2,
      bitrate,
    });
    if (!support.supported) return false;
  } catch {
    return false;
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let encoder: AudioEncoder | null = null;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        encoder?.close();
      } catch {
        // Already closed.
      }
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 2000);
    try {
      encoder = new AE({
        output: () => undefined,
        error: () => finish(false),
      });
      encoder.configure({
        codec: 'mp4a.40.2',
        sampleRate: EXPORT_AUDIO_RATE,
        numberOfChannels: 2,
        bitrate,
      });
      const frames = 1024;
      const data = new AD({
        format: 'f32-planar',
        sampleRate: EXPORT_AUDIO_RATE,
        numberOfFrames: frames,
        numberOfChannels: 2,
        timestamp: 0,
        data: new Float32Array(frames * 2),
      });
      encoder.encode(data);
      data.close();
      encoder
        .flush()
        .then(() => finish(true))
        .catch(() => finish(false));
    } catch {
      finish(false);
    }
  });
}

async function pickAacSupport(bitrate: number): Promise<boolean> {
  const AE = (globalThis as { AudioEncoder?: typeof AudioEncoder }).AudioEncoder;
  const AD = (globalThis as { AudioData?: typeof AudioData }).AudioData;
  if (typeof AE === 'undefined' || typeof AD === 'undefined' || typeof AE.isConfigSupported !== 'function') return false;
  const cached = aacProbeCache.get(bitrate);
  if (cached) return cached;
  const probe = probeAacEncode(AE, AD, bitrate).catch(() => false);
  aacProbeCache.set(bitrate, probe);
  return probe;
}

function pickWebmMime(usesAudio: boolean): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = usesAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ]
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Keep looking.
    }
  }
  return null;
}

export async function detectExportSupport(project: Project, fps: 30 | 60): Promise<ExportSupport> {
  const usesAudio = projectUsesAudio(project);
  const bitrate = fps === 60 ? 12_000_000 : 8_000_000;
  const mp4 = await pickMp4Codec(EXPORT_WIDTH, EXPORT_HEIGHT, fps, bitrate);
  const aac = usesAudio ? await pickAacSupport(128_000) : true;
  const webmMime = pickWebmMime(usesAudio);
  let recommended: 'mp4' | 'webm' | 'none' = 'none';
  if (mp4 && (!usesAudio || aac)) recommended = 'mp4';
  else if (webmMime) recommended = 'webm';
  else if (mp4) recommended = 'mp4';

  let message: string;
  if (recommended === 'mp4') message = usesAudio ? 'MP4 with sound is ready on this browser.' : 'MP4 export is ready on this browser.';
  else if (recommended === 'webm') message = usesAudio && mp4 ? 'WebM with sound will be used. MP4 sound is not available here.' : 'WebM export will be used on this browser.';
  else message = 'This browser cannot encode video here. Use Chrome on Android, updated.';

  return {
    usesAudio,
    mp4: Boolean(mp4),
    mp4Codec: mp4?.codec ?? null,
    aac,
    webm: Boolean(webmMime),
    webmMime,
    recommended,
    message,
  };
}

// ------------------------------------------------------------- audio mix ----

async function buildAudioMix(project: Project, context: ExportContext, signal?: AbortSignal): Promise<AudioBuffer | null> {
  const audioLayers = project.timeline.filter((l) => l.type === 'audio' && l.src);
  if (audioLayers.length === 0) return null;
  const decoded: { layer: Layer; buffer: AudioBuffer }[] = [];
  for (const layer of audioLayers) {
    throwIfAborted(signal);
    try {
      const buffer = await context.getAudioBuffer(layer);
      if (buffer && buffer.length > 0) decoded.push({ layer, buffer });
    } catch {
      // Skip audio that cannot be decoded.
    }
  }
  if (decoded.length === 0) return null;
  const OfflineCtor = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
  if (typeof OfflineCtor === 'undefined') return null;

  const duration = project.canvas.duration;
  const frames = Math.max(1, Math.ceil(duration * EXPORT_AUDIO_RATE));
  const offline = new OfflineCtor(2, frames, EXPORT_AUDIO_RATE);
  for (const { layer, buffer } of decoded) {
    const start = clamp(layer.start, 0, duration);
    const end = clamp(layer.end, 0, duration);
    const span = end - start;
    if (span <= 0.01) continue;
    let rate = 1;
    const speedFx = layer.effects.filter((fx) => fx.enabled && fx.name === 'speed');
    if (speedFx.length === 1) {
      const fx = speedFx[0];
      const keys = layer.keyframes[effectKey(fx.id, 'speed')];
      if (!keys || keys.length === 0) {
        const raw = fx.params.speed;
        rate = clamp(typeof raw === 'number' ? raw : 1.5, 0.25, 4);
      }
    }
    const offset = clamp(layer.trimStart ?? 0, 0, Math.max(0, buffer.duration - 0.001));
    const availableSource = Math.max(0, buffer.duration - offset);
    const sourceSeconds = Math.min(availableSource, span * rate);
    if (sourceSeconds <= 0.001) continue;
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = offline.createGain();
    const volume = clamp(layer.volume ?? 1, 0, 2);
    const fadeIn = Math.min(Math.max(0, layer.fadeIn ?? 0), span / 2);
    const fadeOut = Math.min(Math.max(0, layer.fadeOut ?? 0), span / 2);
    const g = gain.gain;
    g.setValueAtTime(fadeIn > 0 ? 0 : volume, start);
    if (fadeIn > 0) g.linearRampToValueAtTime(volume, start + fadeIn);
    if (fadeOut > 0) {
      g.setValueAtTime(volume, Math.max(start + fadeIn, end - fadeOut));
      g.linearRampToValueAtTime(0, end);
    }
    source.connect(gain);
    gain.connect(offline.destination);
    try {
      source.start(start, offset, sourceSeconds);
    } catch {
      try {
        source.start(start);
      } catch {
        // Skip a source that cannot be scheduled.
      }
    }
  }
  const rendered = await offline.startRendering();
  return rendered;
}

// ------------------------------------------------------------------ MP4 -----

async function encodeAudioToMuxer(
  buffer: AudioBuffer,
  muxer: Muxer<ArrayBufferTarget>,
  bitrate: number,
  signal: AbortSignal | undefined,
  onProgress: (p: ExportProgress) => void,
): Promise<void> {
  const AE = (globalThis as { AudioEncoder?: typeof AudioEncoder }).AudioEncoder;
  const AD = (globalThis as { AudioData?: typeof AudioData }).AudioData;
  if (!AE || !AD) throw new Error('AudioEncoder is not available in this browser.');
  let encoderError: Error | null = null;
  const encoder = new AE({
    output: (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  encoder.configure({
    codec: 'mp4a.40.2',
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
    bitrate,
  });
  const sr = buffer.sampleRate;
  const channels = buffer.numberOfChannels;
  const planes = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  const chunkFrames = Math.round(sr * 0.1);
  try {
    for (let start = 0; start < buffer.length; start += chunkFrames) {
      throwIfAborted(signal);
      if (encoderError) throw encoderError;
      const n = Math.min(chunkFrames, buffer.length - start);
      const planar = new Float32Array(n * channels);
      for (let c = 0; c < channels; c += 1) planar.set(planes[c].subarray(start, start + n), c * n);
      const data = new AD({
        format: 'f32-planar',
        sampleRate: sr,
        numberOfFrames: n,
        numberOfChannels: channels,
        timestamp: Math.round((start * 1e6) / sr),
        data: planar,
      });
      encoder.encode(data);
      data.close();
      while (encoder.encodeQueueSize > 8) {
        if (encoderError) throw encoderError;
        await sleep(2);
      }
      onProgress({ phase: 'audio', progress: 0.04 + 0.1 * (start / buffer.length), message: 'Encoding music…' });
      if ((start / chunkFrames) % 12 === 0) await sleep(0);
    }
    await encoder.flush();
    if (encoderError) throw encoderError;
  } finally {
    try {
      encoder.close();
    } catch {
      // Already closed.
    }
  }
}

async function exportMp4(
  project: Project,
  options: ExportOptions,
  context: ExportContext,
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  mixedAudio: AudioBuffer | null,
  mp4: Mp4Support,
  aacSupported: boolean,
  warnings: string[],
  notes: string[],
): Promise<ExportResult> {
  const fps = options.fps;
  const width = renderer.canvas.width;
  const height = renderer.canvas.height;
  const videoBitrate = options.videoBitrate ?? (fps === 60 ? 12_000_000 : 8_000_000);
  const audioBitrate = options.audioBitrate ?? 128_000;
  const totalFrames = Math.max(1, Math.ceil(project.canvas.duration * fps - 1e-6));
  const withAudio = Boolean(mixedAudio) && aacSupported;
  const signal = options.signal;
  const onProgress = options.onProgress ?? (() => undefined);
  if (mixedAudio && !aacSupported) {
    notes.push('MP4 has no sound on this browser because AAC audio encoding is not available. Use Auto or WebM to keep music.');
  }

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    audio: withAudio ? { codec: 'aac', numberOfChannels: 2, sampleRate: mixedAudio?.sampleRate ?? EXPORT_AUDIO_RATE } : undefined,
    fastStart: 'in-memory',
  });

  if (withAudio && mixedAudio) {
    await encodeAudioToMuxer(mixedAudio, muxer, audioBitrate, signal, onProgress);
  }

  const VE = (globalThis as { VideoEncoder?: typeof VideoEncoder }).VideoEncoder;
  const VF = (globalThis as { VideoFrame?: typeof VideoFrame }).VideoFrame;
  if (!VE || !VF) throw new Error('WebCodecs video encoding is not available in this browser.');

  let encoderError: Error | null = null;
  const encoder = new VE({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (err) {
        encoderError = err instanceof Error ? err : new Error(String(err));
      }
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  try {
    encoder.configure(mp4.config);
    const keyEvery = Math.max(1, Math.round(fps * 2));
    const baseProgress = withAudio ? 0.14 : 0.02;
    for (let i = 0; i < totalFrames; i += 1) {
      throwIfAborted(signal);
      if (encoderError) throw encoderError;
      const t = Math.min(project.canvas.duration - 1e-6, i / fps);
      await renderer.prepareFrame(project, t);
      throwIfAborted(signal);
      renderer.render(project, t, { syncPlayback: false });
      const frame = new VF(canvas, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 6) {
        if (encoderError) throw encoderError;
        await sleep(4);
      }
      if (i % 3 === 0 || i === totalFrames - 1) {
        const p = baseProgress + (1 - baseProgress - 0.03) * ((i + 1) / totalFrames);
        onProgress({ phase: 'render', progress: p, message: `Rendering frame ${i + 1} of ${totalFrames}…` });
        await sleep(0);
      }
    }
    await encoder.flush();
    if (encoderError) throw encoderError;
  } finally {
    try {
      encoder.close();
    } catch {
      // Already closed.
    }
  }
  onProgress({ phase: 'finish', progress: 0.98, message: 'Writing MP4…' });
  muxer.finalize();
  const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
  onProgress({ phase: 'done', progress: 1, message: 'MP4 is ready.' });
  return {
    blob,
    extension: 'mp4',
    mimeType: 'video/mp4',
    width,
    height,
    fps,
    duration: project.canvas.duration,
    hasAudio: withAudio,
    notes,
    warnings,
  };
}

// ----------------------------------------------------------------- WebM -----

async function exportWebM(
  project: Project,
  options: ExportOptions,
  renderer: Renderer,
  canvas: HTMLCanvasElement,
  mixedAudio: AudioBuffer | null,
  mime: string,
  videoBitrate: number,
  audioBitrate: number,
  warnings: string[],
  notes: string[],
): Promise<ExportResult> {
  const fps = options.fps;
  const width = renderer.canvas.width;
  const height = renderer.canvas.height;
  const duration = project.canvas.duration;
  const signal = options.signal;
  const onProgress = options.onProgress ?? (() => undefined);
  const totalFrames = Math.max(1, Math.ceil(duration * fps - 1e-6));

  // First frame before the stream starts.
  onProgress({ phase: 'record', progress: 0.02, message: 'Starting recorder…' });
  await renderer.prepareFrame(project, 0);
  renderer.render(project, 0, { syncPlayback: false });
  await sleep(50);

  const stream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;
  let hasAudio = false;
  if (mixedAudio) {
    try {
      const AC = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
      if (AC) {
        audioCtx = new AC({ sampleRate: mixedAudio.sampleRate });
        const dest = audioCtx.createMediaStreamDestination();
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = mixedAudio;
        audioSource.connect(dest);
        const track = dest.stream.getAudioTracks()[0];
        if (track) {
          stream.addTrack(track);
          hasAudio = true;
        }
      }
    } catch {
      hasAudio = false;
    }
    if (!hasAudio) notes.push('WebM export has no sound because audio mixing could not start.');
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: videoBitrate,
      audioBitsPerSecond: audioBitrate,
    });
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error(`MediaRecorder could not start: ${err instanceof Error ? err.message : String(err)}`);
  }

  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error('The browser recorder stopped with an error.'));
  });

  let finished = false;
  try {
    recorder.start(500);
    if (audioCtx && audioSource) {
      await audioCtx.resume();
      audioSource.start();
    }
    const startWall = performance.now();
    let lastFrameShown = -1;
    while (true) {
      throwIfAborted(signal);
      const elapsed = (performance.now() - startWall) / 1000;
      if (elapsed >= duration) break;
      const frameIndex = Math.min(totalFrames - 1, Math.floor(elapsed * fps));
      if (frameIndex !== lastFrameShown) {
        const t = Math.min(duration - 1e-6, frameIndex / fps);
        await renderer.prepareFrame(project, t);
        throwIfAborted(signal);
        renderer.render(project, t, { syncPlayback: false });
        lastFrameShown = frameIndex;
      }
      onProgress({
        phase: 'record',
        progress: clamp(0.04 + 0.92 * (elapsed / duration), 0, 0.97),
        message: `Recording in real time… ${Math.min(duration, elapsed).toFixed(1)}s / ${duration.toFixed(1)}s`,
      });
      await sleep(6);
    }
    // Hold the final frame to the end, then stop.
    const endT = Math.max(0, duration - 1 / fps);
    await renderer.prepareFrame(project, endT);
    renderer.render(project, endT, { syncPlayback: false });
    const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
    if (track && typeof track.requestFrame === 'function') track.requestFrame();
    const remaining = duration * 1000 - (performance.now() - startWall);
    if (remaining > 0) await sleep(Math.min(remaining, 250));
    await sleep(80);
    onProgress({ phase: 'finish', progress: 0.98, message: 'Finishing WebM…' });
    recorder.stop();
    finished = true;
    await stopped;
  } catch (err) {
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore.
      }
    }
    if (finished) await stopped.catch(() => undefined);
    throw err;
  } finally {
    for (const t of stream.getTracks()) {
      try {
        t.stop();
      } catch {
        // Ignore.
      }
    }
    if (audioSource) {
      try {
        audioSource.stop();
      } catch {
        // Ignore.
      }
    }
    if (audioCtx) void audioCtx.close().catch(() => undefined);
  }

  const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' });
  onProgress({ phase: 'done', progress: 1, message: 'WebM is ready.' });
  return {
    blob,
    extension: 'webm',
    mimeType: recorder.mimeType || mime || 'video/webm',
    width,
    height,
    fps,
    duration,
    hasAudio,
    notes,
    warnings,
  };
}

// --------------------------------------------------------------- public -----

/**
 * Export the timeline to a video file in the browser.
 * Auto path: MP4 (WebCodecs H.264 + mp4-muxer, AAC audio when supported).
 * Fallback: WebM (MediaRecorder, real-time recording with music).
 */
export async function exportProject(
  project: Project,
  options: ExportOptions,
  context: ExportContext,
): Promise<ExportResult> {
  const fps = options.fps === 60 ? 60 : 30;
  const format = options.format ?? 'auto';
  const signal = options.signal;
  const onProgress = options.onProgress ?? (() => undefined);
  const width = even(options.width ?? EXPORT_WIDTH);
  const height = even(options.height ?? EXPORT_HEIGHT);
  const videoBitrate = options.videoBitrate ?? (fps === 60 ? 12_000_000 : 6_000_000);
  const audioBitrate = options.audioBitrate ?? 128_000;
  const warnings: string[] = [];
  const notes: string[] = [];

  throwIfAborted(signal);
  onProgress({ phase: 'prepare', progress: 0.01, message: 'Loading media…' });

  if (width !== EXPORT_WIDTH || height !== EXPORT_HEIGHT) {
    warnings.push(`Export size is ${width}x${height}. Kine is tuned for 1080x1920.`);
  }
  const missingMedia = project.timeline.filter(
    (l) => (l.type === 'video' || l.type === 'image') && !l.src,
  );
  if (missingMedia.length > 0) {
    warnings.push(`${missingMedia.length} media layer(s) have no file and will show as placeholders. Pick media first for a clean export.`);
  }
  if (project.timeline.length === 0) {
    warnings.push('The project has no layers. The export will be just the background.');
  }

  const usesAudio = projectUsesAudio(project);
  const mp4 = await pickMp4Codec(width, height, fps, videoBitrate);
  const aac = usesAudio ? await pickAacSupport(audioBitrate) : true;
  const webmMimeWithAudio = pickWebmMime(usesAudio);
  const webmMimeSilent = pickWebmMime(false);

  let path: 'mp4' | 'webm' | null = null;
  if (format === 'mp4') {
    if (!mp4) throw new Error('MP4 export is not supported in this browser. Use Auto or WebM.');
    path = 'mp4';
  } else if (format === 'webm') {
    if (!webmMimeWithAudio && !webmMimeSilent) throw new Error('WebM recording is not supported in this browser. Use Auto or MP4.');
    path = 'webm';
  } else {
    if (mp4 && (!usesAudio || aac)) path = 'mp4';
    else if (webmMimeWithAudio || webmMimeSilent) {
      path = 'webm';
      if (mp4) notes.push('Used WebM to keep music, because MP4 AAC audio encoding is not available on this browser.');
    } else if (mp4) path = 'mp4';
  }
  if (!path) {
    throw new Error('This browser cannot export video. Open the app in Chrome on Android (updated) and try again.');
  }

  await context.prepare(project);
  throwIfAborted(signal);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = context.createRenderer(canvas, width, height);

  onProgress({ phase: 'audio', progress: 0.03, message: usesAudio ? 'Mixing music…' : 'Preparing frames…' });
  const mixedAudio = await buildAudioMix(project, context, signal);
  if (usesAudio && !mixedAudio) warnings.push('Music layers could not be decoded, so the export has no sound. Check the audio file in Media.');
  throwIfAborted(signal);

  if (path === 'mp4') {
    if (!mp4) throw new Error('MP4 export is not supported in this browser.');
    try {
      const result = await exportMp4(
        project,
        { ...options, fps },
        context,
        canvas,
        renderer,
        mixedAudio,
        mp4,
        aac,
        warnings,
        notes,
      );
      return result;
    } catch (err) {
      if (signal?.aborted) throw err;
      const fallbackMime = mixedAudio ? webmMimeWithAudio ?? webmMimeSilent : webmMimeSilent ?? webmMimeWithAudio;
      if ((options.format ?? 'auto') === 'auto' && fallbackMime) {
        const reason = err instanceof Error ? err.message : String(err);
        notes.push(`MP4 export did not finish (${reason}). Fell back to WebM.`);
        onProgress({ phase: 'record', progress: 0.04, message: 'MP4 failed. Switching to WebM…' });
        return exportWebM(
          project,
          { ...options, fps },
          renderer,
          canvas,
          mixedAudio,
          fallbackMime,
          videoBitrate,
          audioBitrate,
          warnings,
          notes,
        );
      }
      throw err;
    }
  }

  const silentMime = mixedAudio ? webmMimeWithAudio ?? webmMimeSilent : webmMimeSilent ?? webmMimeWithAudio;
  if (!silentMime) throw new Error('WebM recording is not supported in this browser.');
  return exportWebM(
    project,
    { ...options, fps },
    renderer,
    canvas,
    mixedAudio,
    silentMime,
    videoBitrate,
    audioBitrate,
    warnings,
    notes,
  );
}
