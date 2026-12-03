/** The less travelled paths of spotify-player.ts; spotify-player.test.ts has the main ones. */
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
import { closePlayer, ensurePlayer, playHere, playInWindom, playOrPlayHere } from '../spotify-player';
import { SPOTIFY_RESUME_KEY } from '../spotify-player-protocol';

const ok = <T>(data: T) => ({ ok: true as const, data });
const fail = (failure: string) => ({ ok: false as const, failure }) as never;

let open = false;
let status: unknown;
const offscreen = {
  hasDocument: vi.fn(async () => open),
  createDocument: vi.fn(async (_: unknown) => void (open = true)),
  closeDocument: vi.fn(async () => void (open = false)),
};
const sendMessage = vi.fn(async (_: unknown) => status);

function client(state: unknown = null) {
  return {
    playerState: vi.fn(async () => ok(state)),
    startOn: vi.fn(async (_d: string, _w: unknown) => ok(null)),
    transferTo: vi.fn(async (_d: string) => ok(null)),
    sendPlaybackCommand: vi.fn(async (_a: string) => ok(null)),
    fetchTopTracks: vi.fn(async (_n: number) => ok([{ url: 'https://open.spotify.com/track/abc' }])),
  };
}
const as = (c: ReturnType<typeof client>) => c as unknown as SpotifyClient;
const resume = { trackUri: 'spotify:track:t', contextUri: 'spotify:playlist:p', positionMs: 5000 };
const g = globalThis as unknown as { chrome: Record<string, unknown> };

beforeEach(() => {
  store.clear();
  open = false;
  status = { deviceId: 'windom-device', error: null };
  offscreen.hasDocument.mockReset().mockImplementation(async () => open);
  offscreen.createDocument.mockReset().mockImplementation(async () => void (open = true));
  offscreen.closeDocument.mockReset().mockImplementation(async () => void (open = false));
  sendMessage.mockReset().mockImplementation(async () => status);
  g.chrome.offscreen = offscreen;
  g.chrome.runtime = { sendMessage };
});
afterEach(() => vi.useRealTimers());

