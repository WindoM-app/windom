/** The WindoM server's Spotify endpoints, with failures as values the UI can branch on. */
import { apiFetch } from './api';
import { ensureTab } from './chrome-tabs';

export interface SpotifyTrack {
  /** Missing for local files. */
  id?: string | null;
  name: string;
  artist: string;
  album: string;
  albumArt: string | null;
  durationMs: number;
  /** Empty for local files, which have no page. */
  url: string;
}

export interface NowPlaying {
  isPlaying: boolean;
  progressMs: number;
  /** Null when nothing is loaded, and during adverts. */
  track: SpotifyTrack | null;
  /** The playing device's volume 0-100; null when it has none to report. */
  volume: number | null;
  shuffle: boolean;
  repeat: RepeatMode;
  deviceName: string | null;
}

export type PlaybackAction = 'play' | 'pause' | 'next' | 'previous';

export type RepeatMode = 'off' | 'track' | 'context';

/** A command that carries a value, for the device in use. Transfer names its own. */
export type PlayerAction =
  | { kind: 'volume'; percent: number }
  | { kind: 'seek'; ms: number }
  | { kind: 'shuffle'; on: boolean }
  | { kind: 'repeat'; mode: RepeatMode }
  | { kind: 'queue'; uri: string }
  | { kind: 'transfer'; deviceId: string; play?: boolean };

export interface SpotifyDeviceInfo {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  volume: number | null;
  isRestricted: boolean;
}

/** From /me; 'unknown' when Spotify does not say (no `user-read-private`). */
export type SpotifyProduct = 'premium' | 'free' | 'unknown';

/** What the two ways of reaching Spotify - this server, or the device itself - both do. */
export interface SpotifyApi {
  fetchNowPlaying(): Promise<SpotifyResult<NowPlaying>>;
  sendPlaybackCommand(action: PlaybackAction): Promise<SpotifyResult<null>>;
  sendPlayerAction(action: PlayerAction): Promise<SpotifyResult<null>>;
  /** Save or remove one track in the library. */
  setLiked(id: string, on: boolean): Promise<SpotifyResult<null>>;
  fetchDevices(): Promise<SpotifyResult<SpotifyDeviceInfo[]>>;
  /** What plays next; short. */
  fetchQueue(): Promise<SpotifyResult<SpotifyTrack[]>>;
  /** Which of these track ids (at most 50) are saved. */
  fetchLikedState(ids: string[]): Promise<SpotifyResult<Record<string, boolean>>>;
  fetchProduct(): Promise<SpotifyResult<SpotifyProduct>>;
  fetchTopTracks(limit?: number): Promise<SpotifyResult<SpotifyTrack[]>>;
  fetchMyShelf(shelf: LibraryShelf, offset?: number): Promise<SpotifyResult<LibraryPage>>;
  fetchLiked(): Promise<SpotifyResult<LikedSummary>>;
  playContext(contextUri: string): Promise<SpotifyResult<null>>;
}

/** A playlist or album from the user's own library. */
export interface LibraryItem {
  id: string;
  /** What plays it: spotify:playlist:… or spotify:album:… */
  uri: string;
  name: string;
  image: string | null;
  /** Playlist owner, or the album's artists. */
  by: string;
  tracks: number | null;
}

export interface LibraryPage {
  items: LibraryItem[];
  /** Offset of the next page; null at the end. */
  next: number | null;
  total: number;
}

export interface LikedSummary {
  /** spotify:user:<id>:collection */
  uri: string;
  total: number;
  image: string | null;
}

export type LibraryShelf = 'playlists' | 'albums';

/**
 * `short` fits the dock; `long` is the tooltip. SESSION is our own sign-in,
 * RECONNECT_REQUIRED is Spotify's.
 */
export const SPOTIFY_FAILURES = {
  NO_DEVICE: { short: 'No Spotify device', long: 'Open Spotify on a device, or here in the browser.' },
  RECONNECT_REQUIRED: {
    short: 'Spotify signed out',
    long: 'Spotify access has expired. Reconnect it in Settings.',
  },
  NOT_CONNECTED: { short: 'Not connected', long: 'Connect Spotify again in Settings.' },
  PREMIUM_REQUIRED: { short: 'Premium required', long: 'Spotify Premium is required for playback control.' },
  FORBIDDEN: {
    short: 'Spotify refused',
    long: 'Playback control needs Spotify Premium, and your account must be allowed to use your Spotify app.',
  },
  RESTRICTED: { short: 'Not allowed now', long: 'Spotify does not allow that on this device right now.' },
  RATE_LIMITED: { short: 'Spotify is busy', long: 'Too many requests. Try again in a minute.' },
  SESSION: { short: 'Signed out', long: 'Sign in again in Settings, under Account.' },
  NETWORK: { short: 'Offline', long: 'Could not connect. Check your connection.' },
  PLAYER_UNAVAILABLE: { short: 'Player did not start', long: 'WindoM could not start its Spotify player. Try again.' },
  API_ERROR: { short: 'Spotify error', long: 'Spotify did not answer. Try again.' },
  SCOPE_MISSING: {
    short: 'Reconnect Spotify',
    long: 'Reconnect Spotify once so WindoM can show your playlists and saved music.',
  },
} as const;

export type SpotifyFailure = keyof typeof SPOTIFY_FAILURES;
/** `retryAfter`: seconds Spotify asked us to wait, on RATE_LIMITED. */
export type SpotifyResult<T> = { ok: true; data: T } | { ok: false; failure: SpotifyFailure; retryAfter?: number };

