import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  STORED_ROWS,
  WIDGETS,
  gridShape,
  layoutPatch,
  mirror,
  moveWidget,
  removeWidget,
  resizeWidget,
  sanitizeLayout,
  snapToCentre,
  withAppearance,
  type GridItem,
} from '../../dashboard-grid';
import { migrateLayout } from '../migrate';
import {
  GROUP_ID_MAX,
  cleanGroup,
  dissolveIfBroken,
  groupItems,
  membersOf,
  moveGroup,
  resizeGroup,
  setLock,
  ungroup,
} from '../groups';

const COLS = BIG_COLS;
const ROWS = STORED_ROWS;
const quote = { i: 'quote' as const, x: 10, y: 20, w: 12, h: 4 };
const focus = { i: 'focus' as const, x: 10, y: 26, w: 20, h: 6 };
const clock = { i: 'clock' as const, x: 40, y: 4, w: 12, h: 6 };
const base: GridItem[] = [quote, focus, clock];

/** A small seeded generator, so a failure repeats. */
function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

const overlap = (a: GridItem, b: GridItem) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('grouping', () => {
  it('needs two tiles, gives them one id, and membersOf reads it back', () => {
    expect(groupItems(base, ['quote'])).toBeNull();
    expect(groupItems(base, ['quote', 'quote'])).toBeNull();
    const grouped = groupItems(base, ['quote', 'focus'])!;
    expect(grouped.filter((g) => g.g === 'g1').map((g) => g.i)).toEqual(['quote', 'focus']);
    expect(membersOf(grouped, 'focus').map((g) => g.i)).toEqual(['quote', 'focus']);
    expect(membersOf(grouped, 'clock').map((g) => g.i)).toEqual(['clock']);
    expect(membersOf(grouped, 'weather')).toEqual([]);
  });

  it('ungroup takes the whole group apart and stores nothing', () => {
    const grouped = groupItems(base, ['quote', 'focus'])!;
    expect(ungroup(grouped, 'quote')).toEqual(base);
  });

  it('dissolves a group left with fewer than two tiles', () => {
    const grouped = groupItems(base, ['quote', 'focus'])!;
    expect(dissolveIfBroken(grouped)).toBe(grouped);
    expect(dissolveIfBroken(grouped.filter((g) => g.i !== 'focus'))).toEqual([quote, clock]);
    expect(removeWidget(grouped, 'focus')).toEqual([quote, clock]);
    // Regrouping one member elsewhere leaves the old group short, so it goes.
    const again = groupItems(grouped, ['quote', 'clock'])!;
    expect(again.find((g) => g.i === 'focus')!.g).toBeUndefined();
    expect(again.find((g) => g.i === 'quote')!.g).toBe('g2');
  });

  it('a group id must be a string of 1 to 8 characters', () => {
    expect(cleanGroup('abcdefgh')).toBe('abcdefgh');
    expect(cleanGroup('abcdefghi')).toBeUndefined();
    expect(cleanGroup('')).toBeUndefined();
    expect(cleanGroup(3)).toBeUndefined();
    expect(GROUP_ID_MAX).toBe(8);
  });
});

