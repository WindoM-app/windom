import { describe, expect, it } from 'vitest';
import { defaultLayout, layoutPatch, type GridItem, type LayoutSettings } from '../../dashboard-grid';
import { migrateLayout } from '../migrate';
import { applyTemplate } from '../../templates';

/** What chrome.storage does to a value: JSON, with every object's keys returned sorted. */
const throughStorage = <T>(value: T): T =>
  JSON.parse(
    JSON.stringify(value, (_k, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
        : v,
    ),
  ) as T;

const wide: GridItem[] = [
  { i: 'clock', x: 20, y: 8, w: 24, h: 10 },
  { i: 'search', x: 2, y: 20, w: 12, h: 4 },
];

const reload = (layout: LayoutSettings) => migrateLayout(throughStorage(layout));

describe('a saved layout comes back from storage unchanged', () => {
  it('after arranging', () => {
    const stored: LayoutSettings = { ...defaultLayout, items: wide };
    const saved = { ...stored, ...layoutPatch(wide, { small: false } as never, undefined, stored) } as LayoutSettings;
    expect(reload(saved).items).toEqual(saved.items);
    expect(reload(reload(saved)).items).toEqual(saved.items);
  });

  it('after applying a template', () => {
    const saved = applyTemplate({ id: 't', settings: {}, layout: wide, pinned: [], off: [] }, defaultLayout)
      .layout as LayoutSettings;
    expect(reload(saved).items).toEqual(saved.items);
    expect(reload(saved).small).toEqual(saved.small);
  });

  it('when 1.14.0 left a checksum behind, and the next save removes it', () => {
    const damaged = {
      ...defaultLayout,
      v: 2,
      items: wide,
      chk: { items: 'x', small: 'y' },
    } as unknown as LayoutSettings;
    expect(reload(damaged).items).toEqual(wide);
    const next = { ...damaged, ...layoutPatch(wide, { small: false } as never, undefined, damaged) };
    expect(throughStorage(next)).not.toHaveProperty('chk');
  });
});
