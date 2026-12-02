import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../types/settings';
import { BIG_COLS, STORED_ROWS, WIDGET_IDS, WIDGETS, type GridItem } from '../dashboard-grid';
import { MAX_SAVED_TEMPLATES, TEMPLATES, applyTemplate, captureTemplate, shownInTemplate } from '../templates';

const overlap = (a: GridItem, b: GridItem) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('built-in templates', () => {
  it.each(TEMPLATES.map((t) => [t.id, t] as const))(
    '%s places its own widgets exactly, and every widget somewhere',
    (_, t) => {
      const items = applyTemplate(t, defaultSettings.layout).layout!.items;
      // What the template positions is kept as given: it was designed, not cleaned up.
      for (const g of t.layout) expect(items).toContainEqual(g);
      expect(items.map((g) => g.i).sort()).toEqual([...WIDGET_IDS].sort());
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

  it('the fullest layout section fits chrome.storage.sync (8192 bytes per item)', () => {
    const settings = {
      ...defaultSettings,
      clock: { ...defaultSettings.clock, color: 'rgba(255, 255, 255, 0.95)' },
    };
    const one = captureTemplate(settings, 'x'.repeat(40), `mine-${'z'.repeat(9)}`);
    const full = {
      ...defaultSettings.layout,
      small: defaultSettings.layout.items.map((g) => ({ ...g, x: 10, y: 10 })),
      template: one.id,
      saved: Array.from({ length: MAX_SAVED_TEMPLATES }, () => one),
    };
    const bytes = new TextEncoder().encode('layout' + JSON.stringify(full)).length;
    expect(bytes).toBeLessThan(7000);
  });
});
