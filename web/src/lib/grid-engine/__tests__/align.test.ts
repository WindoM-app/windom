import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  WIDGETS,
  WIDGET_IDS,
  directionFor,
  mirror,
  sanitizeLayout,
  STORED_ROWS,
  type Align,
  type GridItem,
} from '../../dashboard-grid';
import { ALIGN_ORDER, isCentred, positionOf, stepPosition, withDirection, withPosition } from '../align';

const item = (extra: Partial<GridItem> = {}): GridItem => ({ i: 'clock', x: 4, y: 2, w: 20, h: 8, ...extra });

describe('positionOf', () => {
  it("is the widget's own horizontal default and the vertical middle for an untouched tile", () => {
    expect(positionOf({ i: 'weather', x: 0, y: 0, w: 12, h: 4 })).toEqual({ h: WIDGETS.weather.align, v: 'center' });
    expect(directionFor(item())).toBe('col');
  });

  it('reads what the user chose on each axis', () => {
    expect(positionOf(item({ a: 'end', va: 'start' }))).toEqual({ h: 'end', v: 'start' });
    expect(isCentred(item({ a: 'center' }))).toBe(true);
    expect(isCentred(item({ a: 'center', va: 'end' }))).toBe(false);
  });
});

describe('withPosition / withDirection', () => {
  it('changes one tile and one axis at a time, and the vertical middle stores nothing', () => {
    const layout = [item(), item({ i: 'quote' })];
    const a = withPosition(layout, 'clock', { v: 'end' });
    expect(a[0]).toMatchObject({ va: 'end' });
    expect(a[1]).toBe(layout[1]);
    const b = withPosition(a, 'clock', { h: 'start' });
    expect(b[0]).toMatchObject({ a: 'start', va: 'end' });
    expect('va' in withPosition(b, 'clock', { v: 'center' })[0]).toBe(false);
  });

  it('a column stores nothing; a row is stored', () => {
    const row = withDirection([item()], 'clock', 'row');
    expect(row[0].d).toBe('row');
    expect('d' in withDirection(row, 'clock', 'col')[0]).toBe(false);
  });
});

describe('stepPosition', () => {
  it('moves one spot and stops at the edge', () => {
    expect(stepPosition({ h: 'center', v: 'center' }, 'ArrowRight')).toEqual({ h: 'end', v: 'center' });
    expect(stepPosition({ h: 'end', v: 'center' }, 'ArrowRight')).toEqual({ h: 'end', v: 'center' });
    expect(stepPosition({ h: 'start', v: 'start' }, 'ArrowUp')).toEqual({ h: 'start', v: 'start' });
    expect(stepPosition({ h: 'start', v: 'start' }, 'a')).toBeNull();
  });
});

describe('sanitising', () => {
  const clean = (extra: Partial<GridItem>) =>
    sanitizeLayout(
      [item(extra)],
      BIG_COLS,
      STORED_ROWS,
      false,
      [],
      new Set(WIDGET_IDS.filter((i) => i !== 'clock')),
    )[0];

  it('keeps a chosen vertical spot and a row', () => {
    expect(clean({ va: 'end', d: 'row' })).toMatchObject({ va: 'end', d: 'row' });
  });

  it('drops the defaults and unknown values, so an untouched tile stores nothing', () => {
    const g = clean({ va: 'center', d: 'col' });
    expect('va' in g).toBe(false);
    expect('d' in g).toBe(false);
    const bad = clean({ va: 'top' as Align, d: 'diagonal' as 'row' });
    expect('va' in bad).toBe(false);
    expect('d' in bad).toBe(false);
  });
});

describe('mirror', () => {
  const states: Partial<GridItem>[] = [];
  for (const a of [undefined, ...ALIGN_ORDER])
    for (const va of [undefined, ...ALIGN_ORDER])
      for (const d of [undefined, 'row', 'col'] as const) states.push({ a, va, d });

  it('flips only the horizontal axis, and twice is the identity', () => {
    for (const s of states) {
      const own = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined));
      const layout = [item(own)];
      const m = mirror(layout, BIG_COLS)[0];
      expect(m.va).toBe(layout[0].va);
      expect(m.d).toBe(layout[0].d);
      expect(m.a).toBe(s.a && ({ start: 'end', center: 'center', end: 'start' } as const)[s.a]);
      expect(mirror(mirror(layout, BIG_COLS), BIG_COLS)).toEqual(layout);
    }
  });
});
