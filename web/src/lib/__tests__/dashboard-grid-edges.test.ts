/** Exact results at the edges of the grid rules; dashboard-grid.test.ts has the main behaviour. */
import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  CORE_WIDGET_IDS,
  SMALL_COLS,
  STORED_ROWS,
  WIDGETS,
  WIDGET_IDS,
  alignFor,
  defaultLayout,
  describePlace,
  findSpot,
  gridShape,
  isOptional,
  keptFor,
  layoutFor,
  layoutPatch,
  mirror,
  moveWidget,
  pinnedIn,
  placeWidget,
  resetPatch,
  resizeWidget,
  sanitizeLayout,
  snapToCentre,
  type GridItem,
  type GridShape,
  type LayoutSettings,
} from '../dashboard-grid';
import { GRID, fine } from '../grid-engine/spec';

const BIG: GridShape = { cols: GRID.cols, rows: GRID.rows, colWidth: 40, rowHeight: 40, small: false };
const SHORT: GridShape = { ...BIG, rows: GRID.smallRows };
const SMALL: GridShape = { ...BIG, cols: GRID.smallCols, small: true };
const stored = (over: Partial<LayoutSettings> = {}): LayoutSettings => ({ ...defaultLayout, ...over });

describe('gridShape', () => {
  // The switches sit at window sizes: the first grid's cells reached 24 x 32 px at 1048 x 744, and still do.
  it('keeps the wide columns down to the minimum window width', () => {
    const cell = (total: number, count: number) => (total - 2 * GRID.padding - (count - 1) * GRID.gap) / count;
    expect(gridShape(GRID.minWidth, 1000)).toMatchObject({ cols: BIG_COLS, small: false });
    expect(gridShape(GRID.minWidth, 1000).colWidth).toBeCloseTo(cell(GRID.minWidth, GRID.cols));
    expect(gridShape(GRID.minWidth - 1, 1000)).toMatchObject({ cols: SMALL_COLS, small: true });
    expect(gridShape(GRID.minWidth - 1, 1000).colWidth).toBeCloseTo(cell(GRID.minWidth - 1, GRID.smallCols));
  });

  it('keeps every row down to the minimum window height', () => {
    const cell = (total: number, count: number) => (total - 2 * GRID.padding - (count - 1) * GRID.gap) / count;
    expect(gridShape(1600, GRID.minHeight)).toMatchObject({ rows: GRID.rows });
    expect(gridShape(1600, GRID.minHeight).rowHeight).toBeCloseTo(cell(GRID.minHeight, GRID.rows));
    const short = gridShape(1600, GRID.minHeight - 1);
    expect(short.rows).toBe(GRID.smallRows);
    expect(short.rowHeight).toBeCloseTo(cell(GRID.minHeight - 1, GRID.smallRows));
  });

  it('never gives a row under one pixel', () => {
    expect(gridShape(1600, 10).rowHeight).toBe(1);
  });
});

describe('the widget table', () => {
  it('names every widget for screen readers', () => {
    const labels = WIDGET_IDS.map((i) => WIDGETS[i].label);
    for (const label of labels) expect(label.length).toBeGreaterThan(3);
    expect(new Set(labels).size).toBe(labels.length);
    expect(WIDGETS.clock.label).toBe('Clock and greeting');
  });

  it('aligns each widget by default as designed', () => {
    expect(Object.fromEntries(WIDGET_IDS.map((i) => [i, WIDGETS[i].align]))).toEqual({
      weather: 'start',
      links: 'end',
      spotify: 'start',
      clock: 'center',
      finance: 'center',
      focus: 'center',
      quote: 'center',
      player: 'start',
      search: 'center',
      todo: 'center',
      calendar: 'center',
      history: 'center',
      toptracks: 'center',
      gmail: 'center',
      github: 'center',
    });
  });

  it('the default layout is the core widgets at their wide places', () => {
    expect(defaultLayout).toEqual({
      v: 2,
      items: CORE_WIDGET_IDS.map((i) => expect.objectContaining({ i })),
      small: [],
      template: '',
      pinned: [],
      off: [],
    });
  });

  it('tells optional widgets from core ones', () => {
    expect(isOptional('todo')).toBe(true);
    expect(isOptional('clock')).toBe(false);
    expect(isOptional('nope')).toBe(false);
  });
});

