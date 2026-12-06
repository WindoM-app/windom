import type { GridItem, LayoutSettings, SavedTemplate } from '../dashboard-grid';
import { SCALE } from './spec';

/** Layouts at this version are in the finer grid's coordinates. */
export const LAYOUT_VERSION = 2;

/** Items of the first grid (v1) as items of this one: every edge moves out by SCALE, so nothing starts or stops overlapping. */
export const scaleItems = (items: readonly GridItem[]): GridItem[] =>
  items.map((g) => ({ ...g, x: g.x * SCALE, y: g.y * SCALE, w: g.w * SCALE, h: g.h * SCALE }));

/** The layout in the current grid's coordinates; one already there comes back as it is. */
export function migrateLayout(layout: LayoutSettings): LayoutSettings {
  if (layout.v === LAYOUT_VERSION) return layout;
  return {
    ...layout,
    v: LAYOUT_VERSION,
    items: scaleItems(Array.isArray(layout.items) ? layout.items : []),
    small: scaleItems(Array.isArray(layout.small) ? layout.small : []),
  };
}

/** A saved template in the current grid's coordinates (those saved before carry no version). */
export function migrateTemplate(template: SavedTemplate): SavedTemplate {
  if (template.v === LAYOUT_VERSION) return template;
  return { ...template, v: LAYOUT_VERSION, items: scaleItems(template.items) };
}
