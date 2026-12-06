import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  STORED_ROWS,
  WIDGET_IDS,
  WIDGETS,
  defaultLayout,
  gridShape,
  layoutFor,
  layoutPatch,
  mirror,
  moveWidget,
  placeWidget,
  resizeWidget,
  sanitizeLayout,
  type GridItem,
  type WidgetId,
} from '../../dashboard-grid';
import { migrateLayout } from '../migrate';
import { DEFAULT_LIFT, isLayered, layerOf, liftOf, occludedBy, overlaps, stackIndex, withLayer } from '../layers';
import { tileProps } from '../tile';

const item = (i: WidgetId, x: number, y: number, w: number, h: number, extra: Partial<GridItem> = {}): GridItem => ({
  i,
  x,
  y,
  w,
  h,
  ...extra,
});
const COLS = BIG_COLS;
const ROWS = STORED_ROWS;

/** A small seeded generator, so a failing case can be replayed. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const between = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

/** Random items: any widget, any place in the grid, ov/z/sh sometimes set, unique ids. */
function randomItems(r: () => number, ov: boolean): GridItem[] {
  const ids = [...WIDGET_IDS].sort(() => r() - 0.5).slice(0, between(r, 2, 8));
  return ids.map((i) => {
    const w = between(r, WIDGETS[i].minW, 20);
    const h = between(r, WIDGETS[i].minH, 12);
    return item(i, between(r, 0, COLS - w), between(r, 0, ROWS - h), w, h, {
      ...(ov && r() < 0.5 ? { ov: true, z: between(r, -3, 3) } : {}),
      ...(r() < 0.3 ? { ap: { sh: between(r, 1, 3) } } : {}),
    });
  });
}

describe('layers: the stack', () => {
  const list = [
    item('weather', 0, 0, 6, 4),
    item('clock', 0, 0, 16, 8, { ov: true, z: 2 }),
    item('links', 4, 2, 11, 4, { ov: true }),
    item('quote', 30, 30, 6, 4, { ov: true, z: 2 }),
  ];

  it('puts normal tiles at the back, then floating ones by z, then by list order', () => {
    const order = [...list].sort((a, b) => stackIndex(a, list) - stackIndex(b, list)).map((g) => g.i);
    expect(order).toEqual(['weather', 'links', 'clock', 'quote']);
  });

  it('is a strict total order: every tile has its own rank, 1..n, whatever the list holds', () => {
    const r = rng(7);
    for (let n = 0; n < 200; n++) {
      const items = randomItems(r, true);
      const ranks = items.map((g) => stackIndex(g, items));
      expect([...ranks].sort((a, b) => a - b)).toEqual(items.map((_, k) => k + 1));
      // A floating tile is above every normal one.
      for (const a of items)
        for (const b of items)
          if (isLayered(a) && !isLayered(b)) expect(stackIndex(a, items)).toBeGreaterThan(stackIndex(b, items));
    }
  });

  it('is the same however often it is asked, and 0 for a tile not in the list', () => {
    expect(stackIndex(list[1], list)).toBe(stackIndex(list[1], [...list]));
    expect(stackIndex(item('gmail', 0, 0, 8, 5), list)).toBe(0);
  });
});