describe('alignFor', () => {
  it('uses the stored choice when valid, else the default', () => {
    expect(alignFor({ i: 'links', x: 0, y: 0, w: 3, h: 2 })).toBe('end');
    expect(alignFor({ i: 'links', x: 0, y: 0, w: 3, h: 2, a: 'start' })).toBe('start');
    expect(alignFor({ i: 'links', x: 0, y: 0, w: 3, h: 2, a: 'middle' as never })).toBe('end');
  });
});

describe('findSpot', () => {
  it('finds the first spot that fits, up to the last row and column', () => {
    const taken = [{ x: 0, y: 0, w: 4, h: 1 }];
    expect(findSpot(2, 1, taken, 6, 2)).toEqual({ x: 4, y: 0, w: 2, h: 1 });
    expect(findSpot(6, 1, taken, 6, 2)).toEqual({ x: 0, y: 1, w: 6, h: 1 });
    expect(findSpot(3, 1, taken, 6, 1)).toBeNull();
    expect(findSpot(7, 1, [], 6, 2)).toBeNull();
    expect(findSpot(1, 3, [], 6, 2)).toBeNull();
  });

  it("agrees with trying every cell in turn, with layered tiles in no one's way", () => {
    let seed = 1;
    const below = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % n;
    };
    const clear = (x: number, y: number, w: number, h: number, t: { x: number; y: number; w: number; h: number }) =>
      x + w <= t.x || t.x + t.w <= x || y + h <= t.y || t.y + t.h <= y;
    let full = 0;
    for (let n = 0; n < 500; n++) {
      const [cols, rows, w, h] = [1 + below(16), 1 + below(10), 1 + below(6), 1 + below(4)];
      const taken = Array.from({ length: below(9) }, () => ({
        x: below(16),
        y: below(10),
        w: 1 + below(7),
        h: 1 + below(5),
        ...(below(4) === 0 ? { ov: true as const } : {}),
      }));
      const solid = taken.filter((t) => !t.ov);
      let want: { x: number; y: number; w: number; h: number } | null = null;
      for (let y = 0; !want && y + h <= rows; y++) {
        for (let x = 0; !want && x + w <= cols; x++) {
          if (solid.every((t) => clear(x, y, w, h, t))) want = { x, y, w, h };
        }
      }
      if (!want) full++;
      expect(findSpot(w, h, taken, cols, rows), JSON.stringify({ cols, rows, w, h, taken })).toEqual(want);
    }
    // Both answers were exercised.
    expect(full).toBeGreaterThan(50);
    expect(full).toBeLessThan(450);
  });
});

