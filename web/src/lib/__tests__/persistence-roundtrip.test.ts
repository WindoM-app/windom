/**
 * What is saved is what comes back: save, a storage that behaves like chrome.storage, reload,
 * and the same page - over random layouts, edits and window shapes.
 */
import { describe, it, expect } from 'vitest';
import { chromeClone, seeded } from '../__fixtures__/chrome-like';
import {
  CORE_WIDGET_IDS,
  OPTIONAL_WIDGET_IDS,
  defaultLayout,
  gridShape,
  keptFor,
  layoutFor,
  layoutPatch,
  moveWidget,
  resizeWidget,
  withAppearance,
  type GridItem,
  type GridShape,
  type LayoutSettings,
  type OptionalWidgetId,
} from '../dashboard-grid';
import { migrateLayout } from '../grid-engine/migrate';
import { applyTemplate, captureTemplate } from '../templates';
import { defaultSettings, type Settings } from '../../types/settings';

const SHAPES = {
  full: gridShape(1920, 1080),
  short: gridShape(1366, 650),
  narrow: gridShape(900, 1000),
  'narrow and short': gridShape(900, 600),
};

const byId = (l: GridItem[]) => Object.fromEntries(l.map((g) => [g.i, g]));

/** A few random edits, as the editor makes them. */
function edit(layout: GridItem[], shape: GridShape, r: ReturnType<typeof seeded>, times: number): GridItem[] {
  let draft = layout;
  for (let n = 0; n < times; n++) {
    const g = r.pick(draft);
    const kind = r.int(0, 2);
    const to = { x: r.int(0, shape.cols - g.w), y: r.int(0, shape.rows - g.h), w: g.w, h: g.h };
    const size = { w: g.w + r.int(-3, 3), h: g.h + r.int(-3, 3) };
    const next =
      kind === 0
        ? moveWidget(draft, g.i, to, shape.cols, shape.rows)
        : kind === 1
          ? resizeWidget(draft, g.i, size, shape.cols, shape.rows)
          : withAppearance(draft, g.i, { s: 's', c: '#ff0000', e: ['b', 'n'], rr: r.int(0, 100) });
    draft = next ?? draft;
  }
  return draft;
}

function randomStored(r: ReturnType<typeof seeded>): LayoutSettings {
  const pinned: OptionalWidgetId[] = OPTIONAL_WIDGET_IDS.filter(() => r.chance(0.25));
  const base = { ...defaultLayout, pinned };
  const drawn = edit(layoutFor(base, SHAPES.full), SHAPES.full, r, r.int(0, 12));
  return { ...base, ...layoutPatch(drawn, SHAPES.full, undefined, base) } as LayoutSettings;
}

/** Save `drawn`, put it through storage, read it back. */
function saveAndReload(stored: LayoutSettings, shape: GridShape, drawn: GridItem[], hidden = new Set<string>()) {
  const seen = new Set<string>([...layoutFor(stored, shape, hidden), ...drawn].map((g) => g.i));
  const patch = layoutPatch(drawn, shape, keptFor(stored, shape, drawn, hidden, seen), stored, hidden);
  return migrateLayout(chromeClone({ ...stored, ...patch }) as LayoutSettings);
}

describe.each(Object.entries(SHAPES))('save and reload in a %s window', (_, shape) => {
  // In blocks: Stryker's instrumentation makes one run of all 300 too long for the test timeout.
  it.each([1, 101, 201])('draws exactly what was saved (100 seeds from %i)', (first) => {
    for (let seed = first; seed < first + 100; seed++) {
      const r = seeded(seed);
      const stored = randomStored(r);
      const drawn = edit(layoutFor(stored, shape), shape, r, r.int(1, 6));
      const reloaded = saveAndReload(stored, shape, drawn);
      expect(byId(layoutFor(reloaded, shape)), `seed ${seed}`).toEqual(byId(drawn));
    }
  });

  it('is stable: saving again without a change stores the same thing', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = seeded(seed);
      const stored = randomStored(r);
      const once = saveAndReload(stored, shape, edit(layoutFor(stored, shape), shape, r, 3));
      const twice = saveAndReload(once, shape, layoutFor(once, shape));
      expect(byId(twice.items), `seed ${seed}`).toEqual(byId(once.items));
      expect(byId(twice.small), `seed ${seed}`).toEqual(byId(once.small));
    }
  });
});

