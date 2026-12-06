/**
 * The grid's dimensions, in one place. Layouts are stored in the wide
 * grid's coordinates (`cols` x `rows`); a narrow or short window shows
 * `smallCols` / `smallRows` of it instead.
 *
 * `SCALE` is how many cells now make one of the first grid's cells (32 x 18):
 * built-in places and minimums are written in those coarse cells and
 * expanded with `fine`, so they stay readable and keep their size on screen.
 */
export const SCALE = 2;

export const GRID = {
  cols: 32 * SCALE,
  smallCols: 16 * SCALE,
  rows: 18 * SCALE,
  smallRows: 16 * SCALE,
  /** Space between cells and around the grid, in px. Halved with the cells, so a tile keeps its size. */
  gap: 8 / SCALE,
  padding: 16,
  /**
   * The narrowest window that keeps the wide layout, and the shortest that keeps
   * every row: the sizes at which the first grid's cells hit 24 x 32 px. Kept as
   * window sizes, not cell sizes, so doubling the cells moved neither switch.
   */
  minWidth: 32 * 24 + 31 * 8 + 32,
  minHeight: 18 * 32 + 17 * 8 + 32,
} as const;

/** Cells of the first (coarse) grid, as cells of this one. */
export const fine = (coarseCells: number) => coarseCells * SCALE;