describe('sanitizeLayout', () => {
  it('drops entries that are not widgets', () => {
    const items = [
      null,
      'clock',
      { i: 7, x: 0, y: 0, w: fine(6), h: fine(3) },
      { i: 'clock', x: 0.5, y: 0, w: fine(6), h: fine(3) },
      { i: 'clock', x: 0, y: '0', w: fine(6), h: fine(3) },
      { i: 'clock', x: 0, y: 0, w: fine(6) },
      { i: 'clock', x: fine(1), y: fine(1), w: fine(6), h: fine(3) },
    ];
    expect(sanitizeLayout(items, BIG_COLS, STORED_ROWS).find((g) => g.i === 'clock')).toEqual({
      i: 'clock',
      x: fine(1),
      y: fine(1),
      w: fine(6),
      h: fine(3),
    });
  });

  it('pulls a widget past an edge back inside the grid', () => {
    const items: GridItem[] = [
      { i: 'clock', x: fine(-3), y: fine(-2), w: fine(6), h: fine(3) },
      { i: 'focus', x: fine(40), y: fine(30), w: fine(8), h: fine(3) },
    ];
    const out = sanitizeLayout(items, BIG_COLS, STORED_ROWS);
    expect(out[0]).toEqual({ i: 'clock', x: 0, y: 0, w: fine(6), h: fine(3) });
    expect(out[1]).toEqual({ i: 'focus', x: fine(24), y: fine(15), w: fine(8), h: fine(3) });
  });

  it('caps a widget at the grid and lifts it to its minimum', () => {
    const out = sanitizeLayout([{ i: 'clock', x: 0, y: 0, w: fine(99), h: fine(1) }], fine(20), fine(10));
    expect(out[0]).toEqual({ i: 'clock', x: 0, y: 0, w: fine(20), h: WIDGETS.clock.minH });
    expect(sanitizeLayout([{ i: 'clock', x: 0, y: 0, w: fine(6), h: fine(99) }], fine(20), fine(10))[0]).toMatchObject({
      h: fine(10),
    });
  });

  it('sends a widget whose spot is taken to its default, then the first free spot', () => {
    const out = sanitizeLayout(
      [
        { i: 'weather', x: 0, y: 0, w: fine(6), h: fine(2) },
        { i: 'links', x: 0, y: 0, w: fine(6), h: fine(2) },
      ],
      BIG_COLS,
      STORED_ROWS,
    );
    expect(out[1]).toEqual({ i: 'links', ...WIDGETS.links.big });

    const busy = sanitizeLayout(
      [
        { i: 'weather', x: fine(7), y: 0, w: fine(11), h: fine(2) },
        { i: 'links', x: fine(7), y: 0, w: fine(11), h: fine(2) },
      ],
      BIG_COLS,
      STORED_ROWS,
    );
    expect(busy[1]).toEqual({ i: 'links', x: fine(18), y: 0, w: fine(11), h: fine(2) });
  });

  it('shrinks a widget to its minimum when only that fits, and leaves it out on a full grid', () => {
    // A grid exactly the clock's minimum: the clock takes it whole; focus (a wider minimum) never fits.
    const { minW: cw, minH: ch } = WIDGETS.clock;
    const out = sanitizeLayout([{ i: 'clock', x: 0, y: 0, w: cw, h: ch }], cw, ch);
    expect(out).toEqual([{ i: 'clock', x: 0, y: 0, w: cw, h: ch }]);

    // Weather wants more than its minimum at a taken spot; only its minimum is free.
    const { minW: ww, minH: wh } = WIDGETS.weather;
    const tight = sanitizeLayout(
      [
        { i: 'clock', x: 0, y: 0, w: cw, h: ch },
        { i: 'weather', x: 0, y: 0, w: ww + fine(1), h: wh },
      ],
      cw + ww,
      ch,
    );
    expect(tight).toContainEqual({ i: 'weather', x: cw, y: 0, w: ww, h: wh });
  });

  it('uses the small defaults on the small grid unless told otherwise', () => {
    expect(sanitizeLayout([], SMALL_COLS, STORED_ROWS).find((g) => g.i === 'clock')).toEqual({
      i: 'clock',
      ...WIDGETS.clock.small,
    });
    expect(sanitizeLayout([], SMALL_COLS, STORED_ROWS, false).find((g) => g.i === 'weather')).toEqual({
      i: 'weather',
      x: 0,
      y: 0,
      w: fine(6),
      h: fine(2),
    });
  });

  it('adds missing pinned widgets in the order of the widget list', () => {
    const ids = sanitizeLayout([], BIG_COLS, STORED_ROWS, false, ['github', 'search']).map((g) => g.i);
    expect(ids).toEqual([...CORE_WIDGET_IDS, 'search', 'github']);
  });

  it('leaves hidden widgets out, even pinned ones', () => {
    const ids = sanitizeLayout([], BIG_COLS, STORED_ROWS, false, ['todo'], new Set(['todo', 'quote'])).map((g) => g.i);
    expect(ids).not.toContain('todo');
    expect(ids).not.toContain('quote');
    expect(ids).toHaveLength(CORE_WIDGET_IDS.length - 1);
  });
});

