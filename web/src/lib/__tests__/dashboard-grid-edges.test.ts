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

const BIG: GridShape = { cols: 32, rows: 18, colWidth: 40, rowHeight: 40, small: false };
const SHORT: GridShape = { ...BIG, rows: 16 };
const SMALL: GridShape = { ...BIG, cols: 16, small: true };
const stored = (over: Partial<LayoutSettings> = {}): LayoutSettings => ({ ...defaultLayout, ...over });

describe('gridShape', () => {
  // A column is (width - 2*16 padding - 31*8 gaps) / 32; 24 px needs 1048 px.
  it('keeps 32 columns down to 24 px each', () => {
    expect(gridShape(1048, 1000)).toMatchObject({ cols: BIG_COLS, small: false, colWidth: 24 });
    expect(gridShape(1047, 1000)).toMatchObject({ cols: SMALL_COLS, small: true });
    expect(gridShape(1047, 1000).colWidth).toBeCloseTo((1047 - 32 - 15 * 8) / 16);
  });

  // A row is (height - 32 - 17*8) / 18; 32 px needs 744 px.
  it('keeps 18 rows down to 32 px each', () => {
    expect(gridShape(1600, 744)).toMatchObject({ rows: 18, rowHeight: 32 });
    const short = gridShape(1600, 743);
    expect(short.rows).toBe(16);
    expect(short.rowHeight).toBeCloseTo((743 - 32 - 15 * 8) / 16);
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
      v: 1,
      items: CORE_WIDGET_IDS.map((i) => ({ i, ...WIDGETS[i].big })),
      small: [],
      template: '',
      pinned: [],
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
});

describe('sanitizeLayout', () => {
  it('drops entries that are not widgets', () => {
    const items = [
      null,
      'clock',
      { i: 7, x: 0, y: 0, w: 6, h: 3 },
      { i: 'clock', x: 0.5, y: 0, w: 6, h: 3 },
      { i: 'clock', x: 0, y: '0', w: 6, h: 3 },
      { i: 'clock', x: 0, y: 0, w: 6 },
      { i: 'clock', x: 1, y: 1, w: 6, h: 3 },
    ];
    expect(sanitizeLayout(items, BIG_COLS, STORED_ROWS).find((g) => g.i === 'clock')).toEqual({
      i: 'clock',
      x: 1,
      y: 1,
      w: 6,
      h: 3,
    });
  });

  it('pulls a widget past an edge back inside the grid', () => {
    const items: GridItem[] = [
      { i: 'clock', x: -3, y: -2, w: 6, h: 3 },
      { i: 'focus', x: 40, y: 30, w: 8, h: 3 },
    ];
    const out = sanitizeLayout(items, BIG_COLS, STORED_ROWS);
    expect(out[0]).toEqual({ i: 'clock', x: 0, y: 0, w: 6, h: 3 });
    expect(out[1]).toEqual({ i: 'focus', x: 24, y: 15, w: 8, h: 3 });
  });

  it('caps a widget at the grid and lifts it to its minimum', () => {
    const out = sanitizeLayout([{ i: 'clock', x: 0, y: 0, w: 99, h: 1 }], 20, 10);
    expect(out[0]).toEqual({ i: 'clock', x: 0, y: 0, w: 20, h: 3 });
    expect(sanitizeLayout([{ i: 'clock', x: 0, y: 0, w: 6, h: 99 }], 20, 10)[0]).toMatchObject({ h: 10 });
  });

  it('sends a widget whose spot is taken to its default, then the first free spot', () => {
    const out = sanitizeLayout(
      [
        { i: 'weather', x: 0, y: 0, w: 6, h: 2 },
        { i: 'links', x: 0, y: 0, w: 6, h: 2 },
      ],
      BIG_COLS,
      STORED_ROWS,
    );
    expect(out[1]).toEqual({ i: 'links', ...WIDGETS.links.big });

    const busy = sanitizeLayout(
      [
        { i: 'weather', x: 7, y: 0, w: 11, h: 2 },
        { i: 'links', x: 7, y: 0, w: 11, h: 2 },
      ],
      BIG_COLS,
      STORED_ROWS,
    );
    expect(busy[1]).toEqual({ i: 'links', x: 18, y: 0, w: 11, h: 2 });
  });

  it('shrinks a widget to its minimum when only that fits, and leaves it out on a full grid', () => {
    // A 6-column, 3-row grid: the clock takes it whole at 6x3; focus (min 8) never fits.
    const out = sanitizeLayout([{ i: 'clock', x: 0, y: 0, w: 6, h: 3 }], 6, 3);
    expect(out).toEqual([{ i: 'clock', x: 0, y: 0, w: 6, h: 3 }]);

    // Weather wants 6x2 at a taken spot; only 3x2 is free.
    const tight = sanitizeLayout(
      [
        { i: 'clock', x: 0, y: 0, w: 6, h: 3 },
        { i: 'weather', x: 0, y: 0, w: 6, h: 2 },
      ],
      9,
      3,
    );
    expect(tight).toContainEqual({ i: 'weather', x: 6, y: 0, w: 3, h: 2 });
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
      w: 6,
      h: 2,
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
    { i: 'clock', x: 0, y: 0, w: 6, h: 3 },
    { i: 'focus', x: 10, y: 0, w: 8, h: 3 },
  ];

  it('refuses an unknown widget and any edge crossed', () => {
    expect(moveWidget(layout, 'quote', { x: 0, y: 5, w: 6, h: 2 }, 20, 10)).toBeNull();
    expect(moveWidget(layout, 'clock', { x: -1, y: 5, w: 6, h: 3 }, 20, 10)).toBeNull();
    expect(moveWidget(layout, 'clock', { x: 0, y: -1, w: 6, h: 3 }, 20, 10)).toBeNull();
    expect(moveWidget(layout, 'clock', { x: 15, y: 5, w: 6, h: 3 }, 20, 10)).toBeNull();
    expect(moveWidget(layout, 'clock', { x: 0, y: 8, w: 6, h: 3 }, 20, 10)).toBeNull();
  });

  it('moves right up to the edges', () => {
    expect(moveWidget(layout, 'clock', { x: 14, y: 7, w: 6, h: 3 }, 20, 10)).toEqual([
      { i: 'clock', x: 14, y: 7, w: 6, h: 3 },
      layout[1],
    ]);
  });

  it('exchanges cells outright when the other does not fit the old place at its own size', () => {
    const tight: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: 8, h: 3 },
      { i: 'focus', x: 8, y: 0, w: 10, h: 3 },
      { i: 'quote', x: 18, y: 0, w: 2, h: 3 },
    ];
    expect(moveWidget(tight, 'clock', { x: 9, y: 0, w: 8, h: 3 }, 20, 3)).toEqual([
      { i: 'clock', x: 8, y: 0, w: 10, h: 3 },
      { i: 'focus', x: 0, y: 0, w: 8, h: 3 },
      tight[2],
    ]);
  });

  it('refuses the exchange when one would go under its minimum', () => {
    const tight: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: 6, h: 3 },
      { i: 'focus', x: 6, y: 0, w: 12, h: 3 },
      { i: 'quote', x: 18, y: 0, w: 2, h: 3 },
    ];
    // Focus (min 8) cannot take the clock's 6 columns.
    expect(moveWidget(tight, 'clock', { x: 7, y: 0, w: 6, h: 3 }, 20, 3)).toBeNull();
    const short: GridItem[] = [
      { i: 'quote', x: 0, y: 0, w: 8, h: 2 },
      { i: 'clock', x: 8, y: 0, w: 8, h: 4 },
      { i: 'weather', x: 0, y: 2, w: 8, h: 2 },
    ];
    // The clock (min height 3) cannot take the quote's two rows.
    expect(moveWidget(short, 'quote', { x: 8, y: 0, w: 8, h: 2 }, 16, 4)).toBeNull();
    // With a taller quote it can.
    const tall: GridItem[] = [
      { i: 'quote', x: 0, y: 0, w: 8, h: 3 },
      { i: 'clock', x: 8, y: 0, w: 8, h: 4 },
      { i: 'weather', x: 0, y: 3, w: 8, h: 1 },
    ];
    expect(moveWidget(tall, 'quote', { x: 8, y: 0, w: 8, h: 3 }, 16, 4)).toEqual([
      { i: 'quote', x: 8, y: 0, w: 8, h: 4 },
      { i: 'clock', x: 0, y: 0, w: 8, h: 3 },
      tall[2],
    ]);
  });
});

