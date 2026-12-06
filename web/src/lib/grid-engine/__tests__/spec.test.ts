import { describe, expect, it } from 'vitest';
import { gridShape } from '../../dashboard-grid';
import { GRID, SCALE, fine } from '../spec';

/** The grid before it was refined: 32 x 18 cells of 24 x 32 px minimum, 8 px apart, 16 px padding. */
const FIRST = { cols: 32, rows: 18, smallRows: 16, gap: 8, padding: 16, minCol: 24, minRow: 32 };
const cell = (total: number, count: number) => (total - 2 * FIRST.padding - (count - 1) * FIRST.gap) / count;

/** What `gridShape` decided at the first grid: narrow columns or wide, all rows or fewer. */
function firstShape(width: number, height: number) {
  return { small: cell(width, FIRST.cols) < FIRST.minCol, tall: cell(height, FIRST.rows) >= FIRST.minRow };
}

describe('GRID', () => {
  it('is the first grid at SCALE times the cells', () => {
    expect(GRID.cols).toBe(FIRST.cols * SCALE);
    expect(GRID.smallCols).toBe((FIRST.cols / 2) * SCALE);
    expect(GRID.rows).toBe(FIRST.rows * SCALE);
    expect(GRID.smallRows).toBe(FIRST.smallRows * SCALE);
  });

  it('halves the gap with the cells, so a coarse cell keeps its size on screen', () => {
    expect(GRID.gap * SCALE).toBe(FIRST.gap);
    expect(GRID.padding).toBe(FIRST.padding);
  });

  it('fine() turns coarse cells into cells of this grid', () => {
    expect(fine(0)).toBe(0);
    expect(fine(1)).toBe(SCALE);
    expect(fine(FIRST.cols)).toBe(GRID.cols);
    expect(fine(FIRST.rows)).toBe(GRID.rows);
  });
});

describe('window-size breakpoints', () => {
  it('are the sizes the first grid switched at: 1048 wide, 744 tall', () => {
    expect(GRID.minWidth).toBe(1048);
    expect(GRID.minHeight).toBe(744);
  });

  it('keep the wide layout at exactly 1048 px and drop to the small one at 1047', () => {
    expect(gridShape(1048, 1000)).toMatchObject({ small: false, cols: GRID.cols });
    expect(gridShape(1047, 1000)).toMatchObject({ small: true, cols: GRID.smallCols });
  });

  it('keep every row at exactly 744 px and drop to the short rows at 743', () => {
    expect(gridShape(1600, 744).rows).toBe(GRID.rows);
    expect(gridShape(1600, 743).rows).toBe(GRID.smallRows);
  });

  it('agree with the first grid at every window size, to the pixel', () => {
    for (let width = 500; width <= 2200; width++) {
      expect(gridShape(width, 1000).small, `width ${width}`).toBe(firstShape(width, 1000).small);
    }
    for (let height = 300; height <= 1400; height++) {
      expect(gridShape(1600, height).rows === GRID.rows, `height ${height}`).toBe(firstShape(1600, height).tall);
    }
  });

  it('keep each tile its size: SCALE cells and their gaps are one first-grid cell and its gap', () => {
    const shape = gridShape(GRID.minWidth, 1000);
    expect(SCALE * (shape.colWidth + GRID.gap)).toBeCloseTo(FIRST.minCol + FIRST.gap, 0);
  });
});
