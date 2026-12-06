import { describe, expect, it } from 'vitest';
import {
  BIG_COLS,
  STORED_ROWS,
  WIDGET_IDS,
  defaultLayout,
  gridShape,
  layoutFor,
  layoutPatch,
  mirror,
  moveWidget,
  placeWidget,
  resizeWidget,
  sanitizeLayout,
  withAppearance,
  type GridItem,
} from '../../dashboard-grid';
import {
  apProps,
  defaultSurface,
  normaliseAp,
  normaliseHex,
  radiusOf,
  readableOn,
  type ItemAppearance,
} from '../appearance';
import { LAYOUT_VERSION, migrateLayout } from '../migrate';
import { tileProps } from '../tile';

const FULL: ItemAppearance = { s: 't', c: '#c792ea', sh: 3, e: ['b', 'n', 'g', 'i'], r: 4 };

describe('normaliseHex', () => {
  it('expands and lower-cases', () => {
    expect(normaliseHex('#ABC')).toBe('#aabbcc');
    expect(normaliseHex('#A1B2C3')).toBe('#a1b2c3');
  });
  it.each(['', 'red', '#12', '#12345', '#1234567', '123456', '#gggggg', 7, null, undefined])('rejects %s', (v) => {
    expect(normaliseHex(v)).toBeNull();
  });
});

describe('readableOn', () => {
  it('is dark ink on light colours and light ink on dark ones', () => {
    expect(readableOn('#ffffff')).toBe('#111111');
    expect(readableOn('#f4e9cd')).toBe('#111111');
    expect(readableOn('#ffd166')).toBe('#111111');
    expect(readableOn('#000000')).toBe('#ffffff');
    expect(readableOn('#2a5bd7')).toBe('#ffffff');
  });
  it('falls back to light ink for anything that is not a colour', () => {
    expect(readableOn('nope')).toBe('#ffffff');
  });
  it('picks the better of the two inks, and never falls under 4:1, across the colour cube', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const f = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    for (let r = 0; r < 256; r += 51)
      for (let g = 0; g < 256; g += 51)
        for (let b = 0; b < 256; b += 51) {
          const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
          const ink = readableOn(hex);
          const ratio = (other: string) => {
            const [hi, lo] = [lum(hex), lum(other)].sort((a, b2) => b2 - a);
            return (hi + 0.05) / (lo + 0.05);
          };
          const other = ink === '#ffffff' ? '#111111' : '#ffffff';
          expect(ratio(ink)).toBeGreaterThanOrEqual(ratio(other));
          expect(ratio(ink)).toBeGreaterThanOrEqual(4);
        }
  });
});

describe('normaliseAp', () => {
  it('drops the default surface and everything invalid, keeps the rest', () => {
    expect(normaliseAp({ s: 'g' }, 'todo')).toBeUndefined();
    expect(normaliseAp({ s: 'c' }, 'clock')).toBeUndefined();
    expect(normaliseAp({ s: 'g' }, 'clock')).toEqual({ s: 'g' });
    expect(normaliseAp({ s: 'x', c: 'red', sh: 0, e: [], r: 9 }, 'clock')).toBeUndefined();
    expect(normaliseAp({ sh: 2, junk: 1 }, 'clock')).toEqual({ sh: 2 });
  });
  it('rejects non-objects', () => {
    for (const v of [null, undefined, 3, 'x', [], [1]]) expect(normaliseAp(v, 'clock')).toBeUndefined();
  });
  it('puts effects in canonical order without duplicates or unknowns', () => {
    expect(normaliseAp({ e: ['i', 'b', 'b', 'z', 'g'] }, 'clock')).toEqual({ e: ['b', 'g', 'i'] });
  });
  it('lower-cases and expands colours, drops bad ones', () => {
    expect(normaliseAp({ c: '#ABC' }, 'clock')).toEqual({ c: '#aabbcc' });
    expect(normaliseAp({ c: 'blue' }, 'clock')).toBeUndefined();
  });
  it('keeps square corners (0) but not a fractional or out-of-range one', () => {
    expect(normaliseAp({ r: 0 }, 'clock')).toEqual({ r: 0 });
    expect(normaliseAp({ r: 1.5 }, 'clock')).toBeUndefined();
    expect(normaliseAp({ r: 5 }, 'clock')).toBeUndefined();
  });
  it('keeps rr over 0..100 only, and lets it win over the legacy r', () => {
    expect(normaliseAp({ rr: 0 }, 'clock')).toEqual({ rr: 0 });
    expect(normaliseAp({ rr: 100 }, 'clock')).toEqual({ rr: 100 });
    expect(normaliseAp({ rr: 101 }, 'clock')).toBeUndefined();
    expect(normaliseAp({ rr: -1 }, 'clock')).toBeUndefined();
    expect(normaliseAp({ rr: 33.5 }, 'clock')).toBeUndefined();
    expect(normaliseAp({ r: 3, rr: 7 }, 'clock')).toEqual({ rr: 7 });
  });
  it('maps the legacy r 0..4 to rr 0, 12, 25, 45, 100', () => {
    expect([0, 1, 2, 3, 4].map((r) => radiusOf({ r }))).toEqual([0, 12, 25, 45, 100]);
    expect(radiusOf({ rr: 60, r: 1 })).toBe(60);
    expect(radiusOf({ sh: 1 })).toBeUndefined();
    expect(radiusOf(undefined)).toBeUndefined();
  });
  it('apProps emits --ap-rr only when a radius is set', () => {
    expect(apProps({ rr: 50 }, 'clock').style).toMatchObject({ '--ap-rr': '50' });
    expect(apProps({ r: 4 }, 'clock').style).toMatchObject({ '--ap-rr': '100' });
    expect(apProps({ sh: 1 }, 'clock').style).not.toHaveProperty('--ap-rr');
  });
  it('is idempotent for every widget', () => {
    for (const id of WIDGET_IDS) {
      const once = normaliseAp(FULL, id);
      expect(normaliseAp(once, id)).toEqual(once);
    }
  });
});

