/**
 * The dashboard grid (#591): where each widget sits, as cells of a grid that
 * fills the window. Pure functions only; the page's CSS Grid draws it.
 *
 * Positions are stored left-to-right. Whether a widget shows is still decided
 * by its own setting (weather.show, widgets.showFocus, ...); the layout only
 * says where it goes.
 */

import { GRID, SCALE, fine } from './grid-engine/spec';
import { stampLayout } from './grid-engine/migrate';
import { normaliseAp, type ItemAppearance } from './grid-engine/appearance';
import { isLayered, layerOf, overlaps } from './grid-engine/layers';
import { mirrorModes, normaliseModes, type SizeModes } from './grid-engine/modes';
import { cleanGroup, dissolveIfBroken, isLocked } from './grid-engine/groups';

export interface GridItem {
  /** Widget id. */
  i: WidgetId;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where the content sits in its cells, when the user chose; the widget's own default otherwise. */
  a?: Align;
  /** Where the content sits down the tile, and which way it runs. Same rules as `a`. */
  va?: Align;
  d?: 'row' | 'col';
  /** Locked: cannot be moved, resized or removed. */
  lk?: boolean;
  /** Group id: tiles sharing one are selected, moved and locked together. */
  g?: string;
  /** Size modes: cells gained on hover (h) and when open (o), as [wider, taller], and the anchor they grow from. */
  m?: { h?: [number, number]; o?: [number, number]; an?: 'nw' | 'n' | 'ne' | 'w' | 'c' | 'e' | 'sw' | 's' | 'se' };
  /** Stacking order (layout v2). */
  z?: number;
  /** May overlap other items (layout v2). */
  ov?: boolean;
  /** Appearance (layout v2). */
  ap?: ItemAppearance;
}

export type Align = 'start' | 'center' | 'end';
const ALIGNS: ReadonlySet<Align> = new Set<Align>(['start', 'center', 'end']);

export interface LayoutSettings {
  /** The grid its places are in: 1 or 2. A higher one is a newer client's and is never scaled (migrate.ts). */
  v: number;
  /** The wide layout. */
  items: GridItem[];
  /** The half-width layout for narrow windows; empty until the user edits it. */
  small: GridItem[];
  /** The template the layout came from, if any. */
  template: string;
  /** Optional widgets (sidebar sections, search) on the grid; core widgets always are. */
  pinned: OptionalWidgetId[];
  /**
   * Core widgets taken off the grid that have no setting of their own to turn
   * off (Spotify controls, finance, the player). Their places stay in `items`.
   */
  off?: WidgetId[];
  /** Written by 1.14.0 only and never read (see stampLayout); every save clears it. */
  chk?: undefined;
}

/** The settings a saved template brings with it besides positions. */
export interface TemplateSettings {
  clock?: {
    style?: 'default' | 'glass' | 'outline';
    weight?: 100 | 200 | 400 | 600;
    size?: number;
    showDate?: boolean;
    color?: string;
  };
  weather?: { show?: boolean };
  widgets?: { showLinks?: boolean; showFocus?: boolean; showQuotes?: boolean };
  general?: { showGreeting?: boolean };
}

export interface SavedTemplate {
  /** The grid its places are in (2: the finer grid); absent on templates saved before it. Higher is a newer client's. */
  v?: number;
  id: string;
  name: string;
  /** The wide layout. */
  items: GridItem[];
  /**
   * The narrow arrangement; empty when the user never made one (narrow windows use the defaults).
   * Absent on templates saved before 1.14.2: applying one leaves the narrow layout as it is.
   * In sync storage it lives in an item of its own (lib/template-storage.ts).
   */
  small?: GridItem[];
  /** Optional widgets the template puts on the grid. */
  pinned?: OptionalWidgetId[];
  /** Core widgets the template hides (Spotify controls, finance, the player); absent when none. */
  off?: WidgetId[];
  settings: TemplateSettings;
}

/** Always on the grid. */
export const CORE_WIDGET_IDS = ['weather', 'links', 'spotify', 'clock', 'finance', 'focus', 'quote', 'player'] as const;
/** On the grid when pinned (#599): a search box, and the sidebar's sections, which leave the sidebar. */
export const OPTIONAL_WIDGET_IDS = ['search', 'todo', 'calendar', 'history', 'toptracks', 'gmail', 'github'] as const;
export const WIDGET_IDS = [...CORE_WIDGET_IDS, ...OPTIONAL_WIDGET_IDS] as const;
export type WidgetId = (typeof WIDGET_IDS)[number];
export type OptionalWidgetId = (typeof OPTIONAL_WIDGET_IDS)[number];