describe('mirror', () => {
  it('flips x and start/end alignment, and leaves an unaligned item unaligned', () => {
    expect(
      mirror(
        [
          { i: 'clock', x: 2, y: 1, w: 6, h: 3, a: 'start' },
          { i: 'links', x: 0, y: 0, w: 4, h: 2 },
          { i: 'focus', x: 10, y: 5, w: 8, h: 3, a: 'center' },
        ],
        20,
      ),
    ).toEqual([
      { i: 'clock', x: 12, y: 1, w: 6, h: 3, a: 'end' },
      { i: 'links', x: 16, y: 0, w: 4, h: 2 },
      { i: 'focus', x: 2, y: 5, w: 8, h: 3, a: 'center' },
    ]);
  });
});

describe('layoutFor', () => {
  it('draws the stored layout as it is on an 18-row window', () => {
    expect(layoutFor(stored(), BIG)).toEqual(defaultLayout.items);
  });

  it('scales rows by both edges on a 16-row window, never under the minimum height', () => {
    const items: GridItem[] = [
      { i: 'clock', x: 0, y: 9, w: 6, h: 9 },
      { i: 'weather', x: 10, y: 4, w: 6, h: 2 },
    ];
    const drawn = layoutFor(stored({ items }), SHORT);
    expect(drawn).toContainEqual({ i: 'clock', x: 0, y: 8, w: 6, h: 8 });
    // y 4 → round(3.56) = 4; bottom 6 → round(5.33) = 5: one row, lifted to weather's minimum of 2.
    expect(drawn).toContainEqual({ i: 'weather', x: 10, y: 4, w: 6, h: 2 });
  });

  it('draws the small layout on a narrow window, and its defaults while it is empty', () => {
    expect(layoutFor(stored(), SMALL).find((g) => g.i === 'clock')).toEqual({ i: 'clock', ...WIDGETS.clock.small });
    const small: GridItem[] = [{ i: 'clock', x: 4, y: 12, w: 8, h: 4 }];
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
      { i: 'clock', x: 0, y: 0, w: 6, h: 3 },
      { i: 'quote', x: 0, y: 5, w: 6, h: 2 },
      { i: 'bogus' as never, x: 0, y: 0, w: 1, h: 1 },
    ];
    const kept = keptFor(
      stored({ items, pinned: ['todo', 'gmail', 'search'] }),
      BIG,
      [items[0], { i: 'search', x: 0, y: 10, w: 6, h: 2 }],
      new Set(['gmail', 'search']),
    );
    expect(kept).toEqual({ items: [items[1]], pinned: ['gmail'] });
  });

  it('reads the small layout on a narrow window, and copes with nothing stored', () => {
    const small: GridItem[] = [{ i: 'quote', x: 0, y: 5, w: 6, h: 2 }];
    expect(keptFor(stored({ small }), SMALL, [], new Set()).items).toEqual(small);
    const broken = { ...stored(), items: 'x', pinned: undefined } as unknown as LayoutSettings;
    expect(keptFor(broken, BIG, [], new Set())).toEqual({ items: [], pinned: [] });
    const missing = { ...stored(), small: undefined } as unknown as LayoutSettings;
    expect(keptFor(missing, SMALL, [], new Set()).items).toEqual([]);
  });
});

