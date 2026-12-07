import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  SMALL_COLS,
  WIDGETS,
  CORE_WIDGET_IDS,
  OPTIONAL_WIDGET_IDS,
  pinWidget,
  pinnedIn,
  defaultLayout,
  findSpot,
  gridShape,
  layoutFor,
  layoutPatch,
  resetPatch,
  resizeWidget,
  describePlace,
  mirror,
  moveWidget,
  sanitizeLayout,
  type GridItem,
} from '../dashboard-grid';
import { GRID, fine } from '../grid-engine/spec';

const overlap = (a: GridItem, b: GridItem) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function valid(layout: GridItem[], cols: number, rows: number) {
  for (const g of layout) {
    expect(g.x).toBeGreaterThanOrEqual(0);
    expect(g.y).toBeGreaterThanOrEqual(0);
    expect(g.x + g.w).toBeLessThanOrEqual(cols);
    expect(g.y + g.h).toBeLessThanOrEqual(rows);
    expect(g.w).toBeGreaterThanOrEqual(Math.min(cols, WIDGETS[g.i].minW));
  }
  for (const a of layout) for (const b of layout) if (a !== b) expect(overlap(a, b), `${a.i}/${b.i}`).toBe(false);
}

describe('gridShape', () => {
  it('uses the full columns and rows on an ordinary window', () => {
    expect(gridShape(1280, 800)).toMatchObject({ cols: GRID.cols, rows: GRID.rows, small: false });
  });
  it('drops to the short rows on a short window and the small columns on a narrow one', () => {
    expect(gridShape(1280, 640).rows).toBe(GRID.smallRows);
    expect(gridShape(900, 800)).toMatchObject({ cols: GRID.smallCols, small: true });
  });
});

describe('reset', () => {
  it.each([
    ['wide', gridShape(1280, 800)],
    ['narrow', gridShape(900, 800)],
  ])('%s: puts back hidden core widgets and drops the template badge, and touches nothing else', (_, shape) => {
    const patch = resetPatch(shape);
    expect(patch).toMatchObject({ off: [], template: '', pinned: [] });
    expect(Object.keys(patch).sort()).toEqual(
      (shape.small ? ['small'] : ['items']).concat(['off', 'pinned', 'template']).sort(),
    );
  });
});

describe('defaults', () => {
  it('the narrow layout is centred and consistent: clock, focus and quote share one column', () => {
    const shape = gridShape(900, 800);
    const byId = new Map(layoutFor(defaultLayout, shape).map((g) => [g.i, g]));
    const mid = (g: { x: number; w: number }) => g.x + g.w / 2;
    for (const id of ['clock', 'focus', 'quote'] as const) {
      expect(mid(byId.get(id)!), id).toBe(shape.cols / 2);
      expect(byId.get(id)!.w, id).toBe(byId.get('clock')!.w);
    }
  });

  it('hold every widget, without overlaps, in both layouts and both heights', () => {
    for (const [w, h] of [
      [1280, 800],
      [1280, 640],
      [900, 800],
      [900, 600],
    ]) {
      const shape = gridShape(w, h);
      const layout = layoutFor(defaultLayout, shape);
      expect(layout.map((g) => g.i).sort()).toEqual([...CORE_WIDGET_IDS].sort());
      valid(layout, shape.cols, shape.rows);
    }
  });
  it('leave the last row to the settings and sidebar buttons, and give the open player room for its 80px frame', () => {
    for (const [w, h] of [
      [1280, 800],
      [1280, 560],
      [900, 800],
      [800, 600],
    ]) {
      const shape = gridShape(w, h);
      const layout = layoutFor(defaultLayout, shape);
      const corners = [
        { x: 0, y: shape.rows - 1, w: fine(2), h: 1 },
        { x: shape.cols - fine(2), y: shape.rows - 1, w: fine(2), h: 1 },
      ];
      for (const g of layout) for (const c of corners) expect(overlap(g, { i: g.i, ...c }), g.i).toBe(false);
      const player = layout.find((g) => g.i === 'player')!;
      const openRows = player.h + (player.m?.o?.[1] ?? 0);
      expect(openRows * shape.rowHeight + (openRows - 1) * GRID.gap).toBeGreaterThanOrEqual(80);
    }
  });
});

