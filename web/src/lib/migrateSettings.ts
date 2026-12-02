import { type Settings, type LegacySettings, defaultSettings, defaultLegacySettings } from '../types/settings';

/**
 * Returns true if `raw` looks like a v1 flat settings object.
 * Detection heuristic: has flat string keys like `clockSize`, `timeFormat`, etc.
 * rather than the new sectioned shape (`general`, `clock`, etc.).
 */
export function isLegacySettings(raw: unknown): raw is LegacySettings {
  if (typeof raw !== 'object' || raw === null) return false;
  const obj = raw as Record<string, unknown>;
  // A sectioned object has `general` / `clock` sub-objects
  if (typeof obj.general === 'object' && typeof obj.clock === 'object') return false;
  // A legacy flat object has at least one of the known flat keys
  return 'clockSize' in obj || 'timeFormat' in obj || 'backgroundSource' in obj || 'tabSidebarSide' in obj;
}

// ─── Guards ───────────────────────────────────────────────────────────────────

type Guard<T> = (v: unknown) => v is T;
const isBool: Guard<boolean> = (v): v is boolean => typeof v === 'boolean';
const isStr: Guard<string> = (v): v is string => typeof v === 'string';
const isNum: Guard<number> = (v): v is number => typeof v === 'number';
const isList: Guard<LegacySettings['quickLinks']> = (v): v is LegacySettings['quickLinks'] => Array.isArray(v);
const oneOf =
  <T extends string | number>(...allowed: readonly T[]): Guard<T> =>
  (v): v is T =>
    (allowed as readonly unknown[]).includes(v);

/** The legacy value when it passes `ok`, otherwise the v2 default. */
function pick<T>(value: unknown, ok: Guard<T>, fallback: T): T {
  return ok(value) ? value : fallback;
}

/**
 * Converts a v1 flat LegacySettings object to the v2 sectioned Settings shape.
 * Pure function - no side effects, no storage access.
 * Each field is one line: the legacy key, what a valid value looks like, and
 * the default when it is missing or invalid.
 */
export function migrateFlatToSectioned(legacy: LegacySettings): Settings {
  const d = defaultSettings;
  const l: LegacySettings = { ...defaultLegacySettings, ...legacy };

  return {
    general: {
      userName: pick(l.userName, isStr, d.general.userName),
      searchEngine: pick(l.searchEngine, oneOf('google', 'bing', 'duckduckgo', 'brave'), d.general.searchEngine),
      sidebarSide: pick(l.tabSidebarSide, oneOf('left', 'right'), d.general.sidebarSide),
      showGreeting: pick(l.showGreeting, isBool, d.general.showGreeting),
      showHistory: d.general.showHistory,
      showTodo: d.general.showTodo,
    },
    clock: {
      timeFormat: pick(l.timeFormat, oneOf('12h', '24h'), d.clock.timeFormat),
      showSeconds: pick(l.showSeconds, isBool, d.clock.showSeconds),
      leadingZero: pick(l.clockLeadingZero, isBool, d.clock.leadingZero),
      style: pick(l.clockStyle, oneOf('default', 'glass', 'outline'), d.clock.style),
      color: pick(l.clockColor, isStr, d.clock.color),
      size: pick(l.clockSize, isNum, d.clock.size),
      weight: pick(l.clockWeight, oneOf(100, 200, 400, 600), d.clock.weight),
      showDate: pick(l.showDate, isBool, d.clock.showDate),
      dateFormat: pick(l.dateFormat, oneOf('long', 'short', 'numeric'), d.clock.dateFormat),
    },
    background: {
      source: pick(l.backgroundSource, oneOf('unsplash', 'local'), d.background.source),
      unsplashApiKey: pick(l.unsplashApiKey, isStr, d.background.unsplashApiKey),
      unsplashCollectionId: pick(l.unsplashCollectionId, isStr, d.background.unsplashCollectionId),
    },
    weather: {
      show: pick(l.showWeather, isBool, d.weather.show),
      unit: pick(l.temperatureUnit, oneOf('F', 'C'), d.weather.unit),
      location: pick(l.location, isStr, d.weather.location),
    },
    widgets: {
      showLinks: pick(l.showLinks, isBool, d.widgets.showLinks),
      showFocus: pick(l.showFocus, isBool, d.widgets.showFocus),
      showQuotes: pick(l.quotesEnabled, isBool, d.widgets.showQuotes),
      // The API source was removed (its service is gone): any stored value, including 'api', becomes 'local'.
      quoteSource: 'local',
      quickLinks: pick(l.quickLinks, isList, d.widgets.quickLinks),
    },
    focus: {
      mainFocus: pick(l.mainFocus, isStr, d.focus.mainFocus),
      completed: pick(l.focusCompleted, isBool, d.focus.completed),
    },
    integrations: {
      calendar: {
        days: pick(l.calendarDays, oneOf(7, 14, 30), d.integrations.calendar.days),
        connected: pick(l.calendarConnected, isBool, false),
      },
      spotify: {
        connected: pick(l.spotifyConnected, isBool, false),
        showTopTracks: d.integrations.spotify.showTopTracks,
      },
      finance: { ...d.integrations.finance },
      gmail: { ...d.integrations.gmail },
      github: { ...d.integrations.github },
    },
    layout: d.layout,
    templates: d.templates,
  };
}