describe('resizeWidget', () => {
  const layout: GridItem[] = [
    { i: 'clock', x: 0, y: 0, w: 8, h: 4, a: 'start' },
    { i: 'focus', x: 10, y: 0, w: 8, h: 3 },
  ];

  it('accepts exactly the minimum and exactly the edge', () => {
    expect(resizeWidget(layout, 'clock', { w: 6, h: 3 }, 20, 10)?.[0]).toEqual({ i: 'clock', x: 0, y: 0, w: 6, h: 3 });
    expect(resizeWidget(layout, 'clock', { w: 10, h: 10 }, 20, 10)?.[0]).toMatchObject({ w: 10, h: 10 });
    expect(resizeWidget(layout, 'clock', { w: 6, h: 11 }, 20, 10)).toBeNull();
    expect(resizeWidget(layout, 'clock', { w: 5, h: 3 }, 20, 10)).toBeNull();
    expect(resizeWidget(layout, 'clock', { w: 6, h: 2 }, 20, 10)).toBeNull();
    expect(resizeWidget(layout, 'quote', { w: 6, h: 3 }, 20, 10)).toBeNull();
  });

  it('leaves the other widgets as they are', () => {
    expect(resizeWidget(layout, 'clock', { w: 9, h: 4 }, 20, 10)?.[1]).toBe(layout[1]);
  });
});

