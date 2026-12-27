import { describe, expect, it } from 'vitest';
import {
  audioEnvelope,
  computeWaveformPeaks,
  detectBeats,
  downmixToMono,
  gridBeats,
  type AudioBufferLike,
} from '@/engine/audio';

function mockBuffer(samples: Float32Array, sampleRate: number): AudioBufferLike {
  return {
    numberOfChannels: 1,
    sampleRate,
    length: samples.length,
    duration: samples.length / sampleRate,
    getChannelData: () => samples,
  };
}

/** Make [seconds] of silence with a short low kick every beatGap seconds. */
function kickTrack(seconds: number, bpm: number, sampleRate = 22050): AudioBufferLike {
  const samples = new Float32Array(Math.floor(seconds * sampleRate));
  const gap = 60 / bpm;
  const kickSamples = Math.floor(0.16 * sampleRate);
  for (let t = gap; t < seconds - 0.05; t += gap) {
    const start = Math.floor(t * sampleRate);
    for (let j = 0; j < kickSamples && start + j < samples.length; j += 1) {
      const env = Math.exp(-j / (0.028 * sampleRate));
      samples[start + j] += env * Math.sin((2 * Math.PI * 70 * j) / sampleRate) * 0.9;
    }
  }
  return mockBuffer(samples, sampleRate);
}

describe('downmixToMono and waveform peaks', () => {
  it('averages channels into one mono track', () => {
    const left = new Float32Array([1, 0, -1, 0]);
    const right = new Float32Array([0, 1, 0, -1]);
    const buffer: AudioBufferLike = {
      numberOfChannels: 2,
      sampleRate: 48000,
      length: 4,
      duration: 4 / 48000,
      getChannelData: (channel) => (channel === 0 ? left : right),
    };
    expect(Array.from(downmixToMono(buffer))).toEqual([0.5, 0.5, -0.5, -0.5]);
  });

  it('returns the requested number of normalized peaks', () => {
    const mono = new Float32Array(1000);
    for (let i = 0; i < 500; i += 1) mono[i] = 0.25;
    for (let i = 500; i < 1000; i += 1) mono[i] = 1;
    const peaks = computeWaveformPeaks(mono, 8);
    expect(peaks).toHaveLength(8);
    for (const peak of peaks) {
      expect(peak).toBeGreaterThanOrEqual(0);
      expect(peak).toBeLessThanOrEqual(1);
    }
    // The loud half is normalized to 1, the quiet half is lower.
    expect(peaks[0]).toBeCloseTo(Math.pow(0.25, 0.7), 5);
    expect(peaks[7]).toBeCloseTo(1, 5);
    expect(peaks[7]).toBeGreaterThan(peaks[0]);
  });

  it('handles empty audio without throwing', () => {
    expect(computeWaveformPeaks(new Float32Array(0), 4)).toEqual([0, 0, 0, 0]);
    expect(computeWaveformPeaks(new Float32Array(10), 1)).toHaveLength(1);
  });
});

describe('gridBeats', () => {
  it('builds an even beat grid with optional offset', () => {
    expect(gridBeats(2, 120)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(gridBeats(2, 120, 0.25)).toEqual([0.25, 0.75, 1.25, 1.75]);
    expect(gridBeats(1, 240)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('returns no beats for a zero or negative step', () => {
    expect(gridBeats(2, 0)).toEqual([]);
  });
});

describe('detectBeats', () => {
  it('finds beats in a synthetic 120 BPM kick track', () => {
    const buffer = kickTrack(6, 120);
    const result = detectBeats(buffer);
    expect(result.fallback).toBe(false);
    expect(result.beats.length).toBeGreaterThanOrEqual(8);
    expect(result.bpm).toBeGreaterThanOrEqual(90);
    expect(result.bpm).toBeLessThanOrEqual(150);

    // Every detected beat should sit near a half-second grid line.
    for (const beat of result.beats) {
      const nearest = Math.round(beat / 0.5) * 0.5;
      expect(Math.abs(beat - nearest)).toBeLessThan(0.14);
    }
    // The detected beats cover the track.
    expect(result.beats[0]).toBeLessThan(1.2);
    expect(result.beats[result.beats.length - 1]).toBeGreaterThan(4.5);
  });

  it('finds beats at a different tempo (90 BPM)', () => {
    const buffer = kickTrack(7, 90);
    const result = detectBeats(buffer);
    expect(result.fallback).toBe(false);
    expect(result.beats.length).toBeGreaterThanOrEqual(6);
    expect(result.bpm).toBeGreaterThanOrEqual(70);
    expect(result.bpm).toBeLessThanOrEqual(115);
    const gap = 60 / 90;
    for (const beat of result.beats) {
      const nearest = Math.round(beat / gap) * gap;
      expect(Math.abs(beat - nearest)).toBeLessThan(0.14);
    }
  });

  it('falls back to a tempo grid for silence', () => {
    const buffer = mockBuffer(new Float32Array(22050 * 4), 22050);
    const result = detectBeats(buffer, { fallbackBpm: 100 });
    expect(result.fallback).toBe(true);
    expect(result.bpm).toBe(100);
    expect(result.beats).toEqual(gridBeats(4, 100));
  });

  it('falls back for very short audio', () => {
    const buffer = mockBuffer(new Float32Array(200), 22050);
    const result = detectBeats(buffer);
    expect(result.fallback).toBe(true);
    expect(result.bpm).toBe(120);
    expect(result.beats.length).toBeGreaterThan(0);
  });
});

describe('audioEnvelope', () => {
  const layer = { start: 1, end: 5, volume: 1, fadeIn: 1, fadeOut: 1 };

  it('applies fade in and fade out inside the layer', () => {
    expect(audioEnvelope(layer, 0.5)).toBe(0);
    expect(audioEnvelope(layer, 1)).toBe(0);
    expect(audioEnvelope(layer, 1.5)).toBeCloseTo(0.5, 5);
    expect(audioEnvelope(layer, 3)).toBeCloseTo(1, 5);
    expect(audioEnvelope(layer, 4.5)).toBeCloseTo(0.5, 5);
    expect(audioEnvelope(layer, 5)).toBe(0);
    expect(audioEnvelope(layer, 6)).toBe(0);
  });

  it('scales with volume and clamps the gain', () => {
    expect(audioEnvelope({ start: 0, end: 4, volume: 0.5 }, 2)).toBe(0.5);
    expect(audioEnvelope({ start: 0, end: 4, volume: 2 }, 2)).toBe(2);
    expect(audioEnvelope({ start: 0, end: 4, volume: 9 }, 2)).toBe(2);
    expect(audioEnvelope({ start: 0, end: 4, volume: 0 }, 2)).toBe(0);
  });

  it('handles layers without fades', () => {
    expect(audioEnvelope({ start: 0, end: 4 }, 0)).toBe(1);
    expect(audioEnvelope({ start: 0, end: 4 }, 4)).toBe(1);
  });
});
