import type { GridItem, WidgetId } from '../dashboard-grid';

/**
 * Widgets over widgets (#639): overlap is opt-in, per tile. A tile with `ov`
 * may sit over others and is no obstacle to them; everything else keeps the
 * grid's no-overlap rule. This file is the one place that decides what is
 * above what, what a tile covers and how high it floats; the layout rules
 * (dashboard-grid.ts) and the stylesheet props (tile.ts) both read it.
 */
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const Z_MIN = -50;
export const Z_MAX = 50;
/** The lift of a covering tile whose shadow the user has not chosen. */
export const DEFAULT_LIFT = 2;

export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Whether the tile floats above the others. */
export const isLayered = (item: { ov?: boolean }): boolean => item.ov === true;

/** The layer traits of an item, cleaned: `ov` only when true, `z` only on a layered tile and only when not 0. */
export function layerOf(item: { ov?: unknown; z?: unknown }): { ov?: true; z?: number } {
  if (item.ov !== true) return {};
  const z = typeof item.z === 'number' && Number.isInteger(item.z) ? Math.min(Z_MAX, Math.max(Z_MIN, item.z)) : 0;
  return { ov: true, ...(z ? { z } : {}) };
}

/** `id` floated (or put back) and sent forward or back; the patch is cleaned like stored items are. */
export function withLayer(layout: GridItem[], id: WidgetId, patch: { ov?: boolean; z?: number }): GridItem[] {
  return layout.map((g) => {
    if (g.i !== id) return g;
    const layer = layerOf({ ov: patch.ov ?? g.ov, z: patch.z ?? g.z });
    const next: GridItem = { ...g, ...layer };
    if (!layer.ov) delete next.ov;
    if (!layer.z) delete next.z;
    return next;
  });
}

/** Back to front: normal tiles first, then layered ones by `z`; ties by list order, so the order is total. */
function stackOrder(items: readonly GridItem[]): GridItem[] {
  return items
    .map((g, index) => ({ g, index }))
    .sort(
      (a, b) =>
        Number(isLayered(a.g)) - Number(isLayered(b.g)) ||
        (isLayered(a.g) ? (a.g.z ?? 0) - (b.g.z ?? 0) : 0) ||
        a.index - b.index,
    )
    .map((e) => e.g);
}

/** 1-based rank of the tile in the stack, back to front: unique per tile, higher is nearer. 0 for a tile not in the list. */
export function stackIndex(item: GridItem, items: readonly GridItem[]): number {
  return stackOrder(items).findIndex((g) => g.i === item.i) + 1;
}

/** The tiles a layered tile covers: those it intersects that are below it. Never any for a normal tile. */
export function occludedBy(item: GridItem, items: readonly GridItem[]): GridItem[] {
  if (!isLayered(item)) return [];
  const own = stackIndex(item, items);
  return items.filter((g) => g.i !== item.i && overlaps(g, item) && stackIndex(g, items) < own);
}

/** How high the tile floats, 1..3: 0 when it covers nothing; else the shadow the user chose, else a medium lift. */
export function liftOf(item: GridItem, items: readonly GridItem[]): number {
  return occludedBy(item, items).length ? (item.ap?.sh ?? 0) || DEFAULT_LIFT : 0;
}
