import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  SMALL_COLS,
  STORED_ROWS,
  WIDGETS,
  WIDGET_IDS,
  defaultLayout,
  sanitizeLayout,
  type GridItem,
  type LayoutSettings,
  type SavedTemplate,
} from '../dashboard-grid';
import { LAYOUT_VERSION, migrateLayout, migrateTemplate } from '../grid-engine/migrate';
import { applyTemplate, captureTemplate, layoutFits, templatesFit } from '../templates';
import { isLayered, overlaps } from '../grid-engine/layers';
import { defaultSettings } from '../../types/settings';

/** Seeded random loops: the same inputs every run, so a failure names its seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOSTILE = [0, 1, -1, 2.5, NaN, Infinity, -Infinity, 1e9, -1e9, Number.MAX_SAFE_INTEGER, '7', null, undefined, {}];

function randomItem(r: () => number): Record<string, unknown> {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const num = () => (r() < 0.25 ? pick(HOSTILE) : Math.floor(r() * 70) - 3);
  const item: Record<string, unknown> = {
    i: r() < 0.1 ? pick(['nope', 7, null, '__proto__', 'constructor']) : pick(WIDGET_IDS),
    x: num(),
    y: num(),
    w: num(),
    h: num(),
  };
  if (r() < 0.3) item.lk = pick([true, false, 'yes', 1]);
  if (r() < 0.4) item.g = pick(['a', 'b', '', 'toolongidhere', 5, null]);
  if (r() < 0.3) item.ov = pick([true, false, 'x']);
  if (r() < 0.3) item.z = pick([0, 3, -99, 99, 1.5, NaN, 'z']);
  if (r() < 0.2) item.ap = pick([{}, { s: 'zzz' }, { c: 'red' }, { sh: 99 }, { rr: -5 }, null, 'x', { e: ['b', 'q'] }]);
  if (r() < 0.2) item.m = pick([{}, { h: [1, 1] }, { h: [-1, 1e9] }, { an: 'zz' }, null, 'x', { o: 'bad' }]);
  return item;
}

const randomList = (r: () => number): unknown[] => Array.from({ length: Math.floor(r() * 30) }, () => randomItem(r));

function assertSound(layout: GridItem[], cols: number, rows: number, label: string): void {
  const ids = layout.map((g) => g.i);
  expect(new Set(ids).size, `${label}: unique ids`).toBe(ids.length);
  for (const g of layout) {
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Number.isInteger(g[k]), `${label}: ${g.i}.${k}`).toBe(true);
    expect(g.x, `${label}: ${g.i} x`).toBeGreaterThanOrEqual(0);
    expect(g.y, `${label}: ${g.i} y`).toBeGreaterThanOrEqual(0);
    expect(g.x + g.w, `${label}: ${g.i} right edge`).toBeLessThanOrEqual(cols);
    expect(g.y + g.h, `${label}: ${g.i} bottom edge`).toBeLessThanOrEqual(rows);
    expect(g.w, `${label}: ${g.i} min width`).toBeGreaterThanOrEqual(Math.min(cols, WIDGETS[g.i].minW));
    expect(g.h, `${label}: ${g.i} min height`).toBeGreaterThanOrEqual(Math.min(rows, WIDGETS[g.i].minH));
  }
  const solid = layout.filter((g) => !isLayered(g));
  for (let a = 0; a < solid.length; a++) {
    for (let b = a + 1; b < solid.length; b++) {
      expect(overlaps(solid[a]!, solid[b]!), `${label}: ${solid[a]!.i} overlaps ${solid[b]!.i}`).toBe(false);
    }
  }
  const groups = new Map<string, number>();
  for (const g of layout) if (g.g !== undefined) groups.set(g.g, (groups.get(g.g) ?? 0) + 1);
  for (const [id, n] of groups) expect(n, `${label}: group ${id} has ${n} member`).toBeGreaterThanOrEqual(2);
}

describe('sanitizeLayout fuzz', () => {
  it('always returns a sound layout, however hostile the stored one, on both grids', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      const stored = randomList(r);
      const pinned = r() < 0.5 ? ['todo', 'search', 'bogus', 'gmail'] : [];
      for (const [cols, rows] of [
        [BIG_COLS, STORED_ROWS],
        [SMALL_COLS, STORED_ROWS],
      ] as const) {
        const out = sanitizeLayout(stored, cols, rows, cols === SMALL_COLS, pinned);
        assertSound(out, cols, rows, `seed ${seed} ${cols}x${rows}`);
      }
    }
  });

  it('is idempotent: sanitising a sanitised layout changes nothing', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rng(seed * 7);
      const pinned = ['todo', 'calendar', 'gmail'];
      const once = sanitizeLayout(randomList(r), BIG_COLS, STORED_ROWS, false, pinned);
      expect(sanitizeLayout(once, BIG_COLS, STORED_ROWS, false, pinned), `seed ${seed}`).toEqual(once);
    }
  });

  it('survives non-array input of every kind', () => {
    for (const v of [undefined, null, 0, 'x', {}, true, NaN, [null], [[]], ['a'], [1, 2, 3]]) {
      assertSound(sanitizeLayout(v, BIG_COLS, STORED_ROWS), BIG_COLS, STORED_ROWS, String(v));
    }
  });

  it('keeps a locked tile locked and drops a single-member group', () => {
    const out = sanitizeLayout(
      [
        { i: 'clock', x: 0, y: 0, w: 20, h: 8, lk: true, g: 'solo' },
        { i: 'quote', x: 30, y: 0, w: 20, h: 8 },
      ],
      BIG_COLS,
      STORED_ROWS,
    );
    expect(out.find((g) => g.i === 'clock')).toMatchObject({ lk: true });
    expect(out.find((g) => g.i === 'clock')?.g).toBeUndefined();
  });

  it('a prototype-pollution key in an item neither pollutes nor survives', () => {
    const hostile = JSON.parse('{"i":"clock","x":0,"y":0,"w":20,"h":8,"__proto__":{"polluted":1},"constructor":1}');
    const out = sanitizeLayout([hostile], BIG_COLS, STORED_ROWS);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(out.find((g) => g.i === 'clock')).not.toHaveProperty('polluted');
  });
});

describe('migrate fuzz', () => {
  const layoutOf = (v: unknown, items: unknown): LayoutSettings => ({ ...defaultLayout, v, items }) as LayoutSettings;

  it('migrateLayout never throws and is stable once at the current version', () => {
    for (const v of [undefined, 0, 1, 2, 3, 99, -1, NaN, '2', null]) {
      for (const items of [[], undefined, null, 'x', [{ i: 'clock', x: 1, y: 1, w: 2, h: 2 }]]) {
        const once = migrateLayout(layoutOf(v, items));
        expect(() => migrateLayout(once)).not.toThrow();
        if (once.v === LAYOUT_VERSION) expect(migrateLayout(once)).toBe(once);
      }
    }
  });

  it('a layout newer than this client is drawn as the defaults and keeps its version', () => {
    const out = migrateLayout(layoutOf(3, [{ i: 'clock', x: 1, y: 1, w: 2, h: 2 }]));
    expect(out.v).toBe(3);
    expect(out.items).toEqual([]);
  });

  it('migrateTemplate scales v1 and v-less once, and leaves v2 and newer alone', () => {
    const t = (v: number | undefined): SavedTemplate => ({
      id: 'a',
      name: 'a',
      ...(v === undefined ? {} : { v }),
      items: [{ i: 'clock', x: 1, y: 1, w: 2, h: 2 }],
      settings: {},
    });
    expect(migrateTemplate(t(undefined)).items[0]!.x).toBe(2);
    expect(migrateTemplate(t(1)).items[0]!.x).toBe(2);
    expect(migrateTemplate(t(2)).items[0]!.x).toBe(1);
    expect(migrateTemplate(t(5)).items[0]!.x).toBe(1);
    const again = migrateTemplate(migrateTemplate(t(1)));
    expect(again.items[0]!.x).toBe(2);
  });

  it('migrateTemplate does not throw on a template whose items are not a list', () => {
    expect(() => migrateTemplate({ id: 'a', name: 'a', items: undefined as never, settings: {} })).not.toThrow();
  });
});

describe('applyTemplate / captureTemplate', () => {
  it('applying hostile template layouts gives a sound layout, leaves small alone, and keeps pinned to known optionals', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed * 13);
      const patch = applyTemplate(
        {
          id: 't',
          settings: {},
          layout: randomList(r) as GridItem[],
          pinned: ['todo', 'bogus', 'clock'] as never,
          off: ['spotify'],
        },
        { ...defaultLayout, small: [{ i: 'clock', x: 0, y: 0, w: 8, h: 4 }] },
      );
      expect(patch.layout?.small).toEqual([{ i: 'clock', x: 0, y: 0, w: 8, h: 4 }]);
      expect(patch.layout?.pinned).toEqual(['todo']);
      assertSound(patch.layout!.items, BIG_COLS, STORED_ROWS, `seed ${seed}`);
    }
  });

  it('capture then apply round-trips a layout (idempotent after the first pass)', () => {
    const settings = { ...defaultSettings, layout: { ...defaultLayout, pinned: ['todo' as const] } };
    const saved = captureTemplate(settings, '  Mine  ', 'id1');
    expect(saved.name).toBe('Mine');
    const patch = applyTemplate(
      { id: 'id1', settings: saved.settings, layout: saved.items, pinned: saved.pinned },
      settings.layout,
    );
    expect(patch.layout?.items).toEqual(saved.items);
  });

  it('captureTemplate trims and cuts a long or emoji name to 40 UTF-16 units without splitting a pair', () => {
    const saved = captureTemplate(defaultSettings, '😀'.repeat(30), 'x');
    expect(saved.name.length).toBeLessThanOrEqual(40);
    expect(() => encodeURIComponent(saved.name)).not.toThrow();
  });

  it('templatesFit and layoutFits are monotone: more bytes never turns a no into a yes', () => {
    const big: SavedTemplate = {
      id: 'a',
      name: 'a'.repeat(40),
      v: 2,
      items: defaultLayout.items,
      settings: {},
    };
    let was = true;
    for (let n = 0; n <= 12; n++) {
      const now = templatesFit(Array.from({ length: n }, () => big));
      expect(was || !now).toBe(true);
      was = now;
    }
    expect(layoutFits(defaultLayout)).toBe(true);
  });
});
