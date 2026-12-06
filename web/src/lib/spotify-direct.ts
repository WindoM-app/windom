/**
 * The Spotify Web API called from the extension (#575). Same result shapes as
 * `spotify-api.ts`, which goes through the WindoM server; the device and command
 * handling follows the server's `spotify.service.ts`.
 */
import type {
  LibraryItem,
  LibraryPage,
  LibraryShelf,
  LikedSummary,
  NowPlaying,
  PlaybackAction,
  PlayerAction,
  RepeatMode,
  SpotifyDeviceInfo,
  SpotifyFailure,
  SpotifyProduct,
  SpotifyResult,
  SpotifyTrack,
} from './spotify-api';
import type { SpotifyTokenSource } from './spotify-token';

const API = 'https://api.spotify.com/v1';
const TIMEOUT_MS = 10_000;

interface RawTrack {
  id?: string | null;
  uri?: string;
  name: string;
  artists: Array<{ name: string }>;
  album: { name: string; images: Array<{ url: string }> };
  /** Missing for local files. */
  external_urls?: { spotify?: string };
  duration_ms: number;
}

/** A podcast episode; only returned when `additional_types=episode` is asked for. */
interface RawEpisode {
  type: 'episode';
  id?: string | null;
  uri?: string;
  name: string;
  show?: { name: string; images?: Array<{ url: string }> };
  images?: Array<{ url: string }>;
  external_urls?: { spotify?: string };
  duration_ms: number;
}

interface Device {
  id: string | null;
  is_active?: boolean;
  /** Spotify accepts no Web API commands for a restricted device. */
  is_restricted?: boolean;
  name?: string;
  type?: string;
  volume_percent?: number | null;
}

interface PlayerState {
  is_playing?: boolean;
  progress_ms?: number;
  device?: Device | null;
  item?: (RawTrack | RawEpisode) | null;
  shuffle_state?: boolean;
  repeat_state?: RepeatMode;
}

const COMMANDS: Record<PlaybackAction, { method: 'PUT' | 'POST'; path: string }> = {
  play: { method: 'PUT', path: '/me/player/play' },
  pause: { method: 'PUT', path: '/me/player/pause' },
  next: { method: 'POST', path: '/me/player/next' },
  previous: { method: 'POST', path: '/me/player/previous' },
};

const fail = (failure: SpotifyFailure, retryAfter?: number) => ({
  ok: false as const,
  failure,
  ...(retryAfter ? { retryAfter } : {}),
});

/** Spotify's own words for a 429: seconds to wait. */
function failFor(res: Response): ReturnType<typeof fail> {
  const { status } = res;
  if (status === 401) return fail('RECONNECT_REQUIRED');
  if (status === 403) return fail('FORBIDDEN');
  if (status === 429) {
    const seconds = Math.ceil(Number(res.headers.get('Retry-After')));
    return fail('RATE_LIMITED', seconds > 0 ? Math.min(seconds, 3600) : undefined);
  }
  return fail('API_ERROR');
}

/** The request for `action` on one device. Transfer names its own device. */
function actionRequest(action: PlayerAction, deviceId: string): [path: string, init: RequestInit] {
  if (action.kind === 'transfer') {
    return [
      '/me/player',
      { method: 'PUT', body: JSON.stringify({ device_ids: [action.deviceId], play: action.play ?? false }) },
    ];
  }
  const params = new URLSearchParams({ device_id: deviceId });
  switch (action.kind) {
    case 'volume':
      params.set('volume_percent', String(action.percent));
      return [`/me/player/volume?${params}`, { method: 'PUT' }];
    case 'seek':
      params.set('position_ms', String(action.ms));
      return [`/me/player/seek?${params}`, { method: 'PUT' }];
    case 'shuffle':
      params.set('state', String(action.on));
      return [`/me/player/shuffle?${params}`, { method: 'PUT' }];
    case 'repeat':
      params.set('state', action.mode);
      return [`/me/player/repeat?${params}`, { method: 'PUT' }];
    case 'queue':
      params.set('uri', action.uri);
      return [`/me/player/queue?${params}`, { method: 'POST' }];
  }
}

