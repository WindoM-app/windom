import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch, ensureTab } = vi.hoisted(() => ({ apiFetch: vi.fn(), ensureTab: vi.fn() }));
vi.mock('../api', () => ({ apiFetch }));
vi.mock('../chrome-tabs', () => ({ ensureTab }));

import {
  SPOTIFY_FAILURES,
  fetchLiked,
  fetchMyShelf,
  fetchNowPlaying,
  fetchTopTracks,
  openSpotifyWebPlayer,
  playContext,
  sendPlaybackCommand,
} from '../spotify-api';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const text = (status: number, body: string) => new Response(body, { status });

const track = { name: 'Song', artist: 'A', album: 'B', albumArt: null, durationMs: 1, url: '' };

beforeEach(() => {
  apiFetch.mockReset();
  ensureTab.mockReset().mockResolvedValue(undefined);
});

describe('SPOTIFY_FAILURES', () => {
  it('has a short dock label and a longer sentence for every failure', () => {
    for (const [code, { short, long }] of Object.entries(SPOTIFY_FAILURES)) {
      expect(short.length, code).toBeGreaterThan(0);
      expect(long.length, code).toBeGreaterThan(short.length);
      expect(long.endsWith('.'), code).toBe(true);
    }
  });

  it('says what to do for the failures the user can fix', () => {
    expect(SPOTIFY_FAILURES.NO_DEVICE).toEqual({
      short: 'No Spotify device',
      long: 'Open Spotify on a device, or here in the browser.',
    });
    expect(SPOTIFY_FAILURES.RECONNECT_REQUIRED.long).toContain('Reconnect it in Settings');
    expect(SPOTIFY_FAILURES.SESSION).toEqual({
      short: 'Signed out',
      long: 'Sign in again in Settings, under Account.',
    });
    expect(SPOTIFY_FAILURES.PREMIUM_REQUIRED.short).toBe('Premium required');
    expect(SPOTIFY_FAILURES.SCOPE_MISSING.short).toBe('Reconnect Spotify');
    expect(SPOTIFY_FAILURES.NETWORK.short).toBe('Offline');
  });
});

