import type { GridItem, LayoutSettings, SavedTemplate } from '../dashboard-grid';
import { SCALE } from './spec';

/** Layouts at this version are in the finer grid's coordinates. */
export const LAYOUT_VERSION = 2;

/** Items of the first grid (v1) as items of this one: every edge moves out by SCALE, so nothing starts or stops overlapping. */
export const scaleItems = (items: readonly GridItem[]): GridItem[] =>
  items.map((g) => ({ ...g, x: g.x * SCALE, y: g.y * SCALE, w: g.w * SCALE, h: g.h * SCALE }));

/** A version this client does not know: written by a newer one, so its places are not ours to scale or draw. */
export const isNewerVersion = (v: number | undefined): boolean => typeof v === 'number' && v > LAYOUT_VERSION;

/**
 * A layout patch as it must be stored: the version and both lists (from the patch, else `stored`), so a
 * layout is never half-converted. `chk` is cleared: 1.14.0 stored checksums there and compared them with
 * `JSON.stringify` of what came back, but chrome.storage returns object keys sorted, so every saved
 * layout failed the check on reload and was doubled. Coordinates are only ever converted by `v`.
 */
export function stampLayout(patch: Partial<LayoutSettings>, stored: LayoutSettings): Partial<LayoutSettings> {
  const items = patch.items ?? stored.items;
  const small = patch.small ?? stored.small;
  return { ...patch, v: LAYOUT_VERSION, items, small, chk: undefined };
}

/**
 * The layout in the current grid's coordinates; one already there comes back as it is.
 * A layout from a NEWER client is not scaled (its coordinates may mean anything): it is drawn as the
 * defaults, keeping its version, `pinned`, `off` and template, and storage is left alone until the user edits.
 */
export function migrateLayout(layout: LayoutSettings): LayoutSettings {
  if (layout.v === LAYOUT_VERSION) return layout;
  if (isNewerVersion(layout.v)) return { ...layout, items: [], small: [] };
  return {
    ...layout,
    v: LAYOUT_VERSION,
    items: scaleItems(Array.isArray(layout.items) ? layout.items : []),
    small: scaleItems(Array.isArray(layout.small) ? layout.small : []),
  };
}

/** A saved template in the current grid's coordinates (those saved before carry no version; a newer client's come back as they are, and the gallery does not offer them). */
export function migrateTemplate(template: SavedTemplate): SavedTemplate {
  if (template.v === LAYOUT_VERSION || isNewerVersion(template.v)) return template;
  return {
    ...template,
    v: LAYOUT_VERSION,
    items: scaleItems(Array.isArray(template.items) ? template.items : []),
    ...(Array.isArray(template.small) ? { small: scaleItems(template.small) } : {}),
  };
}
