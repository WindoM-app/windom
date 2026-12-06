import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defaultLayout,
  gridShape,
  keptFor,
  layoutFor,
  layoutPatch,
  type GridItem,
  type LayoutSettings,
} from '../../lib/dashboard-grid';
import { hiddenWidgets } from '../../lib/widget-visibility';
import { LAYOUT_EVENT, SETTINGS_EVENT, SPOTIFY_EVENT } from '../../lib/settings-events';
import { defaultSettings, type Settings } from '../../types/settings';

const ctx = vi.hoisted(() => ({
  settings: null as unknown as Settings,
  update: vi.fn(),
  source: null as 'device' | 'server' | null,
  item: null as object | null,
}));

vi.mock('../../contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: ctx.settings, update: ctx.update }),
  useSettingsSection: (s: keyof Settings) => ctx.settings[s],
}));
vi.mock('../useSpotifyAccess', () => ({ useSpotifyAccess: () => ({ source: ctx.source, player: false }) }));
vi.mock('../useSpotifyEmbed', () => ({ useSpotifyEmbedItem: () => ({ item: ctx.item }) }));

import { useDashboardLayout, useSectionsOnGrid } from '../useDashboardLayout';
import { useWidgetVisibility } from '../useWidgetVisibility';

const withLayout = (layout: Partial<LayoutSettings> | undefined, patch: Partial<Settings> = {}): Settings =>
  ({
    ...defaultSettings,
    ...patch,
    layout: layout === undefined ? undefined : { ...defaultLayout, ...layout },
  }) as Settings;

const watchingFinance: Partial<Settings> = {
  integrations: {
    ...defaultSettings.integrations,
    finance: { ...defaultSettings.integrations.finance, showStocks: true, watchlistTickers: ['AAPL'] },
  },
};

function captureEvents(name: string) {
  const seen: unknown[] = [];
  const listener = (e: Event) => seen.push((e as CustomEvent).detail ?? null);
  document.addEventListener(name, listener);
  return { seen, stop: () => document.removeEventListener(name, listener) };
}

const setWindow = (width: number, height: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
};

beforeEach(() => {
  ctx.settings = withLayout({});
  ctx.update.mockReset();
  ctx.source = null;
  ctx.item = null;
  setWindow(1600, 900);
});

afterEach(() => vi.restoreAllMocks());

