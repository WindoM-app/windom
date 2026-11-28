/** The two guarded boundaries: the framed page, and who may ask the worker for a token. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store, getAccessToken } = vi.hoisted(() => ({ store: new Map<string, unknown>(), getAccessToken: vi.fn() }));
vi.mock('../chrome-storage', () => ({
  localStore: {
    get: async (key: string, fallback: unknown) => store.get(key) ?? fallback,
    set: async (key: string, value: unknown) => (store.set(key, value), true),
    remove: async (key: string) => (store.delete(key), true),
  },
}));
vi.mock('../spotify-device', () => ({
  deviceTokenSource: { getAccessToken },
  loadDeviceConnection: async () => store.get('windom_spotify') ?? null,
}));

import { hostSpotifyPlayer } from '../spotify-player-host';
import { SPOTIFY_RESUME_KEY, parseResume } from '../spotify-player-protocol';
import { onPlayerDocumentMessage } from '../spotify-player-worker';

const ORIGIN = 'https://player.windom.app';
const DOC = 'chrome-extension://windom/src/offscreen/spotify.html';
const sendMessage = vi.fn();
let onMessage: (m: unknown, s: unknown, r: (a: unknown) => void) => void;

beforeEach(() => {
  store.clear();
  getAccessToken.mockReset().mockResolvedValue({ ok: true, data: 'secret' });
  sendMessage.mockReset().mockResolvedValue({ token: 'secret' });
  const g = globalThis as unknown as { chrome: Record<string, unknown> };
  g.chrome.runtime = {
    id: 'windom',
    getURL: (path: string) => `chrome-extension://windom/${path}`,
    sendMessage,
    onMessage: { addListener: (fn: typeof onMessage) => (onMessage = fn) },
  };
});

describe('player document', () => {
  function host() {
    const page = { postMessage: vi.fn() };
    const frame = { contentWindow: page } as unknown as HTMLIFrameElement;
    const handlers: Array<(e: unknown) => void> = [];
    const spy = vi.spyOn(window, 'addEventListener').mockImplementation((_, fn) => void handlers.push(fn as never));
    hostSpotifyPlayer(frame, ORIGIN);
    spy.mockRestore();
    const from = (data: unknown, over = {}) => handlers[0]({ origin: ORIGIN, source: page, data, ...over });
    const status = () => {
      const answer = vi.fn();
      onMessage({ type: 'WINDOM_SPOTIFY_STATUS' }, { id: 'windom' }, answer);
      return answer.mock.calls[0]?.[0];
    };
    return { page, from, status };
  }

  it('hands a token only to the framed player, at its exact origin', async () => {
    const { page, from } = host();
    from({ type: 'token-request' }, { origin: 'https://evil.example' });
    from({ type: 'token-request' }, { source: {} });
    expect(sendMessage).not.toHaveBeenCalled();
    from({ type: 'token-request' });
    await vi.waitFor(() => expect(page.postMessage).toHaveBeenCalledWith({ type: 'token', token: 'secret' }, ORIGIN));
  });

  it('reports the device when ready, and a fatal error but not a passing one', () => {
    const { from, status } = host();
    from({ type: 'ready', deviceId: 'd' });
    from({ type: 'error', kind: 'playback' });
    expect(status()).toEqual({ deviceId: 'd', error: null });
    from({ type: 'error', kind: 'account' });
    expect(status()).toEqual({ deviceId: null, error: 'account' });
  });

  it('forwards the place playback has reached', () => {
    const { from } = host();
    from({ type: 'state', idle: false, trackUri: 'spotify:track:t', contextUri: null, positionMs: 12.4 });
    expect(sendMessage).toHaveBeenCalledWith({
      type: 'WINDOM_SPOTIFY_RESUME',
      resume: { trackUri: 'spotify:track:t', contextUri: null, positionMs: 12 },
    });
  });
});

describe('worker', () => {
  const ask = (sender: unknown) => {
    const answer = vi.fn();
    const kept = onPlayerDocumentMessage({ type: 'WINDOM_SPOTIFY_TOKEN' }, sender as never, answer);
    return { kept, answer };
  };

  it.each([
    ['a new tab', { id: 'windom', url: 'chrome-extension://windom/newtab.html' }],
    ['a content script', { id: 'windom', url: 'https://example.com/', tab: { id: 1 } }],
    ['another extension', { id: 'other', url: DOC }],
  ])('gives %s no token', (_, sender) => {
    store.set('windom_spotify', { player: true });
    expect(ask(sender).kept).toBeUndefined();
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('gives the player document a token only while playback is on', async () => {
    store.set('windom_spotify', { player: false });
    const off = ask({ id: 'windom', url: DOC });
    await vi.waitFor(() => expect(off.answer).toHaveBeenCalledWith({ token: null }));
    store.set('windom_spotify', { player: true });
    const on = ask({ id: 'windom', url: DOC });
    await vi.waitFor(() => expect(on.answer).toHaveBeenCalledWith({ token: 'secret' }));
  });

  it('keeps no resume point after a disconnect', async () => {
    const resume = { trackUri: 'spotify:track:t', contextUri: null, positionMs: 1 };
    onPlayerDocumentMessage({ type: 'WINDOM_SPOTIFY_RESUME', resume }, { id: 'windom', url: DOC }, vi.fn());
    await Promise.resolve();
    expect(store.has(SPOTIFY_RESUME_KEY)).toBe(false);
  });

  it.each([
    null,
    { trackUri: 'https://x', positionMs: 1 },
    { trackUri: 'spotify:track:t', positionMs: -1 },
    { trackUri: 'spotify:track:t', positionMs: '1' },
  ])('rejects the resume point %j', (value) => expect(parseResume(value)).toBeNull());
});