describe('fetchNowPlaying', () => {
  it('asks the server and fills in what it leaves out', async () => {
    apiFetch.mockResolvedValue(json(200, { isPlaying: true }));
    expect(await fetchNowPlaying()).toEqual({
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
    expect(apiFetch).toHaveBeenCalledWith('/spotify/now-playing', undefined);
  });

  it('keeps what the server sends', async () => {
    apiFetch.mockResolvedValue(json(200, { isPlaying: 'yes', progressMs: 42, track }));
    // Only a real `true` counts as playing.
    expect(await fetchNowPlaying()).toEqual({
      ok: true,
      data: { isPlaying: false, progressMs: 42, track, volume: null, shuffle: false, repeat: 'off', deviceName: null },
    });
  });

  it('reports a body that is not JSON', async () => {
    apiFetch.mockResolvedValue(text(200, 'not json'));
    expect(await fetchNowPlaying()).toEqual({ ok: false, failure: 'API_ERROR' });
  });

  it('reports an unreachable server', async () => {
    apiFetch.mockRejectedValue(new Error('Network error'));
    expect(await fetchNowPlaying()).toEqual({ ok: false, failure: 'NETWORK' });
  });

  it('takes the failure from the code the server sends', async () => {
    apiFetch.mockResolvedValue(json(400, { code: 'PREMIUM_REQUIRED' }));
    expect(await fetchNowPlaying()).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
  });

  it.each([
    [401, 'SESSION'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_CONNECTED'],
    [409, 'RESTRICTED'],
    [422, 'NO_DEVICE'],
    [429, 'RATE_LIMITED'],
    [500, 'API_ERROR'],
  ])('maps status %i without a code to %s', async (status, failure) => {
    apiFetch.mockResolvedValue(json(status, {}));
    expect(await fetchNowPlaying()).toEqual({ ok: false, failure });
  });

  it('falls back to the status for an unknown code, a prototype name or a body that is not JSON', async () => {
    apiFetch.mockResolvedValueOnce(json(429, { code: 'SOMETHING_NEW' }));
    expect(await fetchNowPlaying()).toEqual({ ok: false, failure: 'RATE_LIMITED' });
    apiFetch.mockResolvedValueOnce(json(500, { code: 'toString' }));
    expect(await fetchNowPlaying()).toEqual({ ok: false, failure: 'API_ERROR' });
    apiFetch.mockResolvedValueOnce(text(404, '<html>'));
    expect(await fetchNowPlaying()).toEqual({ ok: false, failure: 'NOT_CONNECTED' });
  });
});

describe('commands', () => {
  it('posts a playback command to its own path', async () => {
    apiFetch.mockResolvedValue(json(200, {}));
    expect(await sendPlaybackCommand('previous')).toEqual({ ok: true, data: null });
    expect(apiFetch).toHaveBeenCalledWith('/spotify/previous', { method: 'POST' });
  });

  it('passes a command failure on', async () => {
    apiFetch.mockResolvedValue(json(422, {}));
    expect(await sendPlaybackCommand('play')).toEqual({ ok: false, failure: 'NO_DEVICE' });
  });

  it('plays a context with a JSON body', async () => {
    apiFetch.mockResolvedValue(json(200, {}));
    expect(await playContext('spotify:album:x')).toEqual({ ok: true, data: null });
    expect(apiFetch).toHaveBeenCalledWith('/spotify/play', {
      method: 'POST',
      body: JSON.stringify({ contextUri: 'spotify:album:x' }),
    });
  });

  it('passes a play failure on', async () => {
    apiFetch.mockResolvedValue(json(403, { code: 'SCOPE_MISSING' }));
    expect(await playContext('spotify:album:x')).toEqual({ ok: false, failure: 'SCOPE_MISSING' });
  });

  it('opens the web player tab, focused only when asked', async () => {
    await openSpotifyWebPlayer({ focus: false });
    expect(ensureTab).toHaveBeenCalledWith('https://open.spotify.com/', 'https://open.spotify.com/*', false);
  });
});

describe('reads', () => {
  it('reads top tracks over the short term', async () => {
    apiFetch.mockResolvedValue(json(200, { tracks: [track] }));
    expect(await fetchTopTracks()).toEqual({ ok: true, data: [track] });
    expect(apiFetch).toHaveBeenCalledWith('/spotify/top-tracks?limit=10&time_range=short_term', undefined);
    await fetchTopTracks(3);
    expect(apiFetch).toHaveBeenLastCalledWith('/spotify/top-tracks?limit=3&time_range=short_term', undefined);
  });

  it('reports top tracks it cannot read, and passes failures on', async () => {
    apiFetch.mockResolvedValueOnce(text(200, 'oops'));
    expect(await fetchTopTracks()).toEqual({ ok: false, failure: 'API_ERROR' });
    apiFetch.mockResolvedValueOnce(json(401, {}));
    expect(await fetchTopTracks()).toEqual({ ok: false, failure: 'SESSION' });
  });

  it('reads a shelf from a whole, non-negative offset', async () => {
    const page = { items: [], next: null, total: 0 };
    apiFetch.mockResolvedValue(json(200, page));
    expect(await fetchMyShelf('albums')).toEqual({ ok: true, data: page });
    expect(apiFetch).toHaveBeenLastCalledWith('/spotify/my/albums?offset=0', undefined);
    await fetchMyShelf('playlists', 24.7);
    expect(apiFetch).toHaveBeenLastCalledWith('/spotify/my/playlists?offset=24', undefined);
    await fetchMyShelf('playlists', -5);
    expect(apiFetch).toHaveBeenLastCalledWith('/spotify/my/playlists?offset=0', undefined);
  });

  it('reads Liked Songs, and reports what it cannot read', async () => {
    const liked = { uri: 'spotify:user:u:collection', total: 3, image: null };
    apiFetch.mockResolvedValueOnce(json(200, liked));
    expect(await fetchLiked()).toEqual({ ok: true, data: liked });
    expect(apiFetch).toHaveBeenLastCalledWith('/spotify/my/liked', undefined);
    apiFetch.mockResolvedValueOnce(text(200, '{'));
    expect(await fetchLiked()).toEqual({ ok: false, failure: 'API_ERROR' });
    apiFetch.mockResolvedValueOnce(json(403, { code: 'SCOPE_MISSING' }));
    expect(await fetchLiked()).toEqual({ ok: false, failure: 'SCOPE_MISSING' });
  });
});