export function isOptional(id: string): id is OptionalWidgetId {
  return (OPTIONAL_WIDGET_IDS as readonly string[]).includes(id);
}

type Place = Omit<GridItem, 'i' | 'a'>;

interface WidgetSpec {
  label: string;
  minW: number;
  minH: number;
  /** Where the content sits inside its cells, unless the user chose (`GridItem.a`). */
  align: Align;
  big: Place;
  small: Place;
}

/**
 * Defaults reproduce the page as it was before the grid. The last row stays
 * free on the left and right: the settings and sidebar buttons sit there.
 */
const PLAYER_MODES: SizeModes = { h: [8, 0], o: [12, 4], an: 'sw' };

/**
 * Minimums (#658) are the smallest tile whose content still fits with the safe inset at a
 * 1280 px window (one cell about 15 px): below them a widget would clip text or shrink a
 * target under 24 px. Between a minimum and a roomy tile the content has compact forms
 * (styles/globals/24-fit.css); a stored tile smaller than its minimum is grown by
 * `sanitizeLayout`.
 */
const COARSE_WIDGETS: Record<WidgetId, WidgetSpec> = {
  weather: {
    label: 'Weather',
    minW: 8,
    minH: 2,
    align: 'start',
    big: { x: 0, y: 0, w: 6, h: 2 },
    small: { x: 0, y: 0, w: 4, h: 2 },
  },
  links: {
    label: 'Quick links',
    minW: 14,
    minH: 3,
    align: 'end',
    big: { x: 7, y: 0, w: 11, h: 2 },
    small: { x: 4, y: 0, w: 7, h: 2 },
  },
  spotify: {
    label: 'Spotify controls',
    minW: 5,
    minH: 2,
    align: 'start',
    big: { x: 18, y: 0, w: 9, h: 2 },
    small: { x: 11, y: 0, w: 5, h: 2 },
  },
  clock: {
    label: 'Clock and greeting',
    minW: 10,
    minH: 3,
    align: 'center',
    big: { x: 8, y: 4, w: 16, h: 6 },
    small: { x: 2, y: 2, w: 12, h: 4 },
  },
  finance: {
    label: 'Finance',
    minW: 6,
    minH: 5,
    align: 'center',
    big: { x: 1, y: 4, w: 7, h: 9 },
    small: { x: 11, y: 13, w: 5, h: 4 },
  },
  focus: {
    label: 'Main focus',
    minW: 14,
    minH: 3,
    align: 'center',
    big: { x: 8, y: 10, w: 16, h: 4 },
    small: { x: 2, y: 6, w: 12, h: 4 },
  },
  quote: {
    label: 'Quote',
    minW: 14,
    minH: 4,
    align: 'center',
    big: { x: 8, y: 15, w: 16, h: 3 },
    small: { x: 2, y: 10, w: 12, h: 3 },
  },
  player: {
    label: 'Spotify player',
    minW: 4,
    minH: 4,
    align: 'start',
    // Small like the settings button; grows on hover to a compact card, opens to the full player (#647).
    // Size modes are in this grid's own cells, not the coarse ones.
    big: { x: 0, y: 14, w: 2, h: 2, m: PLAYER_MODES },
    small: { x: 0, y: 14, w: 2, h: 2, m: PLAYER_MODES },
  },
  search: {
    label: 'Search',
    minW: 14,
    minH: 2,
    align: 'center',
    big: { x: 8, y: 2, w: 16, h: 2 },
    small: { x: 2, y: 2, w: 12, h: 2 },
  },
  todo: {
    label: 'Tasks',
    minW: 12,
    minH: 6,
    align: 'center',
    big: { x: 24, y: 3, w: 8, h: 7 },
    small: { x: 10, y: 8, w: 6, h: 6 },
  },
  calendar: {
    label: 'Calendar',
    minW: 12,
    minH: 6,
    align: 'center',
    big: { x: 24, y: 10, w: 8, h: 6 },
    small: { x: 0, y: 8, w: 6, h: 6 },
  },
  history: {
    label: 'Recently visited',
    minW: 12,
    minH: 6,
    align: 'center',
    big: { x: 24, y: 3, w: 8, h: 7 },
    small: { x: 10, y: 8, w: 6, h: 6 },
  },
  toptracks: {
    label: 'Spotify top tracks',
    minW: 12,
    minH: 6,
    align: 'center',
    big: { x: 24, y: 10, w: 8, h: 6 },
    small: { x: 0, y: 8, w: 6, h: 6 },
  },
  gmail: {
    label: 'Gmail',
    minW: 12,
    minH: 6,
    align: 'center',
    big: { x: 24, y: 3, w: 8, h: 7 },
    small: { x: 10, y: 8, w: 6, h: 6 },
  },
  github: {
    label: 'GitHub',
    minW: 12,
    minH: 6,
    align: 'center',
    big: { x: 24, y: 10, w: 8, h: 6 },
    small: { x: 0, y: 8, w: 6, h: 6 },
  },
};

