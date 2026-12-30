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
  layoutFits,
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

  it('applying Minimal after Night Owl leaves nothing purple', () => {
    const night = applyTemplate(
      TEMPLATES.find((t) => t.id === 'night')!,
      defaultSettings.layout,
    );
    expect(night.clock!.color).toBe('#a78bfa');
    expect(applyTemplate(TEMPLATES[0]!, night.layout!).clock!.color).toBe('#ffffff');
  });

  it('saves and restores the narrow arrangement beside the wide one', () => {
    const narrow = sanitizeLayout([{ i: 'clock', x: 0, y: 20, w: 24, h: 8 }], 32, STORED_ROWS, true);
    const mine = captureTemplate(
      { ...defaultSettings, layout: { ...defaultSettings.layout, small: narrow } },
      'Mine',
      'mine-1',
    );
    expect(mine.small).toEqual(narrow);
    const elsewhere = { ...defaultSettings.layout, small: [{ i: 'quote' as const, x: 0, y: 0, w: 28, h: 8 }] };
    expect(applyTemplate({ ...mine, layout: mine.items }, elsewhere).layout!.small).toEqual(narrow);
    // Never arranged when it was saved: narrow windows go back to their defaults.
    const plain = captureTemplate(defaultSettings, 'Plain', 'mine-2');
    expect(applyTemplate({ ...plain, layout: plain.items }, elsewhere).layout!.small).toEqual([]);
  });

  it('applying one without a narrow layout names it, keeps the narrow one and keeps saved templates', () => {
    const current = { ...defaultSettings.layout, small: [{ i: 'clock' as const, x: 0, y: 0, w: 8, h: 4 }], saved: [] };
    const patch = applyTemplate(TEMPLATES[0], current);
    expect(patch.layout).toMatchObject({ template: 'minimal', small: current.small, saved: [] });
    expect(patch.weather).toEqual({ show: false });
  });

  it('applying one sets which core widgets are off and pinned explicitly, whatever the page had', () => {
    const current = { ...defaultSettings.layout, off: ['finance' as const], pinned: ['history' as const] };
    expect(applyTemplate(TEMPLATES[0], current).layout).toMatchObject({
      off: ['spotify', 'finance', 'player'],
      pinned: [],
    });
    const dashboard = TEMPLATES.find((t) => t.id === 'dashboard')!;
    expect(applyTemplate(dashboard, current).layout).toMatchObject({ off: [], pinned: ['todo', 'calendar'] });
  });

  it.each([
    ['minimal', ['spotify', 'finance', 'player']],
    ['night', ['spotify', 'finance', 'player']],
    ['focus-only', ['spotify', 'finance', 'player']],
    ['inspiration', ['spotify', 'finance', 'player']],
    ['dashboard', []],
  ])('%s hides what its description leaves out', (id, off) => {
    expect(TEMPLATES.find((t) => t.id === id)!.off ?? []).toEqual(off);
  });

  it('Minimal and Inspiration show only what they say: no weather or links beyond the description', () => {
    const inspiration = TEMPLATES.find((t) => t.id === 'inspiration')!;
    expect(inspiration.settings.weather?.show).toBe(false);
    const dashboard = TEMPLATES.find((t) => t.id === 'dashboard')!;
    expect(dashboard.off ?? []).toEqual([]);
    expect(dashboard.settings.weather?.show).toBe(true);
    expect(dashboard.settings.widgets).toEqual({ showLinks: true, showFocus: true, showQuotes: true });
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

  it('capture keeps the core widgets that are off, and apply puts them back off', () => {
    const t = captureTemplate(
      { ...settings, layout: { ...settings.layout, off: ['spotify', 'player'] } },
      'n',
      'mine-1',
    );
    expect(t.off).toEqual(['spotify', 'player']);
    expect(applyTemplate({ ...t, layout: t.items }, defaultSettings.layout).layout!.off).toEqual(['spotify', 'player']);
    expect(captureTemplate(settings, 'n', 'mine-2')).not.toHaveProperty('off');
  });

  it('the real worst-case layout section (all 15 widgets, fully styled, locked and grouped, in both lists) still fits, and an impossible one is caught', () => {
    const ap: NonNullable<GridItem['ap']> = { s: 't', c: '#aabbcc80', sh: 3, e: ['b', 'n', 'g', 'i'], rr: 100 };
    const heavy = WIDGET_IDS.map((i, n) => ({
      i,
      x: (n % 8) * 8,
      y: Math.floor(n / 8) * 5,
      w: WIDGETS[i].minW,
      h: WIDGETS[i].minH,
      a: 'start' as const,
      va: 'end' as const,
      d: 'col' as const,
      lk: true,
      g: 'abcd1234',
      z: -50,
      ov: true,
      m: { h: [64, 64] as [number, number], o: [64, 64] as [number, number], an: 'se' as const },
      ap,
    }));
    const full = {
      ...defaultSettings.layout,
      items: heavy,
      small: heavy,
      pinned: pinnedAll,
      off: ['spotify' as const, 'finance' as const, 'player' as const],
      template: `mine-${'z'.repeat(9)}`,
    };
    // Measured 2026-12: about 7.1 KB of the 7.6 KB budget; the 8,192 B item limit is not reachable with 15 widgets.
    expect(itemBytes('layout', full)).toBeLessThan(7600);
    expect(layoutFits(full)).toBe(true);
    // More tiles than widgets (a hand-edited or corrupt import) is what the guard exists for.
    const stuffed = { ...full, items: [...heavy, ...heavy], small: [...heavy, ...heavy] };
    expect(layoutFits(stuffed)).toBe(false);
    expect(layoutFits(defaultSettings.layout)).toBe(true);
  });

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

  it('a list past one sync item is spread over several, not refused', () => {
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
    expect(templatesFit(Array.from({ length: MAX_SAVED_TEMPLATES }, () => one))).toBe(true);
    // One that could not be an item of its own is refused.
    expect(templatesFit([{ ...one, items: Array.from({ length: 8 }, () => items).flat() }])).toBe(false);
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
  });

  it('counts the content position and direction of every tile (#646): six pass one item, and are still stored', () => {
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
    expect(templatesFit(list(MAX_SAVED_TEMPLATES))).toBe(true);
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
    expect(per - itemBytes('templates', { saved: [bare] })).toBeGreaterThan(0);
    expect(templatesFit(list(MAX_SAVED_TEMPLATES))).toBe(true);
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
