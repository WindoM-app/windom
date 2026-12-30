import type { LayoutSettings, SavedTemplate } from '../lib/dashboard-grid';
import { defaultLayout } from '../lib/dashboard-grid';

// ─── Shared sub-types ────────────────────────────────────────────────────────

export interface QuickLink {
  /** Stable identity (React key); older saved links get one when first read. */
  id?: string;
  name: string;
  url: string;
  icon: string;
}

// ─── Section interfaces ───────────────────────────────────────────────────────

export interface GeneralSettings {
  userName: string;
  searchEngine: 'google' | 'bing' | 'duckduckgo' | 'brave';
  sidebarSide: 'left' | 'right';
  showGreeting: boolean;
  showHistory: boolean;
  showTodo: boolean;
}

interface ClockSettings {
  timeFormat: '12h' | '24h';
  showSeconds: boolean;
  leadingZero: boolean;
  style: 'default' | 'glass' | 'outline';
  color: string;
  size: number;
  weight: 100 | 200 | 400 | 600;
  showDate: boolean;
  dateFormat: 'long' | 'short' | 'numeric';
}

interface BackgroundSettings {
  // localBackground lives in chrome.storage.local (can be multi-MB data URL)
  // unsplashApiKey is held in memory only: persisted in chrome.storage.local, never sync (lib/secret-settings.ts)
  source: 'unsplash' | 'local';
  unsplashApiKey: string;
  unsplashCollectionId: string;
}

interface WeatherSettings {
  show: boolean;
  unit: 'F' | 'C';
  location: string;
}

interface WidgetsSettings {
  showLinks: boolean;
  showFocus: boolean;
  showQuotes: boolean;
  quoteSource: 'local' | 'api';
  quickLinks: QuickLink[];
  /** Fetch site icons from Google instead of the browser's saved ones (sends each link's hostname there). Off unless the user turns it on. */
  siteIcons?: boolean;
}

/** Device-only - stored under a separate key, never sent to the backend. */
interface FocusSettings {
  mainFocus: string;
  completed: boolean;
}

interface CalendarIntegration {
  days: 7 | 14 | 30;
  /** Derived from OAuth state - excluded from backend sync. */
  connected: boolean;
}

interface SpotifyIntegration {
  /** Derived from OAuth state - excluded from backend sync. */
  connected: boolean;
  showTopTracks: boolean;
}

interface FinanceIntegration {
  watchlistTickers: string[];
  cryptoWatchlist: string[];
  showStocks: boolean;
  showCrypto: boolean;
  connected: boolean;
}

interface GmailIntegration {
  /** Derived from OAuth state - excluded from backend sync. */
  connected: boolean;
  /** Whether to show the Gmail widget in the sidebar. */
  show: boolean;
}

interface GitHubIntegration {
  /** Derived from PAT existence - excluded from backend sync. */
  connected: boolean;
  /** Whether to show the GitHub widget in the sidebar. */
  show: boolean;
}

interface IntegrationsSettings {
  calendar: CalendarIntegration;
  spotify: SpotifyIntegration;
  finance: FinanceIntegration;
  gmail: GmailIntegration;
  github: GitHubIntegration;
}

// ─── Top-level Settings ───────────────────────────────────────────────────────

export interface Settings {
  general: GeneralSettings;
  clock: ClockSettings;
  background: BackgroundSettings;
  weather: WeatherSettings;
  widgets: WidgetsSettings;
  /** Stored under chrome.storage.local key (windom_focus) - device-local, never synced. */
  focus: FocusSettings;
  integrations: IntegrationsSettings;
  /** Where each widget sits on the dashboard grid (#591). */
  layout: LayoutSettings;
  /** The user's own templates (#599): its own section, so each stays under sync storage's 8 KB per item. */
  templates: { saved: SavedTemplate[] };
}

// ─── Legacy flat type (kept for migration only) ───────────────────────────────

/**
 * The old 28-field flat Settings shape (v1).
 * Used exclusively by the migration function - do not use in new code.
 */