describe('placeWidget', () => {
  const full: GridItem[] = [{ i: 'clock', x: 0, y: 0, w: 32, h: 18 }];

  it('returns the layout as it is when the widget is already there', () => {
    const layout = defaultLayout.items;
    expect(placeWidget(layout, 'clock', BIG)).toBe(layout);
  });

  it('puts it at its remembered place, scaled to a 16-row window, with its alignment', () => {
    const remembered: GridItem = { i: 'todo', x: 2, y: 9, w: 8, h: 9, a: 'end' };
    expect(placeWidget([], 'todo', SHORT, remembered)).toEqual([{ i: 'todo', x: 2, y: 8, w: 8, h: 8, a: 'end' }]);
  });

  it('never lower than the minimum height, nor wider than the grid', () => {
    const remembered: GridItem = { i: 'todo', x: 0, y: 0, w: 40, h: 1 };
    expect(placeWidget([], 'todo', SMALL, remembered)).toEqual([{ i: 'todo', x: 0, y: 0, w: 16, h: 4 }]);
  });

  it('uses the small default place on a narrow window', () => {
    expect(placeWidget([], 'todo', SMALL)).toEqual([{ i: 'todo', ...WIDGETS.todo.small }]);
  });

  it('falls back to the first free spot at its size, then at its minimum, then refuses', () => {
    const blocked: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: 24, h: 18 },
      { i: 'weather', x: 24, y: 3, w: 8, h: 2 },
    ];
    expect(placeWidget(blocked, 'todo', BIG)?.[2]).toEqual({ i: 'todo', x: 24, y: 5, w: 8, h: 7 });
    const narrow: GridItem[] = [{ i: 'clock', x: 0, y: 0, w: 26, h: 18 }];
    expect(placeWidget(narrow, 'todo', BIG)?.[1]).toEqual({ i: 'todo', x: 26, y: 0, w: 6, h: 4 });
    expect(placeWidget(full, 'todo', BIG)).toBeNull();
  });
});