describe('moveWidget', () => {
  const layout: GridItem[] = [
    { i: 'clock', x: 0, y: 0, w: fine(6), h: fine(3) },
    { i: 'focus', x: fine(10), y: 0, w: fine(8), h: fine(3) },
  ];

  it('refuses an unknown widget and any edge crossed', () => {
    expect(moveWidget(layout, 'quote', { x: 0, y: fine(5), w: fine(6), h: fine(2) }, fine(20), fine(10))).toBeNull();
    expect(
      moveWidget(layout, 'clock', { x: fine(-1), y: fine(5), w: fine(6), h: fine(3) }, fine(20), fine(10)),
    ).toBeNull();
    expect(moveWidget(layout, 'clock', { x: 0, y: fine(-1), w: fine(6), h: fine(3) }, fine(20), fine(10))).toBeNull();
    expect(
      moveWidget(layout, 'clock', { x: fine(15), y: fine(5), w: fine(6), h: fine(3) }, fine(20), fine(10)),
    ).toBeNull();
    expect(moveWidget(layout, 'clock', { x: 0, y: fine(8), w: fine(6), h: fine(3) }, fine(20), fine(10))).toBeNull();
  });

  it('moves right up to the edges', () => {
    expect(
      moveWidget(layout, 'clock', { x: fine(14), y: fine(7), w: fine(6), h: fine(3) }, fine(20), fine(10)),
    ).toEqual([{ i: 'clock', x: fine(14), y: fine(7), w: fine(6), h: fine(3) }, layout[1]]);
  });

  it('exchanges cells outright when the other does not fit the old place at its own size', () => {
    const tight: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: fine(8), h: fine(3) },
      { i: 'focus', x: fine(8), y: 0, w: fine(10), h: fine(3) },
      { i: 'quote', x: fine(18), y: 0, w: fine(2), h: fine(3) },
    ];
    expect(moveWidget(tight, 'clock', { x: fine(9), y: 0, w: fine(8), h: fine(3) }, fine(20), fine(3))).toEqual([
      { i: 'clock', x: fine(8), y: 0, w: fine(10), h: fine(3) },
      { i: 'focus', x: 0, y: 0, w: fine(8), h: fine(3) },
      tight[2],
    ]);
  });

  it('refuses the exchange when one would go under its minimum', () => {
    // A clock one column narrower than focus's minimum: focus cannot take its place.
    const cw = WIDGETS.focus.minW - 1;
    const tight: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: cw, h: fine(3) },
      { i: 'focus', x: cw, y: 0, w: fine(12), h: fine(3) },
      { i: 'quote', x: cw + fine(12), y: 0, w: fine(2), h: fine(3) },
    ];
    expect(moveWidget(tight, 'clock', { x: cw + fine(1), y: 0, w: cw, h: fine(3) }, fine(20), fine(3))).toBeNull();
    // A quote one row shorter than the clock's minimum height: the clock cannot take its place.
    const qh = WIDGETS.clock.minH - 1;
    const short: GridItem[] = [
      { i: 'quote', x: 0, y: 0, w: fine(8), h: qh },
      { i: 'clock', x: fine(8), y: 0, w: fine(8), h: fine(4) },
      { i: 'weather', x: 0, y: qh, w: fine(8), h: fine(2) },
    ];
    expect(moveWidget(short, 'quote', { x: fine(8), y: 0, w: fine(8), h: qh }, fine(16), fine(4))).toBeNull();
    // With a taller quote it can.
    const tall: GridItem[] = [
      { i: 'quote', x: 0, y: 0, w: fine(8), h: fine(3) },
      { i: 'clock', x: fine(8), y: 0, w: fine(8), h: fine(4) },
      { i: 'weather', x: 0, y: fine(3), w: fine(8), h: fine(1) },
    ];
    expect(moveWidget(tall, 'quote', { x: fine(8), y: 0, w: fine(8), h: fine(3) }, fine(16), fine(4))).toEqual([
      { i: 'quote', x: fine(8), y: 0, w: fine(8), h: fine(4) },
      { i: 'clock', x: 0, y: 0, w: fine(8), h: fine(3) },
      tall[2],
    ]);
  });
});

