import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const apiGet = vi.fn();
const apiFetch = vi.fn();
vi.mock('../lib/api', () => ({
  apiGet: (...a: unknown[]) => apiGet(...a),
  apiFetch: (...a: unknown[]) => apiFetch(...a),
}));

import { useSessions } from './useSessions';

const now = new Date().toISOString();
const here = { id: 'a', device: 'Chrome on Linux', current: true, lastUsedAt: now, expiresAt: now };
const other = { id: 'b', device: 'Chrome on Mac', current: false, lastUsedAt: now, expiresAt: now };
const third = { id: 'c', device: null, current: false, lastUsedAt: now, expiresAt: now };

async function loaded() {
  const hook = renderHook(() => useSessions());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

beforeEach(() => {
  apiGet.mockReset().mockResolvedValue({ sessions: [other, here, third] });
  apiFetch.mockReset();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

describe('useSessions', () => {
  it('loads the list with this device first', async () => {
    const { result } = await loaded();
    expect(result.current.sessions[0]!.id).toBe('a');
    expect(result.current.error).toBe('');
  });

  it('reports a failed load', async () => {
    apiGet.mockRejectedValue(new Error('offline'));
    const { result } = await loaded();
    expect(result.current.error).toMatch(/Could not load sessions/);
  });

  it('revokes one session and drops only that row', async () => {
    apiFetch.mockResolvedValue(new Response(null, { status: 204 }));
    const { result } = await loaded();
    await act(() => result.current.revoke(other as never));
    expect(apiFetch).toHaveBeenCalledWith('/me/sessions/b', { method: 'DELETE' });
    expect(result.current.sessions.map((s) => s.id)).toEqual(['a', 'c']);
    expect(result.current.notice).toBe('Signed out Chrome on Mac.');
    expect(result.current.pending).toBeNull();
  });

  it.each([
    [404, /changed or ended/],
    [500, /Could not revoke this session. Please try again/],
  ])('keeps the row and explains a %i', async (status, message) => {
    apiFetch.mockResolvedValue(new Response(null, { status }));
    const { result } = await loaded();
    await act(() => result.current.revoke(other as never));
    expect(result.current.error).toMatch(message);
    expect(result.current.sessions).toHaveLength(3);
  });

  it('says when the request itself fails', async () => {
    apiFetch.mockRejectedValue(new TypeError('network'));
    const { result } = await loaded();
    await act(() => result.current.revoke(other as never));
    expect(result.current.error).toMatch(/Check your connection/);
  });

  it('does nothing when the confirm is declined', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const { result } = await loaded();
    await act(() => result.current.revoke(other as never));
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('signs out all others, keeping only this device', async () => {
    apiFetch.mockResolvedValue(Response.json({ revoked: 2 }));
    const { result } = await loaded();
    await act(() => result.current.revokeOthers());
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('2 other sessions'));
    expect(result.current.sessions.map((s) => s.id)).toEqual(['a']);
    expect(result.current.notice).toBe('Signed out 2 other sessions.');
  });

  it('explains a 409 from sign-out-others', async () => {
    apiFetch.mockResolvedValue(new Response(null, { status: 409 }));
    const { result } = await loaded();
    await act(() => result.current.revokeOthers());
    expect(result.current.error).toMatch(/could not be identified/);
    expect(result.current.sessions).toHaveLength(3);
  });

  it('runs one request at a time', async () => {
    let finish!: (r: Response) => void;
    apiFetch.mockReturnValue(new Promise<Response>((r) => (finish = r)));
    const { result } = await loaded();
    let first!: Promise<void>;
    act(() => {
      first = result.current.revoke(other as never);
    });
    await waitFor(() => expect(result.current.pending).toBe('b'));
    await act(() => result.current.revoke(third as never));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(new Response(null, { status: 204 }));
      await first;
    });
    expect(result.current.pending).toBeNull();
  });

  it('refresh reloads and clears the notice', async () => {
    const { result } = await loaded();
    act(() => result.current.refresh());
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
  });
});