const finePlace = (p: Place): Place => ({ ...p, x: fine(p.x), y: fine(p.y), w: fine(p.w), h: fine(p.h) });

/**
 * Each widget's spec in this grid's cells. Places are written in the coarse grid's cells and
 * expanded; minimums are written in this grid's own cells (half what they were on screen),
 * because content now sizes itself to its tile.
 */
export const WIDGETS = Object.fromEntries(
  Object.entries(COARSE_WIDGETS).map(([id, w]) => [id, { ...w, big: finePlace(w.big), small: finePlace(w.small) }]),
) as Record<WidgetId, WidgetSpec>;

export const BIG_COLS = GRID.cols;
export const SMALL_COLS = GRID.smallCols;
export const GRID_GAP = GRID.gap;
export const GRID_PADDING = GRID.padding;

/**
 * The composed default for a new or reset page (#662), in the coarse cells `fine()` expands:
 * weather top-left, links and the Spotify pill along the top, a large clock a little above
 * centre with focus and the quote under it, the player
 * small at the bottom-left. Stored layouts are never rewritten to it. Every size is at or over
 * its minimum (dashboard-grid.test.ts), and the Dashboard template is this same layout.
 */
export const COMPOSED_COARSE: GridItem[] = [
  { i: 'weather', x: 0, y: 0, w: 6, h: 2 },
  { i: 'links', x: 7, y: 0, w: 9, h: 2 },
  { i: 'spotify', x: 17, y: 0, w: 8, h: 2 },
  { i: 'clock', x: 8, y: 4, w: 16, h: 5 },
  { i: 'focus', x: 8, y: 10, w: 16, h: 3 },
  { i: 'quote', x: 8, y: 14, w: 16, h: 3 },
];

const composedItem = (i: WidgetId): GridItem => {
  const c = COMPOSED_COARSE.find((g) => g.i === i);
  return c ? { ...c, x: fine(c.x), y: fine(c.y), w: fine(c.w), h: fine(c.h) } : { i, ...WIDGETS[i].big };
};

export const defaultLayout: LayoutSettings = {
  v: 2,
  items: CORE_WIDGET_IDS.map(composedItem),
  small: [],
  template: '',
  pinned: [],
  // Always stored, so putting a layout back (a template's Undo) also puts back "nothing hidden".
  off: [],
};

export interface GridShape {
  cols: number;
  rows: number;
  colWidth: number;
  rowHeight: number;
  small: boolean;
}

const cellSize = (total: number, count: number) => (total - 2 * GRID_PADDING - (count - 1) * GRID_GAP) / count;

/** The wide grid in a window at least `minWidth` wide; the full rows in one at least `minHeight` tall. */
export function gridShape(width: number, height: number): GridShape {
  const small = width < GRID.minWidth;
  const cols = small ? SMALL_COLS : BIG_COLS;
  const rows = height >= GRID.minHeight ? GRID.rows : GRID.smallRows;
  return { cols, rows, colWidth: cellSize(width, cols), rowHeight: Math.max(1, cellSize(height, rows)), small };
}

const inBounds = (p: Place, cols: number, rows: number) =>
  p.x >= 0 && p.y >= 0 && p.x + p.w <= cols && p.y + p.h <= rows;

/** Inside the grid and clear of every tile that is an obstacle: layered tiles are none (#639). */
function fits(place: Place, taken: Place[], cols: number, rows: number): boolean {
  return inBounds(place, cols, rows) && !taken.some((t) => !isLayered(t) && overlaps(place, t));
}

