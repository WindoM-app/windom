import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  local: new Map<string, unknown>(),
  sync: {} as Record<string, unknown>,
  set: vi.fn(),
  gate: null as Promise<void> | null,
}));

vi.mock('../../lib/chrome-storage', () => ({
  localStore: {
    get: async (key: string, fallback: unknown) => (store.local.has(key) ? store.local.get(key) : fallback),
    set: store.set,
  },
  syncStorage: {
    getAll: async () => {
      if (store.gate) await store.gate;
      return store.sync;
    },
  },
}));

import { useOnboarding } from '../useOnboarding';

const KEY = 'windom_onboarding';

beforeEach(() => {
  store.local.clear();
  store.sync = {};
  store.gate = null;
  store.set.mockImplementation(async (key: string, value: unknown) => {
    store.local.set(key, value);
    return true;
  });
});

describe('useOnboarding', () => {
  it('shows nothing before the stored state is read', () => {
    const { result } = renderHook(() => useOnboarding());
    expect(result.current.showOnboarding).toBe(false);
    expect(result.current.showSpotifyNotice).toBe(false);
  });

  it('onboards a brand-new user and records that, without the notice', async () => {
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.showOnboarding).toBe(true));
    expect(result.current.showSpotifyNotice).toBe(false);
    expect(store.set).toHaveBeenCalledWith(KEY, { completed: false, spotifyNoticeDismissed: true });
  });

  it('gives an existing user the notice instead of onboarding', async () => {
    store.sync = { general: {} };
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.showSpotifyNotice).toBe(true));
    expect(result.current.showOnboarding).toBe(false);
    expect(store.set).toHaveBeenCalledWith(KEY, { completed: true, spotifyNoticeDismissed: false });
  });

  it('uses the stored state as it is, without detecting or writing', async () => {
    store.local.set(KEY, { completed: true, spotifyNoticeDismissed: true });
    store.sync = {};
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(store.set).not.toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.showOnboarding).toBe(false);
    expect(result.current.showSpotifyNotice).toBe(false);
    expect(store.set).not.toHaveBeenCalled();
  });

  it('completing onboarding also dismisses the notice', async () => {
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.showOnboarding).toBe(true));
    await act(async () => {
      await result.current.completeOnboarding();
    });
    expect(result.current.showOnboarding).toBe(false);
    expect(result.current.showSpotifyNotice).toBe(false);
    expect(store.local.get(KEY)).toEqual({ completed: true, spotifyNoticeDismissed: true });
  });

  it("dismissing an existing user's notice hides it", async () => {
    store.sync = { general: {} };
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.showSpotifyNotice).toBe(true));
    await act(async () => {
      await result.current.dismissSpotifyNotice();
    });
    expect(result.current.showSpotifyNotice).toBe(false);
    expect(result.current.showOnboarding).toBe(false);
    expect(store.local.get(KEY)).toEqual({ completed: true, spotifyNoticeDismissed: true });
  });

  it('dismissing the notice keeps the rest of the state', async () => {
    store.local.set(KEY, { completed: false, spotifyNoticeDismissed: false });
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.showOnboarding).toBe(true));
    await act(async () => {
      await result.current.dismissSpotifyNotice();
    });
    expect(store.local.get(KEY)).toEqual({ completed: false, spotifyNoticeDismissed: true });
    expect(result.current.showOnboarding).toBe(true);
    expect(result.current.showSpotifyNotice).toBe(false);
  });

  it('dismissing before anything loaded assumes onboarding is done', async () => {
    let release!: () => void;
    store.sync = { general: {} };
    store.gate = new Promise<void>((r) => (release = r));
    const { result } = renderHook(() => useOnboarding());
    // init is parked on its sync read; state is still null.
    await act(async () => {
      await result.current.dismissSpotifyNotice();
    });
    expect(store.set).toHaveBeenLastCalledWith(KEY, { completed: true, spotifyNoticeDismissed: true });
    expect(result.current.showSpotifyNotice).toBe(false);
    expect(result.current.showOnboarding).toBe(false);
    release();
  });
});