describe('layers: occludedBy and liftOf', () => {
  it('a floating tile covers what it intersects below it; a normal tile covers nothing', () => {
    const pill = item('weather', 2, 2, 6, 2, { ov: true });
    const clock = item('clock', 0, 0, 16, 8);
    const far = item('quote', 20, 20, 6, 3);
    const list = [clock, pill, far];
    expect(occludedBy(pill, list).map((g) => g.i)).toEqual(['clock']);
    expect(occludedBy(clock, list)).toEqual([]);
    expect(occludedBy(far, list)).toEqual([]);
  });

  it('of two overlapping floating tiles only the upper covers the lower', () => {
    const low = item('weather', 0, 0, 8, 4, { ov: true });
    const high = item('clock', 4, 2, 8, 4, { ov: true, z: 1 });
    expect(occludedBy(high, [low, high]).map((g) => g.i)).toEqual(['weather']);
    expect(occludedBy(low, [low, high])).toEqual([]);
  });

  it('touching edges are not covering', () => {
    const a = item('weather', 0, 0, 6, 2, { ov: true });
    expect(occludedBy(a, [a, item('clock', 6, 0, 8, 4)])).toEqual([]);
  });

  it('lift is 0 exactly when nothing is covered; else the shadow chosen, else the default', () => {
    const r = rng(11);
    for (let n = 0; n < 300; n++) {
      const items = randomItems(r, true);
      for (const g of items) {
        const lift = liftOf(g, items);
        expect(lift === 0).toBe(occludedBy(g, items).length === 0);
        if (lift) expect(lift).toBe(g.ap?.sh ?? DEFAULT_LIFT);
        expect(lift).toBeLessThanOrEqual(3);
      }
    }
  });

  it('overlaps is the rectangle intersection', () => {
    expect(overlaps({ x: 0, y: 0, w: 4, h: 4 }, { x: 3, y: 3, w: 4, h: 4 })).toBe(true);
    expect(overlaps({ x: 0, y: 0, w: 4, h: 4 }, { x: 4, y: 0, w: 4, h: 4 })).toBe(false);
  });
});

describe('layers: cleaning and withLayer', () => {
  it('keeps ov only when true and z only on a floating tile, as a clamped non-zero integer', () => {
    expect(layerOf({ ov: true, z: 3 })).toEqual({ ov: true, z: 3 });
    expect(layerOf({ ov: true, z: 0 })).toEqual({ ov: true });
    expect(layerOf({ ov: true, z: 99 })).toEqual({ ov: true, z: 50 });
    expect(layerOf({ ov: true, z: -99 })).toEqual({ ov: true, z: -50 });
    expect(layerOf({ ov: true, z: 1.5 })).toEqual({ ov: true });
    expect(layerOf({ ov: false, z: 3 })).toEqual({});
    expect(layerOf({ ov: 'yes', z: 3 })).toEqual({});
  });

  it('floats, orders and sinks one tile, leaving the others alone', () => {
    const base = [item('clock', 0, 0, 16, 8), item('weather', 2, 2, 6, 2)];
    const up = withLayer(base, 'weather', { ov: true });
    expect(up[1]).toEqual({ ...base[1], ov: true });
    expect(up[0]).toBe(base[0]);
    const ordered = withLayer(up, 'weather', { z: 4 });
    expect(ordered[1].z).toBe(4);
    // Putting it back drops the order with it.
    const down = withLayer(ordered, 'weather', { ov: false });
    expect(down[1]).toEqual(base[1]);
    expect('ov' in down[1] || 'z' in down[1]).toBe(false);
  });
});

