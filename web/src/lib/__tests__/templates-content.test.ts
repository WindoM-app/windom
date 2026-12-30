/** What each built-in template turns on and how it draws the clock, and the edges of apply and capture. */
import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../types/settings';
import { CORE_WIDGET_IDS, WIDGETS } from '../dashboard-grid';
import { TEMPLATES, applyTemplate, captureTemplate, shownInTemplate } from '../templates';

const byId = (id: string) => TEMPLATES.find((t) => t.id === id)!;

describe('the built-in templates', () => {
  it('are the six known ones, in gallery order', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual([
      'minimal',
      'productivity',
      'inspiration',
      'dashboard',
      'night',
      'focus-only',
    ]);
  });

  it('each has a name, a sentence and a colour', () => {
    expect(TEMPLATES.map((t) => [t.name, t.accent])).toEqual([
      ['Minimal', '#6366f1'],
      ['Productivity', '#22d3ee'],
      ['Inspiration', '#f59e0b'],
      ['Dashboard', '#4ade80'],
      ['Night Owl', '#a78bfa'],
      ['Deep Focus', '#fb7185'],
    ]);
    for (const t of TEMPLATES) {
      expect(t.description.length, t.id).toBeGreaterThan(10);
      expect(t.description.endsWith('.'), t.id).toBe(true);
    }
    expect(new Set(TEMPLATES.map((t) => t.description)).size).toBe(TEMPLATES.length);
  });

  it.each([
    ['minimal', ['clock']],
    ['productivity', ['clock', 'search', 'todo', 'weather', 'links', 'focus']],
    ['inspiration', ['clock', 'quote']],
    ['dashboard', ['clock', 'todo', 'calendar', 'weather', 'links', 'focus', 'quote']],
    ['night', ['clock', 'focus']],
    ['focus-only', ['clock', 'focus']],
  ])('%s shows %j', (id, shown) => {
    const t = byId(id);
    expect([...shownInTemplate(t.settings, t.pinned)]).toEqual(shown);
  });

  it.each([
    ['minimal', { style: 'default', weight: 200, size: 140, showDate: false }],
    ['productivity', { style: 'default', weight: 200, size: 120, showDate: true }],
    ['inspiration', { style: 'glass', weight: 100, size: 110, showDate: false }],
    ['dashboard', { style: 'default', weight: 400, size: 100, showDate: true }],
    ['night', { style: 'outline', weight: 100, size: 130, showDate: false, color: '#a78bfa' }],
    ['focus-only', { style: 'default', weight: 200, size: 90, showDate: false }],
  ])('%s draws the clock as %j', (id, clock) => {
    expect(byId(id).settings.clock).toEqual(clock);
  });

  it('pin only what is theirs', () => {
    expect(TEMPLATES.map((t) => t.pinned ?? [])).toEqual([[], ['search', 'todo'], [], ['todo', 'calendar'], [], []]);
  });

  it('set weather and the widget switches explicitly', () => {
    expect(TEMPLATES.map((t) => [t.id, t.settings.weather, t.settings.widgets])).toEqual([
      ['minimal', { show: false }, { showLinks: false, showFocus: false, showQuotes: false }],
      ['productivity', { show: true }, { showLinks: true, showFocus: true, showQuotes: false }],
      ['inspiration', { show: false }, { showLinks: false, showFocus: false, showQuotes: true }],
      ['dashboard', { show: true }, { showLinks: true, showFocus: true, showQuotes: true }],
      ['night', { show: false }, { showLinks: false, showFocus: true, showQuotes: false }],
      ['focus-only', { show: false }, { showLinks: false, showFocus: true, showQuotes: false }],
    ]);
  });

  it('each positions the widgets it is about', () => {
    expect(TEMPLATES.map((t) => t.layout.map((g) => g.i))).toEqual([
      ['clock'],
      ['weather', 'links', 'spotify', 'clock', 'focus', 'finance', 'search', 'todo'],
      ['clock', 'quote'],
      ['weather', 'links', 'spotify', 'clock', 'focus', 'quote', 'todo', 'calendar', 'finance', 'player'],
      ['clock', 'focus'],
      ['clock', 'focus'],
    ]);
  });
});

describe('the patch', () => {
  it('leaves the narrow layout alone when the template says nothing about it', () => {
    const current = { ...defaultSettings.layout, small: [{ i: 'clock' as const, x: 0, y: 0, w: 8, h: 4 }] };
    expect(applyTemplate(TEMPLATES[1], current).layout!.small).toEqual(current.small);
  });

  it('a capture fills missing widgets from the wide defaults', () => {
    const settings = { ...defaultSettings, layout: { ...defaultSettings.layout, items: [] } };
    expect(captureTemplate(settings, 'x', 'x').items).toEqual(CORE_WIDGET_IDS.map((i) => ({ i, ...WIDGETS[i].big })));
  });
});

