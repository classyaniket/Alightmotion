import { computeWaveformPeaks, detectBeats, downmixToMono, type BeatDetectionResult } from '@/engine/audio';
import { Renderer, type RenderMedia } from '@/engine/renderer';
import type { Layer, LayerType, Project } from '@/engine/schema';
import { getAssetBlob } from './db';

type MediaKind = 'video' | 'image' | 'audio';

interface MediaEntry {
  layerId: string;
  kind: MediaKind;
  srcKey: string;
  el: HTMLVideoElement | HTMLImageElement | HTMLAudioElement;
  objectUrl?: string;
  ready: Promise<void>;
  loaded: boolean;
  error: boolean;
}

function mediaKind(type: LayerType): MediaKind | null {
  if (type === 'video' || type === 'image' || type === 'audio') return type;
  return null;
}

/**
 * Owns every browser media element used by the preview and the exporter.
 * Local files live in IndexedDB as blobs and are shown with blob: URLs.
 * The same Resolve + Media implementation powers preview and export.
 */
export class AssetManager implements RenderMedia {
  onChange?: () => void;
  private entries = new Map<string, MediaEntry>();
  private assetBlobCache = new Map<string, Promise<Blob | null>>();
  private audioBufferCache = new Map<string, Promise<AudioBuffer>>();
  private peaksCache = new Map<string, number[]>();
  private beatCache = new Map<string, BeatDetectionResult>();
  private decodeCtx: BaseAudioContext | null = null;
  private disposed = false;

  getVideo(layer: Layer): HTMLVideoElement | null {
    const entry = this.entries.get(layer.id);
    if (!entry || entry.kind !== 'video' || entry.srcKey !== layer.src || entry.error) return null;
    return entry.el as HTMLVideoElement;
  }

  getImage(layer: Layer): HTMLImageElement | null {
    const entry = this.entries.get(layer.id);
    if (!entry || entry.kind !== 'image' || entry.srcKey !== layer.src || entry.error) return null;
    return entry.el as HTMLImageElement;
  }

  getAudio(layer: Layer): HTMLAudioElement | null {
    const entry = this.entries.get(layer.id);
    if (!entry || entry.kind !== 'audio' || entry.srcKey !== layer.src || entry.error) return null;
    return entry.el as HTMLAudioElement;
  }

  /** Same the media entries with the current timeline. Cheap to call on every edit. */
  syncProject(project: Project): void {
    if (this.disposed) return;
    const layersById = new Map(project.timeline.map((l) => [l.id, l]));
    for (const entry of [...this.entries.values()]) {
      const layer = layersById.get(entry.layerId);
      const kind = layer ? mediaKind(layer.type) : null;
      if (!layer || !kind || !layer.src || kind !== entry.kind || layer.src !== entry.srcKey) {
        this.disposeEntry(entry);
      }
    }
    for (const layer of project.timeline) {
      const kind = mediaKind(layer.type);
      if (!kind || !layer.src) continue;
      const existing = this.entries.get(layer.id);
      if (existing && existing.kind === kind && existing.srcKey === layer.src) continue;
      if (existing) this.disposeEntry(existing);
      this.startEntry(layer, kind);
    }
  }

  private startEntry(layer: Layer, kind: MediaKind): MediaEntry {
    const srcKey = layer.src ?? '';
    let el: HTMLVideoElement | HTMLImageElement | HTMLAudioElement;
    if (kind === 'video') {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      el = video;
    } else if (kind === 'image') {
      el = new Image();
      el.decoding = 'async';
    } else {
      const audio = document.createElement('audio');
      audio.preload = 'auto';
      el = audio;
    }
    const entry: MediaEntry = {
      layerId: layer.id,
      kind,
      srcKey,
      el,
      ready: Promise.resolve(),
      loaded: false,
      error: false,
    };
    this.entries.set(layer.id, entry);
    entry.ready = this.loadEntry(entry);
    return entry;
  }

