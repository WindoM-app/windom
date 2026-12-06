import { act, render, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const api = () => ({ fetchNowPlaying: vi.fn(), sendPlaybackCommand: vi.fn(), fetchTopTracks: vi.fn() });
  return {
    server: api(),
    device: api(),
    access: { source: 'server' as 'server' | 'device' | null, player: false },
    playHere: vi.fn(),
    playOrPlayHere: vi.fn(),
    openSpotifyWebPlayer: vi.fn(),
  };
});
vi.mock('../useSpotifyAccess', () => ({ useSpotifyAccess: () => m.access }));
vi.mock('../../lib/spotify-source', () => ({
  deviceSpotify: m.device,
  spotifyFor: (s: string) => (s === 'device' ? m.device : m.server),
}));
vi.mock('../../lib/spotify-player', () => ({ playHere: m.playHere, playOrPlayHere: m.playOrPlayHere }));
vi.mock('../../lib/spotify-api', async (original) => ({
  ...(await original<typeof SpotifyApi>()),
  openSpotifyWebPlayer: m.openSpotifyWebPlayer,
}));

import { SPOTIFY_EVENT } from '../../lib/settings-events';
import type * as SpotifyApi from '../../lib/spotify-api';
import type { NowPlaying, SpotifyTrack } from '../../lib/spotify-api';
import { SpotifyPlaybackProvider, useSpotify, useSpotifyTopTracks } from '../useSpotify';

const track = (name: string, durationMs = 200_000): SpotifyTrack => ({
  name,
  artist: 'A',
  album: 'B',
  albumArt: null,
  durationMs,
  url: `https://open.spotify.com/track/${name}`,
});
const now = (over: Partial<NowPlaying> = {}): NowPlaying => ({
  isPlaying: false,
  progressMs: 0,
  track: track('one'),
  volume: null,
  shuffle: false,
  repeat: 'off',
  deviceName: null,
  ...over,
});
const ok = <T>(data: T) => ({ ok: true as const, data });
const fail = (failure: string) => ({ ok: false as const, failure });

const api = m.server;
const flush = () => act(async () => {});
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function mount() {
  const hook = renderHook(() => useSpotify());
  await flush();
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers();
  m.access.source = 'server';
  m.access.player = false;
  for (const fn of [...Object.values(m.server), ...Object.values(m.device)]) fn.mockReset();
  api.fetchNowPlaying.mockResolvedValue(ok(now()));
  api.sendPlaybackCommand.mockResolvedValue(ok(null));
  m.playHere.mockReset().mockResolvedValue(ok(null));
  m.playOrPlayHere.mockReset().mockResolvedValue(ok(null));
  m.openSpotifyWebPlayer.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
});

