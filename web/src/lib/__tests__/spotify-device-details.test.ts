/** The exact requests and the failure paths of the device sign-in; spotify-device.test.ts has the main paths. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { store, launchWebAuth, saveOk } = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  launchWebAuth: vi.fn(),
  saveOk: { value: true },
}));
vi.mock('../chrome-storage', () => ({
  localStore: {
    get: async (key: string, fallback: unknown) => store.get(key) ?? fallback,
    set: async (key: string, value: unknown) => (saveOk.value ? (store.set(key, value), true) : false),
    remove: async (key: string) => (store.delete(key), true),
  },
}));
vi.mock('../oauth-connection', () => ({
  getAuthRedirectUrl: () => 'https://ext.chromiumapp.org/',
  launchWebAuth,
}));

import {
  SPOTIFY_DEVICE_KEY,
  deviceTokenSource,
  loadDeviceConnection,
  setDevicePlayer,
  signInOnDevice,
} from '../spotify-device';
import { SPOTIFY_RESUME_KEY } from '../spotify-player-protocol';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const sent = (call = 0) => Object.fromEntries(fetchMock.mock.calls[call][1].body as URLSearchParams);
const asked = () => new URL(launchWebAuth.mock.calls[0][0] as string).searchParams;

const NOW = 1_800_000_000_000;
const connection = (over: Record<string, unknown> = {}) => ({
  v: 1,
  clientId: 'app',
  scopes: 's',
  accessToken: 'old-access',
  refreshToken: 'old-refresh',
  expiresAt: NOW + 3_600_000,
  ...over,
});

const consent = (answer: (state: string) => string) =>
  launchWebAuth.mockImplementation(async (url: string) => {
    const state = new URL(url).searchParams.get('state')!;
    return `https://ext.chromiumapp.org/?${answer(state)}`;
  });
const tokens = { access_token: 'a', refresh_token: 'r', expires_in: 3600 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  store.clear();
  saveOk.value = true;
  launchWebAuth.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('signInOnDevice', () => {
  it('asks for the read and control scopes with PKCE, and exchanges the code with the same verifier', async () => {
    consent((state) => `code=abc&state=${state}`);
    fetchMock.mockResolvedValue(json(200, tokens));
    await signInOnDevice('app');

    const params = asked();
    expect(params.get('client_id')).toBe('app');
    expect(params.get('response_type')).toBe('code');
    expect(params.get('redirect_uri')).toBe('https://ext.chromiumapp.org/');
    expect(params.get('scope')).toBe(
      'user-read-currently-playing user-read-playback-state user-modify-playback-state user-top-read ' +
        'playlist-read-private playlist-read-collaborative user-library-read user-library-modify user-read-private',
    );
    expect(params.get('state')!.length).toBeGreaterThan(20);
    expect(params.get('code_challenge')!.length).toBeGreaterThan(20);
    expect(params.get('code_challenge')).not.toBe(sent().code_verifier);

    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(sent()).toEqual({
      client_id: 'app',
      grant_type: 'authorization_code',
      code: 'abc',
      redirect_uri: 'https://ext.chromiumapp.org/',
      code_verifier: expect.any(String) as string,
    });
    expect(sent().code_verifier).not.toBe(params.get('state'));
  });

  it('stores what Spotify granted, when it expires, and whether the player is on', async () => {
    consent((state) => `code=abc&state=${state}`);
    fetchMock.mockResolvedValue(json(200, { ...tokens, scope: 'granted' }));
    await signInOnDevice('app');
    expect(store.get(SPOTIFY_DEVICE_KEY)).toEqual({
      v: 1,
      clientId: 'app',
      scopes: 'granted',
      player: false,
      accessToken: 'a',
      refreshToken: 'r',
      expiresAt: NOW + 3_600_000,
    });
  });

  it('with the player, asks for the streaming and account scopes too, and keeps the asked scopes when none come back', async () => {
    consent((state) => `code=abc&state=${state}`);
    fetchMock.mockResolvedValue(json(200, tokens));
    await signInOnDevice('app', { player: true });
    const scope = asked().get('scope')!;
    expect(scope.endsWith(' streaming user-read-email')).toBe(true);
    expect(scope.match(/user-read-private/g)).toHaveLength(1);
    expect(store.get(SPOTIFY_DEVICE_KEY)).toMatchObject({ scopes: scope, player: true });
  });

  it.each([
    ['an error', (state: string) => `error=server_error&state=${state}`, 'server_error'],
    ['nothing at all', (state: string) => `state=${state}`, 'Spotify sent no code'],
  ])('reports an answer with %s', async (_, answer, message) => {
    consent(answer);
    await expect(signInOnDevice('app')).rejects.toThrow(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a status other than 200', 201, tokens],
    ['no access token', 200, { ...tokens, access_token: '' }],
    ['no refresh token', 200, { ...tokens, refresh_token: undefined }],
    ['no expiry', 200, { ...tokens, expires_in: 0 }],
  ])('refuses an exchange with %s', async (_, status, body) => {
    consent((state) => `code=abc&state=${state}`);
    fetchMock.mockResolvedValue(json(status, body));
    await expect(signInOnDevice('app')).rejects.toThrow('Spotify did not complete the sign-in');
    expect(store.size).toBe(0);
  });

  it('refuses an exchange whose answer is not JSON', async () => {
    consent((state) => `code=abc&state=${state}`);
    fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(signInOnDevice('app')).rejects.toThrow('Spotify did not complete the sign-in');
  });

  it('says so when the sign-in cannot be saved', async () => {
    consent((state) => `code=abc&state=${state}`);
    fetchMock.mockResolvedValue(json(200, tokens));
    saveOk.value = false;
    await expect(signInOnDevice('app')).rejects.toThrow('Could not save the Spotify sign-in on this device.');
  });
});

describe('loadDeviceConnection', () => {
  it.each([
    ['another version', { v: 2 }],
    ['no client id', { clientId: '' }],
    ['no refresh token', { refreshToken: '' }],
  ])('ignores a stored sign-in with %s', async (_, over) => {
    store.set(SPOTIFY_DEVICE_KEY, connection(over));
    expect(await loadDeviceConnection()).toBeNull();
  });

  it('reads a complete one', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection());
    expect(await loadDeviceConnection()).toEqual(connection());
  });
});

describe('getAccessToken', () => {
  it('renews a minute before expiry, not earlier', async () => {
    fetchMock.mockResolvedValue(json(200, { access_token: 'new', expires_in: 100 }));
    store.set(SPOTIFY_DEVICE_KEY, connection({ expiresAt: NOW + 60_001 }));
    expect(await deviceTokenSource.getAccessToken()).toEqual({ ok: true, data: 'old-access' });
    store.set(SPOTIFY_DEVICE_KEY, connection({ expiresAt: NOW + 60_000 }));
    expect(await deviceTokenSource.getAccessToken()).toEqual({ ok: true, data: 'new' });
  });

  it('asks with the refresh token and stores the new expiry', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection({ expiresAt: 0, player: true }));
    fetchMock.mockResolvedValue(json(200, { access_token: 'new', expires_in: 100 }));
    await deviceTokenSource.getAccessToken();
    expect(sent()).toEqual({ client_id: 'app', grant_type: 'refresh_token', refresh_token: 'old-refresh' });
    expect(store.get(SPOTIFY_DEVICE_KEY)).toEqual(
      connection({ accessToken: 'new', expiresAt: NOW + 100_000, player: true }),
    );
  });

  it.each([
    ['busy', 429, {}, 'RATE_LIMITED'],
    ['a 200 without a token', 200, { expires_in: 100 }, 'API_ERROR'],
    ['a 200 without an expiry', 200, { access_token: 'x' }, 'API_ERROR'],
    ['another error', 400, { error: 'invalid_request' }, 'API_ERROR'],
  ])('reports a renewal that is %s and keeps the sign-in', async (_, status, body, failure) => {
    store.set(SPOTIFY_DEVICE_KEY, connection({ expiresAt: 0 }));
    store.set(SPOTIFY_RESUME_KEY, { trackUri: 'x' });
    fetchMock.mockResolvedValue(json(status, body));
    expect(await deviceTokenSource.getAccessToken()).toEqual({ ok: false, failure });
    expect(store.get(SPOTIFY_DEVICE_KEY)).toEqual(connection({ expiresAt: 0 }));
    expect(store.has(SPOTIFY_RESUME_KEY)).toBe(true);
  });

  it('a refused grant also forgets the saved place', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection({ expiresAt: 0 }));
    store.set(SPOTIFY_RESUME_KEY, { trackUri: 'x' });
    fetchMock.mockResolvedValue(json(400, { error: 'invalid_grant' }));
    expect(await deviceTokenSource.getAccessToken()).toEqual({ ok: false, failure: 'RECONNECT_REQUIRED' });
    expect(store.size).toBe(0);
  });
});

describe('setDevicePlayer and disconnect', () => {
  it('needs a sign-in', async () => {
    await expect(setDevicePlayer(true)).rejects.toThrow('Not signed in to Spotify on this device.');
  });

  it('signs in again for the player with the same app when streaming is missing', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection({ clientId: 'mine', scopes: 'user-read-email streamingx' }));
    consent((state) => `code=abc&state=${state}`);
    fetchMock.mockResolvedValue(json(200, tokens));
    await setDevicePlayer(true);
    expect(asked().get('client_id')).toBe('mine');
    expect(store.get(SPOTIFY_DEVICE_KEY)).toMatchObject({ player: true, clientId: 'mine' });
  });

  it('turning it off never signs in, even without streaming', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection({ player: true }));
    await setDevicePlayer(false);
    expect(launchWebAuth).not.toHaveBeenCalled();
    expect(store.get(SPOTIFY_DEVICE_KEY)).toEqual(connection({ player: false }));
  });

  it('disconnect forgets the sign-in and the saved place', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection());
    store.set(SPOTIFY_RESUME_KEY, { trackUri: 'x' });
    store.set('other', 1);
    await deviceTokenSource.disconnect();
    expect([...store.keys()]).toEqual(['other']);
  });

  it('a switch made while disconnecting does not bring the sign-in back', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection({ player: true }));
    await Promise.all([deviceTokenSource.disconnect(), setDevicePlayer(false)]);
    expect(store.has(SPOTIFY_DEVICE_KEY)).toBe(false);
  });

  it('a renewal answered with an error status is refused even with tokens', async () => {
    store.set(SPOTIFY_DEVICE_KEY, connection({ expiresAt: 0 }));
    fetchMock.mockResolvedValue(json(500, { access_token: 'x', expires_in: 100 }));
    expect(await deviceTokenSource.getAccessToken()).toEqual({ ok: false, failure: 'API_ERROR' });
  });
});
