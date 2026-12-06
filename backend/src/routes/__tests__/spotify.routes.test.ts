import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/spotify.service.js', () => ({
  getNowPlaying: vi.fn(),
  getTopTracks: vi.fn(),
  sendPlaybackCommand: vi.fn(),
  getMyPlaylists: vi.fn(),
  getMyAlbums: vi.fn(),
  getLiked: vi.fn(),
  sendPlayerAction: vi.fn(),
  setTrackLiked: vi.fn(),
  getDevices: vi.fn(),
  getQueue: vi.fn(),
  getLikedState: vi.fn(),
  getProduct: vi.fn(),
}));

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../app.js';
import { signAccessToken } from '../../lib/jwt.js';
import * as spotifyService from '../../services/spotify.service.js';

let app: FastifyInstance;
let authorization: string;

beforeAll(async () => {
  app = await buildApp({ logger: false, skipRateLimit: true });
  authorization = `Bearer ${await signAccessToken({
    sub: 'user-1',
    email: 'user@example.com',
    name: 'Alice',
    emailVerified: true,
  })}`;
});

afterAll(async () => app.close());
beforeEach(() => vi.clearAllMocks());

const get = (url: string) => app.inject({ method: 'GET', url, headers: { authorization } });
const post = (url: string) => app.inject({ method: 'POST', url, headers: { authorization } });

const track = {
  name: 'Song',
  artist: 'Artist',
  album: 'Album',
  albumArt: null,
  durationMs: 210000,
  url: 'https://open.spotify.com/track/1',
};

describe('GET /spotify/now-playing', () => {
  // The response schema used to list fields the service never returned, so the
  // serializer dropped `track` and every client showed "Nothing playing".
  it('sends the whole track through the response schema', async () => {
    const data = { isPlaying: true, progressMs: 12000, track };
    vi.mocked(spotifyService.getNowPlaying).mockResolvedValue({ ok: true, data });

    const res = await get('/spotify/now-playing');

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(data);
  });

  it('sends a null track as null', async () => {
    const data = { isPlaying: false, track: null };
    vi.mocked(spotifyService.getNowPlaying).mockResolvedValue({ ok: true, data });

    expect((await get('/spotify/now-playing')).json()).toEqual(data);
  });
});

describe('Spotify error responses', () => {
  it.each([
    ['NOT_CONNECTED', 404, 'NOT_CONNECTED'],
    ['NO_DEVICE', 422, 'NO_DEVICE'],
    ['PREMIUM_REQUIRED', 403, 'PREMIUM_REQUIRED'],
    ['FORBIDDEN', 403, 'FORBIDDEN'],
    ['RESTRICTED', 409, 'RESTRICTED'],
    ['RATE_LIMITED', 429, 'RATE_LIMITED'],
    ['TOKEN_REFRESH_REVOKED', 401, 'RECONNECT_REQUIRED'],
    ['TOKEN_REFRESH_FAILED', 401, 'RECONNECT_REQUIRED'],
    ['TOKEN_REFRESH_NETWORK_ERROR', 502, 'API_ERROR'],
    ['API_ERROR', 502, 'API_ERROR'],
  ] as const)('maps %s to %i with a code the client can read', async (error, status, code) => {
    vi.mocked(spotifyService.sendPlaybackCommand).mockResolvedValue({ ok: false, error });

    const res = await post('/spotify/play');

    expect(res.statusCode).toBe(status);
    expect(res.json()).toMatchObject({ code });
  });
});

describe('GET /spotify/me', () => {
  it('reports the connection', async () => {
    vi.mocked(spotifyService.getProduct).mockResolvedValue({ ok: true, data: 'premium' });

    expect((await get('/spotify/me')).json()).toEqual({ connected: true, product: 'premium' });
  });

  it('says unknown when Spotify would not say', async () => {
    vi.mocked(spotifyService.getProduct).mockResolvedValue({ ok: false, error: 'API_ERROR' });

    expect((await get('/spotify/me')).json()).toEqual({ connected: true, product: 'unknown' });
  });

  it('is 404 when not connected', async () => {
    vi.mocked(spotifyService.getProduct).mockResolvedValue({ ok: false, error: 'NOT_CONNECTED' });

    expect((await get('/spotify/me')).statusCode).toBe(404);
  });
});