describe('moveGroup', () => {
  const grouped = groupItems(base, ['quote', 'focus'])!;

  it('moves every member by the same cells and keeps the shape', () => {
    const next = moveGroup(grouped, 'quote', { dx: 3, dy: -2 }, COLS, ROWS)!;
    expect(next.find((g) => g.i === 'quote')).toMatchObject({ x: 13, y: 18 });
    expect(next.find((g) => g.i === 'focus')).toMatchObject({ x: 13, y: 24, w: 20, h: 6 });
    expect(next.find((g) => g.i === 'clock')).toEqual(clock);
  });

  it('refuses a move that puts any member outside the grid, or on a tile outside the group', () => {
    expect(moveGroup(grouped, 'quote', { dx: -11, dy: 0 }, COLS, ROWS)).toBeNull();
    expect(moveGroup(grouped, 'quote', { dx: 0, dy: 5 }, COLS, ROWS)).toBeNull();
    expect(moveGroup(grouped, 'quote', { dx: 30, dy: -16 }, COLS, ROWS)).toBeNull();
  });

  it('lets a floating member pass over another tile', () => {
    const floating = grouped.map((g) => (g.i === 'quote' ? { ...g, ov: true } : g));
    // The floating quote may cover the clock; the focus tile may not.
    expect(moveGroup(grouped, 'quote', { dx: 30, dy: -16 }, COLS, ROWS)).toBeNull();
    expect(moveGroup(floating, 'quote', { dx: 30, dy: -16 }, COLS, ROWS)).not.toBeNull();
    expect(moveGroup(floating, 'quote', { dx: 0, dy: 0 }, COLS, ROWS)).not.toBeNull();
  });

  it('a random walk keeps the group inside the grid, non-overlapping and the same shape', () => {
    const next = rng(7);
    let layout = grouped;
    for (let n = 0; n < 300; n++) {
      const delta = { dx: Math.floor(next() * 9) - 4, dy: Math.floor(next() * 9) - 4 };
      const moved = moveGroup(layout, 'focus', delta, COLS, ROWS);
      if (!moved) continue;
      const [a, b] = [moved.find((g) => g.i === 'quote')!, moved.find((g) => g.i === 'focus')!];
      expect([b.x - a.x, b.y - a.y, a.w, a.h, b.w, b.h]).toEqual([0, 6, 12, 4, 20, 6]);
      for (const g of moved) {
        expect(g.x).toBeGreaterThanOrEqual(0);
        expect(g.y).toBeGreaterThanOrEqual(0);
        expect(g.x + g.w).toBeLessThanOrEqual(COLS);
        expect(g.y + g.h).toBeLessThanOrEqual(ROWS);
      }
      for (const g of moved) for (const o of moved) if (g !== o) expect(overlap(g, o)).toBe(false);
      layout = moved;
    }
  });
});

describe('resizeGroup', () => {
  const pair: GridItem[] = [
    { i: 'quote', x: 10, y: 10, w: 12, h: 4 },
    { i: 'focus', x: 22, y: 10, w: 20, h: 6 },
  ];
  const grouped = groupItems(pair, ['quote', 'focus'])!;

  it('scales every member about the top-left corner', () => {
    const next = resizeGroup(grouped, 'quote', { w: 18, h: 6 }, COLS, ROWS)!;
    expect(next.find((g) => g.i === 'quote')).toMatchObject({ x: 10, y: 10, w: 18, h: 6 });
    expect(next.find((g) => g.i === 'focus')).toMatchObject({ x: 28, y: 10, w: 30, h: 9 });
  });

  it('refuses when rounding would distort the shape', () => {
    expect(resizeGroup(grouped, 'quote', { w: 13, h: 4 }, COLS, ROWS)).toBeNull();
  });

  it('refuses when any member would go under its minimum', () => {
    expect(resizeGroup(grouped, 'focus', { w: 5, h: 3 }, COLS, ROWS)).toBeNull();
  });

  it('refuses growth out of the grid or onto another tile', () => {
    expect(resizeGroup(grouped, 'quote', { w: 60, h: 4 }, COLS, ROWS)).toBeNull();
    const blocked = [...grouped, { i: 'clock' as const, x: 28, y: 10, w: 12, h: 6 }];
    expect(resizeGroup(blocked, 'quote', { w: 18, h: 6 }, COLS, ROWS)).toBeNull();
  });

  it('every accepted resize in a random walk keeps proportions', () => {
    const next = rng(11);
    let accepted = 0;
    for (let n = 0; n < 400; n++) {
      const size = { w: 2 + Math.floor(next() * 30), h: 2 + Math.floor(next() * 12) };
      const out = resizeGroup(grouped, 'quote', size, COLS, ROWS);
      if (!out) continue;
      accepted++;
      const [a, b] = [out.find((g) => g.i === 'quote')!, out.find((g) => g.i === 'focus')!];
      expect(a.w * 20).toBe(b.w * 12);
      expect(a.h * 6).toBe(b.h * 4);
      expect(b.x - a.x).toBe(a.w);
      for (const g of out) {
        expect(g.w).toBeGreaterThanOrEqual(WIDGETS[g.i].minW);
        expect(g.x + g.w).toBeLessThanOrEqual(COLS);
        expect(g.y + g.h).toBeLessThanOrEqual(ROWS);
      }
    }
    expect(accepted).toBeGreaterThan(0);
  });
});

