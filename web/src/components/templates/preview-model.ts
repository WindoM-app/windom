import type { CSSProperties } from 'react';
import {
  BIG_COLS,
  STORED_ROWS,
  WIDGETS,
  WIDGET_IDS,
  sanitizeLayout,
  type GridItem,
  type SavedTemplate,
  type WidgetId,
} from '../../lib/dashboard-grid';
import { apProps, defaultSurface, type Surface } from '../../lib/grid-engine/appearance';
import { shownInTemplate } from '../../lib/templates';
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
  clock: Pick<Settings['clock'], 'style' | 'weight' | 'showDate' | 'color'>;
  greeting: boolean;
}

/** A template as it is stored, saved or built in. */
export type Drawable = Pick<SavedTemplate, 'items' | 'settings' | 'pinned' | 'off'>;

/** Core widgets with no setting of their own: on the page unless the template turns them off. */
const EXTRAS: readonly WidgetId[] = ['spotify', 'finance', 'player'];

const percent = (n: number, of: number) => `${Math.round((n / of) * 10000) / 100}%`;

function tile(item: Pick<GridItem, 'i' | 'x' | 'y' | 'w' | 'h' | 'ap' | 'z'>): PreviewTile {
  const ap = apProps(item.ap, item.i);
  return {
    id: item.i,
    box: {
      left: percent(item.x, BIG_COLS),
      top: percent(item.y, STORED_ROWS),
      width: percent(item.w, BIG_COLS),
      height: percent(item.h, STORED_ROWS),
    },
    surface: ap['data-surface'] ?? defaultSurface(item.i),
    fx: ap['data-fx'],
    style: item.z ? { ...ap.style, zIndex: item.z } : ap.style,
  };
}

/**
 * What a template would put on the page: the widgets it shows, where, how each
 * looks, and the clock. What a template leaves undecided stays as it is now.
 */
export function templatePreview(template: Drawable, current: Settings): PreviewModel {
  const shown = shownInTemplate(template.settings, template.pinned);
  for (const id of EXTRAS) if (!template.off?.includes(id)) shown.add(id);
  for (const id of template.off ?? []) shown.delete(id);
  const items = sanitizeLayout(template.items, BIG_COLS, STORED_ROWS, false, [...shown]);
  const { style, weight, showDate, color } = { ...current.clock, ...template.settings.clock };
  return {
    tiles: items.filter((g) => shown.has(g.i)).map(tile),
    clock: { style, weight, showDate, color },
    greeting: template.settings.general?.showGreeting ?? current.general.showGreeting,
  };
}

/** A community summary carries places only: drawn with each widget's own look until the template is fetched. */
export function rectsPreview(
  rects: readonly { i: string; x: number; y: number; w: number; h: number }[],
  current: Settings,
): PreviewModel {
  const known = (i: string): i is WidgetId => (WIDGET_IDS as readonly string[]).includes(i);
  const { style, weight, showDate, color } = current.clock;
  return {
    tiles: rects.flatMap((r) => (known(r.i) ? [tile({ ...r, i: r.i })] : [])),
    clock: { style, weight, showDate, color },
    greeting: current.general.showGreeting,
  };
}

/** The names of the widgets a preview draws, for the "Shows" line. */
export const shownLabels = (model: PreviewModel): string[] => model.tiles.map((t) => WIDGETS[t.id].label);
