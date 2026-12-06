import { eq, and, desc } from 'drizzle-orm';
import { db } from '../db/client.js';
import { oauthAccounts } from '../db/schema.js';
import { getValidAccessToken } from './token-refresh.service.js';
import { spotifyPkceRefreshStrategy, spotifySharedAppRefreshStrategy } from './token-refresh.strategies.js';
import { config } from '../config.js';
import { SPOTIFY_API, MAX_TOP_TRACKS, DEFAULT_TOP_TRACKS } from '../types/constants.js';
import type { Result } from '../types/auth.types.js';
import type { OAuthError } from '../types/oauth.types.js';
import { fetchWithTimeout } from '../lib/external-fetch.js';

export type SpotifyError =
  OAuthError | 'NOT_CONNECTED' | 'NO_DEVICE' | 'PREMIUM_REQUIRED' | 'RESTRICTED' | 'RATE_LIMITED' | 'SCOPE_MISSING';

export type PlaybackCommand = 'play' | 'pause' | 'next' | 'previous';

/** Spotify answers 429 with how long to wait; it travels with the error. */
export type SpotifyResult<T> = { ok: true; data: T } | { ok: false; error: SpotifyError; retryAfter?: number };

type RepeatMode = 'off' | 'track' | 'context';

/** A command for the device in use that carries a value. */
export type PlayerAction =
  | { kind: 'volume'; percent: number }
  | { kind: 'seek'; ms: number }
  | { kind: 'shuffle'; on: boolean }
  | { kind: 'repeat'; mode: RepeatMode }
  | { kind: 'queue'; uri: string }
  | { kind: 'transfer'; deviceId: string; play?: boolean };

export type SpotifyProduct = 'premium' | 'free' | 'unknown';

export interface SpotifyDeviceInfo {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  volume: number | null;
  isRestricted: boolean;
}

const VALID_TIME_RANGES = ['short_term', 'medium_term', 'long_term'] as const;
type TimeRange = (typeof VALID_TIME_RANGES)[number];

interface SpotifyTrack {
  /** Missing for local files. */
  id?: string | null;
  name: string;
  artist: string;
  album: string;
  albumArt: string | null;
  durationMs: number;
  url: string;
}

interface NowPlayingResult {
  isPlaying: boolean;
  progressMs?: number;
  track: SpotifyTrack | null;
  volume?: number | null;
  shuffle?: boolean;
  repeat?: RepeatMode;
  deviceName?: string | null;
}

interface RawSpotifyTrack {
  id?: string | null;
  name: string;
  artists: Array<{ name: string }>;
  album: { name: string; images: Array<{ url: string }> };
  /** Missing for local files. */
  external_urls?: { spotify?: string };
  duration_ms: number;
}

/** A podcast episode; only returned when `additional_types=episode` is asked for. */
interface RawSpotifyEpisode {
  type: 'episode';
  id?: string | null;
  name: string;
  show?: { name: string; images?: Array<{ url: string }> };
  images?: Array<{ url: string }>;
  external_urls?: { spotify?: string };
  duration_ms: number;
}

interface SpotifyNowPlayingResponse {
  is_playing: boolean;
  progress_ms: number;
  item: RawSpotifyTrack | RawSpotifyEpisode | null;
  device?: SpotifyDevice | null;
  shuffle_state?: boolean;
  repeat_state?: RepeatMode;
}

interface SpotifyTopTracksResponse {
  items: RawSpotifyTrack[];
}

interface SpotifyDevice {
  id: string | null;
  name?: string;
  type?: string;
  volume_percent?: number | null;
  is_active?: boolean;
  /** Spotify accepts no Web API commands for a restricted device. */
  is_restricted?: boolean;
}

interface SpotifyPlayerState {
  is_playing?: boolean;
  device?: SpotifyDevice;
}

interface SpotifyDevicesResponse {
  devices: SpotifyDevice[];
}

