import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { PhotoRecord } from '../../types/photos';
import { usePhotoHistory } from '../usePhotoHistory';

const NOW = 1_700_000_000_000;

let store: Record<string, unknown>;
const local = chrome.storage.local as unknown as {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
};

function photo(id: string, extra: Partial<PhotoRecord> = {}): PhotoRecord {
  return {
    id,
    imageUrl: `img-${id}`,
    thumbUrl: `thumb-${id}`,
    photographer: `by-${id}`,
    photographerUrl: `url-${id}`,
    timestamp: 1,
    liked: false,
    source: 'unsplash',
    ...extra,
  };
}

/** Records as they may sit in older storage, without a source. */
function legacy(id: string, extra: Partial<PhotoRecord> = {}) {
  const rest: Partial<PhotoRecord> = photo(id, extra);
  delete rest.source;
  return rest as PhotoRecord;
}

/** What addPhoto takes: a record without timestamp, liked or source. */
function input(id: string, extra: Partial<PhotoRecord> = {}) {
  const p = photo(id, extra);
  return {
    id: p.id,
    imageUrl: p.imageUrl,
    thumbUrl: p.thumbUrl,
    photographer: p.photographer,
    photographerUrl: p.photographerUrl,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  store = {};
  local.get.mockImplementation(async (keys: string[]) => {
    const out: Record<string, unknown> = {};
    for (const k of keys) if (k in store) out[k] = store[k];
    return out;
  });
  local.set.mockImplementation(async (items: Record<string, unknown>) => {
    Object.assign(store, items);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function mount() {
  const hook = renderHook(() => usePhotoHistory());
  await waitFor(() => expect(local.get).toHaveBeenCalledTimes(3));
  await act(async () => {});
  return hook;
}

describe('usePhotoHistory - load', () => {
  it('starts empty when storage is empty', async () => {
    const first = renderHook(() => usePhotoHistory());
    expect(first.result.current.unsplashHistory).toEqual([]);
    expect(first.result.current.localHistory).toEqual([]);
    expect(first.result.current.liked).toEqual([]);
    first.unmount();
    await act(async () => {});
    local.get.mockClear();
    const { result } = await mount();
    expect(result.current.unsplashHistory).toEqual([]);
    expect(result.current.localHistory).toEqual([]);
    expect(result.current.liked).toEqual([]);
  });

  it('reads the three lists and fills in a missing source', async () => {
    store.photoHistory = [legacy('a'), photo('b', { source: 'bundled' })];
    store.localPhotos = [photo('l1', { source: 'unsplash' }), legacy('l2')];
    store.likedPhotos = [legacy('c', { liked: true }), photo('d', { source: 'local', liked: true })];
    const { result } = await mount();
    expect(local.get).toHaveBeenCalledWith(['photoHistory']);
    expect(local.get).toHaveBeenCalledWith(['localPhotos']);
    expect(local.get).toHaveBeenCalledWith(['likedPhotos']);
    expect(result.current.unsplashHistory).toEqual([photo('a'), photo('b', { source: 'bundled' })]);
    expect(result.current.localHistory).toEqual([photo('l1', { source: 'local' }), photo('l2', { source: 'local' })]);
    expect(result.current.liked).toEqual([photo('c', { liked: true }), photo('d', { source: 'local', liked: true })]);
  });

  it('returns the same object across renders when nothing changed', async () => {
    const { result, rerender } = await mount();
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe('usePhotoHistory - addPhoto', () => {
  it('prepends a new record, dedupes by id and writes the history', async () => {
    store.photoHistory = [photo('a'), photo('b')];
    const { result } = await mount();
    act(() => result.current.addPhoto(input('b', { imageUrl: 'new' })));
    const expected = [photo('b', { imageUrl: 'new', timestamp: NOW }), photo('a')];
    expect(result.current.unsplashHistory).toEqual(expected);
    await waitFor(() => expect(store.photoHistory).toEqual(expected));
  });

  it('keeps at most 50 records', async () => {
    store.photoHistory = Array.from({ length: 50 }, (_, i) => photo(`p${i}`));
    const { result } = await mount();
    act(() => result.current.addPhoto(input('new')));
    expect(result.current.unsplashHistory).toHaveLength(50);
    expect(result.current.unsplashHistory[0].id).toBe('new');
    expect(result.current.unsplashHistory[49].id).toBe('p48');
  });
});

describe('usePhotoHistory - addLocalPhoto', () => {
  it('stores the full image apart and a thumbnail record in the list', async () => {
    const { result } = await mount();
    act(() => result.current.addLocalPhoto('data:full', 'data:thumb', 'me.jpg'));
    const record: PhotoRecord = {
      id: `local-${NOW}`,
      imageUrl: 'data:thumb',
      thumbUrl: 'data:thumb',
      photographer: 'me.jpg',
      photographerUrl: '',
      timestamp: NOW,
      liked: false,
      source: 'local',
    };
    expect(result.current.localHistory).toEqual([record]);
    await waitFor(() => expect(store.localPhotos).toEqual([record]));
    expect(store[`localPhoto-local-${NOW}`]).toBe('data:full');
  });

  it('keeps five and clears the evicted photo image', async () => {
    store.localPhotos = ['l1', 'l2', 'l3', 'l4', 'l5'].map((id) => photo(id, { source: 'local' }));
    for (const id of ['l1', 'l2', 'l3', 'l4', 'l5']) store[`localPhoto-${id}`] = `full-${id}`;
    const { result } = await mount();
    act(() => result.current.addLocalPhoto('data:full', 'data:thumb', 'x.png'));
    expect(result.current.localHistory.map((p) => p.id)).toEqual([`local-${NOW}`, 'l1', 'l2', 'l3', 'l4']);
    await waitFor(() => expect(store['localPhoto-l5']).toBeNull());
    expect(store['localPhoto-l4']).toBe('full-l4');
  });

  it('clears nothing while under the limit', async () => {
    store.localPhotos = ['l1', 'l2', 'l3', 'l4'].map((id) => photo(id, { source: 'local' }));
    const { result } = await mount();
    local.set.mockClear();
    act(() => result.current.addLocalPhoto('data:full', 'data:thumb', 'x.png'));
    expect(result.current.localHistory).toHaveLength(5);
    await waitFor(() => expect(store.localPhotos).toHaveLength(5));
    const nullWrites = local.set.mock.calls.filter(([items]) => Object.values(items).includes(null));
    expect(nullWrites).toEqual([]);
  });
});

describe('usePhotoHistory - toggleLike', () => {
  it('returns false and writes nothing for an unknown id', async () => {
    const { result } = await mount();
    local.set.mockClear();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.toggleLike('nope');
    });
    expect(ok).toBe(false);
    expect(local.set).not.toHaveBeenCalled();
  });

  it('likes an Unsplash photo, then unlikes it', async () => {
    store.photoHistory = [photo('a'), photo('b')];
    const { result } = await mount();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.toggleLike('b');
    });
    expect(ok).toBe(true);
    const likedB = photo('b', { liked: true });
    expect(result.current.unsplashHistory).toEqual([photo('a'), likedB]);
    expect(result.current.liked).toEqual([likedB]);
    expect(store.photoHistory).toEqual([photo('a'), likedB]);
    expect(store.likedPhotos).toEqual([likedB]);
    expect(store.localPhotos).toBeUndefined();

    // Called again straight away: works from the latest lists, not a stale render.
    await act(async () => {
      ok = await result.current.toggleLike('b');
    });
    expect(ok).toBe(true);
    expect(result.current.unsplashHistory).toEqual([photo('a'), photo('b')]);
    expect(result.current.liked).toEqual([]);
    expect(store.likedPhotos).toEqual([]);
  });

  it('puts a newly liked photo first in the liked list', async () => {
    store.photoHistory = [photo('a')];
    store.likedPhotos = [photo('z', { liked: true })];
    const { result } = await mount();
    await act(async () => {
      await result.current.toggleLike('a');
    });
    expect(result.current.liked.map((p) => p.id)).toEqual(['a', 'z']);
  });

  it('likes a local photo and writes the local list', async () => {
    store.localPhotos = [photo('l1', { source: 'local' })];
    const { result } = await mount();
    await act(async () => {
      await result.current.toggleLike('l1');
    });
    const liked = photo('l1', { source: 'local', liked: true });
    expect(result.current.localHistory).toEqual([liked]);
    expect(store.localPhotos).toEqual([liked]);
    expect(store.likedPhotos).toEqual([liked]);
    expect(store.photoHistory).toBeUndefined();
  });

  it('unlikes a photo found only in the liked list', async () => {
    store.likedPhotos = [photo('x', { liked: true }), photo('y', { liked: true })];
    const { result } = await mount();
    await act(async () => {
      await result.current.toggleLike('x');
    });
    expect(result.current.liked).toEqual([photo('y', { liked: true })]);
    expect(store.likedPhotos).toEqual([photo('y', { liked: true })]);
    expect(store.photoHistory).toBeUndefined();
    expect(store.localPhotos).toBeUndefined();
  });

  it('returns false when a write fails', async () => {
    store.photoHistory = [photo('a')];
    const { result } = await mount();
    local.set.mockImplementation(async (items: Record<string, unknown>) => {
      if ('likedPhotos' in items) throw new Error('quota');
      Object.assign(store, items);
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.toggleLike('a');
    });
    expect(ok).toBe(false);
  });
});

describe('usePhotoHistory - deleteLocalPhoto', () => {
  it('removes the photo from every list and clears its image', async () => {
    store.localPhotos = [photo('l1', { source: 'local' }), photo('l2', { source: 'local' })];
    store.likedPhotos = [photo('l1', { source: 'local', liked: true }), photo('u', { liked: true })];
    store.photoHistory = [photo('u')];
    store['localPhoto-l1'] = 'full';
    const { result } = await mount();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.deleteLocalPhoto('l1');
    });
    expect(ok).toBe(true);
    expect(result.current.localHistory).toEqual([photo('l2', { source: 'local' })]);
    expect(result.current.liked).toEqual([photo('u', { liked: true })]);
    expect(result.current.unsplashHistory).toEqual([photo('u')]);
    expect(store['localPhoto-l1']).toBeNull();
    expect(store.localPhotos).toEqual([photo('l2', { source: 'local' })]);
    expect(store.likedPhotos).toEqual([photo('u', { liked: true })]);

    // The latest lists are updated at once: a like right after sees l1 gone.
    let liked: boolean | undefined;
    await act(async () => {
      liked = await result.current.toggleLike('l1');
    });
    expect(liked).toBe(false);
    // ...and still sees the untouched Unsplash list.
    await act(async () => {
      liked = await result.current.toggleLike('u');
    });
    expect(liked).toBe(true);
    expect(result.current.unsplashHistory).toEqual([photo('u', { liked: true })]);
  });

  it('returns false when a write fails', async () => {
    store.localPhotos = [photo('l1', { source: 'local' })];
    const { result } = await mount();
    local.set.mockImplementation(async (items: Record<string, unknown>) => {
      if ('localPhoto-l1' in items) throw new Error('quota');
      Object.assign(store, items);
    });
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.deleteLocalPhoto('l1');
    });
    expect(ok).toBe(false);
  });
});

