import { describe, it, expect } from 'vitest';
import { isLegacySettings, migrateFlatToSectioned } from './migrateSettings';
import { defaultSettings, type LegacySettings } from '../types/settings';

describe('isLegacySettings', () => {
  it('returns true for a flat v1 settings object', () => {
    expect(isLegacySettings({ clockSize: 120, timeFormat: '24h' })).toBe(true);
  });

  it('returns false for a sectioned v2 settings object', () => {
    expect(isLegacySettings(defaultSettings)).toBe(false);
  });
});

describe('migrateFlatToSectioned', () => {
  it('maps all known flat fields to correct sections', () => {
    const legacy: LegacySettings = {
      userName: 'Alice',
      timeFormat: '24h',
      showSeconds: true,
      clockLeadingZero: false,
      clockStyle: 'glass',
      clockColor: '#fff',
      clockSize: 140,
      clockWeight: 400,
      showDate: true,
      dateFormat: 'short',
      backgroundSource: 'unsplash',
      unsplashApiKey: 'key123',
      unsplashCollectionId: '',
      localBackground: '',
      temperatureUnit: 'C',
      location: 'Tel Aviv',
      calendarConnected: true,
      calendarDays: 14,
      spotifyConnected: false,
      quickLinks: [],
      quotesEnabled: true,
      quoteSource: 'local',
      mainFocus: 'Ship it',
      focusCompleted: false,
      showWeather: true,
      showLinks: true,
      showFocus: true,
      showGreeting: true,
      searchEngine: 'google',
      tabSidebarSide: 'left',
    };
    const result = migrateFlatToSectioned(legacy);
    expect(result.general.userName).toBe('Alice');
    expect(result.clock.timeFormat).toBe('24h');
    expect(result.clock.size).toBe(140);
    expect(result.background.source).toBe('unsplash');
    expect(result.weather.unit).toBe('C');
    expect(result.integrations.calendar.days).toBe(14);
    expect(result.focus.mainFocus).toBe('Ship it');
  });

  it('applies section defaults for missing or invalid fields', () => {
    const result = migrateFlatToSectioned({} as LegacySettings);
    expect(result.clock.timeFormat).toBe(defaultSettings.clock.timeFormat);
    expect(result.general.searchEngine).toBe(defaultSettings.general.searchEngine);
  });
});

// ── Every field, both ways (audit: 190 mutants survived the old tests) ────────

/** [legacy key, where it lands, a valid value unlike the default, an invalid value] */
const FIELDS: [keyof LegacySettings, string, unknown, unknown][] = [
  ['userName', 'general.userName', 'Ada', 42],
  ['searchEngine', 'general.searchEngine', 'brave', 'altavista'],
  ['tabSidebarSide', 'general.sidebarSide', 'left', 'top'],
  ['showGreeting', 'general.showGreeting', false, 'no'],
  ['timeFormat', 'clock.timeFormat', '24h', '25h'],
  ['showSeconds', 'clock.showSeconds', true, 1],
  ['clockLeadingZero', 'clock.leadingZero', true, 'yes'],
  ['clockStyle', 'clock.style', 'outline', 'neon'],
  ['clockColor', 'clock.color', '#ff0000', 0xff0000],
  ['clockSize', 'clock.size', 77, '77'],
  ['clockWeight', 'clock.weight', 600, 500],
  ['showDate', 'clock.showDate', true, null],
  ['dateFormat', 'clock.dateFormat', 'numeric', 'iso'],
  ['backgroundSource', 'background.source', 'unsplash', 'bing'],
  ['unsplashApiKey', 'background.unsplashApiKey', 'key-1', false],
  ['unsplashCollectionId', 'background.unsplashCollectionId', 'col-1', 7],
  ['showWeather', 'weather.show', false, 'off'],
  ['temperatureUnit', 'weather.unit', 'C', 'K'],
  ['location', 'weather.location', 'Haifa', { city: 'Haifa' }],
  ['showLinks', 'widgets.showLinks', false, 0],
  ['showFocus', 'widgets.showFocus', false, 0],
  ['quotesEnabled', 'widgets.showQuotes', false, 0],
  ['quickLinks', 'widgets.quickLinks', [{ id: 'x', name: 'X', url: 'https://x.test' }], 'not a list'],
  ['mainFocus', 'focus.mainFocus', 'Ship it', 5],
  ['focusCompleted', 'focus.completed', true, 'done'],
  ['calendarDays', 'integrations.calendar.days', 30, 10],
  ['calendarConnected', 'integrations.calendar.connected', true, 'true'],
  ['spotifyConnected', 'integrations.spotify.connected', true, 'true'],
];