const COMMAND_CONFIG: Record<PlaybackCommand, { method: 'PUT' | 'POST'; endpoint: string }> = {
  play: { method: 'PUT', endpoint: '/me/player/play' },
  pause: { method: 'PUT', endpoint: '/me/player/pause' },
  next: { method: 'POST', endpoint: '/me/player/next' },
  previous: { method: 'POST', endpoint: '/me/player/previous' },
};

/** The query string and verb for a command that carries a value; the device is added by the caller. */
function actionRequest(action: Exclude<PlayerAction, { kind: 'transfer' }>): [string, 'PUT' | 'POST', URLSearchParams] {
  switch (action.kind) {
    case 'volume':
      return ['/me/player/volume', 'PUT', new URLSearchParams({ volume_percent: String(action.percent) })];
    case 'seek':
      return ['/me/player/seek', 'PUT', new URLSearchParams({ position_ms: String(action.ms) })];
    case 'shuffle':
      return ['/me/player/shuffle', 'PUT', new URLSearchParams({ state: String(action.on) })];
    case 'repeat':
      return ['/me/player/repeat', 'PUT', new URLSearchParams({ state: action.mode })];
    case 'queue':
      return ['/me/player/queue', 'POST', new URLSearchParams({ uri: action.uri })];
  }
}

/** Starts playing on `deviceId`, moving playback there. */
const transferRequest = (deviceId: string, play: boolean): [string, RequestInit] => [
  '/me/player',
  { method: 'PUT', body: JSON.stringify({ device_ids: [deviceId], play }) },
];

/** The request that carries out `command` on a device. */
function commandRequest(
  command: PlaybackCommand,
  deviceId: string,
  isActive: boolean,
  contextUri: string | undefined,
): [path: string, init: RequestInit] {
  const device = encodeURIComponent(deviceId);
  // Starting something new: play it on that device, active or not.
  if (contextUri) {
    return [
      `/me/player/play?device_id=${device}`,
      { method: 'PUT', body: JSON.stringify({ context_uri: contextUri }) },
    ];
  }
  // An idle device has nothing to resume; transferring playback to it does.
  if (command === 'play' && !isActive) return transferRequest(deviceId, true);
  const { method, endpoint } = COMMAND_CONFIG[command];
  return [`${endpoint}?device_id=${device}`, { method }];
}

/** The request that carries out `action` on a device. */
function playerActionRequest(action: PlayerAction, deviceId: string): [path: string, init: RequestInit] {
  if (action.kind === 'transfer') return transferRequest(action.deviceId, action.play ?? false);
  const [endpoint, method, params] = actionRequest(action);
  params.set('device_id', deviceId);
  return [`${endpoint}?${params}`, { method }];
}

function normalizeTrack(item: RawSpotifyTrack): SpotifyTrack {
  return {
    id: item.id,
    name: item.name,
    artist: item.artists.map((a) => a.name).join(', '),
    album: item.album.name,
    albumArt: item.album.images[0]?.url ?? null,
    durationMs: item.duration_ms,
    url: item.external_urls?.spotify ?? '',
  };
}

function normalizeItem(item: RawSpotifyTrack | RawSpotifyEpisode): SpotifyTrack {
  if (!('type' in item) || item.type !== 'episode') return normalizeTrack(item as RawSpotifyTrack);
  const show = item.show?.name ?? '';
  return {
    id: item.id,
    name: item.name,
    artist: show,
    album: show,
    albumArt: item.images?.[0]?.url ?? item.show?.images?.[0]?.url ?? null,
    durationMs: item.duration_ms,
    url: item.external_urls?.spotify ?? '',
  };
}

/** Seconds Spotify asked us to wait, from a 429. */
function retryAfterOf(res: Response): number | undefined {
  const seconds = Math.ceil(Number(res.headers?.get?.('Retry-After')));
  return seconds > 0 ? Math.min(seconds, 3600) : undefined;
}

