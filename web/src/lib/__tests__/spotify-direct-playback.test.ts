/** Volume, seek, shuffle, repeat, queue, transfer, like, devices and the plan, on the device path. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpotifyClient } from '../spotify-direct';

const fetchMock = vi.fn();
const client = createSpotifyClient({
  getAccessToken: vi.fn().mockResolvedValue({ ok: true, data: 't' }),
  disconnect: vi.fn(),
});

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const empty = (status = 204) => new Response(null, { status });
const urls = () =>
  fetchMock.mock.calls.map(
    ([url, init]) => `${init.method ?? 'GET'} ${String(url).replace('https://api.spotify.com/v1', '')}`,
  );
const replies = (...list: Response[]) => list.forEach((r) => fetchMock.mockResolvedValueOnce(r));
const activeDevice = () => json(200, { device: { id: 'dev 1' } });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('sendPlayerAction', () => {
  it.each([
    [{ kind: 'volume', percent: 30 }, 'PUT /me/player/volume?device_id=dev+1&volume_percent=30'],
    [{ kind: 'seek', ms: 4500 }, 'PUT /me/player/seek?device_id=dev+1&position_ms=4500'],
    [{ kind: 'shuffle', on: false }, 'PUT /me/player/shuffle?device_id=dev+1&state=false'],
    [{ kind: 'repeat', mode: 'track' }, 'PUT /me/player/repeat?device_id=dev+1&state=track'],
    [{ kind: 'queue', uri: 'spotify:track:x' }, 'POST /me/player/queue?device_id=dev+1&uri=spotify%3Atrack%3Ax'],
  ] as const)('sends %j to the active device', async (action, expected) => {
    replies(activeDevice(), empty());

    expect(await client.sendPlayerAction(action)).toEqual({ ok: true, data: null });

    expect(urls()).toEqual(['GET /me/player', expected]);
  });

  it('transfers without looking for a device', async () => {
    replies(empty());

    await client.sendPlayerAction({ kind: 'transfer', deviceId: 'd2', play: true });

    expect(urls()).toEqual(['PUT /me/player']);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ device_ids: ['d2'], play: true });
  });

  it('does not play on transfer unless asked', async () => {
    replies(empty());

    await client.sendPlayerAction({ kind: 'transfer', deviceId: 'd2' });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ device_ids: ['d2'], play: false });
  });

  it('carries Retry-After from a 429', async () => {
    replies(activeDevice(), json(429, {}, { 'Retry-After': '8' }));

    expect(await client.sendPlayerAction({ kind: 'volume', percent: 1 })).toEqual({
      ok: false,
      failure: 'RATE_LIMITED',
      retryAfter: 8,
    });
  });

  it('is RATE_LIMITED without retryAfter when Spotify gives no header', async () => {
    replies(activeDevice(), json(429, {}));

    expect(await client.sendPlayerAction({ kind: 'volume', percent: 1 })).toEqual({
      ok: false,
      failure: 'RATE_LIMITED',
    });
  });

  it('says PREMIUM_REQUIRED for a free account', async () => {
    replies(activeDevice(), json(403, { error: { reason: 'PREMIUM_REQUIRED', message: 'Premium required' } }));

    expect(await client.sendPlayerAction({ kind: 'seek', ms: 1 })).toEqual({
      ok: false,
      failure: 'PREMIUM_REQUIRED',
    });
  });

  it('says NO_DEVICE when the device vanished', async () => {
    replies(activeDevice(), json(404, {}));

    expect(await client.sendPlayerAction({ kind: 'shuffle', on: true })).toMatchObject({ failure: 'NO_DEVICE' });
  });
});

describe('setLiked', () => {
  it('saves and removes', async () => {
    replies(empty(200), empty(200));

    await client.setLiked('abc', true);
    await client.setLiked('abc', false);

    expect(urls()).toEqual(['PUT /me/tracks?ids=abc', 'DELETE /me/tracks?ids=abc']);
  });

  it('keeps SCOPE_MISSING for a connection made before the scope', async () => {
    replies(json(403, { error: { message: 'Insufficient client scope' } }));

    expect(await client.setLiked('abc', true)).toEqual({ ok: false, failure: 'SCOPE_MISSING' });
  });
});

describe('reads', () => {
  it('lists devices, dropping the ones with no id', async () => {
    replies(
      json(200, {
        devices: [
          { id: 'a', name: 'Phone', type: 'Smartphone', is_active: true, volume_percent: 20 },
          { id: null, name: 'Ghost' },
          { id: 'b', name: 'TV', type: 'TV', is_restricted: true },
        ],
      }),
    );

    expect(await client.fetchDevices()).toEqual({
      ok: true,
      data: [
        { id: 'a', name: 'Phone', type: 'Smartphone', isActive: true, volume: 20, isRestricted: false },
        { id: 'b', name: 'TV', type: 'TV', isActive: false, volume: null, isRestricted: true },
      ],
    });
  });

  it('keeps the queue to ten', async () => {
    const item = { name: 'S', artists: [{ name: 'A' }], album: { name: 'B', images: [] }, duration_ms: 1 };
    replies(json(200, { queue: Array.from({ length: 30 }, () => item) }));

    const result = await client.fetchQueue();

    expect(result.ok && result.data).toHaveLength(10);
  });

  it('answers which ids are liked', async () => {
    replies(json(200, [true, false]));

    expect(await client.fetchLikedState(['a', 'b'])).toEqual({ ok: true, data: { a: true, b: false } });
    expect(urls()).toEqual(['GET /me/tracks/contains?ids=a,b']);
  });

  it('reports volume, shuffle, repeat and the device in now-playing', async () => {
    replies(
      json(200, {
        is_playing: true,
        progress_ms: 9,
        item: { id: 't1', name: 'S', artists: [{ name: 'A' }], album: { name: 'B', images: [] }, duration_ms: 1 },
        shuffle_state: true,
        repeat_state: 'context',
        device: { id: 'd', name: 'Kitchen', volume_percent: 44 },
      }),
    );

    expect(await client.fetchNowPlaying()).toMatchObject({
      ok: true,
      data: { volume: 44, shuffle: true, repeat: 'context', deviceName: 'Kitchen', track: { id: 't1' } },
    });
  });

  it('surfaces a 429 from now-playing with its wait', async () => {
    replies(json(429, {}, { 'Retry-After': '3' }));

    expect(await client.fetchNowPlaying()).toEqual({ ok: false, failure: 'RATE_LIMITED', retryAfter: 3 });
  });
});

describe('fetchProduct', () => {
  it.each([
    ['premium', 'premium'],
    ['free', 'free'],
    ['open', 'free'],
    [undefined, 'unknown'],
  ])('reads %s as %s', async (product, expected) => {
    replies(json(200, { product }));

    expect(await client.fetchProduct()).toEqual({ ok: true, data: expected });
  });

  it('is not hidden when the read fails', async () => {
    replies(json(500, {}));

    expect(await client.fetchProduct()).toEqual({ ok: false, failure: 'API_ERROR' });
  });
});
