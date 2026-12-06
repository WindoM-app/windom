import { describe, expect, it } from 'vitest';
import { safeInset, safeInsets, SAFE_FLOOR } from '../safe';

const SIZES: [number, number][] = [
  [1, 1],
  [2, 2],
  [4, 2],
  [8, 6],
  [16, 4],
  [64, 2],
  [3, 30],
];

describe('safeInset', () => {
  it('is the floor on a square-cornered tile of ordinary size', () => {
    expect(safeInset(16, 8, 0)).toBeCloseTo(SAFE_FLOOR);
  });

  it('adds the corner clearance of the radius', () => {
    // rr 50 on 16 x 8: radius 2 cells, clearance 2 * (1 - 1/sqrt 2).
    expect(safeInset(16, 8, 50)).toBeCloseTo(SAFE_FLOOR + 2 * (1 - Math.SQRT1_2));
  });

  it('takes at most 12% of the short side for the floor', () => {
    expect(safeInset(2, 2, 0)).toBeCloseTo(0.24);
  });

  it('never exceeds a quarter of the short side, even for a pill', () => {
    for (const [w, h] of SIZES) {
      for (const rr of [0, 25, 50, 100]) expect(safeInset(w, h, rr)).toBeLessThanOrEqual(Math.min(w, h) * 0.25 + 1e-9);
    }
  });

  it('grows with the radius and never shrinks', () => {
    for (const [w, h] of SIZES) {
      let last = -1;
      for (let rr = 0; rr <= 100; rr += 5) {
        const v = safeInset(w, h, rr);
        expect(v).toBeGreaterThanOrEqual(last);
        last = v;
      }
    }
  });

  it('leaves the middle of a tiny tile usable', () => {
    for (const rr of [0, 50, 100]) expect(1 - 2 * safeInset(1, 1, rr)).toBeGreaterThanOrEqual(0.5);
  });

  it('is zero for an empty span and clamps a wild radius', () => {
    expect(safeInset(0, 4, 0)).toBe(0);
    expect(safeInset(8, 4, 500)).toBe(safeInset(8, 4, 100));
    expect(safeInset(8, 4, -5)).toBe(safeInset(8, 4, 0));
  });
});

describe('safeInsets', () => {
  it('matches safeInset on a square tile', () => {
    for (const rr of [0, 50, 100]) {
      const { x, y } = safeInsets(8, 8, rr);
      expect(x).toBeCloseTo(safeInset(8, 8, rr));
      expect(y).toBeCloseTo(safeInset(8, 8, rr));
    }
  });

  it('keeps the full corner clearance on the long side of a pill', () => {
    // 16 x 2 at rr 100: radius 1 cell, floor 0.24 plus clearance 1 * (1 - 1/sqrt 2).
    const { x, y } = safeInsets(16, 2, 100);
    expect(x).toBeCloseTo(0.24 + (1 - Math.SQRT1_2));
    expect(y).toBeCloseTo(0.5); // held to a quarter of the 2-cell height
    expect(x).toBeGreaterThan(y);
  });

  it('never passes a quarter of the side it is for, and never drops below safeInset', () => {
    for (const [w, h] of SIZES) {
      for (const rr of [0, 25, 50, 100]) {
        const { x, y } = safeInsets(w, h, rr);
        expect(x).toBeLessThanOrEqual(w * 0.25 + 1e-9);
        expect(y).toBeLessThanOrEqual(h * 0.25 + 1e-9);
        expect(x).toBeGreaterThanOrEqual(safeInset(w, h, rr) - 1e-9);
        expect(y).toBeGreaterThanOrEqual(safeInset(w, h, rr) - 1e-9);
      }
    }
  });

  it('is zero for an empty span', () => {
    expect(safeInsets(0, 4, 50)).toEqual({ x: 0, y: 0 });
  });
});