describe('your music', () => {
  const page = {
    items: [{ id: 'p1', uri: 'spotify:playlist:p1', name: 'Mine', image: null, by: 'Me', tracks: 3 }],
    next: 24,
    total: 30,
  };

  it('serves a page of playlists from the offset asked for', async () => {
    vi.mocked(spotifyService.getMyPlaylists).mockResolvedValue({ ok: true, data: page });
    const res = await get('/spotify/my/playlists?offset=24');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(page);
    expect(spotifyService.getMyPlaylists).toHaveBeenCalledWith('user-1', 24);
  });

  it('serves saved albums', async () => {
    vi.mocked(spotifyService.getMyAlbums).mockResolvedValue({ ok: true, data: page });
    expect((await get('/spotify/my/albums')).json()).toEqual(page);
    expect(spotifyService.getMyAlbums).toHaveBeenCalledWith('user-1', 0);
  });

  it('serves Liked Songs', async () => {
    const data = { uri: 'spotify:user:abc:collection', total: 12, image: null };
    vi.mocked(spotifyService.getLiked).mockResolvedValue({ ok: true, data });
    expect((await get('/spotify/my/liked')).json()).toEqual(data);
  });

  it('says SCOPE_MISSING when the connection predates the library scopes', async () => {
    vi.mocked(spotifyService.getMyPlaylists).mockResolvedValue({ ok: false, error: 'SCOPE_MISSING' });
    const res = await get('/spotify/my/playlists');
    expect(res.statusCode).toBe(403);
    expect(res.json<{ code: string }>().code).toBe('SCOPE_MISSING');
  });

  it('refuses a negative offset', async () => {
    expect((await get('/spotify/my/playlists?offset=-1')).statusCode).toBe(400);
    expect(spotifyService.getMyPlaylists).not.toHaveBeenCalled();
  });
});

describe('POST /spotify/play with a context', () => {
  const play = (body: unknown) =>
    app.inject({ method: 'POST', url: '/spotify/play', headers: { authorization }, payload: body as object });

  it('passes a playlist context through', async () => {
    vi.mocked(spotifyService.sendPlaybackCommand).mockResolvedValue({ ok: true, data: undefined });
    const uri = 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M';
    expect((await play({ contextUri: uri })).statusCode).toBe(204);
    expect(spotifyService.sendPlaybackCommand).toHaveBeenCalledWith('user-1', 'play', { contextUri: uri });
  });

  it('accepts Liked Songs', async () => {
    vi.mocked(spotifyService.sendPlaybackCommand).mockResolvedValue({ ok: true, data: undefined });
    expect((await play({ contextUri: 'spotify:user:abc123:collection' })).statusCode).toBe(204);
  });

  it.each(['spotify:track:37i9dQZF1DXcBWIGoYBM5M', 'https://open.spotify.com/playlist/x', 'spotify:playlist:short'])(
    'refuses %s',
    async (contextUri) => {
      expect((await play({ contextUri })).statusCode).toBe(400);
      expect(spotifyService.sendPlaybackCommand).not.toHaveBeenCalled();
    },
  );

  it('still resumes with no body', async () => {
    vi.mocked(spotifyService.sendPlaybackCommand).mockResolvedValue({ ok: true, data: undefined });
    expect((await post('/spotify/play')).statusCode).toBe(204);
    expect(spotifyService.sendPlaybackCommand).toHaveBeenCalledWith('user-1', 'play', { contextUri: undefined });
  });
});

