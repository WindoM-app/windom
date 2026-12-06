import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  SMALL_COLS,
  WIDGETS,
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
import { GRID, fine } from '../grid-engine/spec';

const shape = gridShape(1440, 900);

describe('snapToCentre', () => {
  it('puts an even-width tile dropped near the middle exactly on it', () => {
    const [first] = snapToCentre('clock', { x: fine(9), y: fine(5), w: fine(16), h: fine(6) }, BIG_COLS, GRID.rows);
    expect(first.place).toEqual({ x: fine(8), y: fine(6), w: fine(16), h: fine(6) });
    expect(first.centred).toBe(true);
  });

  it('widens an odd tile by a cell to centre it, or narrows it when that is refused', () => {
    const options = snapToCentre(
      'links',
      { x: fine(11), y: 0, w: fine(11) + 1, h: fine(2) },
      BIG_COLS,
      GRID.rows,
    ).filter((o) => !o.middle);
    expect(options.map((o) => o.place)).toEqual([
      { x: (BIG_COLS - fine(12)) / 2, y: 0, w: fine(12), h: fine(2) },
      { x: (BIG_COLS - fine(11)) / 2, y: 0, w: fine(11), h: fine(2) },
    ]);
  });

  it('never goes under the minimum, and works on the small grid', () => {
    // An odd width one under the minimum may only grow.
    const { minW } = WIDGETS.weather;
    const options = snapToCentre(
      'weather',
      { x: SMALL_COLS / 2 - minW / 2, y: 0, w: minW - 1, h: fine(2) },
      SMALL_COLS,
      GRID.smallRows,
    ).filter((o) => !o.middle);
    expect(options.map((o) => o.place)).toEqual([{ x: (SMALL_COLS - minW) / 2, y: 0, w: minW, h: fine(2) }]);
  });

  it('leaves a tile far from the middle alone', () => {
    expect(snapToCentre('weather', { x: 0, y: 0, w: fine(6), h: fine(2) }, BIG_COLS, GRID.rows)).toEqual([]);
  });
});

describe('alignment', () => {
  const items: GridItem[] = [{ i: 'weather', x: 0, y: 0, w: fine(6), h: fine(2), a: 'center' }];

  it('survives sanitising, moving and storing, and drops values it does not know', () => {
    const [weather] = sanitizeLayout(items, BIG_COLS, GRID.rows).filter((g) => g.i === 'weather');
    expect(weather.a).toBe('center');
    const bogus = sanitizeLayout([{ ...items[0], a: 'middle' }], BIG_COLS, GRID.rows).find((g) => g.i === 'weather');
    expect(bogus).not.toHaveProperty('a');

    const laid = layoutFor({ ...defaultLayout, items: [...items, ...defaultLayout.items] }, shape);
    const moved = moveWidget(laid, 'weather', { x: 0, y: fine(2), w: fine(6), h: fine(2) }, BIG_COLS, GRID.rows)!;
    expect(moved.find((g) => g.i === 'weather')?.a).toBe('center');
    expect(layoutPatch(moved, shape).items?.find((g) => g.i === 'weather')?.a).toBe('center');
  });

  it('mirrors start and end for right-to-left', () => {
    expect(mirror([{ i: 'weather', x: 0, y: 0, w: fine(6), h: fine(2), a: 'start' }], BIG_COLS)[0]).toEqual({
      i: 'weather',
      x: BIG_COLS - fine(6),
      y: 0,
      w: fine(6),
      h: fine(2),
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
      items: defaultLayout.items.map((g) => (g.i === 'finance' ? { ...g, x: fine(24) } : g)),
    };
    const drawn = layoutFor(stored, shape, hidden);
    const patch = layoutPatch(drawn, shape, keptFor(stored, shape, drawn, hidden));
    expect(
      patch.items
        ?.slice(-2)
        .map((g) => g.i)
        .sort(),
    ).toEqual(['finance', 'player']);
    expect(patch.items?.find((g) => g.i === 'finance')?.x).toBe(fine(24));
  });

  it('keeps the place of one just switched off, before the setting says so', () => {
    const drawn = layoutFor(defaultLayout, shape).filter((g) => g.i !== 'quote');
    const patch = layoutPatch(drawn, shape, keptFor(defaultLayout, shape, drawn, new Set()));
    expect(patch.items?.find((g) => g.i === 'quote')).toEqual(defaultLayout.items.find((g) => g.i === 'quote'));
  });

  it('come back at their remembered place when it is free', () => {
    const drawn = layoutFor(defaultLayout, shape, hidden);
    const back = placeWidget(drawn, 'finance', shape, {
      i: 'finance',
      x: fine(1),
      y: fine(4),
      w: fine(7),
      h: fine(9),
    })!;
    expect(back.find((g) => g.i === 'finance')).toMatchObject({ x: fine(1), y: fine(4), w: fine(7), h: fine(9) });
  });
});
