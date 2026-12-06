import { describe, expect, it } from 'vitest';
import { safeInset, SAFE_FLOOR } from '../safe';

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