describe('player commands', () => {
  const send = (url: string, payload: object) =>
    app.inject({ method: 'POST', url, headers: { authorization }, payload });
  const ok = { ok: true, data: undefined } as const;
  const id = 'abcdefghijklmnopqrstuv';

  it.each([
    ['/spotify/volume', { percent: 0 }, { kind: 'volume', percent: 0 }],
    ['/spotify/seek', { ms: 1500 }, { kind: 'seek', ms: 1500 }],
    ['/spotify/shuffle', { on: true }, { kind: 'shuffle', on: true }],
    ['/spotify/repeat', { mode: 'context' }, { kind: 'repeat', mode: 'context' }],
    ['/spotify/transfer', { deviceId: 'dev_1', play: true }, { kind: 'transfer', deviceId: 'dev_1', play: true }],
    ['/spotify/queue', { uri: `spotify:track:${id}` }, { kind: 'queue', uri: `spotify:track:${id}` }],
  ])('%s takes %j', async (url, body, action) => {
    vi.mocked(spotifyService.sendPlayerAction).mockResolvedValue(ok);

    expect((await send(url, body)).statusCode).toBe(204);
    expect(spotifyService.sendPlayerAction).toHaveBeenCalledWith('user-1', expect.objectContaining(action));
  });

  it.each([
    ['/spotify/volume', { percent: 101 }],
    ['/spotify/volume', { percent: 1.5 }],
    ['/spotify/volume', {}],
    ['/spotify/seek', { ms: -1 }],
    ['/spotify/shuffle', { on: 'yes' }],
    ['/spotify/repeat', { mode: 'all' }],
    ['/spotify/transfer', { deviceId: '' }],
    ['/spotify/queue', { uri: 'spotify:playlist:abcdefghijklmnopqrstuv' }],
    ['/spotify/like', { id: 'short', on: true }],
    ['/spotify/volume', { percent: 5, extra: 1 }],
  ])('%s refuses %j', async (url, body) => {
    expect((await send(url, body)).statusCode).toBe(400);
    expect(spotifyService.sendPlayerAction).not.toHaveBeenCalled();
    expect(spotifyService.setTrackLiked).not.toHaveBeenCalled();
  });

  it('likes a track', async () => {
    vi.mocked(spotifyService.setTrackLiked).mockResolvedValue(ok);

    expect((await send('/spotify/like', { id, on: false })).statusCode).toBe(204);
    expect(spotifyService.setTrackLiked).toHaveBeenCalledWith('user-1', id, false);
  });

  it('keeps SCOPE_MISSING for a like without the scope', async () => {
    vi.mocked(spotifyService.setTrackLiked).mockResolvedValue({ ok: false, error: 'SCOPE_MISSING' });

    const res = await send('/spotify/like', { id, on: true });

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'SCOPE_MISSING' });
  });

  it('passes Retry-After seconds on 429', async () => {
    vi.mocked(spotifyService.sendPlayerAction).mockResolvedValue({ ok: false, error: 'RATE_LIMITED', retryAfter: 9 });

    const res = await send('/spotify/volume', { percent: 5 });

    expect(res.statusCode).toBe(429);
    expect(res.headers['retry-after']).toBe('9');
    expect(res.json()).toMatchObject({ code: 'RATE_LIMITED', retryAfter: 9 });
  });

  it('maps a free account to PREMIUM_REQUIRED', async () => {
    vi.mocked(spotifyService.sendPlayerAction).mockResolvedValue({ ok: false, error: 'PREMIUM_REQUIRED' });

    expect((await send('/spotify/shuffle', { on: true })).json()).toMatchObject({ code: 'PREMIUM_REQUIRED' });
  });
});

describe('player reads', () => {
  const device = { id: 'd', name: 'Phone', type: 'Smartphone', isActive: true, volume: 30, isRestricted: false };

  it('lists devices through the response schema', async () => {
    vi.mocked(spotifyService.getDevices).mockResolvedValue({ ok: true, data: [device] });

    expect((await get('/spotify/devices')).json()).toEqual({ devices: [device] });
  });

  it('lists the queue', async () => {
    vi.mocked(spotifyService.getQueue).mockResolvedValue({ ok: true, data: [track] });

    expect((await get('/spotify/queue')).json()).toEqual({ queue: [track] });
  });

  it('answers which ids are liked', async () => {
    vi.mocked(spotifyService.getLikedState).mockResolvedValue({ ok: true, data: { abcdefghijklmnopqrstuv: true } });

    const res = await get('/spotify/liked?ids=abcdefghijklmnopqrstuv');

    expect(res.json()).toEqual({ liked: { abcdefghijklmnopqrstuv: true } });
    expect(spotifyService.getLikedState).toHaveBeenCalledWith('user-1', ['abcdefghijklmnopqrstuv']);
  });

  it.each(['', '?ids=', '?ids=bad', `?ids=${Array(51).fill('abcdefghijklmnopqrstuv').join(',')}`])(
    'refuses liked%s',
    async (query) => {
      expect((await get(`/spotify/liked${query}`)).statusCode).toBe(400);
    },
  );

  it('sends volume, shuffle, repeat and device name with now-playing', async () => {
    const data = {
      isPlaying: true,
      progressMs: 1,
      track,
      volume: 40,
      shuffle: true,
      repeat: 'track',
      deviceName: 'TV',
    };
    vi.mocked(spotifyService.getNowPlaying).mockResolvedValue({ ok: true, data: data as never });

    expect((await get('/spotify/now-playing')).json()).toEqual(data);
  });
});
