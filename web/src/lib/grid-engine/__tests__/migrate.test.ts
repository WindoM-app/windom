import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  CORE_WIDGET_IDS,
  SMALL_COLS,
  STORED_ROWS,
  WIDGETS,
  WIDGET_IDS,
  defaultLayout,
  gridShape,
  layoutFor,
  layoutPatch,
  type GridItem,
  type LayoutSettings,
  type OptionalWidgetId,
  type SavedTemplate,
} from '../../dashboard-grid';
import { LAYOUT_VERSION, isNewerVersion, migrateLayout, migrateTemplate, scaleItems } from '../migrate';
import { GRID, SCALE, fine } from '../spec';

/** Cells of the first grid. */
const COARSE = { cols: BIG_COLS / SCALE, smallCols: SMALL_COLS / SCALE, rows: STORED_ROWS / SCALE };

const toCoarse = (g: GridItem): GridItem => ({
  ...g,
  x: g.x / SCALE,
  y: g.y / SCALE,
  w: g.w / SCALE,
  h: g.h / SCALE,
});

const v1 = (over: Partial<LayoutSettings> = {}): LayoutSettings => ({
  v: 1,
  items: [],
  small: [],
  template: '',
  pinned: [],
  ...over,
});

/** The default layout as it was stored before the finer grid. */
const v1Default = v1({ items: defaultLayout.items.map(toCoarse) });

const overlap = (a: GridItem, b: GridItem) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function expectNoOverlap(items: GridItem[]) {
  for (const a of items) for (const b of items) if (a !== b) expect(overlap(a, b), `${a.i}/${b.i}`).toBe(false);
}

/** A small seeded generator (mulberry32), so a failing case can be replayed. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Non-overlapping rectangles in a coarse grid, as a user might have stored them. */
function randomV1Items(seed: number, cols: number, rows: number): GridItem[] {
  const rnd = random(seed);
  const ids = [...WIDGET_IDS].sort(() => rnd() - 0.5);
  const items: GridItem[] = [];
  for (const i of ids) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const w = 1 + Math.floor(rnd() * (cols / 2));
      const h = 1 + Math.floor(rnd() * (rows / 2));
      const item: GridItem = {
        i,
        x: Math.floor(rnd() * (cols - w + 1)),
        y: Math.floor(rnd() * (rows - h + 1)),
        w,
        h,
      };
      if (!items.some((o) => overlap(o, item))) {
        items.push(item);
        break;
      }
    }
  }
  return items;
}

const SEEDS = Array.from({ length: 60 }, (_, n) => 1000 + n);

describe('scaleItems', () => {
  it('moves every edge out by SCALE and keeps the rest of each item', () => {
    const item: GridItem = { i: 'clock', x: 3, y: 4, w: 5, h: 6, a: 'end', z: 2, ov: true, ap: { r: 4 } };
    expect(scaleItems([item])).toEqual([{ ...item, x: fine(3), y: fine(4), w: fine(5), h: fine(6) }]);
  });

  it('does not change what it is given', () => {
    const items: GridItem[] = [{ i: 'clock', x: 1, y: 1, w: 1, h: 1 }];
    scaleItems(items);
    expect(items).toEqual([{ i: 'clock', x: 1, y: 1, w: 1, h: 1 }]);
  });
});

