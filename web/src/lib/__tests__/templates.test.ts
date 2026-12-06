import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../types/settings';
import {
  BIG_COLS,
  OPTIONAL_WIDGET_IDS,
  STORED_ROWS,
  CORE_WIDGET_IDS,
  WIDGET_IDS,
  WIDGETS,
  sanitizeLayout,
  type GridItem,
} from '../dashboard-grid';
import {
  MAX_SAVED_TEMPLATES,
  TEMPLATES,
  applyTemplate,
  captureTemplate,
  shownInTemplate,
  templatesFit,
} from '../templates';

const overlap = (a: GridItem, b: GridItem) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('built-in templates', () => {
  it.each(TEMPLATES.map((t) => [t.id, t] as const))(
    '%s places its own widgets exactly, and every widget somewhere',
    (_, t) => {
      const items = applyTemplate(t, defaultSettings.layout).layout!.items;
      // What the template positions is kept as given: it was designed, not cleaned up.
      for (const g of t.layout) expect(items).toContainEqual(g);
      expect(items.map((g) => g.i).sort()).toEqual([...CORE_WIDGET_IDS, ...(t.pinned ?? [])].sort());
      for (const a of items) {
        expect(a.x + a.w).toBeLessThanOrEqual(BIG_COLS);
        expect(a.y + a.h).toBeLessThanOrEqual(STORED_ROWS);
        expect(a.w).toBeGreaterThanOrEqual(WIDGETS[a.i].minW);
        for (const b of items) if (a !== b) expect(overlap(a, b), `${a.i}/${b.i}`).toBe(false);
      }
    },
  );

  it('applying one names it, resets the narrow layout and keeps saved templates', () => {
    const current = { ...defaultSettings.layout, small: [{ i: 'clock' as const, x: 0, y: 0, w: 8, h: 4 }], saved: [] };
    const patch = applyTemplate(TEMPLATES[0], current);
    expect(patch.layout).toMatchObject({ template: 'minimal', small: [], saved: [] });
    expect(patch.weather).toEqual({ show: false });
  });

  it('a preview shows the clock always and what the template turns on', () => {
    expect([...shownInTemplate(TEMPLATES[0].settings)]).toEqual(['clock']);
    expect(shownInTemplate(TEMPLATES[3].settings).has('quote')).toBe(true);
  });
});

