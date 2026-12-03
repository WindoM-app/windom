import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const server = { fetchMyShelf: vi.fn(), fetchLiked: vi.fn(), playContext: vi.fn() };
  const device = { fetchMyShelf: vi.fn(), fetchLiked: vi.fn(), playContext: vi.fn() };
  return {
    server,
    device,
    access: { source: 'server' as 'server' | 'device' | null, player: false },
    saveEmbedItem: vi.fn(),
    removeEmbedItem: vi.fn(),
    playInWindom: vi.fn(),
    lookUpPlaylist: vi.fn(),
  };
});
vi.mock('../useSpotifyAccess', () => ({ useSpotifyAccess: () => m.access }));
vi.mock('../../lib/spotify-source', () => ({
  deviceSpotify: m.device,
  spotifyFor: (s: string) => (s === 'device' ? m.device : m.server),
}));
vi.mock('../../lib/spotify-embed', () => ({ saveEmbedItem: m.saveEmbedItem, removeEmbedItem: m.removeEmbedItem }));
vi.mock('../../lib/spotify-player', () => ({ playInWindom: m.playInWindom }));
vi.mock('../../lib/spotify-playlist-info', () => ({ lookUpPlaylist: m.lookUpPlaylist }));

import { SPOTIFY_FAILURES } from '../../lib/spotify-api';
import { SPOTIFY_EVENT } from '../../lib/settings-events';
import { useMyMusic, usePlayMine, usePlayPlaylist, usePlaylistInfo, useSpotifyLibraryOpen } from '../useSpotifyLibrary';

const ok = <T>(data: T) => ({ ok: true as const, data });
const item = (id: string) => ({ id, uri: `spotify:playlist:${id}`, name: id, image: null, by: '', tracks: 1 });
const flush = () => act(async () => {});

let changed: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
  m.access.source = 'server';
  m.access.player = false;
  for (const fn of [...Object.values(m.server), ...Object.values(m.device)]) fn.mockReset();
  m.saveEmbedItem.mockReset().mockResolvedValue(undefined);
  m.removeEmbedItem.mockReset().mockResolvedValue(undefined);
  m.playInWindom.mockReset().mockResolvedValue(ok(null));
  m.lookUpPlaylist.mockReset();
  changed = vi.fn<() => void>();
  document.addEventListener(SPOTIFY_EVENT.CHANGED, changed);
});
afterEach(() => {
  document.removeEventListener(SPOTIFY_EVENT.CHANGED, changed);
  vi.unstubAllGlobals();
});

describe('useSpotifyLibraryOpen', () => {
  it('opens on the event and closes on request', () => {
    const { result, unmount } = renderHook(() => useSpotifyLibraryOpen());
    expect(result.current.open).toBe(false);
    act(() => {
      document.dispatchEvent(new Event(SPOTIFY_EVENT.OPEN_LIBRARY));
    });
    expect(result.current.open).toBe(true);
    act(() => result.current.close());
    expect(result.current.open).toBe(false);
    unmount();
    document.dispatchEvent(new Event(SPOTIFY_EVENT.OPEN_LIBRARY));
  });
});

describe('usePlayPlaylist', () => {
  it('shows the embed when WindoM does not play itself', async () => {
    const onStarted = vi.fn();
    const { result } = renderHook(() => usePlayPlaylist(onStarted));
    expect(result.current.inWindom).toBe(false);
    await act(() => result.current.play('p1'));
    expect(m.saveEmbedItem).toHaveBeenCalledWith({ type: 'playlist', id: 'p1' });
    expect(m.playInWindom).not.toHaveBeenCalled();
    expect(onStarted).toHaveBeenCalledTimes(1);
  });

  it('needs the device sign-in as well as the player to play inside WindoM', () => {
    m.access.player = true;
    expect(renderHook(() => usePlayPlaylist(vi.fn())).result.current.inWindom).toBe(false);
    m.access.source = 'device';
    expect(renderHook(() => usePlayPlaylist(vi.fn())).result.current.inWindom).toBe(true);
  });

  it('plays inside WindoM, removes the embed and tells the page', async () => {
    m.access = { source: 'device', player: true };
    const onStarted = vi.fn();
    let finish!: (v: unknown) => void;
    m.playInWindom.mockReturnValue(new Promise((r) => (finish = r)));
    const { result } = renderHook(() => usePlayPlaylist(onStarted));
    let first!: Promise<void>;
    act(() => {
      first = result.current.play('p1') as Promise<void>;
    });
    expect(result.current.starting).toBe('p1');
    // A second click while starting is ignored.
    await act(() => result.current.play('p2'));
    expect(m.playInWindom).toHaveBeenCalledTimes(1);
    expect(m.playInWindom).toHaveBeenCalledWith(m.device, 'spotify:playlist:p1');
    await act(async () => {
      finish(ok(null));
      await first;
    });
    expect(result.current.starting).toBeNull();
    expect(m.removeEmbedItem).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(m.saveEmbedItem).not.toHaveBeenCalled();
  });

  it('shows why a playlist did not start, and clears it on the next try', async () => {
    m.access = { source: 'device', player: true };
    const onStarted = vi.fn();
    m.playInWindom.mockResolvedValueOnce({ ok: false, failure: 'PREMIUM_REQUIRED' });
    const { result } = renderHook(() => usePlayPlaylist(onStarted));
    await act(() => result.current.play('p1'));
    expect(result.current.problem).toEqual({ id: 'p1', message: SPOTIFY_FAILURES.PREMIUM_REQUIRED.long });
    expect(m.removeEmbedItem).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(onStarted).not.toHaveBeenCalled();
    await act(() => result.current.play('p1'));
    expect(result.current.problem).toBeNull();
    expect(onStarted).toHaveBeenCalledTimes(1);
  });
});

