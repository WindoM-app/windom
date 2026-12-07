/**
 * Spotify's embedded player: the saved link (this device only), the iframe
 * address, and the messages exchanged with the frame. No sign-in or token, and
 * nothing from Spotify runs in this page.
 */
import { localStore } from './chrome-storage';
import { parseSpotifyLink, toSpotifyUri, type SpotifyItem } from './spotify-uri';

const SPOTIFY_EMBED_ORIGIN = 'https://open.spotify.com';
const STORAGE_KEY = 'windom_spotify_embed';

const THEME_KEY = 'windom_spotify_embed_theme';

/** 'cover' is Spotify's own card, tinted from the cover art; 'dark' asks for its neutral dark card (?theme=0). */
export type EmbedTheme = 'cover' | 'dark';
export const EMBED_THEMES: readonly { id: EmbedTheme; label: string }[] = [
  { id: 'cover', label: 'Match the cover' },
  { id: 'dark', label: 'Dark' },
];

export const embedSrc = ({ type, id }: SpotifyItem, theme: EmbedTheme = 'cover') =>
  `${SPOTIFY_EMBED_ORIGIN}/embed/${type}/${id}${theme === 'dark' ? '?theme=0' : ''}`;

/**
 * Which of Spotify's layouts the frame gets, from the tile it sits in. Measured on the real embed:
 * under ~350px of frame height Spotify draws its compact card (152px: cover, four track rows, title,
 * controls; good from ~340px wide) and under 152px an 80px strip; the large layout (cover, title,
 * controls, then the track list) starts at 352px and only fits its title from ~420px wide.
 * This is the one place that knows these numbers.
 */
const EMBED_LARGE_MIN_H = 352;
const EMBED_LARGE_MIN_W = 420;
const EMBED_COMPACT_H = 152;
const EMBED_STRIP_H = 80;

export type EmbedFrame = { layout: 'large' | 'compact' | 'strip'; height: number | null };

/** `height: null` means fill the tile. */
export function embedFrameFor(tileW: number, tileH: number): EmbedFrame {
  if (tileH >= EMBED_LARGE_MIN_H && tileW >= EMBED_LARGE_MIN_W) return { layout: 'large', height: null };
  if (tileH >= EMBED_COMPACT_H) return { layout: 'compact', height: EMBED_COMPACT_H };
  return { layout: 'strip', height: EMBED_STRIP_H };
}

function themeFromStored(value: unknown): EmbedTheme {
  return value === 'dark' ? 'dark' : 'cover';
}

export async function loadEmbedTheme(): Promise<EmbedTheme> {
  return themeFromStored(await localStore.get<unknown>(THEME_KEY, null));
}

export const saveEmbedTheme = (theme: EmbedTheme) => localStore.set(THEME_KEY, theme);

export function onEmbedThemeChange(callback: (theme: EmbedTheme) => void): () => void {
  return localStore.onChange((changes) => {
    if (THEME_KEY in changes) callback(themeFromStored(changes[THEME_KEY].newValue));
  });
}

/** The item's own page on Spotify, for when the frame cannot be shown. */
export const openSrc = ({ type, id }: SpotifyItem) => `${SPOTIFY_EMBED_ORIGIN}/${type}/${id}`;

/** Storage is read back through the parser: a bad value shows no player. */
function fromStored(value: unknown): SpotifyItem | null {
  return typeof value === 'string' ? parseSpotifyLink(value) : null;
}

export async function loadEmbedItem(): Promise<SpotifyItem | null> {
  return fromStored(await localStore.get<unknown>(STORAGE_KEY, null));
}

export const saveEmbedItem = (item: SpotifyItem) => localStore.set(STORAGE_KEY, toSpotifyUri(item));

export const removeEmbedItem = () => localStore.remove(STORAGE_KEY);

/** Follow changes made here or in another tab. Returns the unsubscribe. */
export function onEmbedItemChange(callback: (item: SpotifyItem | null) => void): () => void {
  return localStore.onChange((changes) => {
    if (STORAGE_KEY in changes) callback(fromStored(changes[STORAGE_KEY].newValue));
  });
}

/**
 * Whether `event` says the frame is playing or paused; `null` for anything else,
 * including every message that is not from this exact frame on Spotify's origin.
 */
export function readEmbedPlaying(event: MessageEvent, frame: HTMLIFrameElement | null): boolean | null {
  if (event.origin !== SPOTIFY_EMBED_ORIGIN || !frame || event.source !== frame.contentWindow) return null;
  const data = event.data as { type?: unknown; payload?: { isPaused?: unknown } } | null;
  if (data?.type !== 'playback_update' || typeof data.payload?.isPaused !== 'boolean') return null;
  return !data.payload.isPaused;
}

/** The embed has no "pause" that has been verified to work; toggle only while it plays. */
export function toggleEmbed(frame: HTMLIFrameElement | null): void {
  frame?.contentWindow?.postMessage({ command: 'toggle' }, SPOTIFY_EMBED_ORIGIN);
}
