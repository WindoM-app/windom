import { describe, expect, it } from 'vitest';
import { tileProps } from '../tile';

describe('tileProps', () => {
  it('carries the span, tier and alignment of the item', () => {
    const p = tileProps({ i: 'weather', x: 0, y: 0, w: 6, h: 2 }, [], 'start');
    expect(p.className).toBe('grid-tile grid-tile-weather');
    expect(p['data-align']).toBe('start');
    expect(p['data-size']).toBe('m');
    expect(p['data-aspect']).toBe('wide');
    expect(p.style).toEqual({ '--span-w': 6, '--span-h': 2, '--safe-c': 0.24, '--safe-cx': 0.24, '--safe-cy': 0.24 });
  });

  it('says where the content sits down the tile and which way it runs, with the defaults when untouched', () => {
    const plain = tileProps({ i: 'clock', x: 0, y: 0, w: 2, h: 1 }, [], 'center');
    expect(plain['data-valign']).toBe('center');
    expect(plain['data-dir']).toBe('col');
    const set = tileProps({ i: 'clock', x: 0, y: 0, w: 2, h: 1, va: 'end', d: 'row' }, [], 'start');
    expect(set['data-valign']).toBe('end');
    expect(set['data-dir']).toBe('row');
  });

  it("adds the caller's class and style without losing the span", () => {
    const p = tileProps({ i: 'clock', x: 0, y: 0, w: 2, h: 1 }, [], 'center', {
      className: 'grid-edit-tile',
      style: { gridRow: '1 / span 1' },
    });
    expect(p.className).toBe('grid-tile grid-tile-clock grid-edit-tile');
    expect(p.style).toEqual({
      '--span-w': 2,
      '--span-h': 1,
      '--safe-c': 0.12,
      '--safe-cx': 0.12,
      '--safe-cy': 0.12,
      gridRow: '1 / span 1',
    });
  });
});
