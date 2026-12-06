/**
 * The safe area (#654): how far a widget's content keeps from the edge of its
 * tile, in cells, so text and controls never touch the edge or sit where a
 * round corner cuts them. The one place that rule lives; CSS only multiplies
 * it by one cell (`--safe: calc(var(--u) * var(--safe-c))`,
 * styles/globals/03-grid.css) and every pane's padding is that token.
 *
 * inset = floor + corner clearance, where
 *   floor     about 0.4 cell, never above 12% of the tile's short side;
 *   clearance a quarter circle of radius r leaves r * (1 - 1/sqrt 2), about
 *             0.29 r, between the corner and the nearest point of a square
 *             content box, so that much more is kept clear.
 * The sum never passes 25% of the short side: a tiny tile keeps most of its
 * room for the content instead of padding it away.
 */
export const SAFE_FLOOR = 0.4;
const FLOOR_SHARE = 0.12;
const MAX_SHARE = 0.25;
const CORNER = 1 - Math.SQRT1_2;

/** The corner radius, in cells, of a tile `w` x `h` cells with radius `rr` (percent of half the short side, 0..100). */
function radiusCells(w: number, h: number, rr: number): number {
  const r = Math.min(Math.max(rr, 0), 100) / 100;
  return (Math.min(w, h) / 2) * r;
}

/** The inset, in cells, a tile of `w` x `h` cells with corner radius `rr` keeps free on every side. */
export function safeInset(w: number, h: number, rr: number): number {
  const short = Math.min(w, h);
  if (!(short > 0)) return 0;
  const floor = Math.min(SAFE_FLOOR, short * FLOOR_SHARE);
  return Math.min(floor + radiusCells(w, h, rr) * CORNER, short * MAX_SHARE);
}

/**
 * The inset per side, in cells: `x` along the tile's width (start and end), `y` down its height
 * (top and bottom). Each side takes the floor plus the corner clearance, then is capped at a
 * quarter of its own dimension, so a wide tile keeps the full clearance at its round ends instead
 * of being held to a quarter of its short side. Never below `safeInset`.
 */
export function safeInsets(w: number, h: number, rr: number): { x: number; y: number } {
  const short = Math.min(w, h);
  if (!(short > 0)) return { x: 0, y: 0 };
  const want = Math.min(SAFE_FLOOR, short * FLOOR_SHARE) + radiusCells(w, h, rr) * CORNER;
  return { x: Math.min(want, w * MAX_SHARE), y: Math.min(want, h * MAX_SHARE) };
}
