/** Custom DOM event names used to control the settings panel from anywhere in the app */
export const SETTINGS_EVENT = {
  TOGGLE: 'toggle-settings',
  CLOSE: 'close-settings',
  OPEN_ACCOUNT: 'open-settings-account',
  OPEN_WEATHER: 'open-settings-weather',
  OPEN_SPOTIFY: 'open-settings-spotify',
  /** Opens one app's settings; `detail` is its AppId. */
  OPEN_APP: 'open-settings-app',
} as const;

/** Between the Spotify dock, the music library and settings. */
export const SPOTIFY_EVENT = {
  OPEN_LIBRARY: 'open-spotify-library',
  /** Something started playing elsewhere in the page; the dock should look again. */
  CHANGED: 'spotify-changed',
} as const;

/** The dashboard grid's edit mode (#591). */
export const LAYOUT_EVENT = {
  EDIT: 'edit-layout',
  /** Opens the templates window. */
  TEMPLATES: 'open-templates',
} as const;
