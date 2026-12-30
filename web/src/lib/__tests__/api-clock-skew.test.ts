import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, setAccessToken } from '../api';

const storage = new Map<string, unknown>();
vi.mock('../chrome-storage', () => ({
  localStore: {
    get: async (key: string, fallback: unknown) => (storage.has(key) ? storage.get(key) : fallback),
    set: async (key: string, value: unknown) => void storage.set(key, value),
  },
}));

const SERVER_NOW = Date.parse('2026-12-10T08:00:00.000Z');
const MINUTE = 60_000;

/** A token as the server issues it: 15 minutes from the server's own clock. */
function issuedToken(): string {
  const iat = SERVER_NOW / 1000;
  return `h.${btoa(JSON.stringify({ iat, exp: iat + 900 })).replace(/=/g, '')}.s`;
}

beforeEach(() => {
  storage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('a device clock that disagrees with the server', () => {
  // A new computer with a wrong clock or time zone: every fresh token looked
  // expired, so /me went out bare and Google sign-in ended in "Missing Bearer token".
  it.each([-180, -20, 0, 20, 180])('keeps a token just issued when the clock is off by %i minutes', async (off) => {
    vi.setSystemTime(SERVER_NOW + off * MINUTE);
    const token = issuedToken();
    await setAccessToken(token);
    await expect(getAccessToken()).resolves.toBe(token);
  });

  it('still expires it 15 minutes after it was stored', async () => {
    vi.setSystemTime(SERVER_NOW + 180 * MINUTE);
    await setAccessToken(issuedToken());
    vi.advanceTimersByTime(15 * MINUTE);
    await expect(getAccessToken()).resolves.toBeNull();
  });
});
