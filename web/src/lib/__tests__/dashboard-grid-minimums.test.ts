/** The contract of the per-widget minimum sizes, written in the grid's own cells (never multiplied by fine()). */
import { describe, expect, it } from 'vitest';
import { GRID } from '../grid-engine/spec';
import {
  BIG_COLS,
  SMALL_COLS,
  STORED_ROWS,
  WIDGETS,
  WIDGET_IDS,
  resizeWidget,
  sanitizeLayout,
  type GridItem,
} from '../dashboard-grid';

const overlap = (a: GridItem, b: GridItem) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('a layout stored before the minimums were raised (#658)', () => {
  const stored: GridItem[] = [
    { i: 'weather', x: 0, y: 0, w: 4, h: 2 },
    { i: 'links', x: 4, y: 0, w: 6, h: 2 },
    { i: 'quote', x: 30, y: 20, w: 6, h: 2 },
    { i: 'todo', x: 50, y: 4, w: 8, h: 5 },
    { i: 'calendar', x: 50, y: 9, w: 8, h: 5 },
  ];
  const out = sanitizeLayout(stored, BIG_COLS, STORED_ROWS, false, ['todo', 'calendar']);

  it('grows every undersized tile to its minimum, drops none, and leaves no two overlapping', () => {
    for (const s of stored) {
      const g = out.find((o) => o.i === s.i);
      expect(g, s.i).toBeDefined();
      expect(g!.w).toBeGreaterThanOrEqual(WIDGETS[g!.i].minW);
      expect(g!.h).toBeGreaterThanOrEqual(WIDGETS[g!.i].minH);
    }
    for (const a of out) for (const b of out) if (a !== b) expect(overlap(a, b), `${a.i} ${b.i}`).toBe(false);
  });

  it('grows in place: the tile keeps its corner when the cells beside it are free', () => {
    expect(out.find((g) => g.i === 'quote')).toMatchObject({ x: 30, y: 20, w: 14, h: 4 });
  });

  it('grows toward the free side when a neighbour is in the way, rather than moving the tile', () => {
    const tight: GridItem[] = [
      { i: 'search', x: 20, y: 20, w: 8, h: 2 },
      { i: 'quote', x: 20, y: 22, w: 6, h: 2 },
    ];
    const res = sanitizeLayout(tight, BIG_COLS, STORED_ROWS, false, ['search']);
    const quote = res.find((g) => g.i === 'quote')!;
    expect(res.find((g) => g.i === 'search')!.w).toBeGreaterThanOrEqual(WIDGETS.search.minW);
    expect(quote.w).toBeGreaterThanOrEqual(WIDGETS.quote.minW);
    expect(quote.h).toBeGreaterThanOrEqual(WIDGETS.quote.minH);
    expect(res.every((a) => res.every((b) => a === b || !overlap(a, b)))).toBe(true);
  });
});

describe.each(WIDGET_IDS.map((id) => [id] as const))('%s minimum', (id) => {
  const { minW, minH, big, small } = WIDGETS[id];

  it('is a positive whole number of cells', () => {
    expect(Number.isInteger(minW) && minW > 0).toBe(true);
    expect(Number.isInteger(minH) && minH > 0).toBe(true);
  });

  it('is no larger than the default big place or the default small place', () => {
    expect(minW).toBeLessThanOrEqual(big.w);
    expect(minH).toBeLessThanOrEqual(big.h);
    expect(minW).toBeLessThanOrEqual(small.w);
    expect(minH).toBeLessThanOrEqual(small.h);
  });

  it('fits the small grid, and so the big one', () => {
    expect(minW).toBeLessThanOrEqual(SMALL_COLS);
    expect(minH).toBeLessThanOrEqual(GRID.smallRows);
    expect(minW).toBeLessThanOrEqual(BIG_COLS);
    expect(minH).toBeLessThanOrEqual(GRID.rows);
  });

  it('cannot be resized below it, and can be resized to exactly it', () => {
    const layout: GridItem[] = [{ i: id, ...big }];
    expect(resizeWidget(layout, id, { w: minW - 1, h: big.h }, BIG_COLS, GRID.rows)).toBeNull();
    expect(resizeWidget(layout, id, { w: big.w, h: minH - 1 }, BIG_COLS, GRID.rows)).toBeNull();
    expect(resizeWidget(layout, id, { w: minW - 1, h: minH - 1 }, BIG_COLS, GRID.rows)).toBeNull();
    const out = resizeWidget(layout, id, { w: minW, h: minH }, BIG_COLS, GRID.rows);
    expect(out?.[0]).toMatchObject({ i: id, x: big.x, y: big.y, w: minW, h: minH });
  });

  it('can be resized to exactly it on the small grid too', () => {
    const layout: GridItem[] = [{ i: id, ...small }];
    const rows = GRID.smallRows;
    expect(resizeWidget(layout, id, { w: minW - 1, h: minH }, SMALL_COLS, rows)).toBeNull();
    expect(resizeWidget(layout, id, { w: minW, h: minH - 1 }, SMALL_COLS, rows)).toBeNull();
    expect(resizeWidget(layout, id, { w: minW, h: minH }, SMALL_COLS, rows)?.[0]).toMatchObject({ w: minW, h: minH });
  });
});
