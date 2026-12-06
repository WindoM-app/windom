import { describe, expect, it } from 'vitest';
import type { GridItem } from '../../dashboard-grid';
import { ANCHORS, mirrorModes, modeProps, modeRect, normaliseModes, withModes, type SizeModes } from '../modes';

const item = (m?: SizeModes, at = { x: 10, y: 10, w: 4, h: 4 }): GridItem => ({
  i: 'player',
  ...at,
  ...(m ? { m } : {}),
});

describe('modeRect', () => {
  it('is the tile itself at rest, and for a tile without modes', () => {
    expect(modeRect(item({ h: [8, 0] }), 'rest', 64, 36)).toEqual({ x: 10, y: 10, w: 4, h: 4 });
    expect(modeRect(item(), 'open', 64, 36)).toEqual({ x: 10, y: 10, w: 4, h: 4 });
  });

  it('grows from the anchor, right and down by default', () => {
    expect(modeRect(item({ h: [8, 2] }), 'hover', 64, 36)).toEqual({ x: 10, y: 10, w: 12, h: 6 });
    expect(modeRect(item({ h: [8, 2], an: 'se' }), 'hover', 64, 36)).toEqual({ x: 2, y: 8, w: 12, h: 6 });
    expect(modeRect(item({ h: [8, 2], an: 'c' }), 'hover', 64, 36)).toEqual({ x: 6, y: 9, w: 12, h: 6 });
    expect(modeRect(item({ h: [8, 2], an: 'n' }), 'hover', 64, 36)).toEqual({ x: 6, y: 10, w: 12, h: 6 });
  });

  it('opens to its own size, or to the hover size when it says nothing', () => {
    expect(modeRect(item({ h: [4, 0], o: [12, 4] }), 'open', 64, 36)).toMatchObject({ w: 16, h: 8 });
    expect(modeRect(item({ h: [4, 0] }), 'open', 64, 36)).toMatchObject({ w: 8, h: 4 });
    expect(modeRect(item({ o: [4, 4] }), 'hover', 64, 36)).toMatchObject({ w: 4, h: 4 });
  });

  it('slides in at the grid edge instead of shrinking', () => {
    const at = { x: 60, y: 32, w: 4, h: 4 };
    expect(modeRect(item({ h: [4, 4] }, at), 'hover', 64, 36)).toEqual({ x: 56, y: 28, w: 8, h: 8 });
  });

  it('property: always inside the grid, never smaller than rest, always covers rest', () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let n = 0; n < 2000; n++) {
      const cols = 16 + rnd(49);
      const rows = 16 + rnd(21);
      const w = 1 + rnd(cols);
      const h = 1 + rnd(rows);
      const rest = { x: rnd(cols - w + 1), y: rnd(rows - h + 1), w, h };
      const m: SizeModes = { h: [rnd(70), rnd(70)], o: [rnd(70), rnd(70)], an: ANCHORS[rnd(9)] };
      for (const mode of ['hover', 'open'] as const) {
        const r = modeRect({ i: 'player', ...rest, m }, mode, cols, rows);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(cols);
        expect(r.y + r.h).toBeLessThanOrEqual(rows);
        expect(r.w).toBeGreaterThanOrEqual(w);
        expect(r.h).toBeGreaterThanOrEqual(h);
        expect(r.x).toBeLessThanOrEqual(rest.x);
        expect(r.x + r.w).toBeGreaterThanOrEqual(rest.x + w);
        expect(r.y).toBeLessThanOrEqual(rest.y);
        expect(r.y + r.h).toBeGreaterThanOrEqual(rest.y + h);
      }
    }
  });
});

describe('normaliseModes', () => {
  it('drops defaults, bad values and empty modes', () => {
    expect(normaliseModes(undefined)).toBeUndefined();
    expect(normaliseModes([])).toBeUndefined();
    expect(normaliseModes({ h: [0, 0], o: [0, 0], an: 'sw' })).toBeUndefined();
    expect(normaliseModes({ h: [2.5, 1] })).toBeUndefined();
    expect(normaliseModes({ h: [3, 0], an: 'nw' })).toEqual({ h: [3, 0] });
    expect(normaliseModes({ h: [3, 0], an: 'zz', x: 1 })).toEqual({ h: [3, 0] });
    expect(normaliseModes({ o: [99, -4], an: 'se' })).toEqual({ o: [64, 0], an: 'se' });
  });

  it('is idempotent', () => {
    const once = normaliseModes({ h: [3, 1], o: [9, 9], an: 'c' });
    expect(normaliseModes(once)).toEqual(once);
  });
});

describe('withModes, mirrorModes and modeProps', () => {
  it('sets and clears the modes of one item', () => {
    const layout: GridItem[] = [item(), { ...item(), i: 'weather' }];
    const on = withModes(layout, 'player', { h: [4, 0] });
    expect(on[0].m).toEqual({ h: [4, 0] });
    expect(on[1].m).toBeUndefined();
    expect('m' in withModes(on, 'player', { h: [0, 0] })[0]).toBe(false);
  });

  it('mirrors the anchor left to right', () => {
    expect(mirrorModes({ h: [1, 1], an: 'sw' }).an).toBe('se');
    expect(mirrorModes({ h: [1, 1], an: 'n' }).an).toBe('n');
    expect(mirrorModes({ h: [1, 1] })).toEqual({ h: [1, 1] });
  });

  it('tells the stylesheet nothing for a tile without modes, and the growth for one with', () => {
    expect(modeProps(item())).toEqual({ style: {} });
    expect(modeProps(item({ h: [8, 0] }))).toEqual({ 'data-modes': 'true', 'data-an': 'nw', style: {} });
    expect(modeProps(item({ h: [8, 0], o: [12, 4], an: 'se' }), { cols: 64, rows: 36 })).toMatchObject({
      'data-an': 'se',
      style: { '--grow-hw': 8, '--grow-hx': -8, '--grow-hh': 0, '--grow-ow': 12, '--grow-oh': 4, '--grow-oy': -4 },
    });
  });
});