describe('usePlaylistInfo', () => {
  it('looks up at once without IntersectionObserver', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    m.lookUpPlaylist.mockResolvedValue({ name: 'Mix' });
    const { result } = renderHook(() => usePlaylistInfo('p1'));
    await flush();
    expect(m.lookUpPlaylist).toHaveBeenCalledWith('p1');
    expect(result.current.info).toEqual({ name: 'Mix' });
  });

  it('drops an answer that arrives after unmount', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    let answer!: (v: unknown) => void;
    m.lookUpPlaylist.mockReturnValue(new Promise((r) => (answer = r)));
    const { result, unmount } = renderHook(() => usePlaylistInfo('p1'));
    unmount();
    await act(async () => answer({ name: 'late' }));
    expect(result.current.info).toBeNull();
  });

  it('waits for the card to come near the screen when it can watch for that', async () => {
    const instances: Array<{
      callback: (entries: Array<{ isIntersecting: boolean }>) => void;
      options: unknown;
      observe: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        constructor(
          public callback: (entries: Array<{ isIntersecting: boolean }>) => void,
          public options: unknown,
        ) {
          instances.push(this);
        }
      },
    );
    m.lookUpPlaylist.mockResolvedValue({ name: 'Mix' });
    const node = document.createElement('li');
    const { result, unmount } = renderHook(() => {
      const info = usePlaylistInfo('p1');
      (info.ref as { current: HTMLLIElement | null }).current ??= node;
      return info;
    });
    // The ref is set during the first render, before the effect runs.
    const [observer] = instances;
    expect(observer.options).toEqual({ rootMargin: '200px' });
    expect(observer.observe).toHaveBeenCalledWith(node);
    expect(m.lookUpPlaylist).not.toHaveBeenCalled();

    observer.callback([{ isIntersecting: false }]);
    expect(m.lookUpPlaylist).not.toHaveBeenCalled();
    expect(observer.disconnect).not.toHaveBeenCalled();

    await act(async () => observer.callback([{ isIntersecting: false }, { isIntersecting: true }]));
    expect(observer.disconnect).toHaveBeenCalledTimes(1);
    expect(m.lookUpPlaylist).toHaveBeenCalledTimes(1);
    expect(result.current.info).toEqual({ name: 'Mix' });
    unmount();
    expect(observer.disconnect).toHaveBeenCalledTimes(2);
  });
});