describe('layout rules with a floating tile', () => {
  it('sanitize keeps ov and z, and does not push a floating tile out of an overlap', () => {
    const stored = [item('clock', 8, 4, 16, 6), item('weather', 10, 5, 8, 4, { ov: true, z: 3 })];
    const out = sanitizeLayout(
      stored,
      COLS,
      ROWS,
      false,
      [],
      new Set(['links', 'spotify', 'finance', 'focus', 'quote', 'player']),
    );
    expect(out.find((g) => g.i === 'weather')).toEqual(item('weather', 10, 5, 8, 4, { ov: true, z: 3 }));
    expect(out.find((g) => g.i === 'clock')).toEqual(item('clock', 8, 4, 16, 6));
  });

  it('a floating tile is no obstacle to a later normal tile, either', () => {
    const stored = [item('weather', 8, 4, 8, 4, { ov: true }), item('clock', 8, 4, 16, 6)];
    const out = sanitizeLayout(
      stored,
      COLS,
      ROWS,
      false,
      [],
      new Set(['links', 'spotify', 'finance', 'focus', 'quote', 'player']),
    );
    expect(out.find((g) => g.i === 'clock')).toMatchObject({ x: 8, y: 4, w: 16, h: 6 });
  });

  it('a floating tile is still held in the grid and at its minimum size', () => {
    const stored = [item('clock', 30, 30, 1, 1, { ov: true, z: 1 })];
    const [clock] = sanitizeLayout(
      stored,
      COLS,
      ROWS,
      false,
      [],
      new Set(['weather', 'links', 'spotify', 'finance', 'focus', 'quote', 'player']),
    );
    expect(clock.w).toBe(WIDGETS.clock.minW);
    expect(clock.h).toBe(WIDGETS.clock.minH);
    expect(clock.x + clock.w).toBeLessThanOrEqual(COLS);
    expect(clock.y + clock.h).toBeLessThanOrEqual(ROWS);
    expect(clock).toMatchObject({ ov: true, z: 1 });
  });

  it('drops a bad ov and z when sanitising', () => {
    const [g] = sanitizeLayout(
      [{ ...item('clock', 8, 4, 16, 6), ov: 'yes', z: 4 }],
      COLS,
      ROWS,
      false,
      [],
      new Set(['weather', 'links', 'spotify', 'finance', 'focus', 'quote', 'player']),
    );
    expect('ov' in g || 'z' in g).toBe(false);
  });

  it('moves a floating tile over another instead of swapping or refusing, but not out of the grid', () => {
    const layout = [item('clock', 0, 0, 16, 8), item('weather', 20, 0, 6, 2, { ov: true })];
    const moved = moveWidget(layout, 'weather', { x: 4, y: 2, w: 6, h: 2 }, COLS, ROWS);
    expect(moved?.find((g) => g.i === 'weather')).toEqual(item('weather', 4, 2, 6, 2, { ov: true }));
    expect(moved?.find((g) => g.i === 'clock')).toEqual(layout[0]);
    expect(moveWidget(layout, 'weather', { x: COLS - 2, y: 0, w: 6, h: 2 }, COLS, ROWS)).toBeNull();
  });

  it('a normal tile moves through a floating one as if it were not there', () => {
    const layout = [item('weather', 0, 0, 6, 2, { ov: true }), item('clock', 12, 10, 8, 4)];
    const moved = moveWidget(layout, 'clock', { x: 2, y: 0, w: 8, h: 4 }, COLS, ROWS);
    expect(moved?.find((g) => g.i === 'clock')).toMatchObject({ x: 2, y: 0 });
    expect(moved?.find((g) => g.i === 'weather')).toEqual(layout[0]);
  });

  it('a normal tile still swaps with the one normal tile it lands on, whatever floats nearby', () => {
    const layout = [item('clock', 0, 0, 8, 6), item('quote', 12, 0, 8, 6), item('weather', 6, 0, 8, 2, { ov: true })];
    const moved = moveWidget(layout, 'clock', { x: 12, y: 0, w: 8, h: 6 }, COLS, ROWS);
    expect(moved?.find((g) => g.i === 'quote')).toMatchObject({ x: 0, y: 0 });
  });

  it('resizes a floating tile over others, and still refuses the grid edge and the minimum', () => {
    const layout = [item('clock', 0, 0, 16, 8), item('weather', 10, 0, 6, 2, { ov: true })];
    expect(resizeWidget(layout, 'weather', { w: 12, h: 6 }, COLS, ROWS)?.[1]).toMatchObject({ w: 12, h: 6, ov: true });
    expect(resizeWidget(layout, 'weather', { w: COLS, h: 2 }, COLS, ROWS)).toBeNull();
    expect(resizeWidget(layout, 'weather', { w: 1, h: 1 }, COLS, ROWS)).toBeNull();
    // The normal one may now grow under it.
    expect(resizeWidget(layout, 'clock', { w: 20, h: 10 }, COLS, ROWS)).not.toBeNull();
  });

  it('places a remembered floating tile where it was, over others', () => {
    const shape = gridShape(1920, 1080);
    const base = [item('clock', 8, 4, 16, 6)];
    const remembered = item('weather', 10, 5, 8, 4, { ov: true, z: 2 });
    const next = placeWidget(base, 'weather', shape, remembered);
    expect(next?.find((g) => g.i === 'weather')).toMatchObject({ x: 10, y: 5, w: 8, h: 4, ov: true, z: 2 });
  });

  it('carries ov and z through mirror, migration, layoutFor and layoutPatch', () => {
    const traits = { ov: true, z: 2 } as const;
    const layout = [item('clock', 8, 4, 16, 6), item('weather', 10, 5, 8, 4, traits)];
    expect(mirror(layout, COLS)[1]).toMatchObject(traits);
    const v1 = migrateLayout({ ...defaultLayout, v: 1, items: [item('weather', 1, 1, 4, 2, traits)], small: [] });
    expect(v1.items[0]).toMatchObject(traits);
    const stored = { ...defaultLayout, items: layout };
    const shape = gridShape(1920, 1080);
    const drawn = layoutFor(stored, shape);
    expect(drawn.find((g) => g.i === 'weather')).toMatchObject({ x: 10, y: 5, ...traits });
    expect(drawn.find((g) => g.i === 'clock')).toMatchObject({ x: 8, y: 4 });
    const patch = layoutPatch(drawn, shape);
    expect(patch.items?.find((g) => g.i === 'weather')).toMatchObject(traits);
  });

  it('layouts with no floating tile behave as before: no overlap survives sanitising, whatever was stored', () => {
    const r = rng(23);
    for (let n = 0; n < 150; n++) {
      const out = sanitizeLayout(randomItems(r, false), COLS, ROWS);
      for (const a of out) for (const b of out) if (a !== b) expect(overlaps(a, b), `${a.i}/${b.i}`).toBe(false);
      for (const g of out) expect('ov' in g || 'z' in g).toBe(false);
    }
  });

  it('a sanitised layout with floating tiles has no overlap among the normal ones, and keeps every tile inside the grid', () => {
    const r = rng(31);
    for (let n = 0; n < 150; n++) {
      const out = sanitizeLayout(randomItems(r, true), COLS, ROWS);
      for (const g of out) {
        expect(g.x).toBeGreaterThanOrEqual(0);
        expect(g.x + g.w).toBeLessThanOrEqual(COLS);
        expect(g.y + g.h).toBeLessThanOrEqual(ROWS);
        expect(g.w).toBeGreaterThanOrEqual(WIDGETS[g.i].minW);
      }
      const normal = out.filter((g) => !isLayered(g));
      for (const a of normal) for (const b of normal) if (a !== b) expect(overlaps(a, b)).toBe(false);
    }
  });
});

