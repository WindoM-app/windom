/**
 * What the new tab, the background worker and the hidden player document say to
 * each other (#576). The document frames the page in `player/`.
 */
import { isValidSpotifyUri } from './spotify-uri-check';

export const SPOTIFY_OFFSCREEN_PATH = 'src/offscreen/spotify.html';
export const SPOTIFY_PLAYER_URL = 'https://player.windom.app/';
export const SPOTIFY_RESUME_KEY = 'windom_spotify_resume';
/** The name the player registers with Spotify; see player/player.js. */
export const SPOTIFY_PLAYER_NAME = 'WindoM';

export const SPOTIFY_PLAYER_MESSAGE = {
  /** Player document to worker. */
  token: 'WINDOM_SPOTIFY_TOKEN',
  /** Player document to worker. */
  resume: 'WINDOM_SPOTIFY_RESUME',
  /** Extension page to player document. */
  status: 'WINDOM_SPOTIFY_STATUS',
} as const;

/** Errors after which the player will not start. */
export type SpotifyPlayerError = 'initialization' | 'authentication' | 'account';

export interface SpotifyPlayerStatus {
  deviceId: string | null;
  error: SpotifyPlayerError | null;
}

/** Where to pick up after Chrome has closed a silent player. */
export interface SpotifyResume {
  trackUri: string;
  contextUri: string | null;
  positionMs: number;
}

/** Rebuilds a resume point from a message, or null when it is not one. */
export function parseResume(value: unknown): SpotifyResume | null {
  if (typeof value !== 'object' || value === null) return null;
  const { trackUri, contextUri, positionMs } = value as Record<string, unknown>;
  if (!isValidSpotifyUri(trackUri)) return null;
  if (typeof positionMs !== 'number' || !Number.isFinite(positionMs) || positionMs < 0) return null;
  return {
    trackUri,
    contextUri: isValidSpotifyUri(contextUri) ? contextUri : null,
    positionMs: Math.round(positionMs),
  };
}
