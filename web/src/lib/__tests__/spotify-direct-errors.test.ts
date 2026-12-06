/** The request details and every failure path of the direct Spotify client; spotify-direct.test.ts has the main paths. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpotifyClient } from '../spotify-direct';

const fetchMock = vi.fn();
const getAccessToken = vi.fn();
const client = createSpotifyClient({ getAccessToken, disconnect: vi.fn() });

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const empty = (status = 204) => new Response(null, { status });
const garbage = (status = 200) => new Response('not json', { status });
const calls = () =>
  fetchMock.mock.calls.map(
    ([url, init]) => `${init.method ?? 'GET'} ${String(url).replace('https://api.spotify.com/v1', '')}`,
  );
const replies = (...list: Response[]) => list.forEach((r) => fetchMock.mockResolvedValueOnce(r));
const init = (call = 0) => fetchMock.mock.calls[call][1] as RequestInit & { headers: Record<string, string> };

const rawTrack = {
  name: 'Song',
  artists: [{ name: 'A' }],
  album: { name: 'Album', images: [{ url: 'https://img/art' }] },
  duration_ms: 1000,
};

beforeEach(() => {
  fetchMock.mockReset();
  getAccessToken.mockReset().mockResolvedValue({ ok: true, data: 't1' });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('requests', () => {
  it('sends the bearer token, a timeout, and a JSON type only with a body', async () => {
    replies(empty());
    await client.startOn('d 1', { uris: ['spotify:track:x'] });
    expect(calls()).toEqual(['PUT /me/player/play?device_id=d%201']);
    expect(init().headers).toEqual({ Authorization: 'Bearer t1', 'Content-Type': 'application/json' });
    expect(init().signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init().body as string)).toEqual({ uris: ['spotify:track:x'] });

    fetchMock.mockReset();
    replies(empty());
    await client.fetchNowPlaying();
    expect(init().headers).toEqual({ Authorization: 'Bearer t1' });
    expect(init().signal).toBeInstanceOf(AbortSignal);
  });

  it('retries once with the renewed token, which then works', async () => {
    getAccessToken.mockResolvedValueOnce({ ok: true, data: 't1' }).mockResolvedValueOnce({ ok: true, data: 't2' });
    replies(empty(401), json(200, { is_playing: false, item: null }));
    expect(await client.fetchNowPlaying()).toMatchObject({
      ok: true,
      data: { isPlaying: false, progressMs: 0, track: null },
    });
    expect(init(1).headers).toEqual({ Authorization: 'Bearer t2' });
  });

  it('transfers playback to a device and plays', async () => {
    replies(empty());
    expect(await client.transferTo('d9')).toEqual({ ok: true, data: null });
    expect(calls()).toEqual(['PUT /me/player']);
    expect(JSON.parse(init().body as string)).toEqual({ device_ids: ['d9'], play: true });
  });

  it.each([
    [404, 'NO_DEVICE'],
    [429, 'RATE_LIMITED'],
    [401, 'RECONNECT_REQUIRED'],
    [500, 'API_ERROR'],
  ])('a start answered %i is %s', async (status, failure) => {
    replies(empty(status), empty(status));
    expect(await client.startOn('d', {})).toEqual({ ok: false, failure });
  });

  it('a start refused for Premium says so, and a start of what already plays is done', async () => {
    replies(json(403, { error: { reason: 'PREMIUM_REQUIRED' } }));
    expect(await client.startOn('d', {})).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
    replies(json(403, { error: { message: 'x' } }), json(200, { is_playing: true }));
    expect(await client.startOn('d', {})).toEqual({ ok: true, data: null });
  });

  it('passes on a token failure without calling Spotify', async () => {
    getAccessToken.mockResolvedValue({ ok: false, failure: 'NOT_CONNECTED' });
    const failed = { ok: false, failure: 'NOT_CONNECTED' };
    expect(await client.transferTo('d')).toEqual(failed);
    expect(await client.sendPlaybackCommand('next')).toEqual(failed);
    expect(await client.playContext('x')).toEqual(failed);
    expect(await client.fetchTopTracks()).toEqual(failed);
    expect(await client.fetchMyShelf('albums')).toEqual(failed);
    expect(await client.fetchLiked()).toEqual(failed);
    expect(await client.playerState()).toEqual(failed);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('playerState', () => {
  it('reads the state, and nothing for no content, an error or a body that is not JSON', async () => {
    replies(json(200, { is_playing: true }), empty(204), json(500, { is_playing: true }), garbage());
    expect(await client.playerState()).toEqual({ ok: true, data: { is_playing: true } });
    expect(await client.playerState()).toEqual({ ok: true, data: null });
    expect(await client.playerState()).toEqual({ ok: true, data: null });
    expect(await client.playerState()).toEqual({ ok: true, data: null });
    expect(calls()[0]).toBe('GET /me/player');
  });
});

describe('fetchNowPlaying', () => {
  it('takes no position during an advert, and 0 when Spotify sends none', async () => {
    replies(json(200, { is_playing: true, progress_ms: 900, item: null }), json(200, { item: rawTrack }));
    expect(await client.fetchNowPlaying()).toEqual({
      ok: true,
      data: {
        isPlaying: true,
        progressMs: 0,
        track: null,
        volume: null,
        shuffle: false,
        repeat: 'off',
        deviceName: null,
      },
    });
    expect(await client.fetchNowPlaying()).toMatchObject({ ok: true, data: { isPlaying: false, progressMs: 0 } });
    expect(calls()[0]).toBe('GET /me/player?additional_types=episode');
  });

  it('reports a body that is not JSON', async () => {
    replies(garbage());
    expect(await client.fetchNowPlaying()).toEqual({ ok: false, failure: 'API_ERROR' });
  });

  it('maps an episode: its own art first, else the show art, and its link', async () => {
    const episode = {
      type: 'episode',
      name: 'Ep',
      show: { name: 'Show', images: [{ url: 'show-art' }] },
      external_urls: { spotify: 'https://open.spotify.com/episode/1' },
      duration_ms: 7,
    };
    replies(
      json(200, { is_playing: true, progress_ms: 3, item: { ...episode, images: [{ url: 'ep-art' }] } }),
      json(200, { is_playing: true, item: episode }),
      json(200, { is_playing: true, item: { type: 'episode', name: 'Bare', duration_ms: 1 } }),
    );
    expect(await client.fetchNowPlaying()).toMatchObject({
      ok: true,
      data: {
        isPlaying: true,
        progressMs: 3,
        track: {
          name: 'Ep',
          artist: 'Show',
          album: 'Show',
          albumArt: 'ep-art',
          durationMs: 7,
          url: 'https://open.spotify.com/episode/1',
        },
      },
    });
    expect(await client.fetchNowPlaying()).toMatchObject({ data: { track: { albumArt: 'show-art' } } });
    expect(await client.fetchNowPlaying()).toMatchObject({
      data: { track: { artist: '', album: '', albumArt: null, url: '' } },
    });
  });

  it('a track without art or a link', async () => {
    replies(
      json(200, {
        is_playing: true,
        item: { name: 'Local', artists: [{ name: 'Me' }], album: { name: 'Disk', images: [] }, duration_ms: 2 },
      }),
    );
    expect(await client.fetchNowPlaying()).toMatchObject({
      data: { track: { name: 'Local', artist: 'Me', album: 'Disk', albumArt: null, url: '' } },
    });
  });
});

describe('sendPlaybackCommand', () => {
  const active = () => json(200, { device: { id: 'd1' } });

  it.each([
    ['play', 'PUT /me/player/play?device_id=d1'],
    ['pause', 'PUT /me/player/pause?device_id=d1'],
    ['next', 'POST /me/player/next?device_id=d1'],
    ['previous', 'POST /me/player/previous?device_id=d1'],
  ] as const)('%s on the active device is %s', async (action, call) => {
    replies(active(), empty());
    expect(await client.sendPlaybackCommand(action)).toEqual({ ok: true, data: null });
    expect(calls()).toEqual(['GET /me/player', call]);
    expect(init(1).body).toBeUndefined();
  });

  it('prefers the active device in the list, and does not transfer to it', async () => {
    replies(
      json(200, { device: { id: 'r', is_restricted: true } }),
      json(200, { devices: [{ id: 'd2' }, { id: 'd3', is_active: true }] }),
      empty(),
    );
    await client.sendPlaybackCommand('play');
    expect(calls()).toEqual(['GET /me/player', 'GET /me/player/devices', 'PUT /me/player/play?device_id=d3']);
  });

  it('a command other than play on an idle device goes to that device', async () => {
    replies(empty(), json(200, { devices: [{ id: 'd2' }] }), empty());
    await client.sendPlaybackCommand('pause');
    expect(calls()[2]).toBe('PUT /me/player/pause?device_id=d2');
  });

  it.each([
    [401, 'RECONNECT_REQUIRED'],
    [403, 'FORBIDDEN'],
    [429, 'RATE_LIMITED'],
    [500, 'API_ERROR'],
  ])('a device list answered %i is %s', async (status, failure) => {
    replies(empty(), empty(status), empty(status));
    expect(await client.sendPlaybackCommand('next')).toEqual({ ok: false, failure });
  });

  it('a device list that is not JSON is an API error', async () => {
    replies(empty(), garbage());
    expect(await client.sendPlaybackCommand('next')).toEqual({ ok: false, failure: 'API_ERROR' });
  });

  it('passes on a token failure at the device list', async () => {
    getAccessToken
      .mockResolvedValueOnce({ ok: true, data: 't1' })
      .mockResolvedValue({ ok: false, failure: 'NOT_CONNECTED' });
    replies(empty());
    expect(await client.sendPlaybackCommand('next')).toEqual({ ok: false, failure: 'NOT_CONNECTED' });
  });

  it('passes on a network failure of the command', async () => {
    replies(active());
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await client.sendPlaybackCommand('next')).toEqual({ ok: false, failure: 'NETWORK' });
  });

  it.each([
    [429, 'RATE_LIMITED'],
    [500, 'API_ERROR'],
  ])('a command answered %i is %s', async (status, failure) => {
    replies(active(), empty(status));
    expect(await client.sendPlaybackCommand('next')).toEqual({ ok: false, failure });
  });

  it('tells Premium from the message too, in any case', async () => {
    replies(active(), json(403, { error: { message: 'Player command failed: Premium required' } }));
    expect(await client.sendPlaybackCommand('play')).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
  });

  it('a refused next is RESTRICTED or FORBIDDEN, without asking for the state', async () => {
    replies(active(), json(403, { error: { message: 'Restriction violated' } }));
    expect(await client.sendPlaybackCommand('next')).toEqual({ ok: false, failure: 'RESTRICTED' });
    replies(active(), json(403, {}));
    expect(await client.sendPlaybackCommand('next')).toEqual({ ok: false, failure: 'FORBIDDEN' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('treats playing what already plays as done, but not when the state cannot be read', async () => {
    replies(active(), json(403, { error: { message: 'Restriction violated' } }), json(200, { is_playing: true }));
    expect(await client.sendPlaybackCommand('play')).toEqual({ ok: true, data: null });
    replies(active(), garbage(403), empty(204));
    expect(await client.sendPlaybackCommand('pause')).toEqual({ ok: false, failure: 'FORBIDDEN' });
    replies(active(), json(403, {}));
    getAccessToken.mockResolvedValueOnce({ ok: true, data: 't1' }).mockResolvedValueOnce({ ok: true, data: 't1' });
    getAccessToken.mockResolvedValueOnce({ ok: false, failure: 'NOT_CONNECTED' });
    expect(await client.sendPlaybackCommand('pause')).toEqual({ ok: false, failure: 'FORBIDDEN' });
  });

  it('a paused player refusing play is not taken as done', async () => {
    replies(active(), json(403, {}), json(200, { is_playing: false }));
    expect(await client.sendPlaybackCommand('play')).toEqual({ ok: false, failure: 'FORBIDDEN' });
  });
});

describe('your music', () => {
  it('counts the items when Spotify sends no total, and has no next page without a link', async () => {
    replies(json(200, { items: [{ id: 'a', uri: 'u', name: 'n' }], next: null }));
    expect(await client.fetchMyShelf('playlists', -3.5)).toEqual({
      ok: true,
      data: { total: 1, next: null, items: [{ id: 'a', uri: 'u', name: 'n', image: null, by: '', tracks: null }] },
    });
    expect(calls()).toEqual(['GET /me/playlists?limit=24&offset=0']);
  });

  it('has no next page when the link is there but the end is reached', async () => {
    replies(json(200, { offset: 1, total: 2, next: 'more', items: [{ id: 'a', uri: 'u', name: 'n' }] }));
    expect(await client.fetchMyShelf('playlists')).toMatchObject({ ok: true, data: { next: null } });
    replies(json(200, { total: 5, next: 'more', items: [{ id: 'a', uri: 'u', name: 'n' }] }));
    expect(await client.fetchMyShelf('playlists')).toMatchObject({ ok: true, data: { next: 1 } });
  });

  it('copes with an empty page', async () => {
    replies(json(200, {}));
    expect(await client.fetchMyShelf('albums', 48.9)).toEqual({ ok: true, data: { items: [], total: 0, next: null } });
    expect(calls()).toEqual(['GET /me/albums?limit=24&offset=48']);
  });

  it('skips albums without an id and reads one without artists', async () => {
    replies(
      json(200, {
        items: [
          null,
          { album: null },
          { album: { id: 'x', uri: 'spotify:album:x', name: 'X', images: [{ url: 'i' }] } },
        ],
      }),
    );
    expect(await client.fetchMyShelf('albums')).toMatchObject({
      data: { items: [{ id: 'x', uri: 'spotify:album:x', name: 'X', image: 'i', by: '', tracks: null }] },
    });
  });

  it.each([
    [401, 'RECONNECT_REQUIRED'],
    [429, 'RATE_LIMITED'],
    [500, 'API_ERROR'],
  ])('a shelf answered %i is %s', async (status, failure) => {
    replies(empty(status), empty(status));
    expect(await client.fetchMyShelf('playlists')).toEqual({ ok: false, failure });
  });

  it('a 403 without a readable body is FORBIDDEN; a page that is not JSON is an API error', async () => {
    replies(garbage(403));
    expect(await client.fetchMyShelf('playlists')).toEqual({ ok: false, failure: 'FORBIDDEN' });
    replies(garbage());
    expect(await client.fetchMyShelf('playlists')).toEqual({ ok: false, failure: 'API_ERROR' });
  });

  it('Liked Songs: the requests, an empty library, and each way it can fail', async () => {
    replies(json(200, {}), json(200, { id: 'u' }));
    expect(await client.fetchLiked()).toEqual({
      ok: true,
      data: { uri: 'spotify:user:u:collection', total: 0, image: null },
    });
    expect(calls()).toEqual(['GET /me/tracks?limit=1', 'GET /me']);

    replies(json(403, { error: { message: 'Insufficient client scope' } }));
    expect(await client.fetchLiked()).toEqual({ ok: false, failure: 'SCOPE_MISSING' });
    replies(json(200, { total: 1 }), empty(429));
    expect(await client.fetchLiked()).toEqual({ ok: false, failure: 'RATE_LIMITED' });
    replies(json(200, { total: 1 }), json(200, {}));
    expect(await client.fetchLiked()).toEqual({ ok: false, failure: 'API_ERROR' });
  });

  it('playing a context needs a device', async () => {
    replies(empty(), json(200, { devices: [] }));
    expect(await client.playContext('spotify:album:c')).toEqual({ ok: false, failure: 'NO_DEVICE' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('fetchTopTracks', () => {
  it.each([
    [undefined, 10],
    [0, 10],
    [-4, 1],
    [7.9, 7],
    [Number.NaN, 10],
  ])('limit %s is sent as %i', async (limit, sent) => {
    replies(json(200, {}));
    expect(await client.fetchTopTracks(limit)).toEqual({ ok: true, data: [] });
    expect(calls()[0]).toBe(`GET /me/top/tracks?limit=${sent}&time_range=short_term`);
  });

  it('reports a failed or unreadable answer', async () => {
    replies(empty(429), garbage());
    expect(await client.fetchTopTracks()).toEqual({ ok: false, failure: 'RATE_LIMITED' });
    expect(await client.fetchTopTracks()).toEqual({ ok: false, failure: 'API_ERROR' });
  });
});

describe('mapping edges', () => {
  it('calls the Spotify Web API itself', async () => {
    replies(empty());
    await client.fetchNowPlaying();
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.spotify.com/v1/me/player?additional_types=episode');
  });

  it('a track that names its type is still a track', async () => {
    replies(json(200, { is_playing: true, item: { ...rawTrack, type: 'track' } }));
    expect(await client.fetchNowPlaying()).toMatchObject({ data: { track: { artist: 'A', album: 'Album' } } });
  });

  it('empty image lists give no art', async () => {
    replies(
      json(200, {
        is_playing: true,
        item: { type: 'episode', name: 'E', images: [], show: { name: 'S', images: [] }, duration_ms: 1 },
      }),
    );
    expect(await client.fetchNowPlaying()).toMatchObject({ data: { track: { albumArt: null } } });
    replies(json(200, { items: [{ id: 'p', uri: 'u', name: 'n', images: [] }] }));
    expect(await client.fetchMyShelf('playlists')).toMatchObject({ data: { items: [{ image: null }] } });
    replies(json(200, { items: [{ album: { id: 'a', uri: 'u', name: 'n', images: [] } }] }));
    expect(await client.fetchMyShelf('albums')).toMatchObject({ data: { items: [{ image: null }] } });
  });

  it.each([
    ['no first item', { total: 1, items: [] }],
    ['a removed track', { total: 1, items: [{ track: null }] }],
    ['an entry without a track', { total: 1, items: [{}] }],
    ['a track without an album', { total: 1, items: [{ track: {} }] }],
    ['an album without images', { total: 1, items: [{ track: { album: {} } }] }],
    ['an album with no images', { total: 1, items: [{ track: { album: { images: [] } } }] }],
  ])('Liked Songs with %s has no cover', async (_, liked) => {
    replies(json(200, liked), json(200, { id: 'u' }));
    expect(await client.fetchLiked()).toEqual({
      ok: true,
      data: { uri: 'spotify:user:u:collection', total: 1, image: null },
    });
  });
});
