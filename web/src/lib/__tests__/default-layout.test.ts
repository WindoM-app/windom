import { describe, expect, it } from 'vitest';
import { WIDGETS, defaultLayout, gridShape, layoutFor, notDrawn } from '../dashboard-grid';

describe('the composed default (#662)', () => {
  it('keeps every tile at or over its minimum', () => {
    for (const g of defaultLayout.items) {
      expect(g.w).toBeGreaterThanOrEqual(WIDGETS[g.i].minW);
      expect(g.h).toBeGreaterThanOrEqual(WIDGETS[g.i].minH);
    }
  });

  it('draws every core widget unchanged in the wide grid', () => {
    const drawn = layoutFor(defaultLayout, gridShape(1600, 900));
    expect(drawn.map((g) => g.i).sort()).toEqual(defaultLayout.items.map((g) => g.i).sort());
    expect(drawn.find((g) => g.i === 'weather')).toMatchObject({ x: 0, y: 0 });
  });
});

describe('notDrawn', () => {
  it('names on widgets with no place, and not hidden ones', () => {
    const layout = { ...defaultLayout, pinned: ['todo' as const, 'calendar' as const] };
    const drawn = layoutFor(layout, gridShape(1600, 900)).filter((g) => g.i !== 'todo' && g.i !== 'calendar');
    expect(notDrawn(layout, drawn, new Set(['calendar', 'finance', 'player']))).toEqual(['todo']);
  });
});