describe('usePhotoHistory - actions called back to back, before a render', () => {
  it('a second toggle in the same tick sees the first one', async () => {
    store.photoHistory = [photo('a')];
    const { result } = await mount();
    await act(async () => {
      const first = result.current.toggleLike('a');
      const second = result.current.toggleLike('a');
      expect(await Promise.all([first, second])).toEqual([true, true]);
    });
    expect(result.current.liked).toEqual([]);
    expect(store.likedPhotos).toEqual([]);
    expect(store.photoHistory).toEqual([photo('a')]);
  });

  it('a toggle in the same tick as a delete sees the delete', async () => {
    store.localPhotos = [photo('l1', { source: 'local' })];
    store.photoHistory = [photo('u')];
    const { result } = await mount();
    await act(async () => {
      const del = result.current.deleteLocalPhoto('l1');
      const toggleDeleted = result.current.toggleLike('l1');
      const toggleOther = result.current.toggleLike('u');
      expect(await Promise.all([del, toggleDeleted, toggleOther])).toEqual([true, false, true]);
    });
    expect(result.current.localHistory).toEqual([]);
    expect(result.current.unsplashHistory).toEqual([photo('u', { liked: true })]);
  });

  it('a liked-only photo writes only the liked list, though the other lists hold photos', async () => {
    store.photoHistory = [photo('a')];
    store.localPhotos = [photo('l', { source: 'local' })];
    store.likedPhotos = [photo('x', { liked: true })];
    const { result } = await mount();
    local.set.mockClear();
    await act(async () => {
      await result.current.toggleLike('x');
    });
    expect(local.set.mock.calls.map(([items]) => Object.keys(items)[0])).toEqual(['likedPhotos']);
    expect(result.current.unsplashHistory).toEqual([photo('a')]);
    expect(result.current.localHistory).toEqual([photo('l', { source: 'local' })]);
  });
});
