import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../../types/settings';
import { pagePreview, shownLabels, templatePreview } from '../preview-model';

const here = { spotifySource: null, hasEmbedItem: false };

describe('a preview is what applying produces', () => {
  const night = { ...defaultSettings, clock: { ...defaultSettings.clock, color: '#a78bfa' } };

  it('shows a template without a clock colour in the default one, not the page’s', () => {
    expect(templatePreview({ items: [], settings: {} }, night).clock.color).toBe('#ffffff');
  });

  it('leaves out a task list the user switched off, which applying does not switch on', () => {
    const template = { items: [], settings: {}, pinned: ['todo' as const] };
    expect(shownLabels(templatePreview(template, defaultSettings))).toContain('Tasks');
    const off = { ...defaultSettings, general: { ...defaultSettings.general, showTodo: false } };
    expect(shownLabels(templatePreview(template, off))).not.toContain('Tasks');
  });

  it('draws a whole page: hidden widgets left out, the narrow list, the clock as formatted', () => {
    const settings = {
      ...defaultSettings,
      clock: { ...defaultSettings.clock, timeFormat: '24h' as const, showSeconds: true },
      weather: { ...defaultSettings.weather, show: false },
    };
    const wide = pagePreview(settings, { narrow: false, ...here });
    expect(wide.clock.time).toBe('21:08:36');
    expect(shownLabels(wide)).not.toContain('Weather');
    expect(shownLabels(wide)).not.toContain('Finance');
    const narrow = pagePreview(settings, { narrow: true, ...here });
    expect(narrow.narrow).toBe(true);
    const clock = (m: typeof wide) => m.tiles.find((t) => t.id === 'clock')!.box;
    expect(clock(narrow)).not.toEqual(clock(wide));
  });
});