describe('polling', () => {
  it('does nothing without a connection', async () => {
    m.access.source = null;
    const { result } = await mount();
    await advance(30_000);
    expect(api.fetchNowPlaying).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ spotifyConnected: false, isPlaying: false, progressMs: 0, track: null });
    expect(result.current.problem).toBeNull();
    expect(result.current.busy).toBe(false);
  });

  it('reads at once and then every ten seconds, through the source in use', async () => {
    const { result } = await mount();
    expect(result.current).toMatchObject({ spotifyConnected: true, player: false, track: track('one') });
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    await advance(9_999);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    expect(m.device.fetchNowPlaying).not.toHaveBeenCalled();
  });

  it('uses the device client for a device sign-in', async () => {
    m.access.source = 'device';
    m.device.fetchNowPlaying.mockResolvedValue(ok(now()));
    await mount();
    expect(m.device.fetchNowPlaying).toHaveBeenCalledTimes(1);
    expect(api.fetchNowPlaying).not.toHaveBeenCalled();
  });

  it('keeps the last track after a failed read but stops it advancing, and a good read clears the problem', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ isPlaying: true }))).mockResolvedValueOnce(fail('NETWORK'));
    const { result } = await mount();
    expect(result.current.isPlaying).toBe(true);
    await advance(10_000);
    expect(result.current).toMatchObject({ isPlaying: false, track: track('one') });
    expect(result.current.problem).toEqual({ kind: 'NETWORK', source: 'poll' });
    await advance(10_000);
    expect(result.current.problem).toBeNull();
  });

  it('rests for a minute after Spotify says it is busy', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(fail('RATE_LIMITED'));
    const { result } = await mount();
    expect(result.current.problem).toEqual({ kind: 'RATE_LIMITED', source: 'poll' });
    await advance(50_000);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    await advance(10_000);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
  });

  it('asks only once while a read is under way', async () => {
    let answer!: (v: unknown) => void;
    api.fetchNowPlaying.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const { result } = await mount();
    await advance(5_000);
    act(() => result.current.refreshIfStale());
    await flush();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    await act(async () => answer(ok(now())));
  });

  it('refreshes before the user looks only when the last read is stale', async () => {
    const { result } = await mount();
    await advance(3_000);
    act(() => result.current.refreshIfStale());
    await flush();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    await advance(1);
    act(() => result.current.refreshIfStale());
    await flush();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
  });

  it('refreshes a stale view when the tab is shown again, not when it is hidden', async () => {
    await mount();
    await advance(5_000);
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
  });

  it('looks again shortly after the library starts something', async () => {
    await mount();
    act(() => {
      document.dispatchEvent(new Event(SPOTIFY_EVENT.CHANGED));
    });
    await advance(499);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
  });

  it('stops everything and forgets the state on unmount', async () => {
    const { unmount } = await mount();
    act(() => {
      document.dispatchEvent(new Event(SPOTIFY_EVENT.CHANGED));
    });
    unmount();
    await advance(60_000);
    document.dispatchEvent(new Event(SPOTIFY_EVENT.CHANGED));
    document.dispatchEvent(new Event('visibilitychange'));
    await advance(60_000);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
  });

  it('resets when the connection goes away', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(fail('API_ERROR'));
    const { result, rerender } = await mount();
    expect(result.current.problem).not.toBeNull();
    m.access.source = null;
    rerender();
    await flush();
    expect(result.current).toMatchObject({ track: null, isPlaying: false, problem: null, busy: false });
  });
});

describe('progress', () => {
  it('counts up each second while playing, and looks again when the track ends', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(
      ok(now({ isPlaying: true, progressMs: 7_000, track: track('one', 10_000) })),
    );
    const { result } = await mount();
    api.fetchNowPlaying.mockReturnValue(new Promise(() => {}));
    await advance(1_000);
    expect(result.current.progressMs).toBe(8_000);
    await advance(1_000);
    expect(result.current.progressMs).toBe(9_000);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    await advance(1_000);
    expect(result.current.progressMs).toBe(10_000);
    // The end was reached: a read without waiting for the poll.
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    await advance(1_000);
    // Never past the end.
    expect(result.current.progressMs).toBe(10_000);
  });

  it('does not count while paused or without a length', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ isPlaying: false, progressMs: 5 })));
    const paused = await mount();
    await advance(3_000);
    expect(paused.result.current.progressMs).toBe(5);
    paused.unmount();

    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ isPlaying: true, progressMs: 5, track: track('x', 0) })));
    const endless = await mount();
    await advance(3_000);
    expect(endless.result.current.progressMs).toBe(5);
  });
});

