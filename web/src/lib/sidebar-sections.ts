/**
 * The sidebar's sections and when each one has something to show. One rule
 * for both places a section can live - the sidebar and its card on the
 * dashboard grid - so the two cannot drift apart.
 */
import type { Settings } from '../types/settings';
import type { SpotifySource } from './spotify-source';

/** In the order the sidebar lists them. */
export const SIDEBAR_SECTION_IDS = ['history', 'todo', 'calendar', 'toptracks', 'gmail', 'github'] as const;
export type SidebarSectionId = (typeof SIDEBAR_SECTION_IDS)[number];

/** chrome.storage.local: the sidebar tab last picked on this device. */
export const SIDEBAR_TAB_KEY = 'windom_sidebar_tab';

export function isSidebarSection(id: string): id is SidebarSectionId {
  return (SIDEBAR_SECTION_IDS as readonly string[]).includes(id);
}

/**
 * Whether a section is switched on and connected. Calendar always is: without
 * an account it keeps events on the device. `spotifySource` matters only to
 * top tracks.
 */
export function sectionShown(
  id: SidebarSectionId,
  settings: Pick<Settings, 'general' | 'integrations'>,
  spotifySource: SpotifySource | null = null,
): boolean {
  const { general, integrations } = settings;
  switch (id) {
    case 'history':
      return general.showHistory;
    case 'todo':
      return general.showTodo;
    case 'calendar':
      return true;
    case 'toptracks':
      return spotifySource !== null && integrations.spotify.showTopTracks;
    case 'gmail':
      return integrations.gmail.connected && integrations.gmail.show;
    case 'github':
      return integrations.github.connected && integrations.github.show;
  }
}
