import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  api: {
    fetchNowPlaying: vi.fn(),
    sendPlaybackCommand: vi.fn(),
    sendPlayerAction: vi.fn(),
    fetchProduct: vi.fn(),
    fetchLikedState: vi.fn(),
    setLiked: vi.fn(),
    fetchDevices: vi.fn(),
  },
}));
vi.mock('../useSpotifyAccess', () => ({ useSpotifyAccess: () => ({ source: 'server', player: false }) }));
vi.mock('../../lib/spotify-source', () => ({ deviceSpotify: m.api, spotifyFor: () => m.api }));
vi.mock('../../lib/spotify-player', () => ({ playHere: vi.fn(), playOrPlayHere: vi.fn() }));

import type { NowPlaying, SpotifyTrack } from '../../lib/spotify-api';
import { useSpotify } from '../useSpotify';
import { useSpotifyDevices, useSpotifyLike, useSpotifyProduct } from '../useSpotifyControls';

const track: SpotifyTrack = {
  id: 't1',
  name: 'one',
  artist: 'A',
  album: 'B',
  albumArt: null,
  durationMs: 200_000,
  url: 'u',
};
const now = (over: Partial<NowPlaying> = {}): NowPlaying => ({
  isPlaying: true,
  progressMs: 10_000,
  track,
  volume: 30,
  shuffle: false,
  repeat: 'off',
  deviceName: 'Phone',
  ...over,
});
const ok = <T>(data: T) => ({ ok: true as const, data });
const flush = () => act(async () => {});
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  for (const fn of Object.values(m.api)) fn.mockReset();
  m.api.fetchNowPlaying.mockResolvedValue(ok(now()));
  m.api.sendPlayerAction.mockResolvedValue(ok(null));
});
afterEach(() => vi.useRealTimers());

async function mount() {
  const hook = renderHook(() => useSpotify());
  await flush();
  return hook;
}

describe('value commands', () => {
  it('shows the value at once, sends it, and settles on what Spotify reports', async () => {
    const { result } = await mount();
    m.api.fetchNowPlaying.mockResolvedValue(ok(now({ volume: 80 })));
    await act(async () => void result.current.setVolume(80));
    expect(result.current.volume).toBe(80);
    expect(m.api.sendPlayerAction).toHaveBeenCalledWith({ kind: 'volume', percent: 80 });
    await advance(600);
    expect(result.current.volume).toBe(80);
  });

  it('puts the old value back and reports when Spotify refuses', async () => {
    const { result } = await mount();
    m.api.sendPlayerAction.mockResolvedValue({ ok: false, failure: 'PREMIUM_REQUIRED' });
    await act(async () => void result.current.setShuffle(true));
    expect(result.current.shuffle).toBe(false);
    expect(result.current.problem).toMatchObject({ kind: 'PREMIUM_REQUIRED', source: 'command' });
  });

  it('sends repeat, seek, queue and transfer in the shapes the API expects', async () => {
    const { result } = await mount();
    await act(async () => void result.current.setRepeat('track'));
    await act(async () => void result.current.seek(90_000));
    await act(async () => void result.current.addToQueue());
    await act(async () => void result.current.transfer({ id: 'd2', name: 'Kitchen' }));
    expect(m.api.sendPlayerAction.mock.calls.map((c) => c[0])).toEqual([
      { kind: 'repeat', mode: 'track' },
      { kind: 'seek', ms: 90_000 },
      { kind: 'queue', uri: 'spotify:track:t1' },
      { kind: 'transfer', deviceId: 'd2', play: true },
    ]);
    await advance(4000);
  });

  it('does not poll while a value command is settling', async () => {
    const { result } = await mount();
    m.api.fetchNowPlaying.mockClear();
    await act(async () => void result.current.setVolume(50));
    await advance(300);
    expect(m.api.fetchNowPlaying).not.toHaveBeenCalled();
  });

  it('honours Retry-After on a 429, instead of the fixed minute', async () => {
    const { result } = await mount();
    m.api.sendPlayerAction.mockResolvedValue({ ok: false, failure: 'RATE_LIMITED', retryAfter: 15 });
    await act(async () => void result.current.setVolume(10));
    m.api.fetchNowPlaying.mockClear();
    await advance(10_000);
    expect(m.api.fetchNowPlaying).not.toHaveBeenCalled();
    await advance(10_000);
    expect(m.api.fetchNowPlaying).toHaveBeenCalled();
  });

  it('falls back to a minute when a 429 names no time', async () => {
    const { result } = await mount();
    m.api.sendPlayerAction.mockResolvedValue({ ok: false, failure: 'RATE_LIMITED' });
    await act(async () => void result.current.setVolume(10));
    m.api.fetchNowPlaying.mockClear();
    await advance(40_000);
    expect(m.api.fetchNowPlaying).not.toHaveBeenCalled();
    await advance(25_000);
    expect(m.api.fetchNowPlaying).toHaveBeenCalled();
  });
});