/** For a server that sends no `code`. */
const FAILURE_BY_STATUS: Record<number, SpotifyFailure> = {
  401: 'SESSION',
  403: 'FORBIDDEN',
  404: 'NOT_CONNECTED',
  409: 'RESTRICTED',
  422: 'NO_DEVICE',
  429: 'RATE_LIMITED',
};

async function request(path: string, options?: RequestInit): Promise<SpotifyResult<Response>> {
  let res: Response;
  try {
    res = await apiFetch(path, options);
  } catch {
    return { ok: false, failure: 'NETWORK' };
  }
  if (res.ok) return { ok: true, data: res };
  const { code, retryAfter } = (await res.json().catch(() => ({}))) as { code?: string; retryAfter?: number };
  const known = code !== undefined && Object.prototype.hasOwnProperty.call(SPOTIFY_FAILURES, code);
  const seconds = Number(res.headers.get('Retry-After') ?? retryAfter);
  return {
    ok: false,
    failure: known ? (code as SpotifyFailure) : (FAILURE_BY_STATUS[res.status] ?? 'API_ERROR'),
    ...(res.status === 429 && seconds > 0 ? { retryAfter: seconds } : {}),
  };
}

export async function fetchNowPlaying(): Promise<SpotifyResult<NowPlaying>> {
  const result = await request('/spotify/now-playing');
  if (!result.ok) return result;
  try {
    const body = (await result.data.json()) as Partial<NowPlaying>;
    return {
      ok: true,
      data: {
        isPlaying: body.isPlaying === true,
        progressMs: body.progressMs ?? 0,
        track: body.track ?? null,
        volume: body.volume ?? null,
        shuffle: body.shuffle === true,
        repeat: body.repeat ?? 'off',
        deviceName: body.deviceName ?? null,
      },
    };
  } catch {
    return { ok: false, failure: 'API_ERROR' };
  }
}

export async function sendPlaybackCommand(action: PlaybackAction): Promise<SpotifyResult<null>> {
  const result = await request(`/spotify/${action}`, { method: 'POST' });
  return result.ok ? { ok: true, data: null } : result;
}

/** POST a JSON body; the answer is only whether it was taken. */
async function post(path: string, body: unknown): Promise<SpotifyResult<null>> {
  const result = await request(path, { method: 'POST', body: JSON.stringify(body) });
  return result.ok ? { ok: true, data: null } : result;
}

export function sendPlayerAction(action: PlayerAction): Promise<SpotifyResult<null>> {
  const { kind, ...body } = action;
  return post(`/spotify/${kind}`, body);
}

export const setLiked = (id: string, on: boolean): Promise<SpotifyResult<null>> => post('/spotify/like', { id, on });

/** GET `path` and take one piece of its JSON body. */
async function read<B, T>(path: string, pick: (body: B) => T): Promise<SpotifyResult<T>> {
  const body = await readJson<B>(await request(path));
  return body.ok ? { ok: true, data: pick(body.data) } : body;
}

export const fetchDevices = (): Promise<SpotifyResult<SpotifyDeviceInfo[]>> =>
  read('/spotify/devices', (b: { devices: SpotifyDeviceInfo[] }) => b.devices);

export const fetchQueue = (): Promise<SpotifyResult<SpotifyTrack[]>> =>
  read('/spotify/queue', (b: { queue: SpotifyTrack[] }) => b.queue);

export const fetchLikedState = (ids: string[]): Promise<SpotifyResult<Record<string, boolean>>> =>
  read(
    `/spotify/liked?ids=${ids.map(encodeURIComponent).join(',')}`,
    (b: { liked: Record<string, boolean> }) => b.liked,
  );

export const fetchProduct = (): Promise<SpotifyResult<SpotifyProduct>> =>
  read('/spotify/me', (b: { product?: SpotifyProduct }) => b.product ?? 'unknown');

export async function fetchTopTracks(limit = 10): Promise<SpotifyResult<SpotifyTrack[]>> {
  const result = await request(`/spotify/top-tracks?limit=${limit}&time_range=short_term`);
  if (!result.ok) return result;
  try {
    return { ok: true, data: ((await result.data.json()) as { tracks: SpotifyTrack[] }).tracks };
  } catch {
    return { ok: false, failure: 'API_ERROR' };
  }
}

async function readJson<T>(result: SpotifyResult<Response>): Promise<SpotifyResult<T>> {
  if (!result.ok) return result;
  try {
    return { ok: true, data: (await result.data.json()) as T };
  } catch {
    return { ok: false, failure: 'API_ERROR' };
  }
}

export function fetchMyShelf(shelf: LibraryShelf, offset = 0): Promise<SpotifyResult<LibraryPage>> {
  return request(`/spotify/my/${shelf}?offset=${Math.max(0, Math.trunc(offset))}`).then((r) =>
    readJson<LibraryPage>(r),
  );
}

export function fetchLiked(): Promise<SpotifyResult<LikedSummary>> {
  return request('/spotify/my/liked').then((r) => readJson<LikedSummary>(r));
}

/** Start a playlist, album or Liked Songs on the device in use. */
export async function playContext(contextUri: string): Promise<SpotifyResult<null>> {
  const result = await request('/spotify/play', { method: 'POST', body: JSON.stringify({ contextUri }) });
  return result.ok ? { ok: true, data: null } : result;
}

/** Spotify's web player registers the browser as a device once it has loaded. */
export function openSpotifyWebPlayer({ focus }: { focus: boolean }): Promise<void> {
  return ensureTab('https://open.spotify.com/', 'https://open.spotify.com/*', focus);
}