describe('useWidgetVisibility', () => {
  it('reports what has nothing to show', () => {
    const { result, rerender } = renderHook(() => useWidgetVisibility());
    expect(result.current.hidden.get('finance')).toBe('setup');
    expect(result.current.hidden.get('player')).toBe('music');
    expect(result.current.hidden.has('clock')).toBe(false);

    ctx.item = { uri: 'spotify:track:1' };
    rerender();
    expect(result.current.hidden.has('player')).toBe(false);

    ctx.item = null;
    ctx.source = 'device';
    rerender();
    expect(result.current.hidden.has('player')).toBe(false);
  });

  it('reads layout.off, and copes with no layout at all', () => {
    ctx.settings = withLayout({ off: ['spotify'] });
    const { result, rerender } = renderHook(() => useWidgetVisibility());
    expect(result.current.hidden.get('spotify')).toBe('off');
    ctx.settings = withLayout(undefined);
    rerender();
    expect(result.current.hidden.has('spotify')).toBe(false);
  });

  it.each([
    ['weather', 'weather', { show: false }],
    ['links', 'widgets', { showLinks: false }],
    ['focus', 'widgets', { showFocus: false }],
    ['quote', 'widgets', { showQuotes: false }],
  ] as const)('hides %s with its own switch', (id, section, patch) => {
    const { result } = renderHook(() => useWidgetVisibility());
    result.current.hide(id);
    expect(ctx.update).toHaveBeenCalledTimes(1);
    expect(ctx.update).toHaveBeenCalledWith(section, patch);
  });

  it('hides a core widget without a switch through layout.off', () => {
    ctx.settings = withLayout({ off: ['player'] });
    const { result } = renderHook(() => useWidgetVisibility());
    result.current.hide('spotify');
    expect(ctx.update).toHaveBeenCalledWith('layout', { off: ['player', 'spotify'] });
  });

  it('starts layout.off when there is no layout, and follows a changed one', () => {
    ctx.settings = withLayout(undefined);
    const { result, rerender } = renderHook(() => useWidgetVisibility());
    result.current.hide('spotify');
    expect(ctx.update).toHaveBeenLastCalledWith('layout', { off: ['spotify'] });

    ctx.settings = withLayout({ off: ['finance'] });
    rerender();
    result.current.hide('spotify');
    expect(ctx.update).toHaveBeenLastCalledWith('layout', { off: ['finance', 'spotify'] });
  });

  it('does not hide what is already off, nor an optional widget', () => {
    ctx.settings = withLayout({ off: ['spotify'] });
    const { result } = renderHook(() => useWidgetVisibility());
    result.current.hide('spotify');
    result.current.hide('gmail');
    result.current.hide('search');
    expect(ctx.update).not.toHaveBeenCalled();
  });

  it.each([
    ['weather', 'weather', { show: true }],
    ['links', 'widgets', { showLinks: true }],
    ['focus', 'widgets', { showFocus: true }],
    ['quote', 'widgets', { showQuotes: true }],
  ] as const)('shows %s by switching it on', (id, section, patch) => {
    const { result } = renderHook(() => useWidgetVisibility());
    expect(result.current.show(id, 'off')).toBe(true);
    expect(ctx.update).toHaveBeenCalledTimes(1);
    expect(ctx.update).toHaveBeenCalledWith(section, patch);
  });

  it('takes a widget out of layout.off and says whether it is back on the grid', () => {
    ctx.settings = withLayout({ off: ['spotify', 'finance', 'player'] });
    const { result, rerender } = renderHook(() => useWidgetVisibility());

    expect(result.current.show('spotify', 'off')).toBe(true);
    expect(ctx.update).toHaveBeenLastCalledWith('layout', { off: ['finance', 'player'] });

    // Still nothing to watch: off the list, but not on the grid.
    expect(result.current.show('finance', 'off')).toBe(false);
    expect(ctx.update).toHaveBeenLastCalledWith('layout', { off: ['spotify', 'player'] });
    expect(result.current.show('player', 'off')).toBe(false);

    ctx.settings = withLayout({ off: ['finance'] }, watchingFinance);
    rerender();
    expect(result.current.show('finance', 'off')).toBe(true);
    expect(ctx.update).toHaveBeenLastCalledWith('layout', { off: [] });

    ctx.settings = withLayout({ off: ['player'] });
    ctx.item = { uri: 'x' };
    rerender();
    expect(result.current.show('player', 'off')).toBe(true);

    ctx.item = null;
    ctx.source = 'server';
    rerender();
    expect(result.current.show('player', 'off')).toBe(true);
  });

  it('switches a flagged widget on only when it is off, not for another reason', () => {
    const { result } = renderHook(() => useWidgetVisibility());
    expect(result.current.show('weather', 'setup')).toBe(false);
    expect(ctx.update).not.toHaveBeenCalled();
  });

  it('opens the library for a listed-off player waiting for music, without writing', () => {
    ctx.settings = withLayout({ off: ['player'] });
    const library = captureEvents(SPOTIFY_EVENT.OPEN_LIBRARY);
    const { result } = renderHook(() => useWidgetVisibility());
    expect(result.current.show('player', 'music')).toBe(false);
    expect(ctx.update).not.toHaveBeenCalled();
    expect(library.seen).toHaveLength(1);
    library.stop();
  });

  it('opens the music library for the player, without writing', () => {
    const library = captureEvents(SPOTIFY_EVENT.OPEN_LIBRARY);
    const app = captureEvents(SETTINGS_EVENT.OPEN_APP);
    const { result } = renderHook(() => useWidgetVisibility());
    expect(result.current.show('player', 'music')).toBe(false);
    expect(library.seen).toHaveLength(1);
    expect(app.seen).toEqual([]);
    expect(ctx.update).not.toHaveBeenCalled();
    library.stop();
    app.stop();
  });

  it.each([
    ['finance', 'setup', 'finance'],
    ['history', 'off', 'history'],
    ['todo', 'off', 'todo'],
    ['calendar', 'connect', 'calendar'],
    ['gmail', 'connect', 'gmail'],
    ['github', 'connect', 'github'],
    ['toptracks', 'connect', 'spotify'],
  ] as const)('opens where %s is set up', (id, reason, app) => {
    const library = captureEvents(SPOTIFY_EVENT.OPEN_LIBRARY);
    const opened = captureEvents(SETTINGS_EVENT.OPEN_APP);
    const { result } = renderHook(() => useWidgetVisibility());
    expect(result.current.show(id, reason)).toBe(false);
    expect(opened.seen).toEqual([app]);
    expect(library.seen).toEqual([]);
    expect(ctx.update).not.toHaveBeenCalled();
    opened.stop();
    library.stop();
  });

  it('does nothing for a widget with no setup and no switch', () => {
    const opened = captureEvents(SETTINGS_EVENT.OPEN_APP);
    const { result } = renderHook(() => useWidgetVisibility());
    expect(result.current.show('spotify', 'off')).toBe(false);
    expect(result.current.show('clock', 'setup')).toBe(false);
    expect(opened.seen).toEqual([]);
    expect(ctx.update).not.toHaveBeenCalled();
    opened.stop();
  });
});