/**
 * The first free spot of this size, reading the grid row by row; null when none.
 * A tile in the way blocks every x up to its right edge, so the scan resumes there.
 */
export function findSpot(w: number, h: number, taken: Place[], cols: number, rows: number): Place | null {
  const solid = taken.filter((t) => !isLayered(t));
  for (let y = 0; y + h <= rows; y++) {
    let x = 0;
    while (x + w <= cols) {
      const spot = { x, y, w, h };
      const hit = solid.find((t) => overlaps(spot, t));
      if (!hit) return spot;
      x = hit.x + hit.w;
    }
  }
  return null;
}

function isItem(value: unknown): value is GridItem {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.i === 'string' &&
    (WIDGET_IDS as readonly string[]).includes(v.i) &&
    ['x', 'y', 'w', 'h'].every((k) => Number.isInteger(v[k]))
  );
}

/** The item's alignment, if it is one we know; anything else is dropped. */
const alignOf = (item: GridItem): { a?: Align; va?: Align; d?: 'row' } => ({
  ...(item.a && ALIGNS.has(item.a) ? { a: item.a } : {}),
  // The vertical default (centre) and the direction default (column) are what an untouched tile does: store nothing for them.
  ...(item.va && ALIGNS.has(item.va) && item.va !== 'center' ? { va: item.va } : {}),
  ...(item.d === 'row' ? { d: 'row' as const } : {}),
});

/** What an item says about itself besides its place: alignment, appearance and layer, cleaned. Carried through every sanitise and placement. */
export const traitsOf = (
  item: GridItem,
): {
  a?: Align;
  va?: Align;
  d?: 'row';
  ap?: ItemAppearance;
  ov?: true;
  z?: number;
  m?: SizeModes;
  lk?: true;
  g?: string;
} => {
  const ap = normaliseAp(item.ap, item.i);
  const m = normaliseModes(item.m);
  const g = cleanGroup(item.g);
  return {
    ...alignOf(item),
    ...(ap ? { ap } : {}),
    ...layerOf(item),
    ...(m ? { m } : {}),
    // Locked and grouped are what an untouched tile is not: store nothing for the defaults.
    ...(isLocked(item) ? { lk: true as const } : {}),
    ...(g ? { g } : {}),
  };
};

/** `id` with this appearance (cleaned; none puts the widget's own look back). */
export function withAppearance(layout: GridItem[], id: WidgetId, ap: ItemAppearance | undefined): GridItem[] {
  return layout.map((g) => {
    if (g.i !== id) return g;
    const clean = normaliseAp(ap, id);
    const next = { ...g, ap: clean };
    if (!clean) delete next.ap;
    return next;
  });
}

/** Where a tile's content sits: the user's choice, else the widget's default. */
export const alignFor = (item: GridItem): Align => alignOf(item).a ?? WIDGETS[item.i].align;

/** Where a tile's content sits down the tile: the user's choice, else the middle (every widget's own look). */
export const valignFor = (item: GridItem): Align => alignOf(item).va ?? 'center';

/** Which way a tile lays its content out: a column unless the user chose a row. */
export const directionFor = (item: GridItem): 'row' | 'col' => alignOf(item).d ?? 'col';

/**
 * A usable layout from anything stored: unknown widgets and duplicates dropped,
 * sizes kept within the widget's minimum and the grid, overlaps resolved by
 * moving the later widget, and every widget present. A widget that cannot be
 * placed at its stored spot goes to its default, then to the first free spot,
 * then shrinks to its minimum; only on a full grid is it left out. Optional
 * widgets are kept only when `pinned` names them.
 */