describe('useSpotifyProduct', () => {
  it('reads the plan, and stays unknown when it cannot', async () => {
    m.api.fetchProduct.mockResolvedValue(ok('free'));
    const { result } = renderHook(() => useSpotifyProduct());
    expect(result.current).toBe('unknown');
    await flush();
    expect(result.current).toBe('free');
    m.api.fetchProduct.mockResolvedValue({ ok: false, failure: 'SCOPE_MISSING' });
    const again = renderHook(() => useSpotifyProduct());
    await flush();
    expect(again.result.current).toBe('unknown');
  });
});

describe('useSpotifyLike', () => {
  it('reads the saved state, toggles optimistically and keeps it on success', async () => {
    m.api.fetchLikedState.mockResolvedValue(ok({ t1: false }));
    m.api.setLiked.mockResolvedValue(ok(null));
    const { result } = renderHook(() => useSpotifyLike(track));
    await flush();
    expect(result.current.liked).toBe(false);
    act(() => result.current.toggle());
    expect(result.current.liked).toBe(true);
    await flush();
    expect(m.api.setLiked).toHaveBeenCalledWith('t1', true);
    expect(result.current.liked).toBe(true);
  });

  it('undoes the toggle and asks for a reconnect on SCOPE_MISSING', async () => {
    m.api.fetchLikedState.mockResolvedValue(ok({ t1: false }));
    m.api.setLiked.mockResolvedValue({ ok: false, failure: 'SCOPE_MISSING' });
    const { result } = renderHook(() => useSpotifyLike(track));
    await flush();
    act(() => result.current.toggle());
    await flush();
    expect(result.current.liked).toBe(false);
    expect(result.current.needsReconnect).toBe(true);
    expect(result.current.failure).toBeNull();
  });

  it('reports other failures and undoes the toggle', async () => {
    m.api.fetchLikedState.mockResolvedValue(ok({ t1: true }));
    m.api.setLiked.mockResolvedValue({ ok: false, failure: 'NETWORK' });
    const { result } = renderHook(() => useSpotifyLike(track));
    await flush();
    act(() => result.current.toggle());
    await flush();
    expect(m.api.setLiked).toHaveBeenCalledWith('t1', false);
    expect(result.current).toMatchObject({ liked: true, failure: 'NETWORK' });
  });

  it('needs a reconnect when even reading the state lacks the scope; local files are skipped', async () => {
    m.api.fetchLikedState.mockResolvedValue({ ok: false, failure: 'SCOPE_MISSING' });
    const { result } = renderHook(() => useSpotifyLike(track));
    await flush();
    expect(result.current.needsReconnect).toBe(true);
    m.api.fetchLikedState.mockClear();
    renderHook(() => useSpotifyLike({ ...track, id: null }));
    await flush();
    expect(m.api.fetchLikedState).not.toHaveBeenCalled();
  });
});

describe('useSpotifyDevices', () => {
  it('reads only while open', async () => {
    const device = { id: 'a', name: 'Phone', type: 'Smartphone', isActive: true, volume: 5, isRestricted: false };
    m.api.fetchDevices.mockResolvedValue(ok([device]));
    const { result, rerender } = renderHook(({ open }) => useSpotifyDevices(open), { initialProps: { open: false } });
    await flush();
    expect(m.api.fetchDevices).not.toHaveBeenCalled();
    rerender({ open: true });
    expect(result.current.status).toBe('loading');
    await flush();
    expect(result.current).toEqual({ devices: [device], status: 'ready' });
  });

  it('carries a failure as the status', async () => {
    m.api.fetchDevices.mockResolvedValue({ ok: false, failure: 'NETWORK' });
    const { result } = renderHook(() => useSpotifyDevices(true));
    await flush();
    expect(result.current).toEqual({ devices: [], status: 'NETWORK' });
  });
});