const at = (obj: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], obj);
const migrated = (key: keyof LegacySettings, value: unknown) =>
  migrateFlatToSectioned({ [key]: value } as unknown as LegacySettings);
const baseline = migrateFlatToSectioned({} as LegacySettings);

describe('migrateFlatToSectioned, field by field', () => {
  it.each(FIELDS)('%s: a valid value is carried to %s', (key, path, valid) => {
    expect(at(baseline, path)).not.toEqual(valid); // the test value must differ from the default
    expect(at(migrated(key, valid), path)).toEqual(valid);
  });

  it.each(FIELDS)('%s: an invalid value falls back to the default at %s', (key, path, _valid, invalid) => {
    expect(at(migrated(key, invalid), path)).toEqual(at(baseline, path));
  });

  it.each([
    ['searchEngine', 'general.searchEngine', ['google', 'bing', 'duckduckgo', 'brave']],
    ['tabSidebarSide', 'general.sidebarSide', ['left', 'right']],
    ['timeFormat', 'clock.timeFormat', ['12h', '24h']],
    ['clockStyle', 'clock.style', ['default', 'glass', 'outline']],
    ['clockWeight', 'clock.weight', [100, 200, 400, 600]],
    ['dateFormat', 'clock.dateFormat', ['long', 'short', 'numeric']],
    ['backgroundSource', 'background.source', ['unsplash', 'local']],
    ['temperatureUnit', 'weather.unit', ['F', 'C']],
    ['calendarDays', 'integrations.calendar.days', [7, 14, 30]],
  ] as [keyof LegacySettings, string, unknown[]][])('%s accepts every allowed value', (key, path, allowed) => {
    for (const value of allowed) expect(at(migrated(key, value), path)).toEqual(value);
  });

  it('always starts the new sections from their defaults', () => {
    const out = migrated('quoteSource' as keyof LegacySettings, 'api');
    expect(out.widgets.quoteSource).toBe('local');
    expect(out.layout).toEqual(defaultSettings.layout);
    expect(out.templates).toEqual(defaultSettings.templates);
    expect(out.integrations.finance).toEqual(defaultSettings.integrations.finance);
    expect(out.integrations.gmail).toEqual(defaultSettings.integrations.gmail);
    expect(out.integrations.github).toEqual(defaultSettings.integrations.github);
    expect(out.general.showHistory).toBe(defaultSettings.general.showHistory);
    expect(out.general.showTodo).toBe(defaultSettings.general.showTodo);
    expect(out.integrations.spotify.showTopTracks).toBe(defaultSettings.integrations.spotify.showTopTracks);
  });

  it('detects a legacy object by any one of its flat keys, and nothing else', () => {
    for (const key of ['clockSize', 'timeFormat', 'backgroundSource', 'tabSidebarSide']) {
      expect(isLegacySettings({ [key]: 'x' })).toBe(true);
    }
    expect(isLegacySettings({ general: {}, clock: {}, clockSize: 1 })).toBe(false);
    expect(isLegacySettings({ unrelated: true })).toBe(false);
    expect(isLegacySettings(null)).toBe(false);
    expect(isLegacySettings('clockSize')).toBe(false);
  });

  it('needs both general and clock to be objects before calling an object sectioned', () => {
    expect(isLegacySettings({ general: {}, clock: 'x', clockSize: 1 })).toBe(true);
    expect(isLegacySettings({ general: 'x', clock: {}, clockSize: 1 })).toBe(true);
    expect(isLegacySettings({ clock: {}, clockSize: 1 })).toBe(true);
  });
});