describe('lock', () => {
  const locked = setLock(base, ['quote'], true);

  it('setLock stores true, and nothing when unlocked', () => {
    expect(locked.find((g) => g.i === 'quote')!.lk).toBe(true);
    expect(setLock(locked, ['quote'], false)).toEqual(base);
  });

  it('a locked tile is not moved, resized, removed or centred', () => {
    expect(moveWidget(locked, 'quote', { ...quote, x: 11 }, COLS, ROWS)).toBeNull();
    expect(resizeWidget(locked, 'quote', { w: 13, h: 4 }, COLS, ROWS)).toBeNull();
    expect(removeWidget(locked, 'quote')).toBeNull();
    expect(snapToCentre('quote', { ...quote, x: 26 }, COLS, ROWS, true)).toEqual([]);
    expect(snapToCentre('quote', { ...quote, x: 26 }, COLS, ROWS).length).toBeGreaterThan(0);
  });

  it('a locked tile is no swap target', () => {
    const two: GridItem[] = [
      { i: 'quote', x: 0, y: 20, w: 12, h: 4 },
      { i: 'focus', x: 12, y: 20, w: 12, h: 4, lk: true },
    ];
    const onto = { x: 12, y: 20, w: 12, h: 4 };
    expect(moveWidget(two, 'quote', onto, COLS, ROWS)).toBeNull();
    expect(moveWidget(setLock(two, ['focus'], false), 'quote', onto, COLS, ROWS)).not.toBeNull();
  });

  it('a group with a locked member does not move or resize', () => {
    const grouped = setLock(groupItems(base, ['quote', 'focus'])!, ['focus'], true);
    expect(moveGroup(grouped, 'quote', { dx: 1, dy: 0 }, COLS, ROWS)).toBeNull();
    expect(resizeGroup(grouped, 'quote', { w: 24, h: 8 }, COLS, ROWS)).toBeNull();
  });
});

describe('lk and g travel through the layout rules', () => {
  const shape = gridShape(1920, 1200);
  const marked: GridItem[] = [
    { ...quote, lk: true, g: 'abc' },
    { ...focus, g: 'abc' },
    { ...clock, lk: false as unknown as true },
  ];

  it('sanitize keeps them, drops falsy and over-long values, and dissolves a lone group', () => {
    const out = sanitizeLayout(marked, COLS, ROWS);
    expect(out.find((g) => g.i === 'quote')).toMatchObject({ lk: true, g: 'abc' });
    expect(out.find((g) => g.i === 'focus')!.g).toBe('abc');
    expect(out.find((g) => g.i === 'clock')).not.toHaveProperty('lk');
    const lone = sanitizeLayout(
      [
        { ...quote, g: 'abc' },
        { ...focus, g: 'toolongid' },
      ],
      COLS,
      ROWS,
    );
    expect(lone.find((g) => g.i === 'quote')).not.toHaveProperty('g');
    expect(lone.find((g) => g.i === 'focus')).not.toHaveProperty('g');
  });

  it('mirror, appearance, migrate and the stored patch carry them', () => {
    expect(mirror(marked, COLS)[0]).toMatchObject({ lk: true, g: 'abc' });
    expect(withAppearance(marked, 'quote', { s: 'o' })[0]).toMatchObject({ lk: true, g: 'abc' });
    const migrated = migrateLayout({ v: 1, items: marked, small: [], template: '', pinned: [] });
    expect(migrated.items[0]).toMatchObject({ lk: true, g: 'abc' });
    const patch = layoutPatch(marked, shape);
    expect(patch.items!.find((g) => g.i === 'quote')).toMatchObject({ lk: true, g: 'abc' });
    expect(patch.items!.find((g) => g.i === 'clock')).not.toHaveProperty('lk');
  });
});
