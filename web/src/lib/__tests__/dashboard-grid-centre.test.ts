import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  SMALL_COLS,
  defaultLayout,
  gridShape,
  keptFor,
  layoutFor,
  layoutPatch,
  mirror,
  moveWidget,
  placeWidget,
  sanitizeLayout,
  snapToCentre,
  type GridItem,
} from '../dashboard-grid';

const shape = gridShape(1440, 900);

describe('snapToCentre', () => {
  it('puts an even-width tile dropped near the middle exactly on it', () => {
    const [first] = snapToCentre('clock', { x: 9, y: 5, w: 16, h: 6 }, BIG_COLS, 18);
    expect(first.place).toEqual({ x: 8, y: 6, w: 16, h: 6 });
    expect(first.centred).toBe(true);
  });

  it('widens an odd tile by a cell to centre it, or narrows it when that is refused', () => {
    const options = snapToCentre('links', { x: 11, y: 0, w: 11, h: 2 }, BIG_COLS, 18).filter((o) => !o.middle);
    expect(options.map((o) => o.place)).toEqual([
      { x: 10, y: 0, w: 12, h: 2 },
      { x: 11, y: 0, w: 10, h: 2 },
    ]);
  });

  it('never goes under the minimum, and works on the small grid', () => {
    // Weather's minimum width is 3: an odd 3 may only grow.
    const options = snapToCentre('weather', { x: 6, y: 0, w: 3, h: 2 }, SMALL_COLS, 16).filter((o) => !o.middle);
    expect(options.map((o) => o.place)).toEqual([{ x: 6, y: 0, w: 4, h: 2 }]);
  });

  it('leaves a tile far from the middle alone', () => {
    expect(snapToCentre('weather', { x: 0, y: 0, w: 6, h: 2 }, BIG_COLS, 18)).toEqual([]);
  });
});

describe('alignment', () => {
  const items: GridItem[] = [{ i: 'weather', x: 0, y: 0, w: 6, h: 2, a: 'center' }];

  it('survives sanitising, moving and storing, and drops values it does not know', () => {
    const [weather] = sanitizeLayout(items, BIG_COLS, 18).filter((g) => g.i === 'weather');
    expect(weather.a).toBe('center');
    const bogus = sanitizeLayout([{ ...items[0], a: 'middle' }], BIG_COLS, 18).find((g) => g.i === 'weather');
    expect(bogus).not.toHaveProperty('a');

    const laid = layoutFor({ ...defaultLayout, items: [...items, ...defaultLayout.items] }, shape);
    const moved = moveWidget(laid, 'weather', { x: 0, y: 2, w: 6, h: 2 }, BIG_COLS, 18)!;
    expect(moved.find((g) => g.i === 'weather')?.a).toBe('center');
    expect(layoutPatch(moved, shape).items?.find((g) => g.i === 'weather')?.a).toBe('center');
  });

  it('mirrors start and end for right-to-left', () => {
    expect(mirror([{ i: 'weather', x: 0, y: 0, w: 6, h: 2, a: 'start' }], BIG_COLS)[0]).toEqual({
      i: 'weather',
      x: 26,
      y: 0,
      w: 6,
      h: 2,
      a: 'end',
    });
  });
});

describe('hidden widgets', () => {
  const hidden = new Set(['finance', 'player']);

  it('are left off the grid without moving anything else', () => {
    const drawn = layoutFor(defaultLayout, shape, hidden);
    expect(drawn.map((g) => g.i)).not.toContain('finance');
    expect(drawn.find((g) => g.i === 'clock')).toEqual(layoutFor(defaultLayout, shape).find((g) => g.i === 'clock'));
  });

  it('keep their stored places through a save, last, so they give way when they come back', () => {
    const stored = {
      ...defaultLayout,
      items: defaultLayout.items.map((g) => (g.i === 'finance' ? { ...g, x: 24 } : g)),
    };
    const drawn = layoutFor(stored, shape, hidden);
    const patch = layoutPatch(drawn, shape, keptFor(stored, shape, drawn, hidden));
    expect(
      patch.items
        ?.slice(-2)
        .map((g) => g.i)
        .sort(),
    ).toEqual(['finance', 'player']);
    expect(patch.items?.find((g) => g.i === 'finance')?.x).toBe(24);
  });

  it('keeps the place of one just switched off, before the setting says so', () => {
    const drawn = layoutFor(defaultLayout, shape).filter((g) => g.i !== 'quote');
    const patch = layoutPatch(drawn, shape, keptFor(defaultLayout, shape, drawn, new Set()));
    expect(patch.items?.find((g) => g.i === 'quote')).toEqual(defaultLayout.items.find((g) => g.i === 'quote'));
  });

  it('come back at their remembered place when it is free', () => {
    const drawn = layoutFor(defaultLayout, shape, hidden);
    const back = placeWidget(drawn, 'finance', shape, { i: 'finance', x: 1, y: 4, w: 7, h: 9 })!;
    expect(back.find((g) => g.i === 'finance')).toMatchObject({ x: 1, y: 4, w: 7, h: 9 });
  });
});