describe('sanitizeLayout', () => {
  it('drops unknown widgets and duplicates, and adds missing ones', () => {
    const out = sanitizeLayout(
      [
        { i: 'clock', x: 0, y: 0, w: fine(10), h: fine(5) },
        { i: 'clock', x: fine(20), y: 0, w: fine(10), h: fine(5) },
        { i: 'nope', x: 0, y: fine(10), w: fine(2), h: fine(2) },
        { i: 'quote', x: 'a', y: 0, w: fine(2), h: fine(2) },
      ],
      BIG_COLS,
      18,
    );
    expect(out.find((g) => g.i === 'clock')).toEqual({ i: 'clock', x: 0, y: 0, w: fine(10), h: fine(5) });
    expect(out).toHaveLength(CORE_WIDGET_IDS.length);
    valid(out, BIG_COLS, GRID.rows);
  });

  it('keeps sizes within the minimum and the grid', () => {
    const out = sanitizeLayout([{ i: 'focus', x: fine(30), y: fine(17), w: 1, h: 1 }], BIG_COLS, GRID.rows);
    const focus = out.find((g) => g.i === 'focus')!;
    expect(focus.w).toBe(WIDGETS.focus.minW);
    valid(out, BIG_COLS, GRID.rows);
  });

  it('accepts nothing usable at all', () => {
    for (const bad of [null, 'x', {}, [1, 2]])
      valid(sanitizeLayout(bad, SMALL_COLS, GRID.smallRows), SMALL_COLS, GRID.smallRows);
  });
});

describe('moveWidget', () => {
  const base = defaultLayout.items;

  it('moves into free space', () => {
    const out = moveWidget(base, 'quote', { x: fine(16), y: fine(15), w: fine(16), h: fine(3) }, BIG_COLS, GRID.rows)!;
    expect(out.find((g) => g.i === 'quote')).toMatchObject({ x: fine(16), y: fine(15) });
  });

  it('swaps with the one widget it lands on', () => {
    const clock = base.find((g) => g.i === 'clock')!;
    const focus = base.find((g) => g.i === 'focus')!;
    const out = moveWidget(base, 'focus', { x: clock.x, y: clock.y, w: focus.w, h: focus.h }, BIG_COLS, GRID.rows)!;
    // The clock is too tall for the focus spot, so the two exchange cells.
    expect(out.find((g) => g.i === 'clock')).toMatchObject({ x: focus.x, y: focus.y, w: focus.w, h: focus.h });
    expect(out.find((g) => g.i === 'focus')).toMatchObject({ x: clock.x, y: clock.y, w: clock.w, h: clock.h });
    valid(out, BIG_COLS, GRID.rows);
  });

  it('keeps sizes when the other widget fits in the old place', () => {
    const two: GridItem[] = [
      { i: 'weather', x: 0, y: 0, w: fine(6), h: fine(2) },
      { i: 'quote', x: fine(10), y: 0, w: fine(8), h: fine(2) },
    ];
    const out = moveWidget(two, 'weather', { x: fine(10), y: 0, w: fine(6), h: fine(2) }, BIG_COLS, GRID.rows)!;
    expect(out).toEqual([
      { i: 'weather', x: fine(10), y: 0, w: fine(6), h: fine(2) },
      { i: 'quote', x: 0, y: 0, w: fine(8), h: fine(2) },
    ]);
  });

  it('refuses a move off the grid or onto two widgets', () => {
    expect(moveWidget(base, 'quote', { x: fine(30), y: 0, w: fine(16), h: fine(3) }, BIG_COLS, GRID.rows)).toBeNull();
    expect(moveWidget(base, 'weather', { x: fine(6), y: 0, w: fine(14), h: fine(2) }, BIG_COLS, GRID.rows)).toBeNull();
  });
});

it('findSpot reads row by row', () => {
  expect(findSpot(2, 2, [{ x: 0, y: 0, w: 2, h: 2 }], 4, 4)).toEqual({ x: 2, y: 0, w: 2, h: 2 });
  expect(findSpot(5, 1, [], 4, 4)).toBeNull();
});

it('a short window keeps every widget where the tall one had it, in proportion', () => {
  const tall = layoutFor(defaultLayout, gridShape(1280, 800));
  const short = layoutFor(defaultLayout, gridShape(1280, 640));
  // Same order from top to bottom: nothing was moved out of the way.
  const order = (l: GridItem[]) => [...l].sort((a, b) => a.y - b.y || a.x - b.x).map((g) => g.i);
  expect(order(short)).toEqual(order(tall));
  for (const g of short) expect(g.x).toBe(tall.find((t) => t.i === g.i)!.x);
});

it('mirror is its own inverse', () => {
  const m = mirror(defaultLayout.items, BIG_COLS);
  expect(m.find((g) => g.i === 'weather')).toMatchObject({ x: BIG_COLS - WIDGETS.weather.big.w });
  expect(mirror(m, BIG_COLS)).toEqual(defaultLayout.items);
});