describe('mirror', () => {
  it('flips x and start/end alignment, and leaves an unaligned item unaligned', () => {
    expect(
      mirror(
        [
          { i: 'clock', x: fine(2), y: fine(1), w: fine(6), h: fine(3), a: 'start' },
          { i: 'links', x: 0, y: 0, w: fine(4), h: fine(2) },
          { i: 'focus', x: fine(10), y: fine(5), w: fine(8), h: fine(3), a: 'center' },
        ],
        fine(20),
      ),
    ).toEqual([
      { i: 'clock', x: fine(12), y: fine(1), w: fine(6), h: fine(3), a: 'end' },
      { i: 'links', x: fine(16), y: 0, w: fine(4), h: fine(2) },
      { i: 'focus', x: fine(2), y: fine(5), w: fine(8), h: fine(3), a: 'center' },
    ]);
  });
});

describe('layoutFor', () => {
  it('draws the stored layout as it is on an 18-row window', () => {
    expect(layoutFor(stored(), BIG)).toEqual(defaultLayout.items);
  });

  it('scales rows by both edges on a short window, never under the minimum height', () => {
    const edge = (row: number) => Math.round((row * GRID.smallRows) / STORED_ROWS);
    const items: GridItem[] = [
      { i: 'clock', x: 0, y: fine(9), w: fine(6), h: fine(9) },
      { i: 'weather', x: fine(10), y: fine(2), w: fine(6), h: WIDGETS.weather.minH },
    ];
    const drawn = layoutFor(stored({ items }), SHORT);
    expect(drawn).toContainEqual({
      i: 'clock',
      x: 0,
      y: edge(fine(9)),
      w: fine(6),
      h: edge(fine(18)) - edge(fine(9)),
    });
    // The two edges land one row closer than weather's minimum height: it is lifted to it.
    expect(edge(fine(2) + WIDGETS.weather.minH) - edge(fine(2))).toBeLessThan(WIDGETS.weather.minH);
    expect(drawn).toContainEqual({
      i: 'weather',
      x: fine(10),
      y: edge(fine(2)),
      w: fine(6),
      h: WIDGETS.weather.minH,
    });
  });

  it('draws the small layout on a narrow window, and its defaults while it is empty', () => {
    expect(layoutFor(stored(), SMALL).find((g) => g.i === 'clock')).toEqual({ i: 'clock', ...WIDGETS.clock.small });
    const small: GridItem[] = [{ i: 'clock', x: fine(4), y: fine(12), w: fine(8), h: fine(4) }];
    expect(layoutFor(stored({ small }), SMALL).find((g) => g.i === 'clock')).toEqual(small[0]);
  });

  it('draws pinned widgets, and copes with a layout stored before pins existed', () => {
    expect(layoutFor(stored({ pinned: ['todo'] }), BIG).some((g) => g.i === 'todo')).toBe(true);
    const old = { ...stored(), pinned: undefined } as unknown as LayoutSettings;
    expect(layoutFor(old, BIG)).toEqual(defaultLayout.items);
  });
});

describe('keptFor', () => {
  it('keeps the stored places of widgets not drawn, and hidden pins', () => {
    const items: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: fine(6), h: fine(3) },
      { i: 'quote', x: 0, y: fine(5), w: fine(6), h: fine(2) },
      { i: 'bogus' as never, x: 0, y: 0, w: fine(1), h: fine(1) },
    ];
    const kept = keptFor(
      stored({ items, pinned: ['todo', 'gmail', 'search'] }),
      BIG,
      [items[0], { i: 'search', x: 0, y: fine(10), w: fine(6), h: fine(2) }],
      new Set(['gmail', 'search']),
    );
    expect(kept).toEqual({ items: [items[1]], pinned: ['gmail'] });
  });

  it('reads the small layout on a narrow window, and copes with nothing stored', () => {
    const small: GridItem[] = [{ i: 'quote', x: 0, y: fine(5), w: fine(6), h: fine(2) }];
    expect(keptFor(stored({ small }), SMALL, [], new Set()).items).toEqual(small);
    const broken = { ...stored(), items: 'x', pinned: undefined } as unknown as LayoutSettings;
    expect(keptFor(broken, BIG, [], new Set())).toEqual({ items: [], pinned: [] });
    const missing = { ...stored(), small: undefined } as unknown as LayoutSettings;
    expect(keptFor(missing, SMALL, [], new Set()).items).toEqual([]);
  });
});

