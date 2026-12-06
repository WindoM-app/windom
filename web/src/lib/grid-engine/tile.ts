import type { CSSProperties } from 'react';
import { directionFor, valignFor, type Align, type GridItem } from '../dashboard-grid';
import { aspectOf, sizeClass } from './size';
import { apProps } from './appearance';
import { isLayered, liftOf, stackIndex } from './layers';
import { modeProps } from './modes';
import { safeInset, safeInsets } from './safe';

/**
 * Everything a tile says about itself, as props for its element. The one place
 * a span of cells becomes CSS: `--span-w` / `--span-h` feed the density unit
 * `--u` (styles/globals/03-grid.css), `data-size` and `data-aspect` feed the
 * tier rules. A layered tile (#639) also says where it is in the stack (`--z`)
 * and, when it covers another tile, how high it floats (`data-lift`, 1..3,
 * with the shadow to match). `items` is the layout the tile is in, so the page
 * and the editor, which both spread this, stack identically.
 */
export function tileProps(
  item: GridItem,
  items: readonly GridItem[],
  align: Align,
  extra: { className?: string; style?: CSSProperties; grid?: { cols: number; rows: number } } = {},
) {
  const { style: modeStyle, ...modeAttrs } = modeProps(item, extra.grid);
  const lift = liftOf(item, items);
  // A tile that floats over another casts its shadow: the user's, or a medium one.
  const { style: apStyle, ...apAttrs } = apProps(lift ? { ...item.ap, sh: lift } : item.ap, item.i);
  const rr = Number((apStyle as Record<string, string | undefined>)['--ap-rr'] ?? 0);
  const side = safeInsets(item.w, item.h, rr);
  const layer: Record<string, number> = isLayered(item) ? { '--z': stackIndex(item, items) } : {};
  return {
    ...apAttrs,
    ...modeAttrs,
    ...(lift ? { 'data-lift': lift } : {}),
    className: `grid-tile grid-tile-${item.i}${extra.className ? ` ${extra.className}` : ''}`,
    'data-align': align,
    'data-valign': valignFor(item),
    'data-dir': directionFor(item),
    'data-size': sizeClass(item.w, item.h),
    'data-aspect': aspectOf(item.w, item.h),
    style: {
      '--span-w': item.w,
      '--span-h': item.h,
      '--safe-c': safeInset(item.w, item.h, rr),
      '--safe-cx': side.x,
      '--safe-cy': side.y,
      ...layer,
      ...apStyle,
      ...modeStyle,
      ...extra.style,
    } as CSSProperties,
  };
}