describe('defaults', () => {
  it('widgets built with glass default to glass, the rest to clear', () => {
    for (const id of ['weather', 'links', 'spotify', 'player', 'search', 'todo', 'github'] as const)
      expect(defaultSurface(id)).toBe('g');
    for (const id of ['clock', 'finance', 'focus', 'quote'] as const) expect(defaultSurface(id)).toBe('c');
  });
  it('an unstyled tile carries no appearance props at all', () => {
    for (const id of WIDGET_IDS) {
      expect(apProps(undefined, id)).toEqual({ style: {} });
      expect(apProps({ s: defaultSurface(id) }, id)).toEqual({ style: {} });
    }
  });
});

describe('apProps', () => {
  it('names the effective surface and sets the custom properties', () => {
    const p = apProps({ s: 's', c: '#2a5bd7', sh: 1, r: 2 }, 'clock');
    expect(p['data-surface']).toBe('s');
    expect(p.style).toMatchObject({ '--ap-c': '#2a5bd7', '--ap-fg': '#ffffff', '--ap-rr': '25' });
    expect(p.style).toHaveProperty('--ap-shadow');
  });
  it('a shadow alone keeps the widget its own surface', () => {
    expect(apProps({ sh: 2 }, 'todo')['data-surface']).toBe('g');
    expect(apProps({ sh: 2 }, 'clock')['data-surface']).toBe('c');
  });
  it('a tile casts no shadow unless it was given one', () => {
    expect((apProps({ e: ['g'] }, 'clock').style as Record<string, string>)['--ap-shadow']).toBe('0 0 0 0 transparent');
    expect((apProps({ sh: 1 }, 'clock').style as Record<string, string>)['--ap-shadow']).not.toBe(
      '0 0 0 0 transparent',
    );
  });
  it('lists effects in data-fx and gives solid its ink; light by default, never dark', () => {
    const p = apProps({ s: 's', e: ['g', 'b'] }, 'quote');
    expect(p['data-fx']).toBe('b g');
    expect(p.style).toMatchObject({ '--ap-c': '#ffffff', '--ap-fg': '#111111' });
  });
  it('ignores a corrupt appearance', () => {
    expect(apProps({ s: 'zz', c: 'no' } as unknown as ItemAppearance, 'clock')).toEqual({ style: {} });
  });
  it('tileProps spreads them, so the page and the editor agree', () => {
    const item: GridItem = { i: 'clock', x: 0, y: 0, w: 4, h: 4, ap: { s: 'o', c: '#ffd166' } };
    const t = tileProps(item, [item], 'center');
    expect(t['data-surface']).toBe('o');
    expect((t.style as Record<string, unknown>)['--ap-c']).toBe('#ffd166');
    expect((t.style as Record<string, unknown>)['--span-w']).toBe(4);
    expect(tileProps({ ...item, ap: undefined }, [item], 'center')).not.toHaveProperty('data-surface');
  });
});