describe('useMyMusic', () => {
  it('loads nothing until active, then the first page of each shelf and Liked Songs once', async () => {
    m.server.fetchLiked.mockResolvedValue(ok({ uri: 'u', total: 3, image: null }));
    m.server.fetchMyShelf.mockImplementation(async (shelf: string) =>
      ok({ items: [item(`${shelf}-1`)], next: 24, total: 30 }),
    );
    const { result, rerender } = renderHook(({ active }) => useMyMusic(active), { initialProps: { active: false } });
    await flush();
    expect(m.server.fetchLiked).not.toHaveBeenCalled();
    expect(result.current.signedIn).toBe(true);
    expect(result.current.shelves.playlists).toEqual({ items: [], next: 0, total: 0, loading: false, failure: null });

    rerender({ active: true });
    expect(result.current.liked.loading).toBe(true);
    expect(result.current.shelves.playlists.loading).toBe(true);
    await flush();
    expect(m.server.fetchMyShelf.mock.calls).toEqual([
      ['playlists', 0],
      ['albums', 0],
    ]);
    expect(result.current.liked).toEqual({ data: { uri: 'u', total: 3, image: null }, failure: null, loading: false });
    expect(result.current.shelves.albums).toEqual({
      items: [item('albums-1')],
      next: 24,
      total: 30,
      loading: false,
      failure: null,
    });
    expect(result.current.scopeMissing).toBe(false);

    rerender({ active: false });
    rerender({ active: true });
    await flush();
    expect(m.server.fetchLiked).toHaveBeenCalledTimes(1);
  });

  it('appends the next page, and stops at the end', async () => {
    m.server.fetchLiked.mockResolvedValue(ok({ uri: 'u', total: 0, image: null }));
    m.server.fetchMyShelf
      .mockResolvedValueOnce(ok({ items: [item('a')], next: 1, total: 2 }))
      .mockResolvedValueOnce(ok({ items: [], next: null, total: 0 }))
      .mockResolvedValueOnce(ok({ items: [item('b')], next: null, total: 2 }));
    const { result } = renderHook(() => useMyMusic(true));
    await flush();
    await act(() => result.current.loadMore('playlists'));
    expect(m.server.fetchMyShelf).toHaveBeenLastCalledWith('playlists', 1);
    expect(result.current.shelves.playlists).toMatchObject({ items: [item('a'), item('b')], next: null, total: 2 });
    await act(() => result.current.loadMore('playlists'));
    await act(() => result.current.loadMore('albums'));
    expect(m.server.fetchMyShelf).toHaveBeenCalledTimes(3);
  });

  it('loads one page of a shelf at a time', async () => {
    m.server.fetchLiked.mockResolvedValue(ok({ uri: 'u', total: 0, image: null }));
    let finish!: (v: unknown) => void;
    m.server.fetchMyShelf.mockReturnValue(new Promise((r) => (finish = r)));
    const { result } = renderHook(() => useMyMusic(true));
    await flush();
    await act(() => result.current.loadMore('playlists'));
    expect(m.server.fetchMyShelf).toHaveBeenCalledTimes(2);
    await act(async () => finish(ok({ items: [], next: null, total: 0 })));
  });

  it('keeps what it had and says why a page failed; a missing scope is one message', async () => {
    m.server.fetchLiked.mockResolvedValue({ ok: false, failure: 'NETWORK' });
    m.server.fetchMyShelf
      .mockResolvedValueOnce({ ok: false, failure: 'RATE_LIMITED' })
      .mockResolvedValueOnce({ ok: false, failure: 'SCOPE_MISSING' })
      .mockResolvedValueOnce(ok({ items: [item('a')], next: null, total: 1 }));
    const { result } = renderHook(() => useMyMusic(true));
    await flush();
    expect(result.current.liked).toEqual({ data: null, failure: 'NETWORK', loading: false });
    expect(result.current.shelves.playlists).toMatchObject({ loading: false, failure: 'RATE_LIMITED', next: 0 });
    expect(result.current.shelves.albums.failure).toBe('SCOPE_MISSING');
    expect(result.current.scopeMissing).toBe(true);
    await act(() => result.current.loadMore('playlists'));
    expect(result.current.shelves.playlists).toMatchObject({ failure: null, items: [item('a')] });
  });

  it.each(['liked', 'playlists'])('a missing scope on %s alone counts', async (where) => {
    m.server.fetchLiked.mockResolvedValue(
      where === 'liked' ? { ok: false, failure: 'SCOPE_MISSING' } : ok({ uri: 'u', total: 0, image: null }),
    );
    m.server.fetchMyShelf.mockImplementation(async (shelf: string) =>
      shelf === where ? { ok: false, failure: 'SCOPE_MISSING' } : ok({ items: [], next: null, total: 0 }),
    );
    const { result } = renderHook(() => useMyMusic(true));
    await flush();
    expect(result.current.scopeMissing).toBe(true);
  });

  it('does nothing without a connection', async () => {
    m.access.source = null;
    const { result } = renderHook(() => useMyMusic(true));
    await flush();
    await act(() => result.current.loadMore('albums'));
    expect(result.current.signedIn).toBe(false);
    expect(m.server.fetchMyShelf).not.toHaveBeenCalled();
    expect(m.server.fetchLiked).not.toHaveBeenCalled();
    expect(result.current.liked.loading).toBe(false);
  });

  it('reads through the device sign-in when there is one', async () => {
    m.access.source = 'device';
    m.device.fetchLiked.mockResolvedValue(ok({ uri: 'u', total: 0, image: null }));
    m.device.fetchMyShelf.mockResolvedValue(ok({ items: [], next: null, total: 0 }));
    renderHook(() => useMyMusic(true));
    await flush();
    expect(m.device.fetchMyShelf).toHaveBeenCalledTimes(2);
    expect(m.server.fetchMyShelf).not.toHaveBeenCalled();
  });
});