describe('applyTemplate', () => {
  it('sets everything a template decides, with the defaults for what it leaves out', () => {
    const patch = applyTemplate(
      { id: 't', settings: { weather: { show: true }, clock: undefined }, layout: [] },
      defaultSettings.layout,
    );
    expect(Object.keys(patch).sort()).toEqual(['clock', 'layout', 'weather', 'widgets']);
    expect(patch.weather).toEqual({ show: true });
    expect(patch.clock).toMatchObject({ color: '#ffffff', style: 'default' });
    expect(patch.widgets).toEqual({ showLinks: true, showFocus: true, showQuotes: true });
  });

  it('keeps only optional widgets as pins, and clears the pins without any', () => {
    const current = { ...defaultSettings.layout, pinned: ['gmail' as const] };
    const patch = applyTemplate(
      { id: 't', settings: {}, layout: [], pinned: ['todo', 'clock' as never, 'github'] },
      current,
    );
    expect(patch.layout!.pinned).toEqual(['todo', 'github']);
    expect(patch.layout!.items.map((g) => g.i)).toEqual(expect.arrayContaining(['todo', 'github']));
    expect(patch.layout!.items.some((g) => g.i === 'gmail')).toBe(false);
    expect(applyTemplate({ id: 'u', settings: {}, layout: [] }, current).layout!.pinned).toEqual([]);
  });

  it('places the widgets on the wide, 18-row grid, keeping what it was given', () => {
    const patch = applyTemplate(
      { id: 't', settings: {}, layout: [{ i: 'clock', x: 16, y: 12, w: 16, h: 6 }] },
      defaultSettings.layout,
    );
    expect(patch.layout!.items).toContainEqual({ i: 'clock', x: 16, y: 12, w: 16, h: 6 });
  });
});

describe('captureTemplate', () => {
  const settings: Settings = {
    ...defaultSettings,
    clock: { ...defaultSettings.clock, style: 'outline', weight: 600, size: 77, showDate: true, color: '#123456' },
    weather: { ...defaultSettings.weather, show: true },
    widgets: { ...defaultSettings.widgets, showLinks: false, showFocus: true, showQuotes: false },
    general: { ...defaultSettings.general, showGreeting: false },
    layout: { ...defaultSettings.layout, pinned: ['todo'] },
  };

  it('keeps the clock, visibility, greeting and pins', () => {
    const t = captureTemplate(settings, 'Work', 'w1');
    expect(t.id).toBe('w1');
    expect(t.settings).toEqual({
      clock: { style: 'outline', weight: 600, size: 77, showDate: true, color: '#123456' },
      weather: { show: true },
      widgets: { showLinks: false, showFocus: true, showQuotes: false },
      general: { showGreeting: false },
    });
    expect(t.pinned).toEqual(['todo']);
    expect(t.pinned).not.toBe(settings.layout.pinned);
    expect(t.items.map((g) => g.i)).toContain('todo');
  });

  it('cuts a long name to 40 characters after trimming', () => {
    expect(captureTemplate(settings, `  ${'n'.repeat(50)}  `, 'x').name).toBe('n'.repeat(40));
  });

  it('copes with a layout that has no pins', () => {
    const bare = { ...settings, layout: { ...settings.layout, pinned: undefined as never } };
    const t = captureTemplate(bare, 'x', 'x');
    expect(t.pinned).toEqual([]);
    expect(t.items.some((g) => g.i === 'todo')).toBe(false);
  });
});

describe('shownInTemplate', () => {
  it('counts a section it does not decide on as shown', () => {
    expect([...shownInTemplate({})]).toEqual(['clock', 'weather', 'links', 'focus', 'quote']);
  });

  it.each([
    [{ weather: { show: false } }, 'weather'],
    [{ widgets: { showLinks: false } }, 'links'],
    [{ widgets: { showFocus: false } }, 'focus'],
    [{ widgets: { showQuotes: false } }, 'quote'],
  ])('%j hides %s alone', (settings, hidden) => {
    const shown = shownInTemplate(settings);
    expect(shown.has(hidden as never)).toBe(false);
    expect(shown.size).toBe(4);
  });

  it('adds pinned widgets after the clock', () => {
    expect([...shownInTemplate({ weather: { show: false }, widgets: {} }, ['gmail'])].slice(0, 2)).toEqual([
      'clock',
      'gmail',
    ]);
  });
});
