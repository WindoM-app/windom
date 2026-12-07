import { describe, expect, it } from 'vitest';
import type { SavedTemplate } from '../dashboard-grid';
import { mergeTemplates, sameTemplates } from '../template-merge';
import { captureTemplate } from '../templates';
import { defaultSettings } from '../../types/settings';
import { chromeClone } from '../__fixtures__/chrome-like';

const tpl = (id: string, name = id, color = '#ffffff'): SavedTemplate =>
  captureTemplate({ ...defaultSettings, clock: { ...defaultSettings.clock, color } }, name, id);
const names = (l: SavedTemplate[]) => l.map((t) => t.name);

describe('merging saved templates', () => {
  it('keeps both sides and does not double what is the same', () => {
    const out = mergeTemplates([tpl('a'), tpl('b')], [chromeClone(tpl('a')), tpl('c')]);
    expect(out.map((t) => t.id)).toEqual(['a', 'c', 'b']);
  });

  it('keeps both versions of one id that differ, under two names and ids', () => {
    const out = mergeTemplates([tpl('a', 'Work', '#000000')], [tpl('a', 'Work')]);
    expect(names(out)).toEqual(['Work', 'Work 2']);
    expect(new Set(out.map((t) => t.id)).size).toBe(2);
    expect(out[1]!.settings.clock!.color).toBe('#000000');
  });

  it('gives a different template of the same name another name', () => {
    expect(names(mergeTemplates([tpl('a', 'Work', '#000000')], [tpl('b', 'Work')]))).toEqual(['Work', 'Work 2']);
  });

  it('keeps one of two identical templates saved under two ids', () => {
    expect(mergeTemplates([tpl('a', 'Work')], [tpl('b', 'Work')])).toHaveLength(1);
  });

  it('never drops past the cap', () => {
    const mine = Array.from({ length: 6 }, (_, n) => tpl(`m${n}`));
    const theirs = Array.from({ length: 6 }, (_, n) => tpl(`t${n}`));
    expect(mergeTemplates(mine, theirs)).toHaveLength(12);
  });

  it('with the last agreed list, a delete or an edit on one side wins', () => {
    const base = [tpl('a'), tpl('b')];
    expect(mergeTemplates([tpl('a')], base, base).map((t) => t.id)).toEqual(['a']);
    expect(mergeTemplates(base, [tpl('b')], base).map((t) => t.id)).toEqual(['b']);
    const renamed = [tpl('a', 'new name'), tpl('b')];
    expect(names(mergeTemplates(renamed, base, base))).toEqual(['new name', 'b']);
    expect(names(mergeTemplates(base, renamed, base))).toEqual(['new name', 'b']);
    // Deleted here, changed there: kept.
    expect(names(mergeTemplates([tpl('b')], renamed, base))).toEqual(['new name', 'b']);
  });

  it('keeps the narrow arrangement when the other side does not know it', () => {
    const mine = { ...tpl('a'), small: [{ i: 'clock' as const, x: 0, y: 0, w: 24, h: 8 }] };
    const stripped = { ...mine, small: undefined };
    delete stripped.small;
    const out = mergeTemplates([mine], [stripped]);
    expect(out).toHaveLength(1);
    expect(out[0]!.small).toEqual(mine.small);
    expect(sameTemplates([mine], [stripped])).toBe(false);
  });
});
