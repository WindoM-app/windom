import { describe, expect, it } from 'vitest';
import { OPTIONAL_WIDGET_IDS, WIDGET_IDS, type GridItem, type SavedTemplate } from '../dashboard-grid';
import { joinTemplates, splitTemplates, staleTemplateKeys } from '../template-storage';
import { MAX_SAVED_TEMPLATES, captureTemplate, templatesFit } from '../templates';
import { defaultSettings } from '../../types/settings';
import { chromeClone } from '../__fixtures__/chrome-like';

const bytes = (k: string, v: unknown) => new TextEncoder().encode(k + JSON.stringify(v)).length;

/** Every widget, each with all the styling a tile can carry. */
const heavy: GridItem[] = WIDGET_IDS.map((i, n) => ({
  i,
  x: (n % 4) * 16,
  y: Math.floor(n / 4) * 9,
  w: 16,
  h: 9,
  a: 'start',
  va: 'end',
  d: 'row',
  lk: true,
  g: 'abcdefgh',
  z: 10,
  ov: true,
  m: { h: [10, 10], o: [20, 20], an: 'sw' },
  ap: { s: 't', c: '#a1b2c3d4', sh: 3, e: ['b', 'n', 'g', 'i'], rr: 100 },
}));

const worst = (n: number): SavedTemplate => ({
  ...captureTemplate(defaultSettings, 'x'.repeat(40), `mine-${n}zzzzzzz`),
  items: heavy,
  small: heavy,
  pinned: [...OPTIONAL_WIDGET_IDS],
});

describe('saved templates in chrome.storage.sync', () => {
  it('holds the worst case, past the cap, with every item under 8 KB and nothing dropped', () => {
    const saved = Array.from({ length: MAX_SAVED_TEMPLATES * 2 }, (_, n) => worst(n));
    expect(templatesFit(saved)).toBe(true);
    const out = splitTemplates(saved);
    for (const [k, v] of Object.entries(out)) expect(bytes(k, v)).toBeLessThanOrEqual(8192);
    // Total room: sync holds 102,400 bytes for everything.
    const total = Object.entries(splitTemplates(saved.slice(0, MAX_SAVED_TEMPLATES))).reduce(
      (n, [k, v]) => n + bytes(k, v),
      0,
    );
    expect(total).toBeLessThan(70_000);
    expect(joinTemplates(chromeClone(out))).toEqual(chromeClone(saved));
  });

  it('keeps narrow layouts beside the list an older version reads', () => {
    const t = { ...captureTemplate(defaultSettings, 'a', 'mine-1'), small: [] };
    const out = splitTemplates([t]);
    expect((out.templates as { saved: object[] }).saved[0]).not.toHaveProperty('small');
    expect(joinTemplates(chromeClone(out))[0]!.small).toEqual([]);
    const old = captureTemplate(defaultSettings, 'b', 'mine-2');
    delete old.small;
    expect(joinTemplates({ templates: { saved: [old] } })[0]).not.toHaveProperty('small');
  });

  it('names the side items a new list no longer needs', () => {
    const t = { ...captureTemplate(defaultSettings, 'a', 'mine-1'), small: [] };
    const stored = { ...splitTemplates([t]), todos: [] };
    expect(staleTemplateKeys(stored, splitTemplates([]))).toEqual(['windom_tpl_n_mine-1']);
    expect(staleTemplateKeys(stored, splitTemplates([t]))).toEqual([]);
  });
});