describe('ensurePlayer', () => {
  it('is unavailable without the offscreen API', async () => {
    delete g.chrome.offscreen;
    expect(await ensurePlayer()).toEqual({ ok: false, failure: 'PLAYER_UNAVAILABLE' });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('creates the player document for audio, and asks it for its status', async () => {
    await ensurePlayer();
    expect(offscreen.createDocument).toHaveBeenCalledWith({
      url: 'src/offscreen/spotify.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: expect.stringContaining('Spotify') as string,
    });
    expect(sendMessage).toHaveBeenCalledWith({ type: 'WINDOM_SPOTIFY_STATUS' });
  });

  it('is unavailable when the document cannot be created and none exists', async () => {
    offscreen.createDocument.mockRejectedValueOnce(new Error('no'));
    expect(await ensurePlayer()).toEqual({ ok: false, failure: 'PLAYER_UNAVAILABLE' });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('waits for the player to report a device, also through failed messages', async () => {
    vi.useFakeTimers();
    sendMessage
      .mockRejectedValueOnce(new Error('not ready'))
      .mockResolvedValueOnce({ deviceId: null, error: null })
      .mockResolvedValue({ deviceId: 'late', error: null });
    const result = ensurePlayer();
    await vi.advanceTimersByTimeAsync(299);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(300);
    expect(await result).toEqual(ok('late'));
    expect(open).toBe(true);
  });

  it('asks fifty times, fifteen seconds, before giving up', async () => {
    vi.useFakeTimers();
    status = { deviceId: null, error: null };
    const result = ensurePlayer();
    await vi.advanceTimersByTimeAsync(14_000);
    expect(open).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await result).toEqual({ ok: false, failure: 'PLAYER_UNAVAILABLE' });
    expect(sendMessage).toHaveBeenCalledTimes(50);
    expect(open).toBe(false);
  });
});

describe('closePlayer', () => {
  it('closes only an open player, and survives one closed meanwhile', async () => {
    await closePlayer();
    expect(offscreen.closeDocument).not.toHaveBeenCalled();
    open = true;
    offscreen.closeDocument.mockRejectedValueOnce(new Error('gone'));
    await expect(closePlayer()).resolves.toBeUndefined();
    expect(offscreen.closeDocument).toHaveBeenCalledTimes(1);
  });
});

describe('playHere', () => {
  it('passes a player failure on without asking Spotify', async () => {
    status = { deviceId: null, error: 'account' };
    const c = client();
    expect(await playHere(as(c))).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
    expect(c.playerState).not.toHaveBeenCalled();
  });

  it('passes a state failure on', async () => {
    const c = client();
    c.playerState.mockResolvedValueOnce(fail('RATE_LIMITED'));
    expect(await playHere(as(c))).toEqual({ ok: false, failure: 'RATE_LIMITED' });
    expect(c.transferTo).not.toHaveBeenCalled();
  });

  it('resumes when the paused track is the saved one, or the player was WindoM', async () => {
    store.set(SPOTIFY_RESUME_KEY, resume);
    const same = client({ is_playing: false, item: { uri: 'spotify:track:t' } });
    await playHere(as(same));
    expect(same.startOn).toHaveBeenCalledTimes(1);
    expect(same.transferTo).not.toHaveBeenCalled();

    const ours = client({ is_playing: false, item: { uri: 'spotify:track:other' }, device: { name: 'WindoM' } });
    await playHere(as(ours));
    expect(ours.startOn).toHaveBeenCalledTimes(1);
    expect(ours.transferTo).not.toHaveBeenCalled();
  });

  it('resumes a track saved without a context', async () => {
    store.set(SPOTIFY_RESUME_KEY, { trackUri: 'spotify:track:t', positionMs: 10 });
    const c = client(null);
    await playHere(as(c));
    expect(c.startOn.mock.calls).toEqual([['windom-device', { uris: ['spotify:track:t'], position_ms: 10 }]]);
  });

  it('keeps a context failure other than a refused offset', async () => {
    store.set(SPOTIFY_RESUME_KEY, resume);
    const c = client(null);
    c.startOn.mockResolvedValue(fail('PREMIUM_REQUIRED'));
    expect(await playHere(as(c))).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
    expect(c.startOn).toHaveBeenCalledTimes(1);
  });

  it('tries a new device six times, half a second apart', async () => {
    vi.useFakeTimers();
    store.set(SPOTIFY_RESUME_KEY, resume);
    const c = client(null);
    c.startOn.mockResolvedValue(fail('NO_DEVICE'));
    const result = playHere(as(c));
    await vi.advanceTimersByTimeAsync(499);
    expect(c.startOn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(c.startOn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await result).toEqual({ ok: false, failure: 'NO_DEVICE' });
    expect(c.startOn).toHaveBeenCalledTimes(6);
  });

  it('keeps a transfer failure when something was playing, or when it is not about the device', async () => {
    const playing = client({ is_playing: true, item: { uri: 'x' } });
    playing.transferTo.mockResolvedValue(fail('API_ERROR'));
    expect(await playHere(as(playing))).toEqual({ ok: false, failure: 'API_ERROR' });
    expect(playing.fetchTopTracks).not.toHaveBeenCalled();

    const refused = client(null);
    refused.transferTo.mockResolvedValue(fail('PREMIUM_REQUIRED'));
    expect(await playHere(as(refused))).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
    expect(refused.fetchTopTracks).not.toHaveBeenCalled();
  });

  it('starts twenty top tracks, only the ones with a track link, when there is nothing to take over', async () => {
    vi.useFakeTimers();
    const c = client(null);
    c.transferTo.mockResolvedValue(fail('NO_DEVICE'));
    c.fetchTopTracks.mockResolvedValue(
      ok([
        { url: 'https://open.spotify.com/track/A1b2' },
        { url: '' },
        { url: 'https://open.spotify.com/episode/x' },
        { url: 'http://open.spotify.com/track/insecure' },
        { url: 'https://evil.example/https://open.spotify.com/track/x' },
      ]),
    );
    const result = playHere(as(c));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await result).toEqual(ok(null));
    expect(c.fetchTopTracks).toHaveBeenCalledWith(20);
    expect(c.startOn).toHaveBeenCalledWith('windom-device', { uris: ['spotify:track:A1b2'] });
  });

  it('keeps the transfer failure when there are no top tracks to start', async () => {
    const c = client(null);
    c.transferTo.mockResolvedValue(fail('API_ERROR'));
    c.fetchTopTracks.mockResolvedValue(fail('NETWORK'));
    expect(await playHere(as(c))).toEqual({ ok: false, failure: 'API_ERROR' });
    c.fetchTopTracks.mockResolvedValue(ok([]));
    expect(await playHere(as(c))).toEqual({ ok: false, failure: 'API_ERROR' });
    expect(c.startOn).not.toHaveBeenCalled();
  });
});

describe('playInWindom', () => {
  it('starts the context on the player', async () => {
    const c = client();
    expect(await playInWindom(as(c), 'spotify:album:a')).toEqual(ok(null));
    expect(c.startOn).toHaveBeenCalledWith('windom-device', { context_uri: 'spotify:album:a' });
  });

  it('passes on a player that does not start', async () => {
    status = { deviceId: null, error: 'authentication' };
    const c = client();
    expect(await playInWindom(as(c), 'x')).toEqual({ ok: false, failure: 'RECONNECT_REQUIRED' });
    expect(c.startOn).not.toHaveBeenCalled();
  });
});

describe('playOrPlayHere', () => {
  it('passes a state failure on', async () => {
    const c = client();
    c.playerState.mockResolvedValueOnce(fail('NETWORK'));
    expect(await playOrPlayHere(as(c))).toEqual({ ok: false, failure: 'NETWORK' });
  });

  it('keeps a failure of the device in use unless it vanished', async () => {
    const c = client({ device: { id: 'phone', name: 'Phone' } });
    c.sendPlaybackCommand.mockResolvedValueOnce(fail('PREMIUM_REQUIRED'));
    expect(await playOrPlayHere(as(c))).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
    expect(offscreen.createDocument).not.toHaveBeenCalled();

    c.sendPlaybackCommand.mockResolvedValueOnce(fail('NO_DEVICE'));
    await playOrPlayHere(as(c));
    expect(offscreen.createDocument).toHaveBeenCalledTimes(1);
  });

  it('plays here instead of on a restricted device, or one without an id', async () => {
    for (const device of [{ id: 'tv', is_restricted: true }, { id: null }]) {
      open = false;
      const c = client({ device });
      await playOrPlayHere(as(c));
      expect(c.sendPlaybackCommand).not.toHaveBeenCalled();
    }
    expect(offscreen.createDocument).toHaveBeenCalledTimes(2);
  });

  it('resumes on the WindoM player while its document is still open', async () => {
    open = true;
    const c = client({ device: { id: 'w', name: 'WindoM' } });
    await playOrPlayHere(as(c));
    expect(c.sendPlaybackCommand).toHaveBeenCalledWith('play');
    expect(offscreen.createDocument).not.toHaveBeenCalled();
  });
});
