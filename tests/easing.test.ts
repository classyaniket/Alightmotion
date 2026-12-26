import { describe, expect, it } from 'vitest';
import { cubicBezier, easingLabel, evaluateEasing, isCubicBezier, makeCubicBezier } from '@/engine/easing';

describe('evaluateEasing', () => {
  it('returns the raw progress for missing or linear easing', () => {
    expect(evaluateEasing(undefined, 0)).toBe(0);
    expect(evaluateEasing(undefined, 0.25)).toBeCloseTo(0.25, 10);
    expect(evaluateEasing('linear', 0.5)).toBeCloseTo(0.5, 10);
    expect(evaluateEasing('linear', 1)).toBe(1);
  });

  it('clamps progress outside 0..1', () => {
    expect(evaluateEasing('easeIn', -2)).toBe(0);
    expect(evaluateEasing('easeOut', 5)).toBe(1);
    expect(evaluateEasing('easeInOut', 1.5)).toBe(1);
  });

  it('holds the start value until the end of the segment', () => {
    expect(evaluateEasing('hold', 0)).toBe(0);
    expect(evaluateEasing('hold', 0.5)).toBe(0);
    expect(evaluateEasing('hold', 0.999)).toBe(0);
    expect(evaluateEasing('hold', 1)).toBe(1);
  });

  it('eases in slowly and eases out quickly', () => {
    const linearMid = 0.5;
    expect(evaluateEasing('easeIn', 0.5)).toBeLessThan(linearMid);
    expect(evaluateEasing('easeOut', 0.5)).toBeGreaterThan(linearMid);
    expect(evaluateEasing('easeInOut', 0.5)).toBeCloseTo(0.5, 4);
    expect(evaluateEasing('easeIn', 0.25)).toBeLessThan(evaluateEasing('easeOut', 0.25));
  });

  it('keeps standard curves monotonic from 0 to 1', () => {
    for (const name of ['linear', 'easeIn', 'easeOut', 'easeInOut'] as const) {
      let prev = -1;
      for (let i = 0; i <= 20; i += 1) {
        const value = evaluateEasing(name, i / 20);
        expect(value).toBeGreaterThanOrEqual(prev - 1e-9);
        expect(value).toBeGreaterThanOrEqual(-1e-9);
        expect(value).toBeLessThanOrEqual(1 + 1e-9);
        prev = value;
      }
      expect(evaluateEasing(name, 0)).toBe(0);
      expect(evaluateEasing(name, 1)).toBe(1);
    }
  });
});

describe('cubicBezier', () => {
  it('passes through the 0 and 1 endpoints', () => {
    expect(cubicBezier(0.42, 0, 0.58, 1, 0)).toBe(0);
    expect(cubicBezier(0.42, 0, 0.58, 1, 1)).toBe(1);
  });

  it('is the identity curve for (0,0,1,1)', () => {
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(cubicBezier(0, 0, 1, 1, t)).toBeCloseTo(t, 2);
    }
  });

  it('solves a CSS-style ease curve to the expected midpoint', () => {
    expect(cubicBezier(0.25, 0.1, 0.25, 1, 0.5)).toBeCloseTo(0.8024, 2);
    expect(cubicBezier(0.42, 0, 0.58, 1, 0.5)).toBeCloseTo(0.5, 4);
  });

  it('supports overshoot curves that go above 1 in the middle', () => {
    const value = cubicBezier(0.34, 1.56, 0.64, 1, 0.5);
    expect(value).toBeGreaterThan(1);
    expect(cubicBezier(0.34, 1.56, 0.64, 1, 0)).toBe(0);
    expect(cubicBezier(0.34, 1.56, 0.64, 1, 1)).toBe(1);
  });
});

describe('custom cubic bezier easing objects', () => {
  it('builds and detects cubicBezier easing objects', () => {
    const easing = makeCubicBezier(0.2, 0.9, 0.3, 1.2);
    expect(easing).toEqual({ type: 'cubicBezier', points: [0.2, 0.9, 0.3, 1.2] });
    expect(isCubicBezier(easing)).toBe(true);
    expect(isCubicBezier('linear')).toBe(false);
  });

  it('evaluates custom curves through evaluateEasing', () => {
    const ease = makeCubicBezier(0.42, 0, 0.58, 1);
    expect(evaluateEasing(ease, 0)).toBe(0);
    expect(evaluateEasing(ease, 0.5)).toBeCloseTo(0.5, 4);
    expect(evaluateEasing(ease, 1)).toBe(1);
    const snappy = makeCubicBezier(0.1, 0.9, 0.2, 1);
    expect(evaluateEasing(snappy, 0.5)).toBeGreaterThan(0.5);
  });

  it('labels easing for the UI', () => {
    expect(easingLabel(undefined)).toBe('Linear');
    expect(easingLabel('hold')).toBe('Hold');
    expect(easingLabel(makeCubicBezier(0.1, 0.2, 0.3, 0.4))).toBe('Custom curve');
  });
});
