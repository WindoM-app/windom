import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { loadDeviceConnection, listeners, integrations } = vi.hoisted(() => ({
  loadDeviceConnection: vi.fn(),
  listeners: new Set<(changes: Record<string, unknown>) => void>(),
  integrations: { spotify: { connected: false } },
}));
vi.mock('../../lib/spotify-device', () => ({ SPOTIFY_DEVICE_KEY: 'windom_spotify', loadDeviceConnection }));
vi.mock('../../lib/chrome-storage', () => ({
  localStore: {
    onChange: (fn: (changes: Record<string, unknown>) => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  },
}));
vi.mock('../../contexts/SettingsContext', () => ({ useSettingsSection: () => integrations }));

import { useSpotifyAccess, useSpotifyDeviceState } from '../useSpotifyAccess';

const change = async (changes: Record<string, unknown>) => {
  await act(async () => {
    for (const fn of listeners) fn(changes);
  });
};

beforeEach(() => {
  listeners.clear();
  integrations.spotify.connected = false;
  loadDeviceConnection.mockReset().mockResolvedValue(null);
});

describe('useSpotifyDeviceState', () => {
  it('is null until storage answers, then says what is kept', async () => {
    loadDeviceConnection.mockResolvedValue({ clientId: 'app', player: true });
    const { result } = renderHook(() => useSpotifyDeviceState());
    expect(result.current).toBeNull();
    await act(async () => {});
    expect(result.current).toEqual({ connected: true, player: true, clientId: 'app' });
  });

  it('reports no sign-in as disconnected, without a player or client id', async () => {
    const { result } = renderHook(() => useSpotifyDeviceState());
    await act(async () => {});
    expect(result.current).toEqual({ connected: false, player: false, clientId: '' });
  });

  it('only a real true turns the player on', async () => {
    loadDeviceConnection.mockResolvedValue({ clientId: 'app', player: 'yes' });
    const { result } = renderHook(() => useSpotifyDeviceState());
    await act(async () => {});
    expect(result.current?.player).toBe(false);
  });

  it('reloads when the sign-in key changes, and ignores other keys', async () => {
    const { result } = renderHook(() => useSpotifyDeviceState());
    await act(async () => {});
    expect(loadDeviceConnection).toHaveBeenCalledTimes(1);

    await change({ other: {} });
    expect(loadDeviceConnection).toHaveBeenCalledTimes(1);

    loadDeviceConnection.mockResolvedValue({ clientId: 'b', player: false });
    await change({ windom_spotify: {} });
    expect(loadDeviceConnection).toHaveBeenCalledTimes(2);
    expect(result.current).toEqual({ connected: true, player: false, clientId: 'b' });
  });

  it('keeps the same object when a renewal rewrote nothing it shows', async () => {
    loadDeviceConnection.mockResolvedValue({ clientId: 'app', player: true });
    const { result } = renderHook(() => useSpotifyDeviceState());
    await act(async () => {});
    const first = result.current;
    await change({ windom_spotify: {} });
    expect(result.current).toBe(first);

    loadDeviceConnection.mockResolvedValue({ clientId: 'app', player: false });
    await change({ windom_spotify: {} });
    expect(result.current).not.toBe(first);
    expect(result.current?.player).toBe(false);

    loadDeviceConnection.mockResolvedValue({ clientId: 'other', player: false });
    await change({ windom_spotify: {} });
    expect(result.current?.clientId).toBe('other');

    loadDeviceConnection.mockResolvedValue(null);
    await change({ windom_spotify: {} });
    expect(result.current?.connected).toBe(false);
  });

  it('stops listening and drops a late answer after unmount', async () => {
    let answer!: (v: unknown) => void;
    loadDeviceConnection.mockReturnValue(new Promise((r) => (answer = r)));
    const { result, unmount } = renderHook(() => useSpotifyDeviceState());
    unmount();
    expect(listeners.size).toBe(0);
    await act(async () => answer({ clientId: 'late' }));
    expect(result.current).toBeNull();
  });
});

describe('useSpotifyAccess', () => {
  it('has no source until storage has answered, even when the account is linked', async () => {
    integrations.spotify.connected = true;
    const { result } = renderHook(() => useSpotifyAccess());
    expect(result.current).toEqual({ source: null, player: false });
  });

  it('prefers the sign-in on this device, with its player setting', async () => {
    integrations.spotify.connected = true;
    loadDeviceConnection.mockResolvedValue({ clientId: 'app', player: true });
    const { result } = renderHook(() => useSpotifyAccess());
    await act(async () => {});
    expect(result.current).toEqual({ source: 'device', player: true });
  });

  it('falls back to the account link, never with the player', async () => {
    integrations.spotify.connected = true;
    const { result } = renderHook(() => useSpotifyAccess());
    await act(async () => {});
    expect(result.current).toEqual({ source: 'server', player: false });
  });

  it('has no source with neither', async () => {
    const { result } = renderHook(() => useSpotifyAccess());
    await act(async () => {});
    expect(result.current).toEqual({ source: null, player: false });
  });
});
