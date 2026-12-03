import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

// One storage area shared by "all tabs", as chrome.storage.local is.
const storage = new Map<string, unknown>();
const get = vi.fn(async (key: string, fallback: unknown) => (storage.has(key) ? storage.get(key) : fallback));
const set = vi.fn(async (key: string, value: unknown) => {
  storage.set(key, value);
  return true;
});
vi.mock('../chrome-storage', () => ({
  localStore: {
    get: (key: string, fallback: unknown) => get(key, fallback),
    set: (key: string, value: unknown) => set(key, value),
  },
}));

const api = await import('../api');
const {
  apiFetch,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  clearAccessToken,
  getAccessToken,
  isTokenExpired,
  parseJwtExpMs,
  purgeLegacyRefreshToken,
  refreshAccessToken,
  setAccessToken,
  setLogoutCallback,
} = api;

const BASE = 'http://localhost:8080';
const TOKEN_KEY = 'windom_access_token';
const LOCK = 'windom_refresh_lock';

function jwt(payload: object): string {
  const b64 = btoa(JSON.stringify(payload)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `h.${b64}.s`;
}
const freshToken = (tag = 'a') => jwt({ exp: Math.floor(Date.now() / 1000) + 3600, tag });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type FetchArgs = [string, RequestInit];
let fetchMock: ReturnType<typeof vi.fn>;
const calls = () => fetchMock.mock.calls as FetchArgs[];
const headersOf = (i: number) => calls()[i][1].headers as Record<string, string>;

/** Routes /auth/refresh to `refresh`, everything else to `other`. */
function route(refresh: () => Promise<Response> | Response, other: (init: RequestInit) => Response) {
  fetchMock = vi.fn(async (url: string, init: RequestInit) =>
    url === `${BASE}/auth/refresh` ? refresh() : other(init),
  );
  vi.stubGlobal('fetch', fetchMock);
}

let logout: ReturnType<typeof vi.fn<() => void>>;
let warn: MockInstance<typeof console.warn>;
let debug: MockInstance<typeof console.debug>;
let error: MockInstance<typeof console.error>;
const warned = () => warn.mock.calls.map((c) => c.join(' '));
const debugged = () => debug.mock.calls.map((c) => c.join(' '));

beforeEach(() => {
  storage.clear();
  get.mockClear();
  set.mockClear();
  logout = vi.fn<() => void>();
  setLogoutCallback(logout);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseJwtExpMs / isTokenExpired', () => {
  it('decodes a payload with several URL-safe characters of each kind', () => {
    // base64 of this payload holds three '/' and two '+', so both replaces must be global.
    const raw = btoa(JSON.stringify({ exp: 2000000000, s: '?>?>?>?>?>~~' }));
    expect(raw.match(/\//g)?.length).toBeGreaterThanOrEqual(2);
    expect(raw.match(/\+/g)?.length).toBeGreaterThanOrEqual(2);
    const urlSafe = raw.replace(/\+/g, '-').replace(/\//g, '_');
    expect(parseJwtExpMs(`h.${urlSafe}.s`)).toBe(2_000_000_000_000);
  });

  it('is null without a payload part or with a non-numeric exp', () => {
    expect(parseJwtExpMs('only')).toBeNull();
    expect(parseJwtExpMs('h..s')).toBeNull();
    expect(parseJwtExpMs(jwt({ exp: null }))).toBeNull();
    expect(parseJwtExpMs('h.%%%.s')).toBeNull();
  });

  it('uses a 30 s buffer by default', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const now = Date.now() / 1000;
    expect(isTokenExpired(jwt({ exp: now + 30 }))).toBe(false);
    expect(isTokenExpired(jwt({ exp: now + 29.999 }))).toBe(true);
    expect(isTokenExpired(jwt({ exp: now + 1 }), 0)).toBe(false);
  });

  it('treats exp 0 as expired', () => {
    expect(isTokenExpired(jwt({ exp: 0 }), -1e15)).toBe(true);
  });
});

describe('token storage', () => {
  it('reads, writes and clears the access token in local storage', async () => {
    expect(await getAccessToken()).toBeNull();
    expect(debug).not.toHaveBeenCalled();
    const t = freshToken();
    await setAccessToken(t);
    expect(set).toHaveBeenCalledWith(TOKEN_KEY, t);
    expect(await getAccessToken()).toBe(t);
    await clearAccessToken();
    expect(set).toHaveBeenLastCalledWith(TOKEN_KEY, null);
    expect(await getAccessToken()).toBeNull();
  });

  it('hides an expired token and says why', async () => {
    storage.set(TOKEN_KEY, jwt({ exp: 1 }));
    expect(await getAccessToken()).toBeNull();
    expect(debugged()).toContain('[auth] Stored access token is expired - treating as null');
  });

  it('purges the legacy refresh token key', async () => {
    await purgeLegacyRefreshToken();
    expect(set).toHaveBeenCalledWith('windom_refresh_token', null);
  });
});

describe('apiFetch request shape', () => {
  it('sends the bearer token, credentials and the caller options', async () => {
    const t = freshToken();
    storage.set(TOKEN_KEY, t);
    route(
      () => json({}),
      () => json({ ok: true }),
    );

    const res = await apiFetch('/me', { method: 'DELETE', headers: { 'X-A': '1' } });

    expect(res.status).toBe(200);
    expect(calls()[0][0]).toBe(`${BASE}/me`);
    expect(calls()[0][1].method).toBe('DELETE');
    expect(calls()[0][1].credentials).toBe('include');
    expect(headersOf(0)).toEqual({ 'X-A': '1', Authorization: `Bearer ${t}` });
  });

  it('adds a JSON content type only when there is a body, and no Authorization without a token', async () => {
    route(
      () => json({}),
      () => json({}),
    );
    await apiFetch('/a', { method: 'POST', body: '{}' });
    await apiFetch('/b', { method: 'POST', body: null });
    await apiFetch('/c');
    expect(headersOf(0)).toEqual({ 'Content-Type': 'application/json' });
    expect(headersOf(1)).toEqual({});
    expect(headersOf(2)).toEqual({});
  });

  it('lets the caller override the content type but never the Authorization', async () => {
    const t = freshToken();
    storage.set(TOKEN_KEY, t);
    route(
      () => json({}),
      () => json({}),
    );
    await apiFetch('/a', { body: 'x', headers: { 'Content-Type': 'text/plain', Authorization: 'Bearer forged' } });
    expect(headersOf(0)).toEqual({ 'Content-Type': 'text/plain', Authorization: `Bearer ${t}` });
  });

  it('turns a network failure into a friendly error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(apiFetch('/me')).rejects.toThrow('Network error - check your connection and try again.');
    expect(debugged().some((l) => l.startsWith('[auth] Network error on /me:'))).toBe(true);
  });

  it('returns a non-401 failure untouched without refreshing', async () => {
    route(
      () => json({}),
      () => json({}, 403),
    );
    const res = await apiFetch('/me');
    expect(res.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not refresh on a 401 when retrying is off', async () => {
    route(
      () => json({ accessToken: freshToken() }),
      () => json({}, 401),
    );
    const res = await apiFetch('/me', {}, false);
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();
  });
});

describe('apiFetch on a 401 from our own route', () => {
  it('refreshes, stores the new token and retries once with it', async () => {
    storage.set(TOKEN_KEY, freshToken('old'));
    const next = freshToken('new');
    route(
      () => json({ accessToken: next }),
      () => json({}, 401),
    );

    const res = await apiFetch('/settings', { method: 'PUT', body: '{}' });

    // original, refresh, one retry - the retry's own 401 does not refresh again
    expect(calls().map((c) => c[0])).toEqual([`${BASE}/settings`, `${BASE}/auth/refresh`, `${BASE}/settings`]);
    expect(calls()[1][1]).toEqual({ method: 'POST', credentials: 'include' });
    expect(headersOf(2).Authorization).toBe(`Bearer ${next}`);
    expect(calls()[2][1].method).toBe('PUT');
    expect(storage.get(TOKEN_KEY)).toBe(next);
    expect(res.status).toBe(401);
    expect(debugged()).toContain('[auth] 401 on /settings - attempting token refresh');
    expect(debugged()).toContain('[auth] Refresh succeeded - retrying /settings');
    expect(debugged()).toContain('[auth:refresh] Success - new access token stored');
    expect(debugged()).toContain('[auth:refresh] Sending refresh request...');
  });

  it('logs out and announces an expired session when the refresh is refused', async () => {
    route(
      () => json({ code: 'INVALID_REFRESH' }, 401),
      () => json({}, 401),
    );
    const expired = vi.fn();
    const limit = vi.fn();
    window.addEventListener('windom-session-expired', expired);
    window.addEventListener('windom-session-limit', limit);
    vi.useFakeTimers();

    const pending = apiFetch('/settings');
    await vi.advanceTimersByTimeAsync(300);
    const res = await pending;

    window.removeEventListener('windom-session-expired', expired);
    window.removeEventListener('windom-session-limit', limit);
    expect(res.status).toBe(401);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(limit).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(TOKEN_KEY, null);
    expect(warned()).toContain('[auth:refresh] Failed with HTTP 401');
    expect(warned()).toContain('[auth:refresh] Error code: INVALID_REFRESH');
    expect(warned()).toContain('[auth] Refresh failed - triggering logout');
  });

  it('announces the session limit when the server says so', async () => {
    route(
      () => json({ code: 'SESSION_LIMIT_REACHED' }, 403),
      () => json({}, 401),
    );
    const expired = vi.fn();
    const limit = vi.fn();
    window.addEventListener('windom-session-expired', expired);
    window.addEventListener('windom-session-limit', limit);

    await apiFetch('/settings');

    window.removeEventListener('windom-session-expired', expired);
    window.removeEventListener('windom-session-limit', limit);
    expect(limit).toHaveBeenCalledTimes(1);
    expect(expired).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('still logs out, without an event, when the refusal is not JSON', async () => {
    route(
      () => new Response('<html>bad gateway</html>', { status: 400 }),
      () => json({}, 401),
    );
    const expired = vi.fn();
    window.addEventListener('windom-session-expired', expired);

    await apiFetch('/settings');

    window.removeEventListener('windom-session-expired', expired);
    expect(expired).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(debugged().some((l) => l.startsWith('[auth:refresh] Error body was not JSON:'))).toBe(true);
  });

  it('logs out without a registered callback without throwing', async () => {
    setLogoutCallback(undefined as unknown as () => void);
    route(
      () => json({}, 400),
      () => json({}, 401),
    );
    await expect(apiFetch('/settings')).resolves.toBeDefined();
    expect(set).toHaveBeenCalledWith(TOKEN_KEY, null);
  });

  it.each([429, 500, 503])('keeps the session when the refresh answers %i', async (status) => {
    route(
      () => json({}, status),
      () => json({}, 401),
    );
    const expired = vi.fn();
    window.addEventListener('windom-session-expired', expired);

    const res = await apiFetch('/settings');

    window.removeEventListener('windom-session-expired', expired);
    expect(res.status).toBe(401);
    expect(logout).not.toHaveBeenCalled();
    expect(expired).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalledWith(TOKEN_KEY, null);
    expect(warned()).toContain(`[auth:refresh] Failed with HTTP ${status}`);
    expect(warned()).toContain('[auth] Refresh is unavailable - keeping the session');
    expect(warned().includes('[auth:refresh] Rate limited - keeping the session and backing off')).toBe(status === 429);
  });

  it('logs out on a 499 refusal: only 5xx and 429 are transient', async () => {
    route(
      () => json({}, 499),
      () => json({}, 401),
    );
    await apiFetch('/settings');
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('keeps the session when the refresh cannot reach the server', async () => {
    const offline = new TypeError('offline');
    route(
      () => Promise.reject(offline),
      () => json({}, 401),
    );
    const res = await apiFetch('/settings');
    expect(res.status).toBe(401);
    expect(logout).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('[auth:refresh]', 'Network error:', offline);
  });

  it('a transient failure does not leak into the next refresh', async () => {
    let refreshStatus = 503;
    route(
      () => json({}, refreshStatus),
      () => json({}, 401),
    );
    await apiFetch('/settings');
    expect(logout).not.toHaveBeenCalled();
    refreshStatus = 400;
    await apiFetch('/settings');
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('uses a token another tab stored while the refresh was refused with 401', async () => {
    vi.useFakeTimers();
    const theirs = freshToken('theirs');
    route(
      () => {
        // Another tab rotated the cookie and is about to store its token.
        setTimeout(() => storage.set(TOKEN_KEY, theirs), 100);
        return json({}, 401);
      },
      () => json({}, 401),
    );

    const pending = apiFetch('/settings');
    await vi.advanceTimersByTimeAsync(300);
    await pending;

    expect(logout).not.toHaveBeenCalled();
    expect(headersOf(2).Authorization).toBe(`Bearer ${theirs}`);
    expect(debugged()).toContain('[auth:refresh] Found valid token stored by another tab - using it');
  });

  it('does not look for another tab token after a non-401 refusal', async () => {
    vi.useFakeTimers();
    route(
      () => {
        storage.set(TOKEN_KEY, freshToken('theirs'));
        return json({}, 403);
      },
      () => json({}, 401),
    );
    await apiFetch('/settings');
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

describe('apiFetch on a 401 from a provider route', () => {
  it('returns the 401 without refreshing when a token was sent', async () => {
    storage.set(TOKEN_KEY, freshToken());
    route(
      () => json({ accessToken: freshToken() }),
      () => json({}, 401),
    );
    const res = await apiFetch('/github/prs?x=1');
    expect(res.status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(debugged()).toContain('[auth] 401 on /github/prs?x=1 - provider token, not a session problem');
  });

  it('matches the bare provider route and its sub-paths only', () => {
    expect(api.isProviderRoute('/spotify')).toBe(true);
    expect(api.isProviderRoute('/spotify?x')).toBe(true);
    expect(api.isProviderRoute('/spotifyx/a')).toBe(false);
    expect(api.isProviderRoute('/me/calendar')).toBe(false);
    expect(api.isProviderRoute('')).toBe(false);
  });
});

describe('refreshAccessToken', () => {
  it('shares one request between concurrent callers, then starts a new one', async () => {
    route(
      () => json({ accessToken: 't1' }),
      () => json({}),
    );
    const [a, b] = await Promise.all([refreshAccessToken(), refreshAccessToken()]);
    expect([a, b]).toEqual(['t1', 't1']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await refreshAccessToken();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('takes the lock with its owner id and time, then releases it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('1-2-3-4-5');
    route(
      () => json({ accessToken: 't' }),
      () => json({}),
    );
    await refreshAccessToken();
    expect(set).toHaveBeenCalledWith(LOCK, { at: 1_000_000, owner: '1-2-3-4-5' });
    expect(set).toHaveBeenLastCalledWith(LOCK, null);
    expect(storage.get(LOCK)).toBeNull();
  });

  it('does not release a lock another tab took over while it was refreshing', async () => {
    route(
      () => {
        storage.set(LOCK, { at: Date.now(), owner: 'other' });
        return json({ accessToken: 't' });
      },
      () => json({}),
    );
    await expect(refreshAccessToken()).resolves.toBe('t');
    expect(set).not.toHaveBeenCalledWith(LOCK, null);
    expect(storage.get(LOCK)).toEqual(expect.objectContaining({ owner: 'other' }));
  });

  it('treats a lock 45 s old or older as abandoned', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    storage.set(LOCK, { at: 1_000_000 - 45_000, owner: 'stale' });
    route(
      () => json({ accessToken: 't' }),
      () => json({}),
    );
    await expect(refreshAccessToken()).resolves.toBe('t');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('respects a legacy numeric lock that is still fresh', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    storage.set(LOCK, 1_000_000 - 44_999);
    route(
      () => json({ accessToken: 't' }),
      () => json({}),
    );
    const p = refreshAccessToken();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(debugged()).toContain('[auth:refresh] Another tab holds the refresh lock - polling...');
    // The numeric lock is never "ours": the poll keeps going until the TTL.
    await vi.advanceTimersByTimeAsync(44_000);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_200);
    await expect(p).resolves.toBe('t');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops waiting as soon as the other tab releases the lock, then takes it itself', async () => {
    vi.useFakeTimers();
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('1-1-1-1-1');
    storage.set(LOCK, { at: Date.now(), owner: 'other' });
    setTimeout(() => storage.set(LOCK, null), 300);
    route(
      () => json({ accessToken: 'mine' }),
      () => json({}),
    );
    const p = refreshAccessToken();
    await vi.advanceTimersByTimeAsync(399);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(p).resolves.toBe('mine');
    expect(debugged()).toContain('[auth:refresh] Winning tab did not produce a fresh token - proceeding');
    expect(set).toHaveBeenCalledWith(LOCK, expect.objectContaining({ owner: '1-1-1-1-1' }));
    expect(storage.get(LOCK)).toBeNull();
  });

  it('returns the token the other tab stored, polling every 200 ms', async () => {
    vi.useFakeTimers();
    storage.set(LOCK, { at: Date.now(), owner: 'other' });
    const theirs = freshToken('theirs');
    setTimeout(() => storage.set(TOKEN_KEY, theirs), 250);
    route(
      () => json({ accessToken: 'mine' }),
      () => json({}),
    );
    let result: string | null | undefined;
    void refreshAccessToken().then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(399);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBe(theirs);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(debugged()).toContain('[auth:refresh] Using token stored by winning tab');
  });

  it('ignores an expired token while waiting', async () => {
    vi.useFakeTimers();
    storage.set(LOCK, { at: Date.now(), owner: 'other' });
    storage.set(TOKEN_KEY, jwt({ exp: 1 }));
    setTimeout(() => storage.set(LOCK, null), 100);
    route(
      () => json({ accessToken: 'mine' }),
      () => json({}),
    );
    const p = refreshAccessToken();
    await vi.advanceTimersByTimeAsync(200);
    await expect(p).resolves.toBe('mine');
  });

  it('backs off when it loses the write race, and never clears the winner lock', async () => {
    vi.useFakeTimers();
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('1-1-1-1-1');
    // Every write of ours is overwritten at once by another tab's.
    set.mockImplementation(async (key: string, value: unknown) => {
      storage.set(key, key === LOCK && value ? { at: Date.now(), owner: 'other' } : value);
      return true;
    });
    route(
      () => json({ accessToken: 'mine' }),
      () => json({}),
    );
    const p = refreshAccessToken();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(46_000);
    await expect(p).resolves.toBe('mine');
    expect(set).not.toHaveBeenCalledWith(LOCK, null);
    expect(storage.get(LOCK)).toEqual(expect.objectContaining({ owner: 'other' }));
  });
});

describe('typed JSON helpers', () => {
  beforeEach(() => {
    route(
      () => json({}),
      () => json({ id: 1 }),
    );
  });

  it('apiGet sends no method and no body, and returns the parsed body', async () => {
    expect(await apiGet('/x')).toEqual({ id: 1 });
    expect(calls()[0][1].method).toBeUndefined();
    expect(calls()[0][1].body).toBeUndefined();
    expect(headersOf(0)).toEqual({});
  });

  it('apiPost, apiPut and apiPatch send their method and the JSON body', async () => {
    await apiPost('/p', { a: 1 });
    await apiPut('/u', [1]);
    await apiPatch('/m', 'x');
    expect(calls().map(([url, init]) => [url, init.method, init.body])).toEqual([
      [`${BASE}/p`, 'POST', '{"a":1}'],
      [`${BASE}/u`, 'PUT', '[1]'],
      [`${BASE}/m`, 'PATCH', '"x"'],
    ]);
    expect(headersOf(0)['Content-Type']).toBe('application/json');
  });

  it('sends no body when none is given', async () => {
    await apiPost('/p');
    expect(calls()[0][1].method).toBe('POST');
    expect(calls()[0][1].body).toBeUndefined();
    expect(headersOf(0)).toEqual({});
  });

  it('sends a falsy body', async () => {
    await apiPut('/u', null);
    await apiPatch('/m', 0);
    expect(calls().map((c) => c[1].body)).toEqual(['null', '0']);
  });

  it.each([
    [{ message: 'Bad thing', error: 'E' }, 'Bad thing'],
    [{ error: 'E_CODE' }, 'E_CODE'],
    [{}, 'Request failed (422)'],
  ])('throws the server message from %j', async (body, msg) => {
    route(
      () => json({}),
      () => json(body, 422),
    );
    await expect(apiGet('/x')).rejects.toThrow(new Error(msg));
  });

  it('throws the status when the error body is not JSON', async () => {
    route(
      () => json({}),
      () => new Response('oops', { status: 500 }),
    );
    await expect(apiPost('/x', {})).rejects.toThrow(new Error('Request failed (500)'));
  });
});