describe('resizeWidget', () => {
  const layout: GridItem[] = [
    { i: 'clock', x: 0, y: 0, w: fine(8), h: fine(4), a: 'start' },
    { i: 'focus', x: fine(10), y: 0, w: fine(8), h: fine(3) },
  ];

  it('accepts exactly the minimum and exactly the edge', () => {
    const { minW, minH } = WIDGETS.clock;
    expect(resizeWidget(layout, 'clock', { w: minW, h: minH }, fine(20), fine(10))?.[0]).toEqual({
      i: 'clock',
      x: 0,
      y: 0,
      w: minW,
      h: minH,
      a: 'start', // a resize keeps what the user chose besides the size
    });
    expect(resizeWidget(layout, 'clock', { w: fine(10), h: fine(10) }, fine(20), fine(10))?.[0]).toMatchObject({
      w: fine(10),
      h: fine(10),
    });
    expect(resizeWidget(layout, 'clock', { w: fine(6), h: fine(11) }, fine(20), fine(10))).toBeNull();
    expect(resizeWidget(layout, 'clock', { w: minW - 1, h: minH }, fine(20), fine(10))).toBeNull();
    expect(resizeWidget(layout, 'clock', { w: minW, h: minH - 1 }, fine(20), fine(10))).toBeNull();
    expect(resizeWidget(layout, 'quote', { w: fine(6), h: fine(3) }, fine(20), fine(10))).toBeNull();
  });

  it('leaves the other widgets as they are', () => {
    expect(resizeWidget(layout, 'clock', { w: fine(9), h: fine(4) }, fine(20), fine(10))?.[1]).toBe(layout[1]);
  });
});

describe('placeWidget', () => {
  const full: GridItem[] = [{ i: 'clock', x: 0, y: 0, w: fine(32), h: fine(18) }];

  it('returns the layout as it is when the widget is already there', () => {
    const layout = defaultLayout.items;
    expect(placeWidget(layout, 'clock', BIG)).toBe(layout);
  });

  it('puts it at its remembered place, scaled to a 16-row window, with its alignment', () => {
    const remembered: GridItem = { i: 'todo', x: fine(2), y: fine(9), w: fine(8), h: fine(9), a: 'end' };
    expect(placeWidget([], 'todo', SHORT, remembered)).toEqual([
      { i: 'todo', x: fine(2), y: fine(8), w: fine(8), h: fine(8), a: 'end' },
    ]);
  });

  it('never lower than the minimum height, nor wider than the grid', () => {
    const remembered: GridItem = { i: 'todo', x: 0, y: 0, w: fine(40), h: fine(1) };
    expect(placeWidget([], 'todo', SMALL, remembered)).toEqual([
      { i: 'todo', x: 0, y: 0, w: SMALL_COLS, h: WIDGETS.todo.minH },
    ]);
  });

  it('uses the small default place on a narrow window', () => {
    expect(placeWidget([], 'todo', SMALL)).toEqual([{ i: 'todo', ...WIDGETS.todo.small }]);
  });

  it('falls back to the first free spot at its size, then at its minimum, then refuses', () => {
    const blocked: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: fine(24), h: fine(18) },
      { i: 'weather', x: fine(24), y: fine(3), w: fine(8), h: fine(2) },
    ];
    expect(placeWidget(blocked, 'todo', BIG)?.[2]).toEqual({
      i: 'todo',
      x: fine(24),
      y: fine(5),
      w: fine(8),
      h: fine(7),
    });
    const narrow: GridItem[] = [{ i: 'clock', x: 0, y: 0, w: fine(26), h: fine(18) }];
    expect(placeWidget(narrow, 'todo', BIG)?.[1]).toEqual({
      i: 'todo',
      x: fine(26),
      y: 0,
      w: WIDGETS.todo.minW,
      h: WIDGETS.todo.minH,
    });
    expect(placeWidget(full, 'todo', BIG)).toBeNull();
  });
});