describe('useDashboardLayout', () => {
  const hiddenNow = () =>
    new Set<string>(
      hiddenWidgets({ settings: ctx.settings, spotifySource: null, hasEmbedItem: false, off: [] }).keys(),
    );

  it('lays out the stored widgets for this window, without the hidden ones', () => {
    const { result } = renderHook(() => useDashboardLayout());
    const shape = gridShape(1600, 900);
    expect(result.current.shape).toEqual(shape);
    expect(result.current.width).toBe(1600);
    expect(result.current.height).toBe(900);
    expect(result.current.layout).toEqual(layoutFor(ctx.settings.layout, shape, hiddenNow()));
    const ids = result.current.layout.map((g) => g.i);
    expect(ids).toContain('clock');
    expect(ids).not.toContain('finance');
    expect(result.current.hidden.get('finance')).toBe('setup');
  });

  it('falls back to the default layout when none is stored', () => {
    ctx.settings = withLayout(undefined);
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.layout).toEqual(layoutFor(defaultLayout, gridShape(1600, 900), hiddenNow()));
  });

  it('follows the window size, and stops after unmount', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    const { result, unmount } = renderHook(() => useDashboardLayout());
    setWindow(500, 400);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(result.current.width).toBe(500);
    expect(result.current.height).toBe(400);
    expect(result.current.shape).toEqual(gridShape(500, 400));
    expect(result.current.shape.small).toBe(true);
    unmount();
    expect(remove.mock.calls.some(([type]) => type === 'resize')).toBe(true);
  });

  it('enters edit mode on the edit event, closing settings, and leaves it on request', () => {
    const closed = captureEvents(SETTINGS_EVENT.CLOSE);
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.editing).toBe(false);
    act(() => {
      document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.EDIT));
    });
    expect(result.current.editing).toBe(true);
    expect(closed.seen).toHaveLength(1);
    act(() => result.current.stopEditing());
    expect(result.current.editing).toBe(false);
    closed.stop();
  });

  it('stops listening for the edit event on unmount', () => {
    const remove = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(() => useDashboardLayout());
    unmount();
    expect(remove.mock.calls.some(([type]) => type === LAYOUT_EVENT.EDIT)).toBe(true);
  });

  it('saves a drawn layout with hidden places kept and the template cleared', () => {
    ctx.settings = withLayout({ template: 'focus' });
    const { result } = renderHook(() => useDashboardLayout());
    const drawn: GridItem[] = result.current.layout.map((g) => (g.i === 'clock' ? { ...g, x: 0, y: 0 } : g));
    result.current.save(drawn);
    const shape = gridShape(1600, 900);
    const kept = keptFor(ctx.settings.layout, shape, drawn, hiddenNow());
    expect(ctx.update).toHaveBeenCalledWith('layout', { ...layoutPatch(drawn, shape, kept), template: '' });
    const patch = ctx.update.mock.calls[0]![1] as LayoutSettings;
    expect(patch.items.some((g) => g.i === 'finance')).toBe(true);
  });

  it("remembers a widget's stored place for this window's layout", () => {
    const smallClock: GridItem = { i: 'clock', x: 1, y: 2, w: 6, h: 3 };
    ctx.settings = withLayout({ small: [smallClock] });
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.remembered('clock')).toEqual(defaultLayout.items.find((g) => g.i === 'clock'));
    expect(result.current.remembered('gmail')).toBeUndefined();

    setWindow(500, 400);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(result.current.remembered('clock')).toEqual(smallClock);
    expect(result.current.remembered('weather')).toBeUndefined();
  });

  it('follows the stored layout and what is hidden', () => {
    const { result, rerender } = renderHook(() => useDashboardLayout());
    expect(result.current.layout.some((g) => g.i === 'weather')).toBe(true);

    ctx.settings = withLayout({}, { weather: { ...defaultSettings.weather, show: false } });
    rerender();
    expect(result.current.layout.some((g) => g.i === 'weather')).toBe(false);

    const moved = defaultLayout.items.map((g) => (g.i === 'clock' ? { ...g, x: 0, y: 0 } : g));
    ctx.settings = withLayout({ items: moved });
    rerender();
    const shape = gridShape(1600, 900);
    expect(result.current.layout).toEqual(layoutFor(ctx.settings.layout, shape, hiddenNow()));
    expect(result.current.remembered('clock')).toEqual(moved.find((g) => g.i === 'clock'));

    result.current.save(result.current.layout);
    const kept = keptFor(ctx.settings.layout, shape, result.current.layout, hiddenNow());
    expect(ctx.update).toHaveBeenLastCalledWith('layout', {
      ...layoutPatch(result.current.layout, shape, kept),
      template: '',
    });
  });

  it('saves through the latest update function', () => {
    const { result, rerender } = renderHook(() => useDashboardLayout());
    const first = ctx.update;
    const second = vi.fn();
    ctx.update = second;
    rerender();
    result.current.save(result.current.layout);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    ctx.update = first;
  });

  it('refuses to store a layout that would not fit one sync item, and says why', () => {
    const fat = { s: 't' as const, c: '#aabbcc80', e: ['b', 'n', 'g', 'i'] as ('b' | 'n' | 'g' | 'i')[], rr: 100 };
    const huge = Array.from({ length: 60 }, (_, n) => ({
      i: 'clock' as const,
      x: n,
      y: 0,
      w: 1,
      h: 1,
      ap: fat,
      g: 'abcd1234',
      lk: true,
      z: -50,
      ov: true,
      m: { h: [64, 64] as [number, number], an: 'se' as const },
    }));
    ctx.settings = withLayout({ small: huge });
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.save(result.current.layout)).toMatch(/too large to save/);
    expect(ctx.update).not.toHaveBeenCalled();
  });

  it('resetShared clears the off list and the template badge, nothing else', () => {
    const { result } = renderHook(() => useDashboardLayout());
    result.current.resetShared();
    expect(ctx.update).toHaveBeenCalledWith('layout', { off: [], template: '' });
  });

  it('remembers nothing in a narrow window when no small layout is stored', () => {
    ctx.settings = withLayout({ small: undefined as unknown as GridItem[] });
    setWindow(500, 400);
    const { result } = renderHook(() => useDashboardLayout());
    expect(result.current.remembered('clock')).toBeUndefined();
  });

  it('passes the visibility controls through', () => {
    const { result } = renderHook(() => useDashboardLayout());
    result.current.hide('weather');
    expect(ctx.update).toHaveBeenCalledWith('weather', { show: false });
    expect(result.current.show('weather', 'off')).toBe(true);
  });
});

describe('useSectionsOnGrid', () => {
  it('is the set of widgets drawn', () => {
    ctx.settings = withLayout({ pinned: ['calendar'] });
    const { result } = renderHook(() => useSectionsOnGrid());
    const expected = layoutFor(ctx.settings.layout, gridShape(1600, 900), new Set(['finance', 'player', 'gmail']));
    expect([...result.current].sort()).toEqual(expected.map((g) => g.i).sort());
    expect(result.current.has('calendar')).toBe(true);
    expect(result.current.has('finance')).toBe(false);
  });

  it('follows a change of pins', () => {
    const { result, rerender } = renderHook(() => useSectionsOnGrid());
    expect(result.current.has('calendar')).toBe(false);
    ctx.settings = withLayout({ pinned: ['calendar'] });
    rerender();
    expect(result.current.has('calendar')).toBe(true);
  });
});
