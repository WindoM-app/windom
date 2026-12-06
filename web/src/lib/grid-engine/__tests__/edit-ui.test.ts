import { describe, expect, it } from 'vitest';
import type { GridItem } from '../../dashboard-grid';
import { groupHulls, lockedNotice, selectionActions } from '../edit-ui';

const t = (i: GridItem['i'], x: number, y: number, extra: Partial<GridItem> = {}): GridItem => ({
  i,
  x,
  y,
  w: 4,
  h: 3,
  ...extra,
});

describe('selectionActions', () => {
  it('offers nothing for an empty or single selection', () => {
    expect(selectionActions([])).toEqual({ canGroup: false, canUngroup: false });
    expect(selectionActions([t('quote', 0, 0)])).toEqual({ canGroup: false, canUngroup: false });
  });
  it('offers Group for two or more unlocked tiles', () => {
    expect(selectionActions([t('quote', 0, 0), t('focus', 5, 0)]).canGroup).toBe(true);
  });
  it('does not count locked tiles', () => {
    expect(selectionActions([t('quote', 0, 0, { lk: true }), t('focus', 5, 0)]).canGroup).toBe(false);
  });
  it('offers Ungroup, not Group, for a whole group', () => {
    const grouped = [t('quote', 0, 0, { g: 'g1' }), t('focus', 5, 0, { g: 'g1' })];
    expect(selectionActions(grouped)).toEqual({ canGroup: false, canUngroup: true });
  });
  it('offers both for a group plus another tile', () => {
    const sel = [t('quote', 0, 0, { g: 'g1' }), t('focus', 5, 0, { g: 'g1' }), t('weather', 9, 0)];
    expect(selectionActions(sel)).toEqual({ canGroup: true, canUngroup: true });
  });
});

describe('lockedNotice', () => {
  it('names the tile', () => expect(lockedNotice('Weather')).toBe('Weather is locked'));
});

describe('groupHulls', () => {
  it('boxes the members of a group and skips loners', () => {
    const l = [
      t('quote', 2, 1, { g: 'g1' }),
      t('focus', 8, 4, { g: 'g1' }),
      t('weather', 0, 0, { g: 'g2' }),
      t('links', 20, 20),
    ];
    expect(groupHulls(l)).toEqual([{ group: 'g1', count: 2, x: 2, y: 1, w: 10, h: 6 }]);
  });
});