describe('resizeWidget', () => {
  const two: GridItem[] = [
    { i: 'weather', x: 0, y: 0, w: fine(6), h: fine(2) },
    { i: 'quote', x: fine(10), y: 0, w: fine(8), h: fine(2) },
  ];
  it('grows into free cells', () => {
    expect(resizeWidget(two, 'weather', { w: fine(10), h: fine(3) }, BIG_COLS, GRID.rows)?.[0]).toEqual({
      i: 'weather',
      x: 0,
      y: 0,
      w: fine(10),
      h: fine(3),
    });
  });
  it('refuses to cover a widget, leave the grid or go under the minimum', () => {
    expect(resizeWidget(two, 'weather', { w: fine(11), h: fine(2) }, BIG_COLS, GRID.rows)).toBeNull();
    expect(resizeWidget(two, 'quote', { w: fine(23), h: fine(2) }, BIG_COLS, GRID.rows)).toBeNull();
    const { minW, minH } = WIDGETS.weather;
    expect(resizeWidget(two, 'weather', { w: minW - 1, h: fine(2) }, BIG_COLS, GRID.rows)).toBeNull();
    expect(resizeWidget(two, 'weather', { w: fine(2), h: minH - 1 }, BIG_COLS, GRID.rows)).toBeNull();
  });
});

describe('storing', () => {
  it('a short-window edit is stored in full-grid coordinates and comes back the same', () => {
    const shape = gridShape(1280, 640);
    const shown = layoutFor(defaultLayout, shape);
    const patch = layoutPatch(shown, shape);
    expect(patch.items).toBeDefined();
    expect(layoutFor({ ...defaultLayout, items: patch.items! }, shape)).toEqual(shown);
  });
  it('a narrow window stores and resets the small layout only', () => {
    const shape = gridShape(900, 800);
    expect(Object.keys(layoutPatch(layoutFor(defaultLayout, shape), shape))).toEqual([
      'items',
      'small',
      'pinned',
      'v',
      'chk',
    ]);
    expect(layoutPatch(layoutFor(defaultLayout, shape), shape).items).toBe(defaultLayout.items);
    expect(resetPatch(shape)).toEqual({ small: [], pinned: [], off: [], template: '' });
  });
  it('describes a place from 1', () => {
    expect(describePlace({ i: 'clock', x: fine(8), y: fine(4), w: fine(16), h: fine(6) })).toBe(
      'Clock and greeting: column 17, row 9, 32 by 12',
    );
  });
});

describe('optional widgets', () => {
  it('stay off the grid unless pinned, and stored ones that are not pinned are dropped', () => {
    const stored = [{ i: 'todo', x: fine(24), y: fine(3), w: fine(8), h: fine(7) }];
    expect(sanitizeLayout(stored, BIG_COLS, GRID.rows).some((g) => g.i === 'todo')).toBe(false);
    expect(sanitizeLayout(stored, BIG_COLS, GRID.rows, false, ['todo']).find((g) => g.i === 'todo')).toEqual({
      i: 'todo',
      x: fine(24),
      y: fine(3),
      w: fine(8),
      h: fine(7),
    });
  });

  it('pinning them all keeps every core widget and no overlaps; what does not fit is left off', () => {
    for (const [w, h] of [
      [1280, 800],
      [1280, 640],
      [900, 800],
      [900, 600],
    ]) {
      const shape = gridShape(w, h);
      const layout = layoutFor({ ...defaultLayout, pinned: [...OPTIONAL_WIDGET_IDS] }, shape);
      for (const id of CORE_WIDGET_IDS)
        expect(
          layout.some((g) => g.i === id),
          `${w}x${h} ${id}`,
        ).toBe(true);
      // Wide windows have room for some; narrow ones keep them in the sidebar until the user makes room.
      if (!shape.small) expect(pinnedIn(layout).length, `${w}x${h}`).toBeGreaterThanOrEqual(2);
      valid(layout, shape.cols, shape.rows);
    }
  });

  it('pinWidget uses the usual place when free, else the first free spot, and says no when full', () => {
    const shape = gridShape(1280, 800);
    const base = layoutFor(defaultLayout, shape);
    const withTodo = pinWidget(base, 'todo', shape)!;
    expect(withTodo.find((g) => g.i === 'todo')).toEqual({ i: 'todo', ...WIDGETS.todo.big });
    const withHistory = pinWidget(withTodo, 'history', shape)!;
    valid(withHistory, shape.cols, shape.rows);
    expect(pinnedIn(withHistory)).toEqual(['todo', 'history']);
    const full: GridItem[] = [{ i: 'clock', x: 0, y: 0, w: BIG_COLS, h: GRID.rows }];
    expect(pinWidget(full, 'search', shape)).toBeNull();
  });
});