describe('control', () => {
  it('sends a command, is busy meanwhile, and shows what Spotify confirms', async () => {
    const { result } = await mount();
    let answer!: (v: unknown) => void;
    api.sendPlaybackCommand.mockReturnValueOnce(new Promise((r) => (answer = r)));
    let done!: Promise<void>;
    act(() => {
      done = result.current.control('next');
    });
    expect(result.current.busy).toBe(true);
    // A second click while the first is out is ignored.
    await act(() => result.current.control('previous'));
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(1);
    expect(api.sendPlaybackCommand).toHaveBeenCalledWith('next');

    api.fetchNowPlaying.mockResolvedValue(ok(now({ track: track('two') })));
    await act(async () => answer(ok(null)));
    expect(result.current.busy).toBe(false);
    await advance(499);
    expect(result.current.track?.name).toBe('one');
    await advance(1);
    await act(() => done);
    expect(result.current.track?.name).toBe('two');
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    expect(result.current.problem).toBeNull();
  });

  it('keeps asking until Spotify shows the change, and a poll cannot undo the click meanwhile', async () => {
    const { result } = await mount();
    const done = result.current.control('next');
    api.fetchNowPlaying.mockResolvedValue(ok(now()));
    await advance(500);
    await advance(1_000);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(3);
    api.fetchNowPlaying.mockResolvedValue(ok(now({ track: track('two') })));
    await advance(2_000);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(4);
    expect(result.current.track?.name).toBe('two');
  });

  it('a name change alone counts as a new track', async () => {
    const { result } = await mount();
    const done = result.current.control('next');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ track: { ...track('one'), name: 'renamed' } })));
    await advance(500);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    expect(result.current.track?.name).toBe('renamed');
  });

  it('takes "previous" restarting the same track as done', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ progressMs: 60_000 })));
    const { result } = await mount();
    const done = result.current.control('previous');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ progressMs: 100 })));
    await advance(500);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    expect(result.current.progressMs).toBe(100);
  });

  it('"next" with the same track further on is not done yet', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ progressMs: 60_000 })));
    const { result } = await mount();
    const done = result.current.control('next');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ progressMs: 100 })));
    await advance(500);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    await advance(3_000);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(4);
  });

  it('skips a failed confirmation read and tries the next', async () => {
    const { result } = await mount();
    const done = result.current.control('pause');
    api.fetchNowPlaying.mockResolvedValueOnce(fail('NETWORK')).mockResolvedValue(ok(now({ isPlaying: false })));
    await advance(1_500);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(3);
    expect(result.current.problem).toBeNull();
  });

  it('shows play and pause at once', async () => {
    const { result } = await mount();
    api.sendPlaybackCommand.mockReturnValueOnce(new Promise(() => {}));
    act(() => void result.current.control('play'));
    expect(result.current.isPlaying).toBe(true);
  });

  it('shows pause at once', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ isPlaying: true })));
    const { result } = await mount();
    api.sendPlaybackCommand.mockReturnValueOnce(new Promise(() => {}));
    act(() => void result.current.control('pause'));
    expect(result.current.isPlaying).toBe(false);
  });

  it('play accepted but silent says there is no device that plays', async () => {
    const { result } = await mount();
    const done = result.current.control('play');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ isPlaying: false })));
    await advance(3_500);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(4);
    expect(result.current.isPlaying).toBe(false);
    expect(result.current.problem).toEqual({ kind: 'NO_DEVICE', source: 'command', at: Date.now() });
  });

  it('pause that never shows is applied quietly', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ isPlaying: true })));
    const { result } = await mount();
    const done = result.current.control('pause');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ isPlaying: true })));
    await advance(3_500);
    await act(() => done);
    expect(result.current.isPlaying).toBe(true);
    expect(result.current.problem).toBeNull();
  });

  it('puts the screen back and says why when a command fails, then reads again', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ isPlaying: false })));
    const { result } = await mount();
    api.sendPlaybackCommand.mockResolvedValueOnce(fail('PREMIUM_REQUIRED'));
    await act(() => result.current.control('play'));
    expect(result.current.isPlaying).toBe(false);
    expect(result.current.busy).toBe(false);
    expect(result.current.problem).toEqual({ kind: 'PREMIUM_REQUIRED', source: 'command', at: Date.now() });
    expect(m.openSpotifyWebPlayer).not.toHaveBeenCalled();
    await flush();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    // A command problem outlives a good poll for a while.
    expect(result.current.problem?.kind).toBe('PREMIUM_REQUIRED');
    await advance(10_000);
    expect(result.current.problem).toBeNull();
  });

  it('a command problem lasts eight seconds through good polls', async () => {
    const { result } = await mount();
    api.sendPlaybackCommand.mockResolvedValueOnce(fail('RESTRICTED'));
    await act(() => result.current.control('next'));
    await flush();
    const lookAgain = async () => {
      act(() => {
        document.dispatchEvent(new Event(SPOTIFY_EVENT.CHANGED));
      });
      await advance(500);
    };
    await advance(7_000);
    await lookAgain();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(3);
    expect(result.current.problem?.kind).toBe('RESTRICTED');
    await lookAgain();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(4);
    expect(result.current.problem).toBeNull();
  });

  it('a missing device stays reported until something plays', async () => {
    const { result } = await mount();
    api.sendPlaybackCommand.mockResolvedValue(fail('NO_DEVICE'));
    m.openSpotifyWebPlayer.mockRejectedValueOnce(new Error('no tabs'));
    await act(() => result.current.control('next'));
    expect(result.current.problem?.kind).toBe('NO_DEVICE');
    await advance(20_000);
    expect(result.current.problem?.kind).toBe('NO_DEVICE');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ isPlaying: true })));
    await advance(10_000);
    expect(result.current.problem).toBeNull();
  });

  it('opens the web player when nothing can play, and plays once it shows up', async () => {
    const { result } = await mount();
    api.sendPlaybackCommand
      .mockResolvedValueOnce(fail('NO_DEVICE'))
      .mockResolvedValueOnce(fail('NO_DEVICE'))
      .mockResolvedValueOnce(ok(null));
    const done = result.current.control('play');
    await flush();
    expect(m.openSpotifyWebPlayer).toHaveBeenCalledWith({ focus: false });
    expect(result.current.problem).toEqual({ kind: 'starting' });
    await advance(1_499);
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(2);
    await advance(1_500);
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(3);
    expect(result.current.problem).toBeNull();
    api.fetchNowPlaying.mockResolvedValue(ok(now({ isPlaying: true })));
    await advance(500);
    await act(() => done);
  });

  it('stops retrying on another failure, and gives up after ten tries', async () => {
    const { result } = await mount();
    api.sendPlaybackCommand.mockResolvedValueOnce(fail('NO_DEVICE')).mockResolvedValueOnce(fail('FORBIDDEN'));
    const first = result.current.control('play');
    await advance(1_500);
    await act(() => first);
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(2);
    expect(result.current.problem?.kind).toBe('FORBIDDEN');

    api.sendPlaybackCommand.mockReset().mockResolvedValue(fail('NO_DEVICE'));
    const second = result.current.control('play');
    await advance(20_000);
    await act(() => second);
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(11);
    expect(result.current.problem?.kind).toBe('NO_DEVICE');
  });

  it('a web player that cannot open reports no device', async () => {
    const { result } = await mount();
    api.sendPlaybackCommand.mockResolvedValue(fail('NO_DEVICE'));
    m.openSpotifyWebPlayer.mockRejectedValueOnce(new Error('no tabs'));
    await act(() => result.current.control('play'));
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(1);
    expect(result.current.problem?.kind).toBe('NO_DEVICE');
  });

  it('drops a command answer that comes after unmount', async () => {
    const { result, unmount } = await mount();
    api.sendPlaybackCommand.mockResolvedValue(fail('NO_DEVICE'));
    const done = result.current.control('play');
    await flush();
    unmount();
    await advance(20_000);
    await done;
    expect(api.sendPlaybackCommand).toHaveBeenCalledTimes(1);
  });

  it('with the player on, play goes to the player, here when asked', async () => {
    m.access = { source: 'device', player: true };
    m.device.fetchNowPlaying.mockResolvedValue(ok(now({ isPlaying: true })));
    const { result } = await mount();
    expect(result.current.player).toBe(true);
    const first = result.current.control('play');
    await advance(500);
    await act(() => first);
    expect(m.playOrPlayHere).toHaveBeenCalledWith(m.device);
    expect(m.device.sendPlaybackCommand).not.toHaveBeenCalled();

    const second = result.current.control('play', { here: true });
    await advance(500);
    await act(() => second);
    expect(m.playHere).toHaveBeenCalledWith(m.device);

    m.device.sendPlaybackCommand.mockResolvedValue(ok(null));
    m.device.fetchNowPlaying.mockResolvedValue(ok(now({ isPlaying: false })));
    const third = result.current.control('pause');
    await advance(500);
    await act(() => third);
    expect(m.device.sendPlaybackCommand).toHaveBeenCalledWith('pause');
    expect(m.playOrPlayHere).toHaveBeenCalledTimes(1);
  });

  it('opens Spotify in front', async () => {
    const { result } = await mount();
    act(() => result.current.openSpotify());
    expect(m.openSpotifyWebPlayer).toHaveBeenCalledWith({ focus: true });
  });
});

