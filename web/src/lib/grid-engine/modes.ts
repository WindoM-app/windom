import type { CSSProperties } from 'react';
import type { GridItem, WidgetId } from '../dashboard-grid';

/**
 * Size modes (#647): one tile, three sizes. At rest a widget is its tile; on
 * hover it grows by a few cells, and when opened (a click or tap) by more. The
 * tile itself never moves (its cells, and so its hit area, stay what they were),
 * only the widget's box grows over its neighbours. This file is the one place
 * that turns the stored `m` into rectangles of cells; the CSS only multiplies
 * them by the cell pitch (styles/globals/23-size-modes.css).
 */
export type SizeMode = 'rest' | 'hover' | 'open';
export type SizeModes = NonNullable<GridItem['m']>;
export type Anchor = NonNullable<SizeModes['an']>;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ANCHORS: readonly Anchor[] = ['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se'];
/** Grows right and down, the way a menu opens. Not stored. */
export const DEFAULT_ANCHOR: Anchor = 'nw';
/** The most cells a mode may add in one direction. */
export const MAX_GROW = 64;

/** The widgets drawn by the size-mode engine (weather pill, Spotify pill, the player). */
export const MODE_WIDGETS: readonly WidgetId[] = ['weather', 'spotify', 'player'];

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** One axis of the grown span: where it starts, so that the anchored edge of the rest span stays put. */
function place(start: number, size: number, grown: number, near: boolean, far: boolean, total: number): number {
  let at = start - Math.floor((grown - size) / 2);
  if (near) at = start;
  else if (far) at = start + size - grown;
  const lo = Math.max(0, start + size - grown);
  const hi = Math.min(start, total - grown);
  return lo <= hi ? clamp(at, lo, hi) : clamp(at, 0, Math.max(0, total - grown));
}

/**
 * The cells the item covers in `mode`, in the grid's coordinates. Rest is the
 * item's own place. Hover and open add their cells, grow from the anchor, are
 * clamped to the grid (the box slides in rather than shrinks) and are never
 * smaller than rest. An open mode that says nothing is the hover size.
 */
export function modeRect(item: GridItem, mode: SizeMode, cols: number, rows: number): Rect {
  const rest = { x: item.x, y: item.y, w: item.w, h: item.h };
  const m = item.m;
  if (mode === 'rest' || !m) return rest;
  const [dw, dh] = (mode === 'open' ? (m.o ?? m.h) : m.h) ?? [0, 0];
  const w = Math.min(Math.max(cols, rest.w), rest.w + Math.max(0, dw));
  const h = Math.min(Math.max(rows, rest.h), rest.h + Math.max(0, dh));
  const an = m.an ?? DEFAULT_ANCHOR;
  return {
    x: place(rest.x, rest.w, w, an.includes('w'), an.includes('e'), cols),
    y: place(rest.y, rest.h, h, an.includes('n'), an.includes('s'), rows),
    w,
    h,
  };
}

const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n));

const pairOf = (v: unknown): [number, number] | undefined => {
  if (!isPair(v)) return undefined;
  const pair: [number, number] = [clamp(v[0], 0, MAX_GROW), clamp(v[1], 0, MAX_GROW)];
  return pair[0] || pair[1] ? pair : undefined;
};

/**
 * Anything stored as size modes, cleaned: bad values dropped, growth held to
 * 0..64 cells, the default anchor and every empty mode left out, so a tile that
 * never grows stores nothing (the sync budget is small). Undefined when empty.
 */
export function normaliseModes(raw: unknown): SizeModes | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const out: SizeModes = {};
  const h = pairOf(v.h);
  const o = pairOf(v.o);
  if (h) out.h = h;
  if (o) out.o = o;
  if (!out.h && !out.o) return undefined;
  if (typeof v.an === 'string' && (ANCHORS as readonly string[]).includes(v.an) && v.an !== DEFAULT_ANCHOR) {
    out.an = v.an as Anchor;
  }
  return out;
}

/** `id` with these size modes (cleaned; none puts the widget back to one size). */
export function withModes(layout: GridItem[], id: WidgetId, m: SizeModes | undefined): GridItem[] {
  return layout.map((g) => {
    if (g.i !== id) return g;
    const clean = normaliseModes(m);
    const next = { ...g, m: clean };
    if (!clean) delete next.m;
    return next;
  });
}

/** The anchor as seen in a mirrored (right-to-left) layout. */
const mirrorAnchor = (an: Anchor): Anchor => an.replace(/[we]/, (c) => (c === 'w' ? 'e' : 'w')) as Anchor;

/** `m` mirrored left to right, for a layout that is. */
export function mirrorModes(m: SizeModes): SizeModes {
  return m.an ? { ...m, an: mirrorAnchor(m.an) } : m;
}

/**
 * What a tile with size modes tells the stylesheet. `data-modes` marks it (a
 * tile without them is drawn exactly as before); with the grid's size known,
 * the custom properties say how many cells the box grows by (`--grow-hw`,
 * `--grow-hh`, `--grow-ow`, `--grow-oh`) and how far its top-left corner moves
 * (`--grow-hx`, ... `--grow-oy`), both in cells; `data-an` is the anchor.
 */
export function modeProps(
  item: GridItem,
  grid?: { cols: number; rows: number },
): { 'data-modes'?: 'true'; 'data-an'?: Anchor; style: CSSProperties } {
  const m = normaliseModes(item.m);
  if (!m) return { style: {} };
  const style: Record<string, number> = {};
  if (grid) {
    const hover = modeRect({ ...item, m }, 'hover', grid.cols, grid.rows);
    const open = modeRect({ ...item, m }, 'open', grid.cols, grid.rows);
    Object.assign(style, {
      '--grow-hx': hover.x - item.x,
      '--grow-hy': hover.y - item.y,
      '--grow-hw': hover.w - item.w,
      '--grow-hh': hover.h - item.h,
      '--grow-ox': open.x - item.x,
      '--grow-oy': open.y - item.y,
      '--grow-ow': open.w - item.w,
      '--grow-oh': open.h - item.h,
    });
  }
  return { 'data-modes': 'true', 'data-an': m.an ?? DEFAULT_ANCHOR, style: style as CSSProperties };
}