describe('a save in one window leaves the rest of the layout alone', () => {
  it('in a short window, restyling one tile moves no tile on a tall one', () => {
    const places = (l: GridItem[]) => Object.fromEntries(l.map((g) => [g.i, `${g.x},${g.y},${g.w},${g.h}`]));
    for (let seed = 1; seed <= 300; seed++) {
      const stored = randomStored(seeded(seed));
      const layout = layoutFor(stored, SHAPES.short);
      const drawn = withAppearance(layout, layout[0]!.i, { s: 's', c: '#00ff00' });
      const reloaded = saveAndReload(stored, SHAPES.short, drawn);
      expect(places(layoutFor(reloaded, SHAPES.full)), `seed ${seed}`).toEqual(places(layoutFor(stored, SHAPES.full)));
    }
  });

  it('Reset in a short window stores the defaults themselves, not a rounded copy', () => {
    const stored = { ...randomStored(seeded(7)), pinned: [] };
    const target = layoutFor(defaultLayout, SHAPES.short);
    const reloaded = saveAndReload(stored, SHAPES.short, target);
    expect(byId(layoutFor(reloaded, SHAPES.full))).toEqual(byId(layoutFor(defaultLayout, SHAPES.full)));
  });

  it('in a narrow window, a pinned widget with no room there stays pinned', () => {
    const narrow = SHAPES['narrow and short'];
    const stored: LayoutSettings = { ...defaultLayout, pinned: [...OPTIONAL_WIDGET_IDS] };
    const layout = layoutFor(stored, narrow);
    expect(layout.length).toBeLessThan(layoutFor(stored, SHAPES.full).length); // some do not fit
    const reloaded = saveAndReload(stored, narrow, withAppearance(layout, 'clock', { s: 's' }));
    expect([...reloaded.pinned].sort()).toEqual([...OPTIONAL_WIDGET_IDS].sort());
  });
});

/** The settings after a patch, the way SettingsContext merges it: one level per section. */
function merged(settings: Settings, patch: Partial<Settings>): Settings {
  const next = { ...settings } as unknown as Record<string, object>;
  for (const [k, v] of Object.entries(patch)) next[k] = { ...next[k], ...(v as object) };
  return next as unknown as Settings;
}

describe('save as template, apply it later', () => {
  it('brings back the same wide page, with widgets hidden', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = seeded(seed);
      const off = CORE_WIDGET_IDS.filter((i) => ['spotify', 'finance', 'player'].includes(i) && r.chance(0.3));
      const flags = { showLinks: r.chance(0.7), showFocus: r.chance(0.7), showQuotes: r.chance(0.7) };
      const hidden = new Set<string>(off);
      if (!flags.showLinks) hidden.add('links');
      if (!flags.showFocus) hidden.add('focus');
      if (!flags.showQuotes) hidden.add('quote');

      const stored = { ...randomStored(r), off };
      // Arrange with those widgets gone, so others may take their places.
      const drawn = edit(layoutFor(stored, SHAPES.full, hidden), SHAPES.full, r, r.int(0, 8));
      const settings: Settings = {
        ...defaultSettings,
        widgets: { ...defaultSettings.widgets, ...flags },
        layout: saveAndReload(stored, SHAPES.full, drawn, hidden),
      };
      const before = layoutFor(settings.layout, SHAPES.full, hidden);
      const saved = chromeClone(captureTemplate(settings, 'Mine', 'mine-1'));

      const other: Settings = { ...defaultSettings, layout: { ...defaultLayout, off: ['spotify'] } };
      const applied = merged(other, applyTemplate({ ...saved, layout: saved.items }, other.layout));
      expect(byId(layoutFor(chromeClone(applied.layout), SHAPES.full, hidden)), `seed ${seed}`).toEqual(byId(before));
    }
  });

  it('undo of an apply on a fresh page brings the hidden widgets back', () => {
    const settings: Settings = chromeClone(defaultSettings);
    const patch = applyTemplate({ id: 'minimal', settings: {}, layout: [], off: ['spotify'] }, settings.layout);
    // What the gallery's Undo does: put the sections it read before back, merged the same way.
    const undone = merged(merged(settings, patch), { layout: settings.layout });
    expect(undone.layout.off ?? []).toEqual([]);
  });

  it('a long name ending in an emoji is not cut through the middle of it', () => {
    const saved = captureTemplate(defaultSettings, `${'a'.repeat(39)}\u{1F600}`, 'mine-1');
    expect(/\p{Surrogate}/u.test(saved.name)).toBe(false);
  });
});
