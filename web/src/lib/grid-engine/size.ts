/**
 * How big a tile is, in words. Widgets never measure themselves: the engine
 * turns a span of cells into a tier, and CSS reads the tier (`data-size`).
 */
export type SizeClass = 'xs' | 's' | 'm' | 'l' | 'xl';
export type Aspect = 'wide' | 'tall' | 'square';

/** Largest area, in cells, of each tier; anything above `l` is `xl`. */
const TIERS: readonly [SizeClass, number][] = [
  ['xs', 2],
  ['s', 6],
  ['m', 20],
  ['l', 64],
];

export function sizeClass(w: number, h: number): SizeClass {
  const area = w * h;
  return TIERS.find(([, max]) => area <= max)?.[0] ?? 'xl';
}

export function aspectOf(w: number, h: number): Aspect {
  if (w > h) return 'wide';
  return w < h ? 'tall' : 'square';
}
