/** The server path for volume, seek, shuffle, repeat, queue, transfer, like, devices and the plan. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../api', () => ({ apiFetch }));
vi.mock('../chrome-tabs', () => ({ ensureTab: vi.fn() }));

import { fetchDevices, fetchLikedState, fetchProduct, fetchQueue, sendPlayerAction, setLiked } from '../spotify-api';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

beforeEach(() => apiFetch.mockReset());

describe('sendPlayerAction', () => {
  it.each([
    [{ kind: 'volume', percent: 30 }, '/spotify/volume', { percent: 30 }],
    [{ kind: 'seek', ms: 5 }, '/spotify/seek', { ms: 5 }],
    [{ kind: 'shuffle', on: true }, '/spotify/shuffle', { on: true }],
    [{ kind: 'repeat', mode: 'off' }, '/spotify/repeat', { mode: 'off' }],
    [{ kind: 'queue', uri: 'spotify:track:x' }, '/spotify/queue', { uri: 'spotify:track:x' }],
    [{ kind: 'transfer', deviceId: 'd', play: true }, '/spotify/transfer', { deviceId: 'd', play: true }],
  ] as const)('posts %j', async (action, path, body) => {
    apiFetch.mockResolvedValue(new Response(null, { status: 204 }));

    expect(await sendPlayerAction(action)).toEqual({ ok: true, data: null });

    expect(apiFetch).toHaveBeenCalledWith(path, { method: 'POST', body: JSON.stringify(body) });
  });

  it('reads Retry-After from the header on a 429', async () => {
    apiFetch.mockResolvedValue(json(429, { code: 'RATE_LIMITED' }, { 'Retry-After': '11' }));

    expect(await sendPlayerAction({ kind: 'volume', percent: 1 })).toEqual({
      ok: false,
      failure: 'RATE_LIMITED',
      retryAfter: 11,
    });
  });

  it('falls back to retryAfter in the body', async () => {
    apiFetch.mockResolvedValue(json(429, { code: 'RATE_LIMITED', retryAfter: 4 }));

    expect(await sendPlayerAction({ kind: 'volume', percent: 1 })).toMatchObject({ retryAfter: 4 });
  });

  it('says PREMIUM_REQUIRED for a free account', async () => {
    apiFetch.mockResolvedValue(json(403, { code: 'PREMIUM_REQUIRED' }));

    expect(await sendPlayerAction({ kind: 'shuffle', on: true })).toEqual({ ok: false, failure: 'PREMIUM_REQUIRED' });
  });
});

describe('setLiked', () => {
  it('posts the id and the state', async () => {
    apiFetch.mockResolvedValue(new Response(null, { status: 204 }));

    await setLiked('abc', true);

    expect(apiFetch).toHaveBeenCalledWith('/spotify/like', { method: 'POST', body: '{"id":"abc","on":true}' });
  });

  it('keeps SCOPE_MISSING', async () => {
    apiFetch.mockResolvedValue(json(403, { code: 'SCOPE_MISSING' }));

    expect(await setLiked('abc', true)).toEqual({ ok: false, failure: 'SCOPE_MISSING' });
  });
});

describe('reads', () => {
  it('unwraps devices, the queue and liked state', async () => {
    apiFetch.mockResolvedValueOnce(json(200, { devices: [{ id: 'd' }] }));
    apiFetch.mockResolvedValueOnce(json(200, { queue: [{ name: 'q' }] }));
    apiFetch.mockResolvedValueOnce(json(200, { liked: { a: true } }));

    expect(await fetchDevices()).toEqual({ ok: true, data: [{ id: 'd' }] });
    expect(await fetchQueue()).toEqual({ ok: true, data: [{ name: 'q' }] });
    expect(await fetchLikedState(['a', 'b'])).toEqual({ ok: true, data: { a: true } });
    expect(apiFetch).toHaveBeenLastCalledWith('/spotify/liked?ids=a,b', undefined);
  });

  it('reads the plan, and says unknown when the server does not', async () => {
    apiFetch.mockResolvedValueOnce(json(200, { connected: true, product: 'free' }));
    apiFetch.mockResolvedValueOnce(json(200, { connected: true }));

    expect(await fetchProduct()).toEqual({ ok: true, data: 'free' });
    expect(await fetchProduct()).toEqual({ ok: true, data: 'unknown' });
  });

  it('passes a failure through', async () => {
    apiFetch.mockResolvedValue(json(404, { code: 'NOT_CONNECTED' }));

    expect(await fetchDevices()).toEqual({ ok: false, failure: 'NOT_CONNECTED' });
  });
});