describe('useSpotifyTopTracks', () => {
  it('reads ten top tracks through the source in use', async () => {
    m.device.fetchTopTracks.mockResolvedValue(ok([track('t')]));
    m.access.source = 'device';
    const { result } = renderHook(() => useSpotifyTopTracks());
    await flush();
    expect(m.device.fetchTopTracks).toHaveBeenCalledWith(10);
    expect(result.current.tracks).toEqual([track('t')]);
  });

  it('shows nothing on a failure or without a connection', async () => {
    api.fetchTopTracks.mockResolvedValue(fail('NETWORK'));
    const { result, rerender } = renderHook(() => useSpotifyTopTracks());
    await flush();
    expect(result.current.tracks).toEqual([]);
    m.access.source = null;
    rerender();
    await flush();
    expect(api.fetchTopTracks).toHaveBeenCalledTimes(1);
  });

  it('drops an answer after unmount', async () => {
    let answer!: (v: unknown) => void;
    api.fetchTopTracks.mockReturnValue(new Promise((r) => (answer = r)));
    const { result, unmount } = renderHook(() => useSpotifyTopTracks());
    unmount();
    await act(async () => answer(ok([track('late')])));
    expect(result.current.tracks).toEqual([]);
  });

  it('drops the answer for a source no longer in use', async () => {
    let answer!: (v: unknown) => void;
    api.fetchTopTracks.mockReturnValue(new Promise((r) => (answer = r)));
    m.device.fetchTopTracks.mockResolvedValue(ok([track('device')]));
    const { result, rerender } = renderHook(() => useSpotifyTopTracks());
    m.access.source = 'device';
    rerender();
    await flush();
    await act(async () => answer(ok([track('server')])));
    expect(result.current.tracks).toEqual([track('device')]);
  });
});

