import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({ store: new Map<string, unknown>() }));
vi.mock('../chrome-storage', () => ({
  localStore: {
    get: async (key: string, fallback: unknown) => store.get(key) ?? fallback,
    set: async (key: string, value: unknown) => (store.set(key, value), true),
    remove: async (key: string) => (store.delete(key), true),
  },
}));

import type { SpotifyClient } from '../spotify-direct';
import { ensurePlayer, playHere, playOrPlayHere, removeDeviceSpotify } from '../spotify-player';
import { SPOTIFY_RESUME_KEY } from '../spotify-player-protocol';

const ok = <T>(data: T) => ({ ok: true as const, data });
const fail = (failure: 'NO_DEVICE' | 'API_ERROR') => ({ ok: false as const, failure });

let open = false;
let status: unknown;
const offscreen = {
  hasDocument: vi.fn(async () => open),
  createDocument: vi.fn(async () => void (open = true)),
  closeDocument: vi.fn(async () => void (open = false)),
};

function client(state: unknown = null) {
  return {
    playerState: vi.fn(async () => ok(state)),
    startOn: vi.fn(async () => ok(null)),
    transferTo: vi.fn(async () => ok(null)),
    sendPlaybackCommand: vi.fn(async () => ok(null)),
    fetchTopTracks: vi.fn(async () => ok([{ url: 'https://open.spotify.com/track/abc' }])),
    fetchNowPlaying: vi.fn(),
  };
}
const as = (c: ReturnType<typeof client>) => c as unknown as SpotifyClient;
const resume = { trackUri: 'spotify:track:t', contextUri: 'spotify:playlist:p', positionMs: 5000 };

beforeEach(() => {
  store.clear();
  open = false;
  status = { deviceId: 'windom-device', error: null };
  const g = globalThis as unknown as { chrome: Record<string, unknown> };
  g.chrome.offscreen = offscreen;
  g.chrome.runtime = { sendMessage: vi.fn(async () => status) };
});
afterEach(() => vi.useRealTimers());

describe('ensurePlayer', () => {
  it('creates one hidden document and returns its device', async () => {
    expect(await ensurePlayer()).toEqual(ok('windom-device'));
    expect(await ensurePlayer()).toEqual(ok('windom-device'));
    expect(offscreen.createDocument).toHaveBeenCalledTimes(1);
  });

  it('uses the document another tab created in the meantime', async () => {
    offscreen.createDocument.mockImplementationOnce(async () => {
      open = true;
      throw new Error('Only a single offscreen document may be created.');
    });
    expect(await ensurePlayer()).toEqual(ok('windom-device'));
  });

  it.each([
    ['account', 'PREMIUM_REQUIRED'],
    ['authentication', 'RECONNECT_REQUIRED'],
    ['initialization', 'PLAYER_UNAVAILABLE'],
  ])('closes the player after an %s error', async (error, failure) => {
    status = { deviceId: null, error };
    expect(await ensurePlayer()).toEqual({ ok: false, failure });
    expect(open).toBe(false);
  });

  it('gives up on a player that never becomes ready', async () => {
    vi.useFakeTimers();
    status = null;
    const result = ensurePlayer();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await result).toEqual({ ok: false, failure: 'PLAYER_UNAVAILABLE' });
    expect(open).toBe(false);
  });
});

describe('playHere', () => {
  it('returns to the saved place after the player was closed', async () => {
    store.set(SPOTIFY_RESUME_KEY, resume);
    const c = client(null);
    await playHere(as(c));
    expect(c.startOn).toHaveBeenCalledWith('windom-device', {
      context_uri: 'spotify:playlist:p',
      offset: { uri: 'spotify:track:t' },
      position_ms: 5000,
    });
  });

  it('plays the track alone where Spotify takes no position in the context', async () => {
    store.set(SPOTIFY_RESUME_KEY, resume);
    const c = client(null);
    c.startOn.mockResolvedValueOnce(fail('API_ERROR') as never);
    expect(await playHere(as(c))).toEqual(ok(null));
    expect(c.startOn).toHaveBeenLastCalledWith('windom-device', { uris: ['spotify:track:t'], position_ms: 5000 });
  });

  it.each([
    ['is playing elsewhere', { is_playing: true, item: { uri: 'spotify:track:t' } }],
    ['moved on to something else', { is_playing: false, item: { uri: 'spotify:track:other' } }],
  ])('takes playback over when Spotify %s', async (_, state) => {
    store.set(SPOTIFY_RESUME_KEY, resume);
    const c = client(state);
    await playHere(as(c));
    expect(c.transferTo).toHaveBeenCalledWith('windom-device');
    expect(c.startOn).not.toHaveBeenCalled();
  });

  it('waits for Spotify to learn about the new device', async () => {
    vi.useFakeTimers();
    const c = client({ is_playing: true, item: { uri: 'spotify:track:t' } });
    c.transferTo.mockResolvedValueOnce(fail('NO_DEVICE') as never);
    const result = playHere(as(c));
    await vi.advanceTimersByTimeAsync(2000);
    expect(await result).toEqual(ok(null));
    expect(c.transferTo).toHaveBeenCalledTimes(2);
  });

  it('starts the top tracks when there is nothing to take over', async () => {
    const c = client(null);
    c.transferTo.mockResolvedValue(fail('API_ERROR') as never);
    await playHere(as(c));
    expect(c.startOn).toHaveBeenCalledWith('windom-device', { uris: ['spotify:track:abc'] });
  });
});

describe('playOrPlayHere', () => {
  it('resumes on the device in use without starting a player', async () => {
    const c = client({ device: { id: 'phone', name: 'Phone' } });
    await playOrPlayHere(as(c));
    expect(c.sendPlaybackCommand).toHaveBeenCalledWith('play');
    expect(offscreen.createDocument).not.toHaveBeenCalled();
  });

  it.each([
    ['no device is in use', null],
    ['the device is the player Chrome closed', { device: { id: 'old', name: 'WindoM' } }],
  ])('plays in WindoM when %s', async (_, state) => {
    const c = client(state);
    await playOrPlayHere(as(c));
    expect(c.sendPlaybackCommand).not.toHaveBeenCalled();
    expect(offscreen.createDocument).toHaveBeenCalled();
  });
});

describe('removeDeviceSpotify', () => {
  it('closes the player and removes the sign-in and the saved place', async () => {
    open = true;
    store.set('windom_spotify', {});
    store.set(SPOTIFY_RESUME_KEY, resume);
    await removeDeviceSpotify();
    expect(open).toBe(false);
    expect(store.size).toBe(0);
  });
});
