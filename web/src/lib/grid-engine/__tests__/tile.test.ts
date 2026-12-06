import { describe, expect, it } from 'vitest';
import { tileProps } from '../tile';

describe('tileProps', () => {
  it('carries the span, tier and alignment of the item', () => {
    const p = tileProps({ i: 'weather', x: 0, y: 0, w: 6, h: 2 }, [], 'start');
    expect(p.className).toBe('grid-tile grid-tile-weather');
    expect(p['data-align']).toBe('start');
    expect(p['data-size']).toBe('m');
    expect(p['data-aspect']).toBe('wide');
    expect(p.style).toEqual({ '--span-w': 6, '--span-h': 2 });
  });

  it("adds the caller's class and style without losing the span", () => {
    const p = tileProps({ i: 'clock', x: 0, y: 0, w: 2, h: 1 }, [], 'center', {
      className: 'grid-edit-tile',
      style: { gridRow: '1 / span 1' },
    });
    expect(p.className).toBe('grid-tile grid-tile-clock grid-edit-tile');
    expect(p.style).toEqual({ '--span-w': 2, '--span-h': 1, gridRow: '1 / span 1' });
  });
});