describe('migrateLayout', () => {
  it('converts the items and the small list and sets the version', () => {
    const out = migrateLayout(
      v1({
        items: [{ i: 'clock', x: 8, y: 4, w: 16, h: 6 }],
        small: [{ i: 'weather', x: 1, y: 2, w: 3, h: 2 }],
      }),
    );
    expect(out.v).toBe(LAYOUT_VERSION);
    expect(out.items).toEqual([{ i: 'clock', x: fine(8), y: fine(4), w: fine(16), h: fine(6) }]);
    expect(out.small).toEqual([{ i: 'weather', x: fine(1), y: fine(2), w: fine(3), h: fine(2) }]);
  });

  it('is idempotent: applying it twice is applying it once', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const layout = v1({
        items: randomV1Items(seed, COARSE.cols, COARSE.rows),
        small: randomV1Items(seed + 1, COARSE.smallCols, COARSE.rows),
      });
      const once = migrateLayout(layout);
      expect(migrateLayout(once)).toEqual(once);
    }
  });

  it('never scales a layout from a newer client: its places are read as they are, never doubled again', () => {
    const items = [{ i: 'clock' as const, x: 8, y: 4, w: 16, h: 6 }];
    const out = migrateLayout({ ...v1({ items, small: items, pinned: ['todo'], off: ['finance'] }), v: 3 } as never);
    expect(out.v).toBe(3);
    expect(out.items).toEqual([]);
    expect(out.small).toEqual([]);
    expect(out.pinned).toEqual(['todo']);
    expect(out.off).toEqual(['finance']);
  });

  it('hands back a layout that is already current untouched', () => {
    expect(migrateLayout(defaultLayout)).toBe(defaultLayout);
  });

  it('keeps off, pinned, template and the per-item settings', () => {
    const pinned: OptionalWidgetId[] = ['todo', 'gmail'];
    const out = migrateLayout(
      v1({
        items: [{ i: 'todo', x: 1, y: 1, w: 2, h: 2, a: 'end', z: 3, ov: true, ap: { s: 'g', sh: 2 } }],
        pinned,
        template: 'mine-abc',
        off: ['finance', 'player'],
      }),
    );
    expect(out.pinned).toEqual(pinned);
    expect(out.template).toBe('mine-abc');
    expect(out.off).toEqual(['finance', 'player']);
    expect(out.items[0]).toMatchObject({ a: 'end', z: 3, ov: true, ap: { s: 'g', sh: 2 } });
  });

  it('copes with missing or garbage lists', () => {
    for (const bad of [undefined, null, 'x', 7, {}]) {
      const out = migrateLayout({ ...v1(), items: bad, small: bad } as unknown as LayoutSettings);
      expect(out.v).toBe(LAYOUT_VERSION);
      expect(out.items).toEqual([]);
      expect(out.small).toEqual([]);
    }
  });

  it('turns the first default layout into the current one', () => {
    expect(migrateLayout(v1Default).items).toEqual(defaultLayout.items);
    expect({ ...migrateLayout(v1Default), off: [] }).toEqual(defaultLayout);
  });

  it('draws a migrated layout exactly as the current default is drawn', () => {
    for (const [w, h] of [
      [1280, 800],
      [1280, 640],
      [900, 800],
    ]) {
      const shape = gridShape(w, h);
      expect(layoutFor(migrateLayout(v1Default), shape)).toEqual(layoutFor(defaultLayout, shape));
    }
  });
});

describe('migrating a layout keeps its geometry (seeded random layouts)', () => {
  it.each(SEEDS)('seed %i: no overlaps, in bounds, each rectangle in the same fractional place', (seed) => {
    const before = randomV1Items(seed, COARSE.cols, COARSE.rows);
    const after = migrateLayout(v1({ items: before })).items;
    expect(after).toHaveLength(before.length);
    for (const [n, g] of after.entries()) {
      const was = before[n];
      expect(g.i).toBe(was.i);
      expect(g.x).toBeGreaterThanOrEqual(0);
      expect(g.y).toBeGreaterThanOrEqual(0);
      expect(g.x + g.w).toBeLessThanOrEqual(GRID.cols);
      expect(g.y + g.h).toBeLessThanOrEqual(GRID.rows);
      // The same share of the grid, edge by edge.
      expect(g.x / GRID.cols).toBeCloseTo(was.x / COARSE.cols, 12);
      expect(g.y / GRID.rows).toBeCloseTo(was.y / COARSE.rows, 12);
      expect((g.x + g.w) / GRID.cols).toBeCloseTo((was.x + was.w) / COARSE.cols, 12);
      expect((g.y + g.h) / GRID.rows).toBeCloseTo((was.y + was.h) / COARSE.rows, 12);
    }
    expectNoOverlap(after);
  });

  it.each(SEEDS.slice(0, 20))('seed %i: the small list too, against the small grid', (seed) => {
    const before = randomV1Items(seed, COARSE.smallCols, COARSE.rows);
    const after = migrateLayout(v1({ small: before })).small;
    for (const [n, g] of after.entries()) {
      expect(g.x + g.w).toBeLessThanOrEqual(GRID.smallCols);
      expect(g.x / GRID.smallCols).toBeCloseTo(before[n].x / COARSE.smallCols, 12);
    }
    expectNoOverlap(after);
  });
});