describe('details of a command', () => {
  it('a new link alone counts as a new track', async () => {
    const { result } = await mount();
    const done = result.current.control('next');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ track: { ...track('one'), url: 'https://open.spotify.com/x' } })));
    await advance(500);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
  });

  it('a track appearing where there was none counts', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ track: null })));
    const { result } = await mount();
    const done = result.current.control('next');
    api.fetchNowPlaying.mockResolvedValue(ok(now()));
    await advance(500);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    expect(result.current.track?.name).toBe('one');
  });

  it('"previous" at the same position is not done yet', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ progressMs: 100 })));
    const { result } = await mount();
    const done = result.current.control('previous');
    api.fetchNowPlaying.mockResolvedValue(ok(now({ progressMs: 100 })));
    await advance(500);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(2);
    await advance(3_000);
    await act(() => done);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(4);
  });

  it('does not touch the play state for next', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(ok(now({ isPlaying: true })));
    const { result } = await mount();
    api.sendPlaybackCommand.mockReturnValueOnce(new Promise(() => {}));
    act(() => void result.current.control('next'));
    expect(result.current.isPlaying).toBe(true);
  });

  it('clears an earlier problem as soon as a command starts', async () => {
    api.fetchNowPlaying.mockResolvedValueOnce(fail('NETWORK'));
    const { result } = await mount();
    expect(result.current.problem).not.toBeNull();
    api.sendPlaybackCommand.mockReturnValueOnce(new Promise(() => {}));
    act(() => void result.current.control('next'));
    expect(result.current.problem).toBeNull();
  });

  it('shows the screen as it was while the read after a failure is out', async () => {
    const { result } = await mount();
    api.fetchNowPlaying.mockReturnValue(new Promise(() => {}));
    api.sendPlaybackCommand.mockResolvedValueOnce(fail('FORBIDDEN'));
    await act(() => result.current.control('play'));
    expect(result.current.isPlaying).toBe(false);
  });

  it('says the player is starting while it does', async () => {
    m.access = { source: 'device', player: true };
    m.device.fetchNowPlaying.mockResolvedValue(ok(now()));
    const { result } = await mount();
    m.playOrPlayHere.mockReturnValueOnce(new Promise(() => {}));
    act(() => void result.current.control('play'));
    expect(result.current.problem).toEqual({ kind: 'starting' });
  });

  it('does not open the web player for a command answered after unmount', async () => {
    const { result, unmount } = await mount();
    let answer!: (v: unknown) => void;
    api.sendPlaybackCommand.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const done = result.current.control('play');
    unmount();
    await act(async () => {
      answer(fail('NO_DEVICE'));
      await done;
    });
    expect(m.openSpotifyWebPlayer).not.toHaveBeenCalled();
  });
});

describe('SpotifyPlaybackProvider', () => {
  function Consumer() {
    useSpotify();
    return null;
  }

  it('stops polling when the last consumer goes', async () => {
    const tree = (show: boolean) => createElement(SpotifyPlaybackProvider, null, show ? createElement(Consumer) : null);
    const { rerender } = render(tree(true));
    await flush();
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
    rerender(tree(false));
    await flush();
    await advance(30_000);
    expect(api.fetchNowPlaying).toHaveBeenCalledTimes(1);
  });
});