export function sanitizeLayout(
  stored: unknown,
  cols: number,
  rows: number,
  small = cols === SMALL_COLS,
  pinned: readonly string[] = [],
  hidden: ReadonlySet<string> = NONE,
): GridItem[] {
  const onGrid = new Set<string>([...CORE_WIDGET_IDS, ...pinned.filter(isOptional)].filter((i) => !hidden.has(i)));
  const list = Array.isArray(stored) ? stored.filter(isItem).filter((g) => onGrid.has(g.i)) : [];
  const seen = new Set<string>();
  const wanted: GridItem[] = [];
  for (const item of list) {
    if (seen.has(item.i)) continue;
    seen.add(item.i);
    wanted.push(item);
  }
  for (const i of WIDGET_IDS) {
    if (onGrid.has(i) && !seen.has(i)) wanted.push({ i, ...WIDGETS[i][small ? 'small' : 'big'] });
  }

  const placed: GridItem[] = [];
  for (const item of wanted) {
    const spec = WIDGETS[item.i];
    const w = Math.min(cols, Math.max(spec.minW, item.w));
    const h = Math.min(rows, Math.max(spec.minH, item.h));
    const at = (x: number, y: number) => ({
      x: Math.min(Math.max(0, x), cols - w),
      y: Math.min(Math.max(0, y), rows - h),
      w,
      h,
    });
    const clamped = at(item.x, item.y);
    // An undersized tile (a minimum raised since it was stored, #658) grows in place; if a neighbour
    // is in the way it grows toward the free side (keeping its far edge) before it is moved at all.
    const grown =
      w > item.w || h > item.h
        ? [
            at(item.x + item.w - w, item.y),
            at(item.x, item.y + item.h - h),
            at(item.x + item.w - w, item.y + item.h - h),
          ]
        : [];
    const fallback = WIDGETS[item.i][small ? 'small' : 'big'];
    // A layered tile needs only the grid: it is no obstacle and meets none.
    const place =
      (isLayered(item) ? clamped : undefined) ??
      [clamped, ...grown, fallback].find((p) => fits(p, placed, cols, rows)) ??
      findSpot(w, h, placed, cols, rows) ??
      findSpot(Math.min(cols, spec.minW), Math.min(rows, spec.minH), placed, cols, rows);
    if (place) placed.push({ i: item.i, ...place, ...traitsOf(item) });
  }
  // A group needs two tiles on the grid: one left alone (the rest hidden or unplaceable) is just a tile.
  return dissolveIfBroken(placed);
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Move `id` to `to`. A widget whose spot it lands on, if exactly one, swaps
 * into the moved widget's old spot when it fits there; otherwise the move is
 * refused and null returned.
 */
export function moveWidget(layout: GridItem[], id: WidgetId, to: Place, cols: number, rows: number): GridItem[] | null {
  const moving = layout.find((g) => g.i === id);
  if (!moving || isLocked(moving)) return null;
  const others = layout.filter((g) => g.i !== id);
  if (!inBounds(to, cols, rows)) return null;
  // A layered tile may land anywhere in the grid; and layered tiles are not in the way of the others.
  if (isLayered(moving)) return layout.map((g) => (g.i === id ? { ...g, ...to } : g));
  const hit = others.filter((g) => !isLayered(g) && overlaps(g, to));
  if (hit.length === 0) return layout.map((g) => (g.i === id ? { ...g, ...to } : g));
  if (hit.length > 1) return null;
  const [other] = hit;
  // A locked tile stays where it is: it is no swap target.
  if (isLocked(other)) return null;
  const rest = others.filter((g) => g.i !== other.i);
  // First the other widget takes the moved one's old place at its own size.
  const swapped = { x: moving.x, y: moving.y, w: other.w, h: other.h };
  if (fits(swapped, [...rest, { i: id, ...to }], cols, rows)) {
    return placeTwo(layout, id, to, other.i, swapped);
  }
  // Otherwise the two exchange their cells outright, when each meets the other's minimum.
  const fitsSpec = (w: WidgetId, p: Place) => p.w >= WIDGETS[w].minW && p.h >= WIDGETS[w].minH;
  const mine = { x: moving.x, y: moving.y, w: moving.w, h: moving.h };
  const theirs = { x: other.x, y: other.y, w: other.w, h: other.h };
  if (!fitsSpec(id, theirs) || !fitsSpec(other.i, mine)) return null;
  return placeTwo(layout, id, theirs, other.i, mine);
}

/** The layout with two widgets moved, each to its own place. */
function placeTwo(layout: GridItem[], a: WidgetId, aTo: Place, b: WidgetId, bTo: Place): GridItem[] {
  return layout.map((g) => {
    if (g.i === a) return { ...g, ...aTo };
    if (g.i === b) return { ...g, ...bTo };
    return g;
  });
}

/** Left-to-right coordinates shown right-to-left, and back (the same operation). */
export function mirror(layout: GridItem[], cols: number): GridItem[] {
  const flip: Record<Align, Align> = { start: 'end', center: 'center', end: 'start' };
  // Only the horizontal axis flips: the vertical one and the direction are the same either way.
  return layout.map((g) => ({
    ...g,
    x: cols - g.x - g.w,
    ...(g.a ? { a: flip[g.a] } : {}),
    ...(g.m ? { m: mirrorModes(g.m) } : {}),
  }));
}

/** Layouts are stored in the full grid's rows; a shorter window shows them scaled. */
export const STORED_ROWS = GRID.rows;

function scaleRows(layout: GridItem[], from: number, to: number): GridItem[] {
  if (from === to) return layout;
  // Map both edges, so widgets that touched still touch and none that were apart overlap.
  const edge = (row: number) => Math.round((row * to) / from);
  return layout.map((g) => ({ ...g, y: edge(g.y), h: Math.max(WIDGETS[g.i].minH, edge(g.y + g.h) - edge(g.y)) }));
}

/**
 * What to draw for a window of this shape, from what is stored. Widgets in
 * `hidden` (turned off, or nothing to show) are left out, so the others are
 * placed as if they were not there; their stored places are not touched.
 */
export function layoutFor(stored: LayoutSettings, shape: GridShape, hidden: ReadonlySet<string> = NONE): GridItem[] {
  const source = shape.small ? stored.small : stored.items;
  const pinned = stored.pinned ?? [];
  const base = sanitizeLayout(source, shape.cols, STORED_ROWS, shape.small, pinned, hidden);
  return sanitizeLayout(scaleRows(base, STORED_ROWS, shape.rows), shape.cols, shape.rows, shape.small, pinned, hidden);
}

/**
 * Widgets that are on (not hidden, core or pinned) but have no place on `drawn`, the layout this
 * window shape could draw - a narrow or short window leaves some out (#662).
 */
export function notDrawn(stored: LayoutSettings, drawn: readonly GridItem[], hidden: ReadonlySet<string>): WidgetId[] {
  const on = [...CORE_WIDGET_IDS, ...(stored.pinned ?? []).filter(isOptional)];
  return on.filter((id) => !hidden.has(id) && !drawn.some((g) => g.i === id));
}

/** What a save must carry over untouched: the stored places of hidden widgets, and hidden pins. */
interface Kept {
  items: GridItem[];
  pinned: OptionalWidgetId[];
}

const NOTHING_KEPT: Kept = { items: [], pinned: [] };

export function keptFor(
  stored: LayoutSettings,
  shape: GridShape,
  drawn: readonly GridItem[],
  hidden: ReadonlySet<string>,
  /** Every widget the editor has had on screen: only those can have been removed by the user. */
  seen?: ReadonlySet<string>,
): Kept {
  const source = (shape.small ? stored.small : stored.items) ?? [];
  // Every widget not drawn keeps its place, hidden or not yet known to be:
  // switching one off saves before the setting that hides it has arrived.
  const isDrawn = (i: string) => drawn.some((g) => g.i === i);
  return {
    items: (Array.isArray(source) ? source : []).filter((g) => isItem(g) && !isDrawn(g.i)),
    // A pin this window had no room to draw was not removed: it stays.
    pinned: (stored.pinned ?? []).filter((i) => !isDrawn(i) && (hidden.has(i) || seen?.has(i) === false)),
  };
}

/** Resize `id` in place to `size`; null when it would leave the grid, go under its minimum, or (unless it is layered) cover another widget. */
export function resizeWidget(
  layout: GridItem[],
  id: WidgetId,
  /** `x`, `y` when the left or top side was dragged; the top-left cell stays otherwise. */
  size: { x?: number; y?: number; w: number; h: number },
  cols: number,
  rows: number,
): GridItem[] | null {
  const item = layout.find((g) => g.i === id);
  if (!item || isLocked(item) || size.w < WIDGETS[id].minW || size.h < WIDGETS[id].minH) return null;
  const place = { x: size.x ?? item.x, y: size.y ?? item.y, w: size.w, h: size.h };
  const taken = isLayered(item) ? [] : layout.filter((g) => g.i !== id);
  if (!fits(place, taken, cols, rows)) return null;
  return layout.map((g) => (g.i === id ? { ...g, ...place } : g));
}

/**
 * A floating tile put back in the grid (its layer cleared). A tile that covers others cannot stay where it is,
 * as two solid tiles would share cells: it takes the first free spot of its size. Null when there is none, or
 * when the tile is locked and would have to move.
 */
export function putBackInGrid(layout: GridItem[], id: WidgetId, cols: number, rows: number): GridItem[] | null {
  const item = layout.find((g) => g.i === id);
  if (!item) return null;
  const solid = layout.filter((g) => g.i !== id && !isLayered(g));
  let place: Place = { x: item.x, y: item.y, w: item.w, h: item.h };
  if (!fits(place, solid, cols, rows)) {
    const spot = isLocked(item) ? null : findSpot(item.w, item.h, solid, cols, rows);
    if (!spot) return null;
    place = spot;
  }
  return layout.map((g) => {
    if (g.i !== id) return g;
    const next = { ...g, ...place };
    delete next.ov;
    delete next.z;
    return next;
  });
}

/** The layout without `id` (a group it was in is dissolved if that leaves it short); null when the tile is locked or not there. */
export function removeWidget(layout: GridItem[], id: WidgetId): GridItem[] | null {
  const item = layout.find((g) => g.i === id);
  if (!item || isLocked(item)) return null;
  return dissolveIfBroken(layout.filter((g) => g.i !== id));
}

const samePlace = (a: Place, b: Place) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * A layout drawn at `shape` in the coordinates it is stored in. A window with fewer rows shows
 * rounded places, and rounding them back would nudge every tile on a taller window; so a tile
 * still drawn where its stored (or default) place draws keeps that place exactly.
 */
function toStored(layout: GridItem[], shape: GridShape, stored: LayoutSettings, hidden: ReadonlySet<string>) {
  // Only what is drawn: a core widget missing here is hidden, not to be put back at its default.
  const absent = new Set<string>(CORE_WIDGET_IDS.filter((i) => !layout.some((g) => g.i === i)));
  const pinned = pinnedIn(layout);
  const clean = (items: GridItem[]) => sanitizeLayout(items, shape.cols, STORED_ROWS, shape.small, pinned, absent);
  const scaled = scaleRows(layout, shape.rows, STORED_ROWS);
  if (shape.rows === STORED_ROWS) return clean(scaled);

  const off = new Set<string>([...hidden, ...absent]);
  const keep = new Map<WidgetId, Place>();
  // The stored places first, then the defaults (what Reset puts there).
  const defaults = { ...defaultLayout, pinned: stored.pinned ?? [] };
  const candidates = [
    { from: stored, source: (shape.small ? stored.small : stored.items) ?? [] },
    {
      from: defaults,
      source: sanitizeLayout(
        shape.small ? [] : defaults.items,
        shape.cols,
        STORED_ROWS,
        shape.small,
        defaults.pinned,
        off,
      ),
    },
  ];
  for (const { from, source } of candidates) {
    for (const shown of layoutFor(from, shape, off)) {
      const drawn = layout.find((g) => g.i === shown.i);
      const kept = source.find((g) => g.i === shown.i);
      if (!keep.has(shown.i) && drawn && kept && samePlace(drawn, shown)) {
        keep.set(shown.i, { x: kept.x, y: kept.y, w: kept.w, h: kept.h });
      }
    }
  }
  // Keep as many as still draw the page that was saved; a tile that would not is rounded after all.
  while (keep.size > 0) {
    const items = clean(scaled.map((g) => ({ ...g, ...keep.get(g.i) })));
    const view = layoutFor({ ...stored, items, small: items, pinned }, shape, off);
    const wrong = layout.filter((g) => !view.some((v) => v.i === g.i && samePlace(v, g)));
    if (wrong.length === 0) return items;
    if (!wrong.map((g) => keep.delete(g.i)).includes(true)) break;
  }
  return clean(scaled);
}

/** The optional widgets a drawn layout holds. */
export function pinnedIn(layout: GridItem[]): OptionalWidgetId[] {
  return layout.map((g) => g.i).filter(isOptional);
}

/**
 * Put a widget on the grid: at `remembered` (its last stored place, in stored
 * rows) or else its usual place if free, else the first free spot at that
 * size, else at its minimum. Null when there is no room.
 */
export function placeWidget(
  layout: GridItem[],
  id: WidgetId,
  shape: GridShape,
  remembered?: GridItem,
): GridItem[] | null {
  if (layout.some((g) => g.i === id)) return layout;
  const spec = WIDGETS[id];
  const usual = remembered ?? { i: id, ...spec[shape.small ? 'small' : 'big'] };
  const { cols, rows } = shape;
  const h = Math.max(spec.minH, Math.round((usual.h * rows) / STORED_ROWS));
  const want = { x: usual.x, w: Math.min(cols, usual.w), h, y: Math.round((usual.y * rows) / STORED_ROWS) };
  const place =
    (isLayered(usual) && inBounds(want, cols, rows)) || fits(want, layout, cols, rows)
      ? want
      : (findSpot(want.w, want.h, layout, cols, rows) ?? findSpot(spec.minW, spec.minH, layout, cols, rows));
  return place ? [...layout, { i: id, ...place, ...traitsOf(usual) }] : null;
}

/** An optional widget onto the grid (#599). */
export const pinWidget = (layout: GridItem[], id: OptionalWidgetId, shape: GridShape) => placeWidget(layout, id, shape);

/** How near the middle, in cells, a dropped tile is pulled onto it. */
const SNAP_CELLS = SCALE;

/**
 * A tile dropped near the middle of the grid, put exactly on it. A tile can
 * only be centred when the cells left over split evenly, so an odd one grows
 * by a cell (or, when there is no room for that, shrinks by one, never under
 * the widget's minimum). Each axis is done on its own. `centred` says whether
 * the horizontal snap happened, so the content can be centred with it.
 */
export function snapToCentre(
  id: WidgetId,
  place: Place,
  cols: number,
  rows: number,
  locked = false,
): { place: Place; centred: boolean; middle: boolean }[] {
  // A locked tile stays where it is.
  if (locked) return [];
  const spec = WIDGETS[id];
  const axis = (start: number, size: number, total: number, min: number): number[][] => {
    if (Math.abs(start + size / 2 - total / 2) > SNAP_CELLS) return [];
    const sizes = (total - size) % 2 === 0 ? [size] : [size + 1, size - 1];
    return sizes.filter((n) => n >= min && n <= total).map((n) => [(total - n) / 2, n]);
  };
  const xs = axis(place.x, place.w, cols, spec.minW);
  const ys = axis(place.y, place.h, rows, spec.minH);
  const options: { place: Place; centred: boolean; middle: boolean }[] = [];
  // Both axes first, then each alone, so a refused combination still leaves the other.
  for (const [x, w] of xs)
    for (const [y, h] of ys) options.push({ place: { x, y, w, h }, centred: true, middle: true });
  for (const [x, w] of xs) options.push({ place: { ...place, x, w }, centred: true, middle: false });
  for (const [y, h] of ys) options.push({ place: { ...place, y, h }, centred: false, middle: true });
  return options;
}

/**
 * The settings patch that stores `layout` as the one for windows of this
 * shape. `kept` (keptFor) carries hidden widgets' places through unchanged,
 * last, so a widget coming back gives way to the ones placed since.
 */
export function layoutPatch(
  layout: GridItem[],
  shape: GridShape,
  kept: Kept = NOTHING_KEPT,
  stored: LayoutSettings = defaultLayout,
  hidden: ReadonlySet<string> = NONE,
): Partial<LayoutSettings> {
  const drawn = toStored(layout, shape, stored, hidden);
  const items = [...drawn, ...kept.items.filter((k) => !drawn.some((g) => g.i === k.i))];
  const pinned = [...new Set([...pinnedIn(layout), ...kept.pinned])];
  // Both lists go out with the version, so a layout stored before the finer grid is never half-converted.
  return stampLayout(
    {
      items: shape.small ? stored.items : items,
      small: shape.small ? items : stored.small,
      pinned,
    },
    stored,
  );
}

/**
 * The patch that puts this shape's layout back to the defaults. `off` and `template` are shared by
 * both shapes: hidden core widgets come back and the template badge goes. Widget settings stay.
 */
export function resetPatch(shape: GridShape): Partial<LayoutSettings> {
  const base = { pinned: [], off: [], template: '' };
  return shape.small ? { ...base, small: [] } : { ...base, items: defaultLayout.items };
}

/** "Clock and greeting: column 9, row 5, 16 by 6" - for screen readers, 1-based. */
export function describePlace(g: GridItem): string {
  return `${WIDGETS[g.i].label}: column ${g.x + 1}, row ${g.y + 1}, ${g.w} by ${g.h}`;
}
