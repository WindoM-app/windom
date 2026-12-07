import type { GridItem, LayoutSettings, SavedTemplate } from '../dashboard-grid';
import { SCALE } from './spec';

/** Layouts at this version are in the finer grid's coordinates. */
export const LAYOUT_VERSION = 2;

/** Items of the first grid (v1) as items of this one: every edge moves out by SCALE, so nothing starts or stops overlapping. */
export const scaleItems = (items: readonly GridItem[]): GridItem[] =>
  items.map((g) => ({ ...g, x: g.x * SCALE, y: g.y * SCALE, w: g.w * SCALE, h: g.h * SCALE }));

/** A version this client does not know: written by a newer one, so its places are not ours to scale or draw. */
export const isNewerVersion = (v: number | undefined): boolean => typeof v === 'number' && v > LAYOUT_VERSION;

/** A short checksum of a list of places (FNV-1a over its JSON): enough to tell "unchanged" from "rewritten by another client". */
export function sumOf(items: readonly GridItem[]): string {
  let h = 0x811c9dc5;
  const text = JSON.stringify(items);
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * A layout patch as it must be stored: the version, both lists (from the patch, else `stored`), and their
 * checksums. A client from before the finer grid spreads what is stored over its own edit and so keeps
 * `v: 2` while writing old-grid places into one list; the sums are how the next v2 client sees which.
 */
export function stampLayout(patch: Partial<LayoutSettings>, stored: LayoutSettings): Partial<LayoutSettings> {
  const items = patch.items ?? stored.items;
  const small = patch.small ?? stored.small;
  return { ...patch, v: LAYOUT_VERSION, items, small, chk: { items: sumOf(items), small: sumOf(small) } };
}

/**
 * The layout in the current grid's coordinates; one already there comes back as it is.
 * A layout from a NEWER client is not scaled (its coordinates may mean anything): it is drawn as the
 * defaults, keeping its version, `pinned`, `off` and template, and storage is left alone until the user edits.
 */
export function migrateLayout(layout: LayoutSettings): LayoutSettings {
  if (layout.v === LAYOUT_VERSION) return fromOlderEdit(layout);
  if (isNewerVersion(layout.v)) return { ...layout, items: [], small: [] };
  return {
    ...layout,
    v: LAYOUT_VERSION,
    items: scaleItems(Array.isArray(layout.items) ? layout.items : []),
    small: scaleItems(Array.isArray(layout.small) ? layout.small : []),
  };
}

/**
 * A v2 layout whose list no longer matches the checksum written with it was edited by a client that did
 * not know v2: that list is in the old grid and is scaled. No checksum (written before they existed) is trusted.
 */
function fromOlderEdit(layout: LayoutSettings): LayoutSettings {
  const { chk } = layout;
  if (!chk) return layout;
  const items = Array.isArray(layout.items) ? layout.items : [];
  const small = Array.isArray(layout.small) ? layout.small : [];
  const itemsOld = chk.items !== undefined && chk.items !== sumOf(items);
  const smallOld = chk.small !== undefined && chk.small !== sumOf(small);
  if (!itemsOld && !smallOld) return layout;
  return {
    ...layout,
    items: itemsOld ? scaleItems(items) : layout.items,
    small: smallOld ? scaleItems(small) : layout.small,
  };
}

/** A saved template in the current grid's coordinates (those saved before carry no version; a newer client's come back as they are, and the gallery does not offer them). */
export function migrateTemplate(template: SavedTemplate): SavedTemplate {
  if (template.v === LAYOUT_VERSION || isNewerVersion(template.v)) return template;
  return { ...template, v: LAYOUT_VERSION, items: scaleItems(Array.isArray(template.items) ? template.items : []) };
}