describe('migrateTemplate', () => {
  const saved = (items: GridItem[]): SavedTemplate => ({
    id: 'mine-1',
    name: 'Mine',
    items,
    pinned: ['todo'],
    settings: { weather: { show: false } },
  });

  it('converts the items, sets the version and keeps everything else', () => {
    const out = migrateTemplate(saved([{ i: 'clock', x: 8, y: 4, w: 16, h: 6, a: 'start' }]));
    expect(out).toEqual({
      ...saved([]),
      v: LAYOUT_VERSION,
      items: [{ i: 'clock', x: fine(8), y: fine(4), w: fine(16), h: fine(6), a: 'start' }],
    });
  });

  it('leaves a template from a newer client alone instead of scaling it', () => {
    const newer = { ...saved([{ i: 'clock', x: 8, y: 4, w: 16, h: 6 }]), v: 3 } as never;
    expect(migrateTemplate(newer)).toBe(newer);
    expect(isNewerVersion(3)).toBe(true);
    expect(isNewerVersion(2)).toBe(false);
    expect(isNewerVersion(undefined)).toBe(false);
  });

  it('is idempotent and leaves a current template as it is', () => {
    const once = migrateTemplate(saved([{ i: 'clock', x: 1, y: 1, w: 6, h: 3 }]));
    expect(migrateTemplate(once)).toBe(once);
  });

  it.each(SEEDS.slice(0, 30))('seed %i: no overlaps, in bounds, same fractional places', (seed) => {
    const before = randomV1Items(seed, COARSE.cols, COARSE.rows);
    const after = migrateTemplate(saved(before)).items;
    for (const [n, g] of after.entries()) {
      expect(g.x + g.w).toBeLessThanOrEqual(GRID.cols);
      expect(g.y + g.h).toBeLessThanOrEqual(GRID.rows);
      expect(g.x / GRID.cols).toBeCloseTo(before[n].x / COARSE.cols, 12);
      expect(g.h / GRID.rows).toBeCloseTo(before[n].h / COARSE.rows, 12);
    }
    expectNoOverlap(after);
  });
});

describe('layoutPatch from a stored layout of the first grid', () => {
  // useDashboardLayout migrates what it reads before it patches, so layoutPatch only ever sees a migrated `stored`.
  const stored = v1({
    items: [{ i: 'weather', x: 0, y: 0, w: 6, h: 2 }],
    small: [{ i: 'quote', x: 0, y: 10, w: 11, h: 3 }],
  });
  const none = { items: [], pinned: [] };

  it('writes the version with both lists, the one not being edited carried over converted', () => {
    const migrated = migrateLayout(stored);
    const wide = gridShape(1280, 800);
    const patch = layoutPatch(layoutFor(migrated, wide), wide, none, migrated);
    expect(patch.v).toBe(LAYOUT_VERSION);
    expect(patch.small).toEqual([{ i: 'quote', x: 0, y: fine(10), w: fine(11), h: fine(3) }]);
    expect(patch.items).toContainEqual({ i: 'weather', x: 0, y: 0, w: fine(6), h: fine(2) });

    const narrow = gridShape(900, 800);
    const patchSmall = layoutPatch(layoutFor(migrated, narrow), narrow, none, migrated);
    expect(patchSmall.v).toBe(LAYOUT_VERSION);
    expect(patchSmall.items).toEqual([{ i: 'weather', x: 0, y: 0, w: fine(6), h: fine(2) }]);
    expect(patchSmall.small).toContainEqual({ i: 'quote', x: 0, y: fine(10), w: fine(11), h: fine(3) });
  });

  it('documents the contract: the list not being edited is copied as given, so stored must be migrated first', () => {
    const wide = gridShape(1280, 800);
    const patch = layoutPatch(layoutFor(migrateLayout(stored), wide), wide, none, stored);
    expect(patch.v).toBe(LAYOUT_VERSION);
    expect(patch.small).toBe(stored.small);
  });

  it('carries the kept places of hidden widgets through', () => {
    const migrated = migrateLayout(stored);
    const shape = gridShape(1280, 800);
    const kept = { items: [{ i: 'finance' as const, ...WIDGETS.finance.big }], pinned: [] };
    const drawn = layoutFor(migrated, shape).filter((g) => g.i !== 'finance');
    expect(layoutPatch(drawn, shape, kept, migrated).items).toContainEqual(kept.items[0]);
  });

  it('keeps every core widget when the first default layout is migrated', () => {
    expect(migrateLayout(v1Default).items.map((g) => g.i)).toEqual([...CORE_WIDGET_IDS]);
  });
});