describe('storage budget', () => {
  it('40 items with a full appearance stay under 6 KB', () => {
    const items: GridItem[] = Array.from({ length: 40 }, (_, n) => ({
      i: WIDGET_IDS[n % WIDGET_IDS.length],
      x: 60,
      y: n % 36,
      w: 64,
      h: 36,
      a: 'center',
      ap: { ...FULL, s: n % 2 ? 'o' : 's' },
    }));
    expect(JSON.stringify({ v: LAYOUT_VERSION, items }).length).toBeLessThan(6 * 1024);
  });
});

describe('ap survives the layout rules', () => {
  const shape = gridShape(1280, 800);
  const base = layoutFor(defaultLayout, shape);
  const withAp = (id: GridItem['i'], ap: ItemAppearance) => withAppearance(base, id, ap);
  const apOf = (l: GridItem[], id: GridItem['i']) => l.find((g) => g.i === id)?.ap;

  it('sets, cleans and removes', () => {
    const l = withAp('clock', { sh: 2, s: 'c' });
    expect(apOf(l, 'clock')).toEqual({ sh: 2 });
    expect(apOf(withAppearance(l, 'clock', undefined), 'clock')).toBeUndefined();
    expect('ap' in withAppearance(l, 'clock', {}).find((g) => g.i === 'clock')!).toBe(false);
  });
  it('sanitizeLayout keeps it, cleaned, and drops it when invalid', () => {
    const l = withAp('clock', FULL);
    expect(apOf(sanitizeLayout(l, shape.cols, STORED_ROWS), 'clock')).toEqual(FULL);
    const dirty = l.map((g) => (g.i === 'clock' ? { ...g, ap: { s: 'zz', c: 'x' } as unknown as ItemAppearance } : g));
    expect(apOf(sanitizeLayout(dirty, shape.cols, STORED_ROWS), 'clock')).toBeUndefined();
  });
  it('moveWidget keeps it, also through a swap', () => {
    const l = withAp('clock', FULL);
    const clock = l.find((g) => g.i === 'clock')!;
    const moved = moveWidget(l, 'clock', { ...clock, y: clock.y + 1 }, shape.cols, shape.rows);
    expect(apOf(moved!, 'clock')).toEqual(FULL);
    const quote = l.find((g) => g.i === 'quote')!;
    const swapped = moveWidget(
      withAppearance(l, 'quote', { sh: 1 }),
      'quote',
      { x: clock.x, y: clock.y, w: quote.w, h: quote.h },
      shape.cols,
      shape.rows,
    );
    if (swapped) {
      expect(apOf(swapped, 'quote')).toEqual({ sh: 1 });
      expect(apOf(swapped, 'clock')).toEqual(FULL);
    }
  });
  it('resizeWidget keeps it', () => {
    const l = withAp('quote', FULL);
    const q = l.find((g) => g.i === 'quote')!;
    expect(apOf(resizeWidget(l, 'quote', { w: q.w, h: q.h - 1 }, shape.cols, shape.rows)!, 'quote')).toEqual(FULL);
  });
  it('mirror keeps it', () => {
    expect(apOf(mirror(withAp('clock', FULL), BIG_COLS), 'clock')).toEqual(FULL);
  });
  it('migrate keeps it', () => {
    const stored = { ...defaultLayout, v: 1 as const, items: withAp('clock', FULL).map((g) => ({ ...g })) };
    expect(apOf(migrateLayout(stored).items, 'clock')).toEqual(FULL);
  });
  it('a save and a reload keep it', () => {
    const patch = layoutPatch(withAp('clock', FULL), shape);
    const reloaded = layoutFor({ ...defaultLayout, ...patch } as typeof defaultLayout, shape);
    expect(apOf(reloaded, 'clock')).toEqual(FULL);
  });
  it('a widget taken off and put back, from its remembered place, keeps it', () => {
    const l = withAp('quote', FULL);
    const remembered = l.find((g) => g.i === 'quote')!;
    const without = l.filter((g) => g.i !== 'quote');
    expect(apOf(placeWidget(without, 'quote', shape, remembered)!, 'quote')).toEqual(FULL);
  });
});