describe('layoutPatch and resetPatch', () => {
  it('stores a wide layout in items, with its pins and the kept ones once each', () => {
    const drawn = sanitizeLayout([], BIG_COLS, STORED_ROWS, false, ['todo']);
    const patch = layoutPatch(drawn, BIG, { items: [], pinned: ['todo', 'gmail'] });
    expect(patch.pinned).toEqual(['todo', 'gmail']);
    expect(patch.items).toEqual(drawn);
    expect(patch).not.toHaveProperty('small');
  });

  it('adds kept places after the drawn ones, and never twice', () => {
    const drawn = defaultLayout.items.filter((g) => g.i !== 'quote');
    const kept = {
      items: [
        { i: 'quote' as const, x: 0, y: 0, w: 6, h: 2 },
        { i: 'clock' as const, x: 0, y: 0, w: 6, h: 3 },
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
    expect(patch).toEqual({ small: drawn, pinned: [] });
  });

  it('resets only the shape in use', () => {
    expect(resetPatch(BIG)).toEqual({ items: defaultLayout.items, pinned: [] });
    expect(resetPatch(SMALL)).toEqual({ small: [], pinned: [] });
  });

  it('lists the optional widgets a layout holds', () => {
    expect(
      pinnedIn([
        { i: 'clock', x: 0, y: 0, w: 1, h: 1 },
        { i: 'gmail', x: 0, y: 0, w: 1, h: 1 },
      ]),
    ).toEqual(['gmail']);
  });
});

describe('describePlace', () => {
  it('names the widget and counts from 1', () => {
    expect(describePlace({ i: 'links', x: 0, y: 0, w: 11, h: 2 })).toBe('Quick links: column 1, row 1, 11 by 2');
  });
});

describe('default places', () => {
  it('put each widget where the page had it, wide and narrow', () => {
    const places = Object.fromEntries(WIDGET_IDS.map((i) => [i, [WIDGETS[i].big, WIDGETS[i].small]]));
    const p = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
    expect(places).toEqual({
      weather: [p(0, 0, 6, 2), p(0, 0, 4, 2)],
      links: [p(7, 0, 11, 2), p(4, 0, 7, 2)],
      spotify: [p(18, 0, 9, 2), p(11, 0, 5, 2)],
      clock: [p(8, 4, 16, 6), p(2, 2, 12, 4)],
      finance: [p(1, 4, 7, 9), p(11, 10, 5, 7)],
      focus: [p(8, 10, 16, 4), p(2, 6, 12, 4)],
      quote: [p(8, 15, 16, 3), p(0, 10, 11, 3)],
      player: [p(0, 13, 8, 4), p(0, 13, 8, 4)],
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
    expect(placeWidget([], 'todo', BIG, { i: 'todo', x: -2, y: 0, w: 8, h: 7 })).toEqual([
      { i: 'todo', x: 0, y: 0, w: 8, h: 7 },
    ]);
    expect(placeWidget([], 'todo', BIG, { i: 'todo', x: 3, y: -2, w: 8, h: 7 })).toEqual([
      { i: 'todo', x: 0, y: 0, w: 8, h: 7 },
    ]);
  });

  it('a swap may use cells the other widget leaves', () => {
    const layout: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: 6, h: 3 },
      { i: 'focus', x: 6, y: 0, w: 8, h: 3 },
    ];
    expect(moveWidget(layout, 'clock', { x: 8, y: 0, w: 6, h: 3 }, 20, 3)).toEqual([
      { i: 'clock', x: 8, y: 0, w: 6, h: 3 },
      { i: 'focus', x: 0, y: 0, w: 8, h: 3 },
    ]);
  });

  it('mirrors end to start', () => {
    expect(mirror([{ i: 'links', x: 0, y: 0, w: 4, h: 2, a: 'end' }], 10)).toEqual([
      { i: 'links', x: 6, y: 0, w: 4, h: 2, a: 'start' },
    ]);
  });

  it('resizes the widget named, wherever it is in the list', () => {
    const layout: GridItem[] = [
      { i: 'clock', x: 0, y: 0, w: 6, h: 3 },
      { i: 'focus', x: 10, y: 0, w: 8, h: 3 },
    ];
    expect(resizeWidget(layout, 'focus', { w: 9, h: 4 }, 20, 10)).toEqual([
      layout[0],
      { i: 'focus', x: 10, y: 0, w: 9, h: 4 },
    ]);
  });

  it('snapToCentre offers both axes, then each alone', () => {
    expect(snapToCentre('clock', { x: 13, y: 6, w: 7, h: 5 }, 32, 18)).toEqual([
      { place: { x: 12, y: 6, w: 8, h: 6 }, centred: true, middle: true },
      { place: { x: 12, y: 7, w: 8, h: 4 }, centred: true, middle: true },
      { place: { x: 13, y: 6, w: 6, h: 6 }, centred: true, middle: true },
      { place: { x: 13, y: 7, w: 6, h: 4 }, centred: true, middle: true },
      { place: { x: 12, y: 6, w: 8, h: 5 }, centred: true, middle: false },
      { place: { x: 13, y: 6, w: 6, h: 5 }, centred: true, middle: false },
      { place: { x: 13, y: 6, w: 7, h: 6 }, centred: false, middle: true },
      { place: { x: 13, y: 7, w: 7, h: 4 }, centred: false, middle: true },
    ]);
  });

  it('snapToCentre never makes a tile larger than the grid', () => {
    expect(snapToCentre('clock', { x: 0, y: 0, w: 6, h: 18 }, 32, 17)).toEqual([
      { place: { x: 0, y: 0, w: 6, h: 17 }, centred: false, middle: true },
    ]);
  });
});
