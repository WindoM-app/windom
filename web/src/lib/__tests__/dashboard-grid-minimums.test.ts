/** The contract of the per-widget minimum sizes, written in the grid's own cells (never multiplied by fine()). */
import { describe, expect, it } from 'vitest';
import { GRID } from '../grid-engine/spec';
import { BIG_COLS, SMALL_COLS, WIDGETS, WIDGET_IDS, resizeWidget, type GridItem } from '../dashboard-grid';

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
