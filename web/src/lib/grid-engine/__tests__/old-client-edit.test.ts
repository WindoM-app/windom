import { describe, expect, it } from 'vitest';
import { defaultLayout, layoutPatch, type GridItem, type LayoutSettings } from '../../dashboard-grid';
import { LAYOUT_VERSION, migrateLayout, scaleItems, stampLayout, sumOf } from '../migrate';
import { applyTemplate } from '../../templates';

const wide = (x: number): GridItem[] => [
  { i: 'clock', x, y: 2, w: 8, h: 4 },
  { i: 'search', x: 1, y: 9, w: 6, h: 2 },
];
const narrow: GridItem[] = [{ i: 'clock', x: 0, y: 1, w: 6, h: 3 }];

/** What a 1.12.1 client does to a synced layout: spread the stored section, overwrite one list. */
const oldClientEdit = (stored: LayoutSettings, patch: Partial<LayoutSettings>): LayoutSettings => ({
  ...stored,
  ...patch,
});

const v2 = (): LayoutSettings => ({
  ...defaultLayout,
  ...stampLayout({ items: wide(20), small: narrow }, defaultLayout),
  off: ['finance'],
});

describe('a v2 layout edited by a client from before the finer grid', () => {
  it('leaves an untouched layout alone', () => {
    const s = v2();
    expect(migrateLayout(s)).toBe(s);
  });

  it('converts the wide list the old client rewrote, and keeps the narrow one and what is hidden', () => {
    const oldWide = wide(5); // old-grid places
    const edited = oldClientEdit(v2(), { items: oldWide });
    expect(edited.v).toBe(LAYOUT_VERSION); // the marker survives, which is the bug
    const out = migrateLayout(edited);
    expect(out.items).toEqual(scaleItems(oldWide));
    expect(out.small).toEqual(narrow);
    expect(out.off).toEqual(['finance']);
  });

  it('converts only the narrow list when only that was rewritten', () => {
    const oldSmall: GridItem[] = [{ i: 'clock', x: 1, y: 1, w: 3, h: 2 }];
    const out = migrateLayout(oldClientEdit(v2(), { small: oldSmall }));
    expect(out.small).toEqual(scaleItems(oldSmall));
    expect(out.items).toEqual(wide(20));
  });

  it('is not fooled by an old-client toggle of a hidden widget', () => {
    const s = v2();
    expect(migrateLayout(oldClientEdit(s, { off: [] }))).toEqual(oldClientEdit(s, { off: [] }));
  });

  it('writes the converted layout back with fresh checksums on the next save', () => {
    const edited = oldClientEdit(v2(), { items: wide(5) });
    const stored = migrateLayout(edited);
    const patch = layoutPatch(stored.items, { small: false } as never, undefined, stored);
    const merged = { ...edited, ...patch };
    expect(migrateLayout(merged as LayoutSettings)).toEqual(merged);
  });

  it('trusts a v2 layout with no checksums (written before they existed)', () => {
    const legacy: LayoutSettings = { ...defaultLayout, v: 2, items: wide(5), small: [] };
    expect(migrateLayout(legacy)).toBe(legacy);
  });

  it('applying a template stamps both lists', () => {
    const patch = applyTemplate({ id: 't', settings: {}, layout: wide(20), pinned: [], off: [] }, v2())
      .layout as LayoutSettings;
    expect(patch.chk).toEqual({ items: sumOf(patch.items), small: sumOf(patch.small) });
  });
});