  private async loadEntry(entry: MediaEntry): Promise<void> {
    try {
      let url = entry.srcKey;
      if (entry.srcKey.startsWith('asset:')) {
        const blob = await this.fetchAssetBlob(entry.srcKey);
        if (this.entries.get(entry.layerId) !== entry) return;
        if (!blob) {
          entry.error = true;
          this.onChange?.();
          return;
        }
        const objectUrl = URL.createObjectURL(blob);
        if (this.entries.get(entry.layerId) !== entry) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        entry.objectUrl = objectUrl;
        url = objectUrl;
      } else if (/^https?:\\/\\//i.test(entry.srcKey)) {
        entry.el.crossOrigin = 'anonymous';
      }

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (this.entries.get(entry.layerId) === entry) {
            entry.loaded = ok;
            entry.error = !ok;
            this.onChange?.();
          }
          resolve();
        };
        const timer = setTimeout(() => finish(false), 15000);
        if (entry.kind === 'image') {
          const img = entry.el as HTMLImageElement;
          img.onload = () => finish(true);
          img.onerror = () => finish(false);
          img.src = url;
          if (img.complete && img.naturalWidth > 0) finish(true);
        } else {
          const media = entry.el as HTMLMediaElement;
          const okEvent = entry.kind === 'video' ? 'loadeddata' : 'loadedmetadata';
          media.addEventListener(okEvent, () => finish(true), { once: true });
          media.addEventListener('error', () => finish(false), { once: true });
          media.src = url;
          try {
            media.load();
          } catch {
            // Some browsers throw on load() for detached media; the src still loads.
          }
          if (entry.kind === 'video' && (media as HTMLVideoElement).readyState >= 2) finish(true);
          if (entry.kind === 'audio' && media.readyState >= 1) finish(true);
        }
      });
    } catch {
      if (this.entries.get(entry.layerId) === entry) {
        entry.error = true;
        this.onChange?.();
      }
    }
  }

  private disposeEntry(entry: MediaEntry): void {
    if (this.entries.get(entry.layerId) === entry) this.entries.delete(entry.layerId);
    try {
      if (entry.kind !== 'image') (entry.el as HTMLMediaElement).pause();
      if (entry.kind !== 'image') {
        (entry.el as HTMLMediaElement).removeAttribute('src');
        try {
          (entry.el as HTMLMediaElement).load();
        } catch {
          // Ignore.
        }
      } else {
        (entry.el as HTMLImageElement).src = '';
      }
    } catch {
      // Ignore cleanup errors.
    }
    if (entry.objectUrl) {
      try {
        URL.revokeObjectURL(entry.objectUrl);
      } catch {
        // Ignore.
      }
    }
  }

  /** Wait until all current media layers are loaded (or timed out). */
  async prepare(project: Project): Promise<void> {
    this.syncProject(project);
    const waits: Promise<void>[] = [];
    for (const layer of project.timeline) {
      const kind = mediaKind(layer.type);
      if (!kind || !layer.src) continue;
      const entry = this.entries.get(layer.id);
      if (entry && entry.srcKey === layer.src) waits.push(entry.ready.catch(() => undefined));
    }
    await Promise.all(waits);
  }

  createExportRenderer(canvas: HTMLCanvasElement, width: number, height: number): Renderer {
    return new Renderer(canvas, { width, height, media: this });
  }

  private fetchAssetBlob(srcKey: string): Promise<Blob | null> {
    const cached = this.assetBlobCache.get(srcKey);
    if (cached) return cached;
    const id = srcKey.startsWith('asset:') ? srcKey.slice(6) : '';
    const promise = (id ? getAssetBlob(id) : Promise.resolve(null)).catch(() => null);
    this.assetBlobCache.set(srcKey, promise);
    return promise;
  }

  private getDecodeContext(): BaseAudioContext {
    if (this.decodeCtx) return this.decodeCtx;
    const AC = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    if (AC) {
      try {
        this.decodeCtx = new AC({ sampleRate: 48000 });
        return this.decodeCtx;
      } catch {
        // Fall through to OfflineAudioContext.
      }
    }
    this.decodeCtx = new OfflineAudioContext(2, 1, 48000);
    return this.decodeCtx;
  }

  private async loadAudioBuffer(srcKey: string): Promise<AudioBuffer> {
    let data: ArrayBuffer;
    if (srcKey.startsWith('asset:')) {
      const blob = await this.fetchAssetBlob(srcKey);
      if (!blob) throw new Error('Audio file is missing from local storage.');
      data = await blob.arrayBuffer();
    } else if (/^(https?:\\/\\/|\\/)/i.test(srcKey)) {
      const response = await fetch(srcKey, { mode: srcKey.startsWith('/') ? 'same-origin' : 'cors' });
      if (!response.ok) throw new Error(`Audio download failed (${response.status}).`);
      data = await response.arrayBuffer();
    } else {
      throw new Error('Unsupported audio source.');
    }
    const ctx = this.getDecodeContext();
    return ctx.decodeAudioData(data.slice(0));
  }

  /** Decode one audio layer to an AudioBuffer. Cached by source. */
  async getAudioBuffer(layer: Layer): Promise<AudioBuffer | null> {
    const srcKey = layer.src;
    if (!srcKey) return null;
    let promise = this.audioBufferCache.get(srcKey);
    if (!promise) {
      promise = this.loadAudioBuffer(srcKey).catch((err) => {
        this.audioBufferCache.delete(srcKey);
        throw err;
      });
      this.audioBufferCache.set(srcKey, promise);
      promise.catch(() => undefined);
    }
    try {
      return await promise;
    } catch {
      return null;
    }
  }

  /** Waveform peaks (0..1) for the timeline. */
  async getWaveform(layer: Layer, buckets = 600): Promise<number[] | null> {
    if (!layer.src) return null;
    const key = `${layer.src}:${buckets}`;
    const cached = this.peaksCache.get(key);
    if (cached) return cached;
    const buffer = await this.getAudioBuffer(layer);
    if (!buffer) return null;
    const peaks = computeWaveformPeaks(downmixToMono(buffer), buckets);
    this.peaksCache.set(key, peaks);
    return peaks;
  }

  /** Simple beat detection for an audio layer. Cached by source. */
  async analyzeBeats(layer: Layer): Promise<BeatDetectionResult | null> {
    if (!layer.src) return null;
    const cached = this.beatCache.get(layer.src);
    if (cached) return cached;
    const buffer = await this.getAudioBuffer(layer);
    if (!buffer) return null;
    const result = detectBeats(buffer);
    this.beatCache.set(layer.src, result);
    return result;
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of [...this.entries.values()]) this.disposeEntry(entry);
    this.entries.clear();
    this.peaksCache.clear();
    this.beatCache.clear();
    this.audioBufferCache.clear();
    this.assetBlobCache.clear();
    const ctx = this.decodeCtx as AudioContext | null;
    this.decodeCtx = null;
    if (ctx && typeof ctx.close === 'function') void ctx.close().catch(() => undefined);
    this.onChange = undefined;
  }
}