/** The failures every Spotify endpoint shares. */
function failFor(res: Response): Extract<SpotifyResult<never>, { ok: false }> {
  const { status } = res;
  if (status === 401) return { ok: false, error: 'TOKEN_REFRESH_REVOKED' };
  if (status === 403) return { ok: false, error: 'FORBIDDEN' };
  if (status === 429) {
    const retryAfter = retryAfterOf(res);
    return { ok: false, error: 'RATE_LIMITED', ...(retryAfter ? { retryAfter } : {}) };
  }
  return { ok: false, error: 'API_ERROR' };
}

/** A Spotify call that answers null, rather than throwing, when the network fails. */
async function spotifyFetch(token: string, path: string, init: RequestInit = {}): Promise<Response | null> {
  try {
    return await fetchWithTimeout(`${SPOTIFY_API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    return null;
  }
}

async function getSpotifyToken(userId: string): Promise<SpotifyResult<string>> {
  const [account] = await db
    .select()
    .from(oauthAccounts)
    .where(and(eq(oauthAccounts.userId, userId), eq(oauthAccounts.provider, 'spotify')))
    // Linking a second Spotify account adds a row; the newest link is the one meant.
    .orderBy(desc(oauthAccounts.updatedAt))
    .limit(1);

  if (!account) return { ok: false, error: 'NOT_CONNECTED' };

  // PKCE (BYOA) mode: use the user's own client_id in the token body - no shared Authorization header.
  // Legacy mode: use the shared app's Basic auth header.
  const strategy = account.providerClientId
    ? spotifyPkceRefreshStrategy(account.providerClientId)
    : spotifySharedAppRefreshStrategy({
        clientId: config.SPOTIFY_CLIENT_ID,
        clientSecret: config.SPOTIFY_CLIENT_SECRET,
      });
  const tokenResult = await getValidAccessToken(account, strategy);

  if (!tokenResult.ok) return { ok: false, error: tokenResult.error };
  return { ok: true, data: tokenResult.data };
}

/** The device a command should target: the active one, else the first that takes commands. */
async function resolveDevice(token: string): Promise<Result<{ id: string; isActive: boolean }, SpotifyError>> {
  const playerRes = await spotifyFetch(token, '/me/player');
  if (!playerRes) return { ok: false, error: 'API_ERROR' };
  if (playerRes.ok && playerRes.status !== 204) {
    const { device } = (await playerRes.json()) as SpotifyPlayerState;
    if (device?.id && !device.is_restricted) return { ok: true, data: { id: device.id, isActive: true } };
  }

  const devicesRes = await spotifyFetch(token, '/me/player/devices');
  if (!devicesRes) return { ok: false, error: 'API_ERROR' };
  if (!devicesRes.ok) return failFor(devicesRes);

  const { devices } = (await devicesRes.json()) as SpotifyDevicesResponse;
  const usable = devices.filter((d): d is SpotifyDevice & { id: string } => !!d.id && !d.is_restricted);
  const device = usable.find((d) => d.is_active) ?? usable[0];
  if (!device) return { ok: false, error: devices.length ? 'RESTRICTED' : 'NO_DEVICE' };
  return { ok: true, data: { id: device.id, isActive: device.is_active === true } };
}

/**
 * Why Spotify answered a command with 403. It uses the status both for accounts
 * without Premium and for commands that do not fit the current state, such as
 * pausing what is already paused - which is not a failure for the user.
 */
async function explainForbidden(
  token: string,
  command: PlaybackCommand | undefined,
  res: Response,
): Promise<SpotifyResult<void>> {
  const body = (await res.json().catch(() => null)) as { error?: { reason?: string; message?: string } } | null;
  const detail = `${body?.error?.reason ?? ''} ${body?.error?.message ?? ''}`;
  if (/premium/i.test(detail)) return { ok: false, error: 'PREMIUM_REQUIRED' };
  // A connection made before a scope was asked for; the client can fix it by reconnecting.
  if (/scope/i.test(detail)) return { ok: false, error: 'SCOPE_MISSING' };

  if (command === 'play' || command === 'pause') {
    const stateRes = await spotifyFetch(token, '/me/player');
    if (stateRes?.ok && stateRes.status !== 204) {
      const state = (await stateRes.json()) as SpotifyPlayerState;
      if (state.is_playing === (command === 'play')) return { ok: true, data: undefined };
    }
  }
  return { ok: false, error: /restriction/i.test(detail) ? 'RESTRICTED' : 'FORBIDDEN' };
}

/** What the player reports besides the track: the device's volume and name, shuffle and repeat. */
function playerFields(state: SpotifyNowPlayingResponse): Partial<NowPlayingResult> {
  return {
    volume: state.device?.volume_percent ?? null,
    shuffle: state.shuffle_state === true,
    repeat: state.repeat_state ?? 'off',
    deviceName: state.device?.name ?? null,
  };
}

// Short: it only has to absorb several tabs polling at once.
const NOW_PLAYING_TTL_MS = 5_000;
/**
 * After a command Spotify keeps reporting the previous state for a moment, so
 * nothing read in this window is worth keeping.
 */
const COMMAND_SETTLE_MS = 5_000;
const nowPlayingCache = new Map<string, { data: SpotifyResult<NowPlayingResult>; expiresAt: number }>();
const settlingUntil = new Map<string, number>();

function cacheNowPlaying(userId: string, data: NowPlayingResult): SpotifyResult<NowPlayingResult> {
  const result: SpotifyResult<NowPlayingResult> = { ok: true, data };
  const until = settlingUntil.get(userId) ?? 0;
  if (Date.now() >= until) {
    settlingUntil.delete(userId);
    nowPlayingCache.set(userId, { data: result, expiresAt: Date.now() + NOW_PLAYING_TTL_MS });
  }
  return result;
}

export async function getNowPlaying(userId: string): Promise<SpotifyResult<NowPlayingResult>> {
  const cached = nowPlayingCache.get(userId);
  if (cached && Date.now() < cached.expiresAt) return cached.data;

  const tokenResult = await getSpotifyToken(userId);
  if (!tokenResult.ok) return { ok: false, error: tokenResult.error };
  const token = tokenResult.data;

  const res = await spotifyFetch(token, '/me/player?additional_types=episode');
  if (!res) return { ok: false, error: 'API_ERROR' };

  if (res.status === 204) return cacheNowPlaying(userId, { isPlaying: false, track: null });
  if (!res.ok) return failFor(res);

  const data = (await res.json()) as SpotifyNowPlayingResponse;
  // An advert has no item but is still playing.
  if (!data.item) {
    return cacheNowPlaying(userId, { isPlaying: data.is_playing === true, track: null, ...playerFields(data) });
  }

  return cacheNowPlaying(userId, {
    isPlaying: data.is_playing,
    progressMs: data.progress_ms ?? 0,
    track: normalizeItem(data.item),
    ...playerFields(data),
  });
}

/** Invalidate the now-playing cache for a user (e.g. on disconnect). */
export function invalidateNowPlayingCache(userId: string): void {
  nowPlayingCache.delete(userId);
}

/** Clear the entire now-playing cache. Only intended for use in tests. */
export function clearNowPlayingCacheForTest(): void {
  nowPlayingCache.clear();
  settlingUntil.clear();
  profileCache.clear();
}

export async function getTopTracks(
  userId: string,
  limit: number,
  timeRange: string,
): Promise<SpotifyResult<SpotifyTrack[]>> {
  const tokenResult = await getSpotifyToken(userId);
  if (!tokenResult.ok) return { ok: false, error: tokenResult.error };
  const token = tokenResult.data;

  const safeLimit = Math.min(MAX_TOP_TRACKS, Math.max(1, limit || DEFAULT_TOP_TRACKS));
  const safeRange: TimeRange = VALID_TIME_RANGES.includes(timeRange as TimeRange)
    ? (timeRange as TimeRange)
    : 'short_term';

  const params = new URLSearchParams({ limit: String(safeLimit), time_range: safeRange });
  const res = await spotifyFetch(token, `/me/top/tracks?${params}`);
  if (!res) return { ok: false, error: 'API_ERROR' };
  if (!res.ok) return failFor(res);

  const data = (await res.json()) as SpotifyTopTracksResponse;
  return { ok: true, data: (data.items ?? []).map(normalizeTrack) };
}

/** Runs one player command; whatever it changes makes every cached answer wrong. */
async function runCommand(
  userId: string,
  forbiddenFor: PlaybackCommand | undefined,
  build: (device: { id: string; isActive: boolean }) => [path: string, init: RequestInit],
  needsDevice = true,
): Promise<SpotifyResult<void>> {
  const tokenResult = await getSpotifyToken(userId);
  if (!tokenResult.ok) return { ok: false, error: tokenResult.error };
  const token = tokenResult.data;

  let device = { id: '', isActive: false };
  if (needsDevice) {
    const resolved = await resolveDevice(token);
    if (!resolved.ok) return resolved;
    device = resolved.data;
  }
  const res = await spotifyFetch(token, ...build(device));
  if (!res) return { ok: false, error: 'API_ERROR' };

  if (!res.ok) {
    if (res.status === 403) return explainForbidden(token, forbiddenFor, res);
    // 404 is Spotify's "no active device": it vanished between lookup and command.
    return res.status === 404 ? { ok: false, error: 'NO_DEVICE' } : failFor(res);
  }

  invalidateNowPlayingCache(userId);
  settlingUntil.set(userId, Date.now() + COMMAND_SETTLE_MS);
  return { ok: true, data: undefined };
}

export function sendPlaybackCommand(
  userId: string,
  command: PlaybackCommand,
  options: { contextUri?: string } = {},
): Promise<SpotifyResult<void>> {
  const contextUri = command === 'play' ? options.contextUri : undefined;
  return runCommand(userId, command, ({ id, isActive }) => commandRequest(command, id, isActive, contextUri));
}

/** Volume, seek, shuffle, repeat, queue and transfer. Transfer names its own device. */
export function sendPlayerAction(userId: string, action: PlayerAction): Promise<SpotifyResult<void>> {
  return runCommand(userId, undefined, ({ id }) => playerActionRequest(action, id), action.kind !== 'transfer');
}

/** Save or remove one track in the user's library. Needs `user-library-modify`. */
export function setTrackLiked(userId: string, id: string, on: boolean): Promise<SpotifyResult<void>> {
  const request: [string, RequestInit] = [
    `/me/tracks?ids=${encodeURIComponent(id)}`,
    { method: on ? 'PUT' : 'DELETE' },
  ];
  return runCommand(userId, undefined, () => request, false);
}

/** Every device Spotify knows for this user. */
export async function getDevices(userId: string): Promise<SpotifyResult<SpotifyDeviceInfo[]>> {
  const result = await libraryGet<SpotifyDevicesResponse>(userId, '/me/player/devices');
  if (!result.ok) return result;
  const devices = (result.data.devices ?? [])
    .filter((d): d is SpotifyDevice & { id: string } => !!d.id)
    .map((d) => ({
      id: d.id,
      name: d.name ?? '',
      type: d.type ?? 'Unknown',
      isActive: d.is_active === true,
      volume: d.volume_percent ?? null,
      isRestricted: d.is_restricted === true,
    }));
  return { ok: true, data: devices };
}

const QUEUE_LIMIT = 10;

/** What plays next, capped; read only. */
export async function getQueue(userId: string): Promise<SpotifyResult<SpotifyTrack[]>> {
  const result = await libraryGet<{ queue?: Array<RawSpotifyTrack | RawSpotifyEpisode | null> }>(
    userId,
    '/me/player/queue',
  );
  if (!result.ok) return result;
  const queue = (result.data.queue ?? []).filter((i): i is RawSpotifyTrack | RawSpotifyEpisode => !!i);
  return { ok: true, data: queue.slice(0, QUEUE_LIMIT).map(normalizeItem) };
}

/** Which of these tracks (at most 50) are saved. Needs `user-library-read`. */
export async function getLikedState(userId: string, ids: string[]): Promise<SpotifyResult<Record<string, boolean>>> {
  const result = await libraryGet<boolean[]>(
    userId,
    `/me/tracks/contains?ids=${ids.map(encodeURIComponent).join(',')}`,
  );
  if (!result.ok) return result;
  return { ok: true, data: Object.fromEntries(ids.map((id, i) => [id, result.data[i] === true])) };
}

const PROFILE_TTL_MS = 60 * 60_000;
const profileCache = new Map<string, { product: SpotifyProduct; expiresAt: number }>();

/**
 * The account's plan, from /me (needs `user-read-private`; without it Spotify
 * leaves `product` out and this says 'unknown'). Read once an hour: a plan
 * rarely changes, and the 403 inference still covers the gap.
 */
export async function getProduct(userId: string): Promise<SpotifyResult<SpotifyProduct>> {
  const cached = profileCache.get(userId);
  if (cached && Date.now() < cached.expiresAt) return { ok: true, data: cached.product };
  const result = await libraryGet<{ product?: string }>(userId, '/me');
  if (!result.ok) return result;
  const { product } = result.data;
  const known: SpotifyProduct =
    product === 'premium' ? 'premium' : product === 'free' || product === 'open' ? 'free' : 'unknown';
  profileCache.set(userId, { product: known, expiresAt: Date.now() + PROFILE_TTL_MS });
  return { ok: true, data: known };
}

// ── Your music ─────────────────────────────────────────────────────────────

/** A playlist or album from the user's own library, reduced to what a card shows. */
interface LibraryItem {
  id: string;
  uri: string;
  name: string;
  image: string | null;
  /** Playlist owner, or the album's artists. */
  by: string;
  tracks: number | null;
}

interface LibraryPage {
  items: LibraryItem[];
  /** The offset of the next page, or null at the end. */
  next: number | null;
  total: number;
}

interface LikedSummary {
  uri: string;
  total: number;
  image: string | null;
}

const LIBRARY_PAGE_SIZE = 24;

type Images = Array<{ url: string }> | null;

interface RawPlaylist {
  id: string;
  uri: string;
  name: string;
  images?: Images;
  owner?: { display_name?: string | null };
  // Renamed by Spotify in 2026 (`tracks` -> `items`); read either.
  tracks?: { total?: number };
  items?: { total?: number };
}

interface RawAlbum {
  id: string;
  uri: string;
  name: string;
  images?: Images;
  artists?: Array<{ name: string }>;
  total_tracks?: number;
}

interface RawPage<T> {
  items: T[];
  total: number;
  offset: number;
  next: string | null;
}

/**
 * A failed library read. 403 is how Spotify reports a token without the
 * library scopes (a connection made before they were asked for), and that
 * is the one case the client can fix by reconnecting.
 */
async function libraryError(res: Response): Promise<Extract<SpotifyResult<never>, { ok: false }>> {
  if (res.status !== 403) return failFor(res);
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return { ok: false, error: /scope/i.test(body?.error?.message ?? '') ? 'SCOPE_MISSING' : 'FORBIDDEN' };
}

async function libraryGet<T>(userId: string, path: string): Promise<SpotifyResult<T>> {
  const tokenResult = await getSpotifyToken(userId);
  if (!tokenResult.ok) return { ok: false, error: tokenResult.error };
  const res = await spotifyFetch(tokenResult.data, path);
  if (!res) return { ok: false, error: 'API_ERROR' };
  if (!res.ok) return libraryError(res);
  return { ok: true, data: (await res.json()) as T };
}

// fromPlaylist, fromAlbum and likedSummary have a twin in the extension's
// web/src/lib/spotify-direct.ts (used when the user brings their own Spotify
// app). Both are pinned by one fixture, web/src/lib/__fixtures__/spotify-library.json.

/** A playlist as a library row; null for the gaps Spotify leaves in a page. */
export const fromPlaylist = (p: RawPlaylist | null): LibraryItem | null =>
  p?.id
    ? {
        id: p.id,
        uri: p.uri,
        name: p.name,
        image: p.images?.[0]?.url ?? null,
        by: p.owner?.display_name ?? '',
        tracks: p.items?.total ?? p.tracks?.total ?? null,
      }
    : null;

/** A saved album as a library row. */
export const fromAlbum = (entry: { album?: RawAlbum | null } | null): LibraryItem | null => {
  const a = entry?.album;
  return a?.id
    ? {
        id: a.id,
        uri: a.uri,
        name: a.name,
        image: a.images?.[0]?.url ?? null,
        by: (a.artists ?? []).map((x) => x.name).join(', '),
        tracks: a.total_tracks ?? null,
      }
    : null;
};

/** Liked Songs: how many, a cover, and the context URI that plays them (it names the user). */
export function likedSummary(
  liked: { total?: number; items?: Array<{ track?: { album?: { images?: Images } } | null }> },
  userId: string,
): LikedSummary {
  return {
    uri: `spotify:user:${userId}:collection`,
    total: liked.total ?? 0,
    image: liked.items?.[0]?.track?.album?.images?.[0]?.url ?? null,
  };
}

function pageOf<T>(raw: RawPage<T>, map: (item: T) => LibraryItem | null): LibraryPage {
  const items = (raw.items ?? []).map(map).filter((i): i is LibraryItem => i !== null);
  const end = raw.offset + (raw.items?.length ?? 0);
  return { items, next: raw.next && end < raw.total ? end : null, total: raw.total ?? items.length };
}

function safeOffset(offset: number): number {
  return Number.isInteger(offset) && offset >= 0 ? Math.min(offset, 10_000) : 0;
}

export async function getMyPlaylists(userId: string, offset: number): Promise<SpotifyResult<LibraryPage>> {
  const params = new URLSearchParams({ limit: String(LIBRARY_PAGE_SIZE), offset: String(safeOffset(offset)) });
  const result = await libraryGet<RawPage<RawPlaylist | null>>(userId, `/me/playlists?${params}`);
  if (!result.ok) return result;
  return {
    ok: true,
    data: pageOf(result.data, fromPlaylist),
  };
}

export async function getMyAlbums(userId: string, offset: number): Promise<SpotifyResult<LibraryPage>> {
  const params = new URLSearchParams({ limit: String(LIBRARY_PAGE_SIZE), offset: String(safeOffset(offset)) });
  const result = await libraryGet<RawPage<{ album: RawAlbum | null }>>(userId, `/me/albums?${params}`);
  if (!result.ok) return result;
  return {
    ok: true,
    data: pageOf(result.data, fromAlbum),
  };
}

/** Liked Songs, read from the user's library. */
export async function getLiked(userId: string): Promise<SpotifyResult<LikedSummary>> {
  const liked = await libraryGet<{ total: number; items: Array<{ track?: RawSpotifyTrack | null }> }>(
    userId,
    '/me/tracks?limit=1',
  );
  if (!liked.ok) return liked;
  const me = await libraryGet<{ id: string }>(userId, '/me');
  if (!me.ok) return me;
  return { ok: true, data: likedSummary(liked.data, me.data.id) };
}
