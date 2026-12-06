import { alignFor, valignFor, type Align, type GridItem, type WidgetId } from '../dashboard-grid';

/** Where a tile's content sits: across the tile (`h`, the start-to-end axis) and down it (`v`). */
export interface Position {
  h: Align;
  v: Align;
}

export const ALIGN_ORDER: readonly Align[] = ['start', 'center', 'end'];

/** The item's content position: the user's choice per axis, else the widget's own look. */
export const positionOf = (item: GridItem): Position => ({ h: alignFor(item), v: valignFor(item) });

/** Content in the middle on both axes. */
export const isCentred = (item: GridItem): boolean => {
  const { h, v } = positionOf(item);
  return h === 'center' && v === 'center';
};

/**
 * `id` with this position patched in. The vertical middle is every tile's
 * default, so choosing it stores nothing; the horizontal choice is always kept
 * (a widget's own default may not be the middle).
 */
export function withPosition(layout: GridItem[], id: WidgetId, patch: Partial<Position>): GridItem[] {
  return layout.map((g) => {
    if (g.i !== id) return g;
    const next = { ...g };
    if (patch.h) next.a = patch.h;
    if (patch.v === 'center') delete next.va;
    else if (patch.v) next.va = patch.v;
    return next;
  });
}

/** `id` with its content laid out in a row or a column; the column is the default and stores nothing. */
export function withDirection(layout: GridItem[], id: WidgetId, d: 'row' | 'col'): GridItem[] {
  return layout.map((g) => {
    if (g.i !== id) return g;
    const next = { ...g };
    if (d === 'row') next.d = 'row';
    else delete next.d;
    return next;
  });
}

/** The position one step along an arrow key, held within the 3 x 3; null when the key is not an arrow. */
export function stepPosition(from: Position, key: string): Position | null {
  const at = (a: Align) => ALIGN_ORDER.indexOf(a);
  const clamp = (n: number) => Math.min(2, Math.max(0, n));
  const dx = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  const dy = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  if (!dx && !dy) return null;
  return { h: ALIGN_ORDER[clamp(at(from.h) + dx)], v: ALIGN_ORDER[clamp(at(from.v) + dy)] };
}