export interface LegacySettings {
  userName: string;
  timeFormat: '12h' | '24h';
  showSeconds: boolean;
  clockLeadingZero: boolean;
  clockStyle: 'default' | 'glass' | 'outline';
  clockColor: string;
  clockSize: number;
  clockWeight: 100 | 200 | 400 | 600;
  showDate: boolean;
  dateFormat: 'long' | 'short' | 'numeric';
  temperatureUnit: 'F' | 'C';
  backgroundSource: 'unsplash' | 'local';
  unsplashApiKey: string;
  unsplashCollectionId: string;
  localBackground: string;
  location: string;
  calendarConnected: boolean;
  calendarDays: 7 | 14 | 30;
  spotifyConnected: boolean;
  quickLinks: QuickLink[];
  quotesEnabled: boolean;
  quoteSource: 'local' | 'api';
  mainFocus: string;
  focusCompleted: boolean;
  showWeather: boolean;
  showLinks: boolean;
  showFocus: boolean;
  showGreeting: boolean;
  searchEngine: 'google' | 'bing' | 'duckduckgo' | 'brave';
  tabSidebarSide: 'left' | 'right';
}

// ─── Defaults ─────────────────────────────────────────────────────────────────

export const defaultSettings: Settings = {
  general: {
    userName: 'Friend',
    searchEngine: 'google',
    sidebarSide: 'right',
    showGreeting: true,
    showHistory: false,
    showTodo: true,
  },
  clock: {
    timeFormat: '12h',
    showSeconds: false,
    leadingZero: false,
    style: 'default',
    color: '#ffffff',
    size: 120,
    weight: 200,
    showDate: false,
    dateFormat: 'long',
  },
  background: {
    source: 'local',
    unsplashApiKey: '',
    unsplashCollectionId: '',
  },
  weather: {
    show: true,
    unit: 'F',
    location: '',
  },
  widgets: {
    showLinks: true,
    showFocus: true,
    showQuotes: true,
    quoteSource: 'local',
    siteIcons: false,
    quickLinks: [
      { name: 'Gmail', url: 'https://gmail.com', icon: '' },
      { name: 'YouTube', url: 'https://youtube.com', icon: '' },
      { name: 'GitHub', url: 'https://github.com', icon: '' },
    ],
  },
  focus: {
    mainFocus: '',
    completed: false,
  },
  integrations: {
    calendar: { days: 7, connected: false },
    spotify: { connected: false, showTopTracks: false },
    finance: {
      watchlistTickers: [],
      cryptoWatchlist: [],
      showStocks: false,
      showCrypto: false,
      connected: false,
    },
    gmail: { connected: false, show: true },
    github: { connected: false, show: true },
  },
  layout: defaultLayout,
  templates: { saved: [] },
};

export const defaultLegacySettings: LegacySettings = {
  userName: 'Friend',
  timeFormat: '12h',
  showSeconds: false,
  clockLeadingZero: false,
  clockStyle: 'default',
  clockColor: '#ffffff',
  clockSize: 120,
  clockWeight: 200,
  showDate: false,
  dateFormat: 'long',
  temperatureUnit: 'F',
  backgroundSource: 'local',
  unsplashApiKey: '',
  unsplashCollectionId: '',
  localBackground: '',
  location: '',
  calendarConnected: false,
  calendarDays: 7,
  spotifyConnected: false,
  quickLinks: [
    { name: 'Gmail', url: 'https://gmail.com', icon: '' },
    { name: 'YouTube', url: 'https://youtube.com', icon: '' },
    { name: 'GitHub', url: 'https://github.com', icon: '' },
  ],
  quotesEnabled: true,
  quoteSource: 'local',
  mainFocus: '',
  focusCompleted: false,
  showWeather: true,
  showLinks: true,
  showFocus: true,
  showGreeting: true,
  searchEngine: 'google',
  tabSidebarSide: 'right',
};
