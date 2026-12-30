import type { CSSProperties } from 'react';
import {
  BIG_COLS,
  SMALL_COLS,
  STORED_ROWS,
  WIDGETS,
  WIDGET_IDS,
  layoutFor,
  sanitizeLayout,
  type GridItem,
  type SavedTemplate,
  type WidgetId,
} from '../../lib/dashboard-grid';
import { apProps, defaultSurface, type Surface } from '../../lib/grid-engine/appearance';
import { migrateLayout } from '../../lib/grid-engine/migrate';
import { GRID } from '../../lib/grid-engine/spec';
import type { SpotifySource } from '../../lib/spotify-source';
import { shownInTemplate, templateValues } from '../../lib/templates';
import { hiddenWidgets } from '../../lib/widget-visibility';
import { formatClock, formatDate } from '../../utils/time';
import type { Settings } from '../../types/settings';

interface PreviewTile {
  id: WidgetId;
  box: { left: string; top: string; width: string; height: string };
  surface: Surface;
  /** The effects of the tile's appearance, space separated. */
  fx?: string;
  style: CSSProperties;
}

export interface PreviewModel {
  tiles: PreviewTile[];
  clock: Pick<Settings['clock'], 'style' | 'weight' | 'showDate' | 'color'> & {
    /** The clock's size on the real page, as a percent of its tile's width. */
    room?: number;
    /** The time and date as this page formats them; sample ones otherwise. */
    time?: string;
    ampm?: string;
    date?: string;
  };
  greeting: boolean;
  /** Drawn as a narrow window. */
  narrow?: boolean;
}

/** A template as it is stored, saved or built in. */
export type Drawable = Pick<SavedTemplate, 'items' | 'settings' | 'pinned' | 'off'>;

/** Core widgets with no setting of their own: on the page unless the template turns them off. */
const EXTRAS: readonly WidgetId[] = ['spotify', 'finance', 'player'];

const percent = (n: number, of: number) => `${Math.round((n / of) * 10000) / 100}%`;

/** The window a narrow preview stands for. */
const NARROW_WIDTH = Math.round(GRID.minWidth * 0.8);

function tile(item: Pick<GridItem, 'i' | 'x' | 'y' | 'w' | 'h' | 'ap' | 'z'>, cols: number = BIG_COLS): PreviewTile {
  const ap = apProps(item.ap, item.i);
  return {
    id: item.i,
    box: {
      left: percent(item.x, cols),
      top: percent(item.y, STORED_ROWS),
      width: percent(item.w, cols),
      height: percent(item.h, STORED_ROWS),
    },
    surface: ap['data-surface'] ?? defaultSurface(item.i),
    fx: ap['data-fx'],
    style: item.z ? { ...ap.style, zIndex: item.z } : ap.style,
  };
}

/** The clock as a preview draws it: `size` px of a window this wide, measured against the clock's tile. */
function clockOf(
  clock: Pick<Settings['clock'], 'style' | 'weight' | 'showDate' | 'color' | 'size'>,
  tiles: PreviewTile[],
  windowWidth: number,
): PreviewModel['clock'] {
  const { style, weight, showDate, color, size } = clock;
  const width = Number.parseFloat(tiles.find((t) => t.id === 'clock')?.box.width ?? '');
  const room = width ? Math.round((size / Math.max(1, windowWidth)) * (10000 / width) * 100) / 100 : undefined;
  return { style, weight, showDate, color, room };
}

/**
 * What a template would put on the page: the widgets it shows, where, how each looks, and the
 * clock - the same values applying it writes (templateValues). What it leaves undecided (the
 * greeting, a tasks or history list switched off) stays as it is now.
 */
export function templatePreview(template: Drawable, current: Settings): PreviewModel {
  const values = templateValues(template.settings);
  const shown = shownInTemplate(values, template.pinned);
  for (const id of EXTRAS) if (!template.off?.includes(id)) shown.add(id);
  for (const id of template.off ?? []) shown.delete(id);
  if (!current.general.showTodo) shown.delete('todo');
  if (!current.general.showHistory) shown.delete('history');
  const items = sanitizeLayout(template.items, BIG_COLS, STORED_ROWS, false, [...shown]);
  const tiles = items.filter((g) => shown.has(g.i)).map((g) => tile(g));
  return {
    tiles,
    clock: clockOf(values.clock, tiles, window.innerWidth),
    greeting: values.general?.showGreeting ?? current.general.showGreeting,
  };
}

/** A fixed late evening, so 12 and 24 hour clocks, seconds and date formats all read differently. */
const SAMPLE = new Date(2026, 11, 7, 21, 8, 36);

/** The page these settings make, in a wide or a narrow window: exactly the widgets it would show. */
export function pagePreview(
  settings: Settings,
  {
    narrow,
    spotifySource,
    hasEmbedItem,
  }: { narrow: boolean; spotifySource: SpotifySource | null; hasEmbedItem: boolean },
): PreviewModel {
  const hidden = hiddenWidgets({ settings, spotifySource, hasEmbedItem, off: settings.layout.off ?? [] });
  const cols = narrow ? SMALL_COLS : BIG_COLS;
  const shape = { cols, rows: STORED_ROWS, small: narrow, colWidth: 0, rowHeight: 0 };
  const tiles = layoutFor(migrateLayout(settings.layout), shape, new Set(hidden.keys())).map((g) => tile(g, cols));
  const { timeFormat, showSeconds, leadingZero, dateFormat } = settings.clock;
  return {
    tiles,
    narrow,
    clock: {
      ...clockOf(settings.clock, tiles, narrow ? NARROW_WIDTH : window.innerWidth),
      ...formatClock(SAMPLE, timeFormat === '24h', showSeconds, leadingZero),
      date: formatDate(SAMPLE, dateFormat),
    },
    greeting: settings.general.showGreeting,
  };
}

/** A community summary carries places only: drawn with each widget's own look until the template is fetched. */
export function rectsPreview(
  rects: readonly { i: string; x: number; y: number; w: number; h: number }[],
  current: Settings,
): PreviewModel {
  const known = (i: string): i is WidgetId => (WIDGET_IDS as readonly string[]).includes(i);
  const tiles = rects.flatMap((r) => (known(r.i) ? [tile({ ...r, i: r.i })] : []));
  return {
    tiles,
    clock: clockOf(templateValues({}).clock, tiles, window.innerWidth),
    greeting: current.general.showGreeting,
  };
}

/** The names of the widgets a preview draws, for the "Shows" line. */
export const shownLabels = (model: PreviewModel): string[] => model.tiles.map((t) => WIDGETS[t.id].label);