describe('layoutPatch and resetPatch', () => {
  it('stores a wide layout in items, with its pins and the kept ones once each', () => {
    const drawn = sanitizeLayout([], BIG_COLS, STORED_ROWS, false, ['todo']);
    const patch = layoutPatch(drawn, BIG, { items: [], pinned: ['todo', 'gmail'] });
    expect(patch.pinned).toEqual(['todo', 'gmail']);
    expect(patch.items).toEqual(drawn);
    expect(patch).toMatchObject({ v: 2, small: stored().small });
  });

  it('adds kept places after the drawn ones, and never twice', () => {
    const drawn = defaultLayout.items.filter((g) => g.i !== 'quote');
    const kept = {
      items: [
        { i: 'quote' as const, x: 0, y: 0, w: fine(6), h: fine(2) },
        { i: 'clock' as const, x: 0, y: 0, w: fine(6), h: fine(3) },
      ],
      pinned: [],
    };
    const patch = layoutPatch(drawn, BIG, kept);
    expect(patch.items!.map((g) => g.i)).toEqual([...drawn.map((g) => g.i), 'quote']);
    expect(patch.items![patch.items!.length - 1]).toEqual(kept.items[0]);
  });

  it('stores a narrow layout in small', () => {
    const drawn = layoutFor(stored(), SMALL);
    const patch = layoutPatch(drawn, SMALL);
    expect(patch).toMatchObject({ v: 2, items: stored().items, small: drawn, pinned: [] });
  });

  it('resets only the shape in use', () => {
    expect(resetPatch(BIG)).toEqual({ items: defaultLayout.items, pinned: [], off: [], template: '' });
    expect(resetPatch(SMALL)).toEqual({ small: [], pinned: [], off: [], template: '' });
  });

  it('lists the optional widgets a layout holds', () => {
    expect(
      pinnedIn([
        { i: 'clock', x: 0, y: 0, w: fine(1), h: fine(1) },
        { i: 'gmail', x: 0, y: 0, w: fine(1), h: fine(1) },
      ]),
    ).toEqual(['gmail']);
  });
});

describe('describePlace', () => {
  it('names the widget and counts from 1', () => {
    expect(describePlace({ i: 'links', x: 0, y: 0, w: fine(11), h: fine(2) })).toBe(
      `Quick links: column 1, row 1, ${fine(11)} by ${fine(2)}`,
    );
  });
});

const PLAYER_M = { h: [8, 0], o: [12, 4], an: 'sw' };

describe('default places', () => {
  it('put each widget where the page had it, wide and narrow', () => {
    const places = Object.fromEntries(WIDGET_IDS.map((i) => [i, [WIDGETS[i].big, WIDGETS[i].small]]));
    const p = (x: number, y: number, w: number, h: number) => ({ x: fine(x), y: fine(y), w: fine(w), h: fine(h) });
    expect(places).toEqual({
      weather: [p(0, 0, 6, 2), p(0, 0, 4, 2)],
      links: [p(7, 0, 11, 2), p(4, 0, 7, 2)],
      spotify: [p(18, 0, 9, 2), p(11, 0, 5, 2)],
      clock: [p(8, 4, 16, 6), p(2, 2, 12, 4)],
      finance: [p(1, 4, 7, 9), p(11, 13, 5, 4)],
      focus: [p(8, 10, 16, 4), p(2, 6, 12, 4)],
      quote: [p(8, 15, 16, 3), p(2, 10, 12, 3)],
      // Small at rest like the settings button; it grows from the bottom left (#647).
      player: [
        { ...p(0, 14, 2, 2), m: PLAYER_M },
        { ...p(0, 14, 2, 2), m: PLAYER_M },
      ],
      search: [p(8, 2, 16, 2), p(2, 2, 12, 2)],
      todo: [p(24, 3, 8, 7), p(10, 8, 6, 6)],
      calendar: [p(24, 10, 8, 6), p(0, 8, 6, 6)],
      history: [p(24, 3, 8, 7), p(10, 8, 6, 6)],
      toptracks: [p(24, 10, 8, 6), p(0, 8, 6, 6)],
      gmail: [p(24, 3, 8, 7), p(10, 8, 6, 6)],
      github: [p(24, 10, 8, 6), p(0, 8, 6, 6)],
    });
  });
});