describe('saved templates', () => {
  it('capture positions, visibility and the clock, and apply back', () => {
    const settings = { ...defaultSettings, weather: { ...defaultSettings.weather, show: false } };
    const t = captureTemplate(settings, '  Mine  ', 'mine-1');
    expect(t.name).toBe('Mine');
    expect(t.settings.weather).toEqual({ show: false });
    expect(t.settings.clock?.size).toBe(defaultSettings.clock.size);
    expect(applyTemplate({ ...t, layout: t.items }, settings.layout).layout!.items).toEqual(t.items);
  });

  // chrome.storage.sync stores each settings section as one item of at most 8,192 bytes
  // (key + JSON). Measured with every optional widget pinned, the longest names and ids.
  const pinnedAll = [...OPTIONAL_WIDGET_IDS];
  const settings = {
    ...defaultSettings,
    clock: { ...defaultSettings.clock, color: 'rgba(255, 255, 255, 0.95)' },
    layout: { ...defaultSettings.layout, pinned: pinnedAll },
  };
  const itemBytes = (key: string, value: unknown) => new TextEncoder().encode(key + JSON.stringify(value)).length;

  it('the fullest layout section fits sync storage with room to spare', () => {
    const items = sanitizeLayout([], BIG_COLS, STORED_ROWS, false, pinnedAll);
    const layout = { ...settings.layout, items, small: items, template: `mine-${'z'.repeat(9)}` };
    expect(itemBytes('layout', layout)).toBeLessThan(4000);
  });

  it('the fullest templates section fits sync storage with room to spare', () => {
    // The worst case: every widget on the grid, each at its minimum size.
    const packed = WIDGET_IDS.map((i, n) => ({
      i,
      x: (n % 8) * 8,
      y: Math.floor(n / 8) * 5,
      w: WIDGETS[i].minW,
      h: WIDGETS[i].minH,
    }));
    const full = { ...settings, layout: { ...settings.layout, items: packed, pinned: [...pinnedAll] } };
    const one = captureTemplate(full, 'x'.repeat(40), `mine-${'z'.repeat(9)}`);
    const saved = Array.from({ length: MAX_SAVED_TEMPLATES }, () => one);
    expect(itemBytes('templates', { saved })).toBeLessThan(7600);
  });

  it('templatesFit refuses a list that would not fit one sync item, appearance included', () => {
    const ap: NonNullable<GridItem['ap']> = { s: 't', c: '#aabbcc', sh: 3, e: ['b', 'n', 'g', 'i'], r: 4 };
    const items = WIDGET_IDS.map((i, n) => ({
      i,
      x: (n % 8) * 8,
      y: Math.floor(n / 8) * 5,
      w: WIDGETS[i].minW,
      h: WIDGETS[i].minH,
      ap,
    }));
    const one = { ...captureTemplate(settings, 'x'.repeat(40), 'mine-zzzzzzzzz'), items };
    expect(templatesFit([one])).toBe(true);
    expect(templatesFit(Array.from({ length: MAX_SAVED_TEMPLATES }, () => one))).toBe(false);
  });

  it('counts the layer of a floating tile: ov and z cost bytes, and a template of them still fits', () => {
    const plain = WIDGET_IDS.map((i, n) => ({
      i,
      x: (n % 8) * 8,
      y: Math.floor(n / 8) * 5,
      w: WIDGETS[i].minW,
      h: WIDGETS[i].minH,
    }));
    const floating = plain.map((g) => ({ ...g, ov: true, z: -50 }));
    const of = (items: GridItem[]) => ({ ...captureTemplate(settings, 'x'.repeat(40), 'mine-zzzzzzzzz'), items });
    const bytes = (items: GridItem[]) => itemBytes('templates', { saved: [of(items)] });
    expect(bytes(floating)).toBeGreaterThan(bytes(plain));
    expect(templatesFit([of(floating)])).toBe(true);
    // Eight of them with every widget floating and styled is still caught by the budget.
    const ap: NonNullable<GridItem['ap']> = { s: 't', c: '#aabbcc', sh: 3, e: ['b', 'n', 'g', 'i'], r: 4 };
    const heavy = of(floating.map((g) => ({ ...g, ap })));
    expect(templatesFit(Array.from({ length: MAX_SAVED_TEMPLATES }, () => heavy))).toBe(false);
  });

  it('counts the content position and direction of every tile (#646): four such templates fit, six are refused', () => {
    // Worst case: every widget at its minimum, each carrying a, va and d (about 3 KB more over six templates).
    const placed = WIDGET_IDS.map((i, n) => ({
      i,
      x: (n % 8) * 8,
      y: Math.floor(n / 8) * 5,
      w: WIDGETS[i].minW,
      h: WIDGETS[i].minH,
      a: 'start' as const,
      va: 'start' as const,
      d: 'row' as const,
    }));
    const full = { ...settings, layout: { ...settings.layout, items: placed, pinned: [...pinnedAll] } };
    const one = captureTemplate(full, 'x'.repeat(40), `mine-${'z'.repeat(9)}`);
    const list = (n: number) => Array.from({ length: n }, () => one);
    expect(itemBytes('templates', { saved: list(6) })).toBeGreaterThan(8192);
    expect(templatesFit(list(4))).toBe(true);
    expect(templatesFit(list(MAX_SAVED_TEMPLATES))).toBe(false);
  });

  it('counts a lock and a group id on every tile (#648)', () => {
    // Worst case: every widget at its minimum, locked and in one group with an 8-character id.
    const placed = WIDGET_IDS.map((i, n) => ({
      i,
      x: (n % 8) * 8,
      y: Math.floor(n / 8) * 5,
      w: WIDGETS[i].minW,
      h: WIDGETS[i].minH,
      lk: true as const,
      g: 'abcdefgh',
    }));
    const plain = placed.map(({ lk: _lk, g: _g, ...rest }) => rest);
    const full = { ...settings, layout: { ...settings.layout, items: placed, pinned: [...pinnedAll] } };
    const one = captureTemplate(full, 'x'.repeat(40), `mine-${'z'.repeat(9)}`);
    expect(one.items.every((g) => g.lk === true && g.g === 'abcdefgh')).toBe(true);
    const bare = captureTemplate(
      { ...full, layout: { ...full.layout, items: plain } },
      'x'.repeat(40),
      'mine-zzzzzzzzz',
    );
    const list = (n: number) => Array.from({ length: n }, () => one);
    const per = itemBytes('templates', { saved: [one] });
    // Measured, reported in the PR: the cost per template, and how many of them the 7600-byte budget lets in.
    expect(per - itemBytes('templates', { saved: [bare] })).toBeGreaterThan(0);
    expect(templatesFit(list(MAX_SAVED_TEMPLATES))).toBe(false);
    // 1419 bytes a template (#658 raised the minimums; was 1411): five fit the 7600-byte budget, the sixth does not.
    expect(per).toBe(1419);
    expect(templatesFit(list(5))).toBe(true);
  });

  it('a saved template keeps what floats', () => {
    const layout = {
      ...settings.layout,
      items: [
        { i: 'clock' as const, x: 8, y: 4, w: 16, h: 6 },
        { i: 'weather' as const, x: 10, y: 5, w: 8, h: 4, ov: true, z: 2 },
      ],
    };
    const t = captureTemplate({ ...settings, layout }, 'n', 'mine-zzzzzzzzz');
    expect(t.items.find((g) => g.i === 'weather')).toMatchObject({ ov: true, z: 2 });
  });
});
