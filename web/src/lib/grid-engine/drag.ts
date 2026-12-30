import type { Rect } from './modes';

/** The sides a resize handle moves: one for an edge, two for a corner. */
export const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
export type Edge = (typeof EDGES)[number];

const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

/** `from` carried by `dx`, `dy` cells, kept inside the grid. */
export function movedRect(from: Rect, dx: number, dy: number, cols: number, rows: number): Rect {
  return { ...from, x: clamp(from.x + dx, 0, cols - from.w), y: clamp(from.y + dy, 0, rows - from.h) };
}

/** `from` with the sides in `edge` dragged by `dx`, `dy` cells; it stops at the grid and at the minimum size. */
export function resizedRect(
  from: Rect,
  edge: Edge,
  dx: number,
  dy: number,
  min: { w: number; h: number },
  cols: number,
  rows: number,
): Rect {
  let { x, y, w, h } = from;
  if (edge.includes('e')) w = clamp(from.w + dx, min.w, cols - from.x);
  if (edge.includes('s')) h = clamp(from.h + dy, min.h, rows - from.y);
  if (edge.includes('w')) {
    x = clamp(from.x + dx, 0, from.x + from.w - min.w);
    w = from.x + from.w - x;
  }
  if (edge.includes('n')) {
    y = clamp(from.y + dy, 0, from.y + from.h - min.h);
    h = from.y + from.h - y;
  }
  return { x, y, w, h };
}