describe('tileProps with layers', () => {
  const clock = item('clock', 8, 4, 16, 6);
  const pill = item('weather', 10, 5, 8, 2, { ov: true, z: 1 });

  it('a normal tile carries no --z and no lift', () => {
    const p = tileProps(clock, [clock, pill], 'center');
    expect(p.style).not.toHaveProperty('--z');
    expect(p).not.toHaveProperty('data-lift');
  });

  it('a floating tile over another says its place in the stack and its lift', () => {
    const p = tileProps(pill, [clock, pill], 'start');
    expect(p.style).toMatchObject({ '--z': 2 });
    expect(p['data-lift']).toBe(DEFAULT_LIFT);
    expect(p['data-surface']).toBe('g');
  });

  it('the lift is the shadow the user chose', () => {
    const chosen = { ...pill, ap: { sh: 3 } };
    expect(tileProps(chosen, [clock, chosen], 'start')['data-lift']).toBe(3);
  });

  it('a floating tile that covers nothing has a --z but no lift, and no surface it was not given', () => {
    const apart = item('weather', 0, 0, 6, 2, { ov: true });
    const p = tileProps(apart, [clock, apart], 'start');
    expect(p.style).toMatchObject({ '--z': 2 });
    expect(p).not.toHaveProperty('data-lift');
    expect(p).not.toHaveProperty('data-surface');
  });

  it('two tiles that do not overlap, with shadows, carry no lift', () => {
    const a = item('weather', 0, 0, 6, 2, { ap: { sh: 3 } });
    const b = item('clock', 8, 0, 8, 4, { ap: { sh: 3 } });
    expect(tileProps(a, [a, b], 'start')).not.toHaveProperty('data-lift');
    expect(tileProps(b, [a, b], 'center')).not.toHaveProperty('data-lift');
  });
});
