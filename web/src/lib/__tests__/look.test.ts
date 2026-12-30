import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../types/settings';
import { isDefaultLook, lookDifferences, lookOf, pickLook, sameLook, stripLook, withLook } from '../look';
import { chromeClone } from '../__fixtures__/chrome-like';

const clone = (): Settings => structuredClone(defaultSettings);
const purple = () => {
  const s = clone();
  s.clock.color = '#a78bfa';
  return s;
};

describe('the look of a page, compared by meaning', () => {
  it('is the same after chrome.storage sorted every key', () => {
    const s = purple();
    s.layout.items[3]!.ap = { s: 't', c: '#ff0000', rr: 20 };
    expect(sameLook(lookOf(s), lookOf(chromeClone(s)))).toBe(true);
    expect(isDefaultLook(lookOf(chromeClone(defaultSettings)))).toBe(true);
  });

  it('ignores order, the template badge, empty narrow lists and false traits', () => {
    const s = clone();
    s.layout.items = [...s.layout.items].reverse().map((g) => ({ ...g, lk: false, z: 0 }));
    s.layout.template = 'night';
    s.clock.color = '#FFFFFF';
    expect(isDefaultLook(lookOf(s))).toBe(true);
  });

  it('sees a moved tile, a narrow arrangement, a hidden widget and a clock colour', () => {
    const moved = clone();
    moved.layout.items = moved.layout.items.map((g) => (g.i === 'clock' ? { ...g, x: g.x + 2 } : g));
    const narrow = clone();
    narrow.layout.small = [{ i: 'clock', x: 0, y: 20, w: 24, h: 8 }];
    const hidden = clone();
    hidden.widgets.showQuotes = false;
    for (const other of [moved, narrow, hidden, purple()]) {
      expect(sameLook(lookOf(clone()), lookOf(other))).toBe(false);
      expect(isDefaultLook(lookOf(other))).toBe(false);
    }
    const labels = (o: Settings) => lookDifferences(lookOf(clone()), lookOf(o)).map((d) => d.label);
    expect(labels(moved)).toEqual(['Moved or resized']);
    expect(labels(narrow)).toEqual(['Narrow window arrangement']);
    expect(labels(hidden)).toEqual(['Quote']);
    expect(labels(purple())).toEqual(['Clock colour']);
  });

  it('takes and puts back only what is part of the look', () => {
    const mine = clone();
    mine.widgets.quickLinks = [];
    const theirs = purple();
    theirs.integrations.gmail.show = false;
    const merged = withLook(mine, lookOf(theirs));
    expect(merged.clock.color).toBe('#a78bfa');
    expect(merged.integrations.gmail).toEqual({ connected: false, show: false });
    expect(merged.widgets.quickLinks).toEqual([]);
    const rest = stripLook({ widgets: mine.widgets, layout: mine.layout });
    expect(rest).toEqual({ widgets: { quoteSource: 'local', siteIcons: false, quickLinks: [] } });
    expect(pickLook({ general: { userName: 'x' } } as never)).toEqual({});
  });
});
