import { clamp } from './utils';

export interface AudioBufferLike {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  duration: number;
  getChannelData(channel: number): Float32Array;
}

/** Downmix an audio buffer to one mono Float32Array. */
export function downmixToMono(buffer: AudioBufferLike): Float32Array {
  const channels = Math.max(1, Math.min(2, buffer.numberOfChannels));
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < channels; c += 1) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < buffer.length; i += 1) out[i] += data[i] / channels;
  }
  return out;
}

/** Fixed-count waveform peaks (0..1) for drawing on the timeline. */
export function computeWaveformPeaks(mono: Float32Array, buckets = 400): number[] {
  const count = Math.max(1, Math.floor(buckets));
  const peaks = new Array<number>(count).fill(0);
  if (mono.length === 0) return peaks;
  let max = 0;
  for (let b = 0; b < count; b += 1) {
    const start = Math.floor((b * mono.length) / count);
    const end = Math.max(start + 1, Math.floor(((b + 1) * mono.length) / count));
    let peak = 0;
    for (let i = start; i < end && i < mono.length; i += 1) {
      const v = Math.abs(mono[i]);
      if (v > peak) peak = v;
    }
    peaks[b] = peak;
    if (peak > max) max = peak;
  }
  if (max > 0) {
    for (let b = 0; b < count; b += 1) peaks[b] = clamp(Math.pow(peaks[b] / max, 0.7), 0, 1);
  }
  return peaks;
}

export interface BeatDetectionOptions {
  /** Lowest gap between beats in seconds. */
  minGap?: number;
  /** Fallback tempo when no clear beats are found. */
  fallbackBpm?: number;
}

export interface BeatDetectionResult {
  beats: number[];
  bpm: number;
  fallback: boolean;
}

/**
 * Simple beat detector: low-pass energy envelope, positive energy jumps,
 * local-max peak pick with a minimum gap. Works well for pop, rock and AMV edits
 * with a clear kick or snare. It is not a full music transcription tool.
 */
export function detectBeats(buffer: AudioBufferLike, options: BeatDetectionOptions = {}): BeatDetectionResult {
  const sr = buffer.sampleRate;
  const duration = buffer.duration || buffer.length / sr;
  const mono = downmixToMono(buffer);
  const hop = 512;
  const frame = 1024;
  const n = Math.floor(mono.length / hop);
  const fallbackBpm = options.fallbackBpm ?? 120;
  const minGap = options.minGap ?? 0.22;

  if (n < 8 || mono.length < frame) {
    return { beats: gridBeats(duration, fallbackBpm), bpm: fallbackBpm, fallback: true };
  }

  // One-pole low-pass around 180 Hz to focus on kick and bass.
  const alpha = 1 - Math.exp((-2 * Math.PI * 180) / sr);
  const low = new Float32Array(mono.length);
  let state = 0;
  for (let i = 0; i < mono.length; i += 1) {
    state += alpha * (mono[i] - state);
    low[i] = state;
  }

  // RMS energy per hop frame, using a window centered in the hop.
  const energy = new Float32Array(n);
  const half = Math.floor(frame / 2);
  for (let i = 0; i < n; i += 1) {
    const center = i * hop + hop / 2;
    const start = Math.max(0, Math.floor(center - half));
    const end = Math.min(low.length, start + frame);
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += low[j] * low[j];
    energy[i] = Math.sqrt(sum / Math.max(1, end - start));
  }

  // Onset = positive jump over the local mean of the last 8 frames.
  const onset = new Float32Array(n);
  let maxOnset = 0;
  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - 8); j < i; j += 1) {
      sum += energy[j];
      count += 1;
    }
    const mean = count > 0 ? sum / count : 0;
    const value = Math.max(0, energy[i] - mean);
    onset[i] = value;
    if (value > maxOnset) maxOnset = value;
  }

  let mean = 0;
  for (let i = 0; i < n; i += 1) mean += onset[i];
  mean /= n;
  let variance = 0;
  for (let i = 0; i < n; i += 1) variance += (onset[i] - mean) ** 2;
  const std = Math.sqrt(variance / n);
  const threshold = Math.max(mean + 0.55 * std, maxOnset * 0.12, 1e-5);

  interface Candidate {
    index: number;
    strength: number;
    time: number;
  }
  const candidates: Candidate[] = [];
  for (let i = 2; i < n - 2; i += 1) {
    const v = onset[i];
    if (v < threshold) continue;
    if (v < onset[i - 1] || v < onset[i + 1] || v < onset[i - 2] || v < onset[i + 2]) continue;
    const time = (i * hop + hop / 2) / sr - 0.02;
    candidates.push({ index: i, strength: v, time: Math.max(0, time) });
  }

  // Enforce the minimum gap, keeping the stronger beat.
  const picked: Candidate[] = [];
  for (const c of candidates) {
    const last = picked[picked.length - 1];
    if (last && c.time - last.time < minGap) {
      if (c.strength > last.strength) picked[picked.length - 1] = c;
    } else if (c.time < duration - 0.03) {
      picked.push(c);
    }
  }

  if (picked.length < 2) {
    return { beats: gridBeats(duration, fallbackBpm), bpm: fallbackBpm, fallback: true };
  }

  const gaps: number[] = [];
  for (let i = 1; i < picked.length; i += 1) gaps.push(picked[i].time - picked[i - 1].time);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)] || 60 / fallbackBpm;
  const bpm = clamp(Math.round(60 / median), 50, 220);
  return {
    beats: picked.map((c) => Number(c.time.toFixed(4))),
    bpm,
    fallback: false,
  };
}

export function gridBeats(duration: number, bpm: number, offset = 0): number[] {
  const step = 60 / bpm;
  const beats: number[] = [];
  if (!Number.isFinite(step) || step <= 0 || step < 1e-6) return beats;
  for (let t = offset; t <= duration + 1e-6 && beats.length < 1000; t += step) beats.push(Number(t.toFixed(4)));
  return beats;
}

/** Linear gain envelope for an audio layer at a local time. */
export function audioEnvelope(layer: { start: number; end: number; volume?: number; fadeIn?: number; fadeOut?: number }, time: number): number {
  const dur = Math.max(0.001, layer.end - layer.start);
  const local = time - layer.start;
  if (local < 0 || local > dur) return 0;
  let gain = layer.volume ?? 1;
  const fadeIn = layer.fadeIn ?? 0;
  const fadeOut = layer.fadeOut ?? 0;
  if (fadeIn > 0 && local < fadeIn) gain *= clamp(local / fadeIn, 0, 1);
  if (fadeOut > 0 && local > dur - fadeOut) gain *= clamp((dur - local) / fadeOut, 0, 1);
  return clamp(gain, 0, 2);
}
