import type { GridItem } from '../dashboard-grid';
import { cleanGroup, isLocked } from './groups';

/** Which of the edit toolbar's selection buttons apply to what is selected. */
export function selectionActions(chosen: readonly GridItem[]): { canGroup: boolean; canUngroup: boolean } {
  const free = chosen.filter((g) => !isLocked(g));
  const sameGroup = chosen.length > 0 && chosen.every((g) => cleanGroup(g.g) && g.g === chosen[0].g);
  return { canGroup: free.length >= 2 && !sameGroup, canUngroup: chosen.some((g) => cleanGroup(g.g)) };
}

/** What a refused move, resize or removal of a locked tile says. */
export const lockedNotice = (label: string): string => `${label} is locked`;

export interface Hull {
  group: string;
  count: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The cells one box over the members of each group (of two or more) covers. */
export function groupHulls(layout: readonly GridItem[]): Hull[] {
  const by = new Map<string, GridItem[]>();
  for (const g of layout) {
    const id = cleanGroup(g.g);
    if (id) by.set(id, [...(by.get(id) ?? []), g]);
  }
  return [...by]
    .filter(([, m]) => m.length >= 2)
    .map(([group, m]) => {
      const x = Math.min(...m.map((g) => g.x));
      const y = Math.min(...m.map((g) => g.y));
      return {
        group,
        count: m.length,
        x,
        y,
        w: Math.max(...m.map((g) => g.x + g.w)) - x,
        h: Math.max(...m.map((g) => g.y + g.h)) - y,
      };
    });
}
