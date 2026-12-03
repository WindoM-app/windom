import { describe, expect, it } from 'vitest';
import { defaultSettings, type Settings } from '../../types/settings';
import {
  FLAGGED_WIDGETS,
  HIDDEN_NOTE,
  hiddenReason,
  hiddenWidgets,
  isFlagged,
  type VisibilityInputs,
} from '../widget-visibility';

const inputs = (patch: Partial<VisibilityInputs> = {}): VisibilityInputs => ({
  settings: defaultSettings,
  spotifySource: null,
  hasEmbedItem: false,
  off: [],
  ...patch,
});

const finance = (f: Partial<Settings['integrations']['finance']>) => ({
  ...defaultSettings,
  integrations: {
    ...defaultSettings.integrations,
    finance: {
      ...defaultSettings.integrations.finance,
      showStocks: false,
      showCrypto: false,
      watchlistTickers: [],
      cryptoWatchlist: [],
      ...f,
    },
  },
});

describe('hidden notes and flags', () => {
  it('has a note for every reason', () => {
    expect(HIDDEN_NOTE).toEqual({
      off: 'Turned off',
      setup: 'Set it up first',
      music: 'Shows once music is picked',
      connect: 'Connect it first',
    });
  });

  it('flags exactly the widgets with their own switch', () => {
    expect(FLAGGED_WIDGETS).toEqual(['weather', 'links', 'focus', 'quote']);
    expect(isFlagged('weather')).toBe(true);
    expect(isFlagged('quote')).toBe(true);
    expect(isFlagged('spotify')).toBe(false);
    expect(isFlagged('clock')).toBe(false);
  });
});

describe('hiddenReason', () => {
  it('never hides the clock or search, even when listed off', () => {
    expect(hiddenReason('clock', inputs({ off: ['clock'] }))).toBeNull();
    expect(hiddenReason('search', inputs({ off: ['search'] }))).toBeNull();
  });

  it('ignores layout.off for a widget with its own switch', () => {
    expect(hiddenReason('weather', inputs({ off: ['weather'] }))).toBeNull();
  });

  it.each(['weather', 'links', 'focus', 'quote'] as const)('reads only its own switch for %s', (id) => {
    const allOff = {
      ...defaultSettings,
      weather: { ...defaultSettings.weather, show: false },
      widgets: { ...defaultSettings.widgets, showLinks: false, showFocus: false, showQuotes: false },
    };
    const only = (flag: string) => ({
      ...allOff,
      weather: { ...allOff.weather, show: flag === 'weather' },
      widgets: {
        ...allOff.widgets,
        showLinks: flag === 'links',
        showFocus: flag === 'focus',
        showQuotes: flag === 'quote',
      },
    });
    expect(hiddenReason(id, inputs({ settings: only(id) }))).toBeNull();
    for (const other of FLAGGED_WIDGETS.filter((o) => o !== id)) {
      expect(hiddenReason(id, inputs({ settings: only(other) }))).toBe('off');
    }
  });

  it('calls history and todo off, and the account sections unconnected', () => {
    const settings = {
      ...defaultSettings,
      general: { ...defaultSettings.general, showHistory: false, showTodo: false },
    };
    expect(hiddenReason('history', inputs({ settings }))).toBe('off');
    expect(hiddenReason('todo', inputs({ settings }))).toBe('off');
    expect(hiddenReason('github', inputs())).toBe('connect');
    expect(hiddenReason('toptracks', inputs())).toBe('connect');
  });

  it('shows an optional section once it is shown in the sidebar', () => {
    const settings = {
      ...defaultSettings,
      general: { ...defaultSettings.general, showHistory: true, showTodo: true },
      integrations: {
        ...defaultSettings.integrations,
        spotify: { ...defaultSettings.integrations.spotify, showTopTracks: true },
      },
    };
    expect(hiddenReason('history', inputs({ settings }))).toBeNull();
    expect(hiddenReason('todo', inputs({ settings }))).toBeNull();
    expect(hiddenReason('toptracks', inputs({ settings, spotifySource: 'server' }))).toBeNull();
    expect(hiddenReason('toptracks', inputs({ settings }))).toBe('connect');
  });

  it('ignores layout.off for an optional widget', () => {
    expect(hiddenReason('calendar', inputs({ off: ['calendar'] }))).toBeNull();
  });

  it('puts layout.off ahead of finance setup and the player', () => {
    const watching = finance({ showStocks: true, watchlistTickers: ['AAPL'] });
    expect(hiddenReason('finance', inputs({ settings: watching, off: ['finance'] }))).toBe('off');
    expect(hiddenReason('player', inputs({ hasEmbedItem: true, off: ['player'] }))).toBe('off');
    expect(hiddenReason('spotify', inputs({ off: ['player'] }))).toBeNull();
  });

  it('needs finance to watch something it shows', () => {
    const r = (f: Parameters<typeof finance>[0]) => hiddenReason('finance', inputs({ settings: finance(f) }));
    expect(r({})).toBe('setup');
    expect(r({ showStocks: true })).toBe('setup');
    expect(r({ watchlistTickers: ['AAPL'] })).toBe('setup');
    expect(r({ showStocks: true, watchlistTickers: ['AAPL'] })).toBeNull();
    expect(r({ showCrypto: true })).toBe('setup');
    expect(r({ cryptoWatchlist: ['btc'] })).toBe('setup');
    expect(r({ showCrypto: true, cryptoWatchlist: ['btc'] })).toBeNull();
    expect(r({ showStocks: true, cryptoWatchlist: ['btc'] })).toBe('setup');
    expect(r({ showCrypto: true, watchlistTickers: ['AAPL'] })).toBe('setup');
  });

  it('shows the player for a device or a server source', () => {
    expect(hiddenReason('player', inputs({ spotifySource: 'server' }))).toBeNull();
    expect(hiddenReason('player', inputs({ spotifySource: 'device' }))).toBeNull();
    expect(hiddenReason('player', inputs())).toBe('music');
  });
});

describe('hiddenWidgets', () => {
  it('lists exactly the hidden widgets with defaults', () => {
    expect(Object.fromEntries(hiddenWidgets(inputs()))).toEqual({
      finance: 'setup',
      player: 'music',
      history: 'off',
      toptracks: 'connect',
      gmail: 'connect',
      github: 'connect',
    });
  });
});
