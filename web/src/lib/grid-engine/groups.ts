import { WIDGETS, type GridItem, type WidgetId } from '../dashboard-grid';
import { isLayered, overlaps } from './layers';

/**
 * Locks and groups (#648). A locked tile (`lk`) cannot be moved, resized,
 * removed, swapped with or centred. Tiles sharing a group id (`g`) are
 * selected, moved and locked together; a group with fewer than two tiles on
 * the grid is not a group. Pure functions, like the rest of the engine.
 */

/** The longest group id stored: layouts live in 8 KB of sync storage. */
export const GROUP_ID_MAX = 8;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const isLocked = (item: { lk?: boolean }): boolean => item.lk === true;

/** A stored group id, if it is one: a non-empty string of at most GROUP_ID_MAX characters. */
export const cleanGroup = (g: unknown): string | undefined =>
  typeof g === 'string' && g.length > 0 && g.length <= GROUP_ID_MAX ? g : undefined;

/** The tile and everything grouped with it; just the tile when it is in no group. */
export function membersOf(layout: readonly GridItem[], id: WidgetId): GridItem[] {
  const item = layout.find((g) => g.i === id);
  if (!item) return [];
  const group = cleanGroup(item.g);
  return group ? layout.filter((g) => cleanGroup(g.g) === group) : [item];
}

/** The tile without its group id. */
function withoutGroup(g: GridItem): GridItem {
  const next = { ...g };
  delete next.g;
  return next;
}

/** The layout with every group of fewer than two tiles taken apart. */
export function dissolveIfBroken(layout: GridItem[]): GridItem[] {
  const count = new Map<string, number>();
  for (const g of layout) if (g.g !== undefined) count.set(g.g, (count.get(g.g) ?? 0) + 1);
  const broken = (g: GridItem) => g.g !== undefined && (count.get(g.g) ?? 0) < 2;
  return layout.some(broken) ? layout.map((g) => (broken(g) ? withoutGroup(g) : g)) : layout;
}

/** The first `g1`, `g2`, ... no tile uses. */
function freshGroup(layout: readonly GridItem[]): string {
  const used = new Set(layout.map((g) => g.g));
  for (let n = 1; ; n++) if (!used.has(`g${n}`)) return `g${n}`;
}

/** These tiles (at least two on the grid) in one new group; a group they were in loses them and is dissolved if that leaves it short. */
export function groupItems(layout: GridItem[], ids: readonly WidgetId[]): GridItem[] | null {
  const chosen = new Set(ids.filter((id) => layout.some((g) => g.i === id)));
  if (chosen.size < 2) return null;
  const group = freshGroup(layout);
  return dissolveIfBroken(layout.map((g) => (chosen.has(g.i) ? { ...g, g: group } : g)));
}

/** The whole group of `id` taken apart. */
export function ungroup(layout: GridItem[], id: WidgetId): GridItem[] {
  const gone = new Set(membersOf(layout, id).map((g) => g.i));
  return layout.map((g) => (gone.has(g.i) ? withoutGroup(g) : g));
}

/** These tiles locked or unlocked; unlocked stores nothing. */
export function setLock(layout: GridItem[], ids: readonly WidgetId[], locked: boolean): GridItem[] {
  const chosen = new Set(ids);
  return layout.map((g) => {
    if (!chosen.has(g.i)) return g;
    if (locked) return { ...g, lk: true };
    const next = { ...g };
    delete next.lk;
    return next;
  });
}

const inGrid = (p: Rect, cols: number, rows: number) => p.x >= 0 && p.y >= 0 && p.x + p.w <= cols && p.y + p.h <= rows;

/** Whether the members at their new places stay in the grid and clear of every tile outside the group that is an obstacle. */
function clear(moved: Map<WidgetId, Rect>, layout: readonly GridItem[], cols: number, rows: number): boolean {
  for (const [id, place] of moved) {
    if (!inGrid(place, cols, rows)) return false;
    const own = layout.find((g) => g.i === id)!;
    if (isLayered(own)) continue;
    if (layout.some((o) => !moved.has(o.i) && !isLayered(o) && overlaps(place, o))) return false;
  }
  return true;
}

function apply(layout: GridItem[], moved: Map<WidgetId, Rect>): GridItem[] {
  return layout.map((g) => (moved.has(g.i) ? { ...g, ...moved.get(g.i)! } : g));
}

/** `id` and its group moved by the same cells; null when any is locked or the whole would leave the grid or land on a tile outside it. */
export function moveGroup(
  layout: GridItem[],
  id: WidgetId,
  delta: { dx: number; dy: number },
  cols: number,
  rows: number,
): GridItem[] | null {
  const members = membersOf(layout, id);
  if (members.length === 0 || members.some(isLocked)) return null;
  const moved = new Map<WidgetId, Rect>(
    members.map((m) => [m.i, { x: m.x + delta.dx, y: m.y + delta.dy, w: m.w, h: m.h }]),
  );
  return clear(moved, layout, cols, rows) ? apply(layout, moved) : null;
}

/** Whole-number result of a scaling, or null when it would have to be rounded. */
function whole(n: number): number | null {
  const r = Math.round(n);
  return Math.abs(n - r) < 1e-9 ? r : null;
}

/**
 * `id` resized to `size` and the rest of its group scaled with it, about the group's top-left corner, so the
 * shape is kept. Null when any member is locked, would pass under its minimum or leave the grid, a place would
 * need rounding (the shape would be distorted), or it would land on a tile outside the group.
 */
export function resizeGroup(
  layout: GridItem[],
  id: WidgetId,
  size: { w: number; h: number },
  cols: number,
  rows: number,
  /** The group's side that stays put: its right when the left was dragged, its bottom for the top. */
  keep: { right?: boolean; bottom?: boolean } = {},
): GridItem[] | null {
  const item = layout.find((g) => g.i === id);
  const members = membersOf(layout, id);
  if (!item || members.some(isLocked)) return null;
  const fx = size.w / item.w;
  const fy = size.h / item.h;
  const x0 = Math.min(...members.map((m) => m.x));
  const y0 = Math.min(...members.map((m) => m.y));
  const x1 = Math.max(...members.map((m) => m.x + m.w));
  const y1 = Math.max(...members.map((m) => m.y + m.h));
  const moved = new Map<WidgetId, Rect>();
  for (const m of members) {
    const x = whole(keep.right ? x1 - (x1 - m.x) * fx : x0 + (m.x - x0) * fx);
    const y = whole(keep.bottom ? y1 - (y1 - m.y) * fy : y0 + (m.y - y0) * fy);
    const w = whole(m.w * fx);
    const h = whole(m.h * fy);
    if (x === null || y === null || w === null || h === null) return null;
    if (w < WIDGETS[m.i].minW || h < WIDGETS[m.i].minH) return null;
    moved.set(m.i, { x, y, w, h });
  }
  return clear(moved, layout, cols, rows) ? apply(layout, moved) : null;
}
