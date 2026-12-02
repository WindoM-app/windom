import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// One storage area shared by "all tabs", as chrome.storage.local is.
const storage = new Map<string, unknown>();
const set = vi.fn(async (key: string, value: unknown) => {
  storage.set(key, value);
  return true;
});
vi.mock('../chrome-storage', () => ({
  localStore: {
    get: vi.fn(async (key: string, fallback: unknown) => (storage.has(key) ? storage.get(key) : fallback)),
    set: (key: string, value: unknown) => set(key, value),
  },
}));

const { refreshAccessToken } = await import('../api');

const LOCK = 'windom_refresh_lock';
const ok = (token: string) => new Response(JSON.stringify({ accessToken: token }), { status: 200 });

beforeEach(() => {
  storage.clear();
  set.mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('cross-tab refresh lock (audit V3)', () => {
  it('a tab that wins the lock releases it after refreshing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ok('mine')),
    );
    await expect(refreshAccessToken()).resolves.toBe('mine');
    expect(storage.get(LOCK)).toBeNull();
  });

  it('never clears a lock another tab holds, even after giving up waiting and refreshing itself', async () => {
    // Another tab keeps renewing its hold for the whole wait and never stores a token.
    const others = setInterval(() => storage.set(LOCK, { at: Date.now(), owner: 'other-tab' }), 100);
    storage.set(LOCK, { at: Date.now(), owner: 'other-tab' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ok('mine')),
    );

    const refreshed = refreshAccessToken();
    await vi.advanceTimersByTimeAsync(46_000);
    await expect(refreshed).resolves.toBe('mine');
    clearInterval(others);

    expect(set).not.toHaveBeenCalledWith(LOCK, null);
    expect(storage.get(LOCK)).toMatchObject({ owner: 'other-tab' });
  });

  it('uses the token the winning tab stored instead of refreshing again', async () => {
    storage.set(LOCK, { at: Date.now(), owner: 'other-tab' });
    const fetch = vi.fn(async () => ok('mine'));
    vi.stubGlobal('fetch', fetch);
    const header = btoa(JSON.stringify({ alg: 'HS256' }));
    const body = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600 }));
    setTimeout(() => storage.set('windom_access_token', `${header}.${body}.sig`), 300);

    const refreshed = refreshAccessToken();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(refreshed).resolves.toBe(`${header}.${body}.sig`);
    expect(fetch).not.toHaveBeenCalled();
  });
});
