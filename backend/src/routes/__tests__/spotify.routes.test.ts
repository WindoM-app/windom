import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/spotify.service.js', () => ({
  getNowPlaying: vi.fn(),
  getTopTracks: vi.fn(),
  sendPlaybackCommand: vi.fn(),
  getMyPlaylists: vi.fn(),
  getMyAlbums: vi.fn(),
  getLiked: vi.fn(),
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
    vi.mocked(spotifyService.getNowPlaying).mockResolvedValue({ ok: true, data: { isPlaying: false, track: null } });

    expect((await get('/spotify/me')).json()).toEqual({ connected: true });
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