describe('usePlayMine', () => {
  it('plays on the device in use through the connection', async () => {
    const onStarted = vi.fn();
    m.server.playContext.mockResolvedValue(ok(null));
    const { result } = renderHook(() => usePlayMine(onStarted));
    expect(result.current.inWindom).toBe(false);
    await act(() => result.current.play('spotify:album:a'));
    expect(m.server.playContext).toHaveBeenCalledWith('spotify:album:a');
    expect(m.playInWindom).not.toHaveBeenCalled();
    expect(m.removeEmbedItem).not.toHaveBeenCalled();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(result.current.starting).toBeNull();
  });

  it('plays inside WindoM and removes the embed', async () => {
    m.access = { source: 'device', player: true };
    const { result } = renderHook(() => usePlayMine(vi.fn()));
    expect(result.current.inWindom).toBe(true);
    await act(() => result.current.play('spotify:user:u:collection'));
    expect(m.playInWindom).toHaveBeenCalledWith(m.device, 'spotify:user:u:collection');
    expect(m.device.playContext).not.toHaveBeenCalled();
    expect(m.removeEmbedItem).toHaveBeenCalledTimes(1);
  });

  it('a device sign-in without the player plays on the device in use', async () => {
    m.access = { source: 'device', player: false };
    m.device.playContext.mockResolvedValue(ok(null));
    const { result } = renderHook(() => usePlayMine(vi.fn()));
    await act(() => result.current.play('spotify:album:a'));
    expect(m.device.playContext).toHaveBeenCalledWith('spotify:album:a');
  });

  it('shows a failure and does not start', async () => {
    const onStarted = vi.fn();
    m.server.playContext.mockResolvedValue({ ok: false, failure: 'NO_DEVICE' });
    const { result } = renderHook(() => usePlayMine(onStarted));
    await act(() => result.current.play('spotify:album:a'));
    expect(result.current.problem).toEqual({ uri: 'spotify:album:a', message: SPOTIFY_FAILURES.NO_DEVICE.long });
    expect(changed).not.toHaveBeenCalled();
    expect(onStarted).not.toHaveBeenCalled();
    m.server.playContext.mockResolvedValue(ok(null));
    await act(() => result.current.play('spotify:album:a'));
    expect(result.current.problem).toBeNull();
  });

  it('one play at a time, and none without a connection', async () => {
    let finish!: (v: unknown) => void;
    m.server.playContext.mockReturnValue(new Promise((r) => (finish = r)));
    const { result } = renderHook(() => usePlayMine(vi.fn()));
    let first!: Promise<void>;
    act(() => {
      first = result.current.play('a') as Promise<void>;
    });
    expect(result.current.starting).toBe('a');
    await act(() => result.current.play('b'));
    expect(m.server.playContext).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(ok(null));
      await first;
    });

    m.access.source = null;
    const none = renderHook(() => usePlayMine(vi.fn()));
    await act(() => none.result.current.play('c'));
    expect(m.server.playContext).toHaveBeenCalledTimes(1);
    expect(none.result.current.starting).toBeNull();
  });

  it('the player setting alone, with the account link, does not play inside WindoM', async () => {
    m.access = { source: 'server', player: true };
    m.server.playContext.mockResolvedValue(ok(null));
    const { result } = renderHook(() => usePlayMine(vi.fn()));
    expect(result.current.inWindom).toBe(false);
    await act(() => result.current.play('spotify:album:a'));
    expect(m.playInWindom).not.toHaveBeenCalled();
    expect(m.server.playContext).toHaveBeenCalledWith('spotify:album:a');
  });
});

describe('usePlaylistInfo, changing cards', () => {
  it('keeps the answer for the playlist now shown, not a late one for the last', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    let first!: (v: unknown) => void;
    m.lookUpPlaylist.mockReturnValueOnce(new Promise((r) => (first = r))).mockResolvedValueOnce({ name: 'Second' });
    const { result, rerender } = renderHook(({ id }) => usePlaylistInfo(id), { initialProps: { id: 'p1' } });
    rerender({ id: 'p2' });
    await flush();
    await act(async () => first({ name: 'First' }));
    expect(result.current.info).toEqual({ name: 'Second' });
  });
});
