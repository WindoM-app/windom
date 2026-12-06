import type { CSSProperties } from 'react';
import type { Align, GridItem } from '../dashboard-grid';
import { aspectOf, sizeClass } from './size';
import { apProps } from './appearance';

/**
 * Everything a tile says about itself, as props for its element. The one place
 * a span of cells becomes CSS: `--span-w` / `--span-h` feed the density unit
 * `--u` (styles/globals/03-grid.css), `data-size` and `data-aspect` feed the
 * tier rules. Both the page and the editor spread this, so a widget looks the
 * same in each.
 */
export function tileProps(item: GridItem, align: Align, extra: { className?: string; style?: CSSProperties } = {}) {
  const { style: apStyle, ...apAttrs } = apProps(item.ap, item.i);
  return {
    ...apAttrs,
    className: `grid-tile grid-tile-${item.i}${extra.className ? ` ${extra.className}` : ''}`,
    'data-align': align,
    'data-size': sizeClass(item.w, item.h),
    'data-aspect': aspectOf(item.w, item.h),
    style: { '--span-w': item.w, '--span-h': item.h, ...apStyle, ...extra.style } as CSSProperties,
  };
}