function toTrack(item: RawTrack | RawEpisode): SpotifyTrack {
  const common = { id: item.id, name: item.name, durationMs: item.duration_ms, url: item.external_urls?.spotify ?? '' };
  if ('type' in item && item.type === 'episode') {
    const show = item.show?.name ?? '';
    return {
      ...common,
      artist: show,
      album: show,
      albumArt: item.images?.[0]?.url ?? item.show?.images?.[0]?.url ?? null,
    };
  }
  const track = item as RawTrack;
  return {
    ...common,
    artist: track.artists.map((a) => a.name).join(', '),
    album: track.album.name,
    albumArt: track.album.images[0]?.url ?? null,
  };
}

const PAGE_SIZE = 24;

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
  items?: T[];
  total?: number;
  offset?: number;
  next?: string | null;
}

// fromPlaylist, fromAlbum and likedSummary have a twin in the backend's
// spotify.service.ts (the extension calls Spotify itself when the user brings
// their own Spotify app). Both are pinned by one fixture:
// src/lib/__fixtures__/spotify-library.json, read by both test suites.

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

export function createSpotifyClient(tokens: SpotifyTokenSource) {
  /** One request, retried once with a renewed token when Spotify answers 401. */
  async function call(path: string, init: RequestInit = {}): Promise<SpotifyResult<Response>> {
    let refused: string | undefined;
    for (;;) {
      const token = await tokens.getAccessToken({ refused });
      if (!token.ok) return token;
      let res: Response;
      try {
        res = await fetch(`${API}${path}`, {
          ...init,
          headers: {
            Authorization: `Bearer ${token.data}`,
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        return fail('NETWORK');
      }
      if (res.status !== 401 || refused !== undefined) return { ok: true, data: res };
      refused = token.data;
    }
  }

  /** A body that should be JSON; `null` when it is not. */
  const read = <T>(res: Response) =>
    res.json().then(
      (body) => body as T,
      () => null,
    );

  async function playerState(): Promise<SpotifyResult<PlayerState | null>> {
    const result = await call('/me/player');
    if (!result.ok) return result;
    const res = result.data;
    return { ok: true, data: res.ok && res.status !== 204 ? await read<PlayerState>(res) : null };
  }

  /** The device a command should target: the active one, else the first that takes commands. */
  async function resolveDevice(): Promise<SpotifyResult<{ id: string; isActive: boolean }>> {
    const state = await playerState();
    if (!state.ok) return state;
    const current = state.data?.device;
    if (current?.id && !current.is_restricted) return { ok: true, data: { id: current.id, isActive: true } };

    const result = await call('/me/player/devices');
    if (!result.ok) return result;
    if (!result.data.ok) return failFor(result.data);
    const body = await read<{ devices: Device[] }>(result.data);
    if (!body) return fail('API_ERROR');
    const usable = body.devices.filter((d): d is Device & { id: string } => !!d.id && !d.is_restricted);
    const device = usable.find((d) => d.is_active) ?? usable[0];
    if (!device) return fail(body.devices.length ? 'RESTRICTED' : 'NO_DEVICE');
    return { ok: true, data: { id: device.id, isActive: device.is_active === true } };
  }

  /**
   * Spotify answers 403 both for accounts without Premium and for commands that
   * do not fit the current state, such as pausing what is already paused.
   */
  async function explainForbidden(action: PlaybackAction | undefined, res: Response): Promise<SpotifyResult<null>> {
    const body = await read<{ error?: { reason?: string; message?: string } }>(res);
    const detail = `${body?.error?.reason ?? ''} ${body?.error?.message ?? ''}`;
    if (/premium/i.test(detail)) return fail('PREMIUM_REQUIRED');
    // A connection made before a scope was asked for; reconnecting fixes it.
    if (/scope/i.test(detail)) return fail('SCOPE_MISSING');
    if (action === 'play' || action === 'pause') {
      const state = await playerState();
      if (state.ok && state.data?.is_playing === (action === 'play')) return { ok: true, data: null };
    }
    return fail(/restriction/i.test(detail) ? 'RESTRICTED' : 'FORBIDDEN');
  }

  /** A library read: JSON on success, SCOPE_MISSING for a token without the library scopes. */
  async function readLibrary<T>(path: string): Promise<SpotifyResult<T>> {
    const result = await call(path);
    if (!result.ok) return result;
    const res = result.data;
    if (!res.ok) {
      if (res.status !== 403) return failFor(res);
      const reason = await explainForbidden(undefined, res);
      return reason.ok ? fail('FORBIDDEN') : reason;
    }
    const body = await read<T>(res);
    return body ? { ok: true, data: body } : fail('API_ERROR');
  }

  /** For commands whose only answer is whether they were taken. */
  async function run(path: string, init: RequestInit, forbiddenFor?: PlaybackAction): Promise<SpotifyResult<null>> {
    const result = await call(path, init);
    if (!result.ok) return result;
    const res = result.data;
    if (res.ok) return { ok: true, data: null };
    if (res.status === 403) return explainForbidden(forbiddenFor, res);
    // 404 is Spotify's "no active device": it vanished between lookup and command.
    return res.status === 404 ? fail('NO_DEVICE') : failFor(res);
  }

  const command = (path: string, body: unknown) => run(path, { method: 'PUT', body: JSON.stringify(body) }, 'play');

  return {
    playerState,

    /** Start the given music on one device. */
    startOn: (deviceId: string, what: Record<string, unknown>) =>
      command(`/me/player/play?device_id=${encodeURIComponent(deviceId)}`, what),

    /** Move whatever Spotify is playing to one device, and play it. */
    transferTo: (deviceId: string) => command('/me/player', { device_ids: [deviceId], play: true }),

    async fetchNowPlaying(): Promise<SpotifyResult<NowPlaying>> {
      const result = await call('/me/player?additional_types=episode');
      if (!result.ok) return result;
      const res = result.data;
      const idle = {
        isPlaying: false,
        progressMs: 0,
        track: null,
        volume: null,
        shuffle: false,
        repeat: 'off' as const,
        deviceName: null,
      };
      if (res.status === 204) return { ok: true, data: idle };
      if (!res.ok) return failFor(res);
      const body = await read<PlayerState>(res);
      if (!body) return fail('API_ERROR');
      // An advert has no item but is still playing.
      return {
        ok: true,
        data: {
          isPlaying: body.is_playing === true,
          progressMs: body.item ? (body.progress_ms ?? 0) : 0,
          track: body.item ? toTrack(body.item) : null,
          volume: body.device?.volume_percent ?? null,
          shuffle: body.shuffle_state === true,
          repeat: body.repeat_state ?? 'off',
          deviceName: body.device?.name ?? null,
        },
      };
    },

    async sendPlaybackCommand(action: PlaybackAction): Promise<SpotifyResult<null>> {
      const device = await resolveDevice();
      if (!device.ok) return device;
      const { id, isActive } = device.data;
      const { method, path } = COMMANDS[action];
      // An idle device has nothing to resume; transferring playback to it does.
      return action === 'play' && !isActive
        ? run('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [id], play: true }) }, action)
        : run(`${path}?device_id=${encodeURIComponent(id)}`, { method }, action);
    },

    /** Volume, seek, shuffle, repeat, queue and transfer. */
    async sendPlayerAction(action: PlayerAction): Promise<SpotifyResult<null>> {
      if (action.kind === 'transfer') return run(...actionRequest(action, ''));
      const device = await resolveDevice();
      return device.ok ? run(...actionRequest(action, device.data.id)) : device;
    },

    /** Save or remove one track in the library. Needs `user-library-modify`. */
    setLiked: (id: string, on: boolean) =>
      run(`/me/tracks?ids=${encodeURIComponent(id)}`, { method: on ? 'PUT' : 'DELETE' }),

    async fetchDevices(): Promise<SpotifyResult<SpotifyDeviceInfo[]>> {
      const body = await readLibrary<{ devices?: Device[] }>('/me/player/devices');
      if (!body.ok) return body;
      const devices = (body.data.devices ?? [])
        .filter((d): d is Device & { id: string } => !!d.id)
        .map((d) => ({
          id: d.id,
          name: d.name ?? '',
          type: d.type ?? 'Unknown',
          isActive: d.is_active === true,
          volume: d.volume_percent ?? null,
          isRestricted: d.is_restricted === true,
        }));
      return { ok: true, data: devices };
    },

    async fetchQueue(): Promise<SpotifyResult<SpotifyTrack[]>> {
      const body = await readLibrary<{ queue?: Array<RawTrack | RawEpisode | null> }>('/me/player/queue');
      if (!body.ok) return body;
      const queue = (body.data.queue ?? []).filter((i): i is RawTrack | RawEpisode => !!i);
      return { ok: true, data: queue.slice(0, 10).map(toTrack) };
    },

    async fetchLikedState(ids: string[]): Promise<SpotifyResult<Record<string, boolean>>> {
      const body = await readLibrary<boolean[]>(`/me/tracks/contains?ids=${ids.map(encodeURIComponent).join(',')}`);
      if (!body.ok) return body;
      return { ok: true, data: Object.fromEntries(ids.map((id, i) => [id, body.data[i] === true])) };
    },

    /** The account's plan from /me; 'unknown' without `user-read-private`. */
    async fetchProduct(): Promise<SpotifyResult<SpotifyProduct>> {
      const body = await readLibrary<{ product?: string }>('/me');
      if (!body.ok) return body;
      const { product } = body.data;
      return {
        ok: true,
        data: product === 'premium' ? 'premium' : product === 'free' || product === 'open' ? 'free' : 'unknown',
      };
    },

    /**
     * One page of the user's playlists or saved albums. A connection made
     * before the library scopes gets 403 "Insufficient client scope".
     */
    async fetchMyShelf(shelf: LibraryShelf, offset = 0): Promise<SpotifyResult<LibraryPage>> {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(Math.max(0, Math.trunc(offset))) });
      const path = shelf === 'playlists' ? '/me/playlists' : '/me/albums';
      const body = await readLibrary<RawPage<never>>(`${path}?${params}`);
      if (!body.ok) return body;
      const raw = body.data;
      const map = shelf === 'playlists' ? fromPlaylist : fromAlbum;
      const items = (raw.items ?? []).map((i) => map(i)).filter((i): i is LibraryItem => i !== null);
      const total = raw.total ?? items.length;
      const end = (raw.offset ?? 0) + (raw.items?.length ?? 0);
      return { ok: true, data: { items, total, next: raw.next && end < total ? end : null } };
    },

    async fetchLiked(): Promise<SpotifyResult<LikedSummary>> {
      const liked = await readLibrary<{ total?: number; items?: Array<{ track?: RawTrack | null }> }>(
        '/me/tracks?limit=1',
      );
      if (!liked.ok) return liked;
      const me = await readLibrary<{ id?: string }>('/me');
      if (!me.ok) return me;
      if (!me.data.id) return fail('API_ERROR');
      return { ok: true, data: likedSummary(liked.data, me.data.id) };
    },

    /** Start a playlist, album or Liked Songs on the device in use. */
    async playContext(contextUri: string): Promise<SpotifyResult<null>> {
      const device = await resolveDevice();
      if (!device.ok) return device;
      return command(`/me/player/play?device_id=${encodeURIComponent(device.data.id)}`, { context_uri: contextUri });
    },

    async fetchTopTracks(limit = 10): Promise<SpotifyResult<SpotifyTrack[]>> {
      const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit) || 10));
      const result = await call(`/me/top/tracks?limit=${safeLimit}&time_range=short_term`);
      if (!result.ok) return result;
      if (!result.data.ok) return failFor(result.data);
      const body = await read<{ items?: RawTrack[] }>(result.data);
      return body ? { ok: true, data: (body.items ?? []).map(toTrack) } : fail('API_ERROR');
    },
  };
}

export type SpotifyClient = ReturnType<typeof createSpotifyClient>;