describe('more edges', () => {
  it('a remembered place off the grid is not used', () => {
    expect(placeWidget([], 'todo', BIG, { i: 'todo', x: fine(-2), y: 0, w: fine(8), h: fine(7) })).toEqual([
      { i: 'todo', x: 0, y: 0, w: fine(8), h: fine(7) },
    ]);
    expect(placeWidget([], 'todo', BIG, { i: 'todo', x: fine(3), y: fine(-2), w: fine(8), h: fine(7) })).toEqual([
      { i: 'todo', x: 0, y: 0, w: fine(8), h: fine(7) },
    ]);
  });

  it('a swap may use cells the other widget leaves', () => {
    const layout: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: fine(6), h: fine(3) },
      { i: 'focus', x: fine(6), y: 0, w: fine(8), h: fine(3) },
    ];
    expect(moveWidget(layout, 'clock', { x: fine(8), y: 0, w: fine(6), h: fine(3) }, fine(20), fine(3))).toEqual([
      { i: 'clock', x: fine(8), y: 0, w: fine(6), h: fine(3) },
      { i: 'focus', x: 0, y: 0, w: fine(8), h: fine(3) },
    ]);
  });

  it('mirrors end to start', () => {
    expect(mirror([{ i: 'links', x: 0, y: 0, w: fine(4), h: fine(2), a: 'end' }], fine(10))).toEqual([
      { i: 'links', x: fine(6), y: 0, w: fine(4), h: fine(2), a: 'start' },
    ]);
  });

  it('resizes the widget named, wherever it is in the list', () => {
    const layout: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: fine(6), h: fine(3) },
      { i: 'focus', x: fine(10), y: 0, w: fine(8), h: fine(3) },
    ];
    expect(resizeWidget(layout, 'focus', { w: fine(9), h: fine(4) }, fine(20), fine(10))).toEqual([
      layout[0],
      { i: 'focus', x: fine(10), y: 0, w: fine(9), h: fine(4) },
    ]);
  });

  it('snapToCentre offers both axes, then each alone', () => {
    // An odd width and height: each can grow or shrink by a cell to be centred.
    const at = (total: number, size: number) => (total - size) / 2;
    const tile = { x: fine(13), y: fine(6), w: fine(7) + 1, h: fine(5) + 1 };
    const [wide, narrow] = [tile.w + 1, tile.w - 1];
    const [tall, short] = [tile.h + 1, tile.h - 1];
    const px = (w: number) => at(BIG_COLS, w);
    const py = (h: number) => at(STORED_ROWS, h);
    expect(snapToCentre('clock', tile, BIG_COLS, STORED_ROWS)).toEqual([
      { place: { x: px(wide), y: py(tall), w: wide, h: tall }, centred: true, middle: true },
      { place: { x: px(wide), y: py(short), w: wide, h: short }, centred: true, middle: true },
      { place: { x: px(narrow), y: py(tall), w: narrow, h: tall }, centred: true, middle: true },
      { place: { x: px(narrow), y: py(short), w: narrow, h: short }, centred: true, middle: true },
      { place: { ...tile, x: px(wide), w: wide }, centred: true, middle: false },
      { place: { ...tile, x: px(narrow), w: narrow }, centred: true, middle: false },
      { place: { ...tile, y: py(tall), h: tall }, centred: false, middle: true },
      { place: { ...tile, y: py(short), h: short }, centred: false, middle: true },
    ]);
  });

  it('snapToCentre never makes a tile larger than the grid', () => {
    expect(snapToCentre('clock', { x: 0, y: 0, w: fine(6), h: fine(18) }, BIG_COLS, STORED_ROWS - 1)).toEqual([
      { place: { x: 0, y: 0, w: fine(6), h: STORED_ROWS - 1 }, centred: false, middle: true },
    ]);
  });
});
