/**
 * The built-in music library (#577): Spotify playlist IDs by kind of music.
 * `data/spotify-catalog.json` is generated; see scripts/spotify-catalog.mjs.
 */
import catalog from '../data/spotify-catalog.json';

export interface MusicCategory {
  id: string;
  label: string;
  playlists: string[];
}

export const MUSIC_CATEGORIES: MusicCategory[] = catalog.categories;
