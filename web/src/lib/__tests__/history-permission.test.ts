import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasHistoryApi,
  hasHistoryPermission,
  onHistoryPermissionChange,
  releaseHistoryPermission,
  requestHistoryPermission,
  searchHistory,
} from '../history-permission';

type Listener = (p: chrome.permissions.Permissions) => void;

function event() {
  const listeners = new Set<Listener>();
  return {
    listeners,
    addListener: vi.fn((l: Listener) => listeners.add(l)),
    removeListener: vi.fn((l: Listener) => listeners.delete(l)),
    fire: (p: chrome.permissions.Permissions) => listeners.forEach((l) => l(p)),
  };
}

let permissions: {
  contains: ReturnType<typeof vi.fn>;
  request: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  onAdded: ReturnType<typeof event>;
  onRemoved: ReturnType<typeof event>;
};

const chromeGlobal = globalThis.chrome as unknown as Record<string, unknown>;

beforeEach(() => {
  permissions = {
    contains: vi.fn().mockResolvedValue(true),
    request: vi.fn().mockResolvedValue(true),
    remove: vi.fn().mockResolvedValue(true),
    onAdded: event(),
    onRemoved: event(),
  };
  chromeGlobal.permissions = permissions;
});

afterEach(() => {
  delete chromeGlobal.permissions;
  delete chromeGlobal.history;
  vi.unstubAllGlobals();
});

const ARG = { permissions: ['history'] };

describe('hasHistoryPermission', () => {
  it('asks chrome for the history permission and returns its answer', async () => {
    expect(await hasHistoryPermission()).toBe(true);
    expect(permissions.contains).toHaveBeenCalledWith(ARG);
    permissions.contains.mockResolvedValue(false);
    expect(await hasHistoryPermission()).toBe(false);
  });

  it('is false when chrome.permissions or contains is missing', async () => {
    chromeGlobal.permissions = { ...permissions, contains: undefined };
    expect(await hasHistoryPermission()).toBe(false);
    delete chromeGlobal.permissions;
    expect(await hasHistoryPermission()).toBe(false);
  });

  it('is false without a chrome global', async () => {
    vi.stubGlobal('chrome', undefined);
    expect(await hasHistoryPermission()).toBe(false);
  });

  it('is false when chrome rejects', async () => {
    permissions.contains.mockRejectedValue(new Error('no'));
    expect(await hasHistoryPermission()).toBe(false);
  });
});

describe('requestHistoryPermission', () => {
  it('requests the history permission and returns the answer', async () => {
    expect(await requestHistoryPermission()).toBe(true);
    expect(permissions.request).toHaveBeenCalledWith(ARG);
    permissions.request.mockResolvedValue(false);
    expect(await requestHistoryPermission()).toBe(false);
  });

  it('is false when request is missing or rejects', async () => {
    permissions.request.mockRejectedValue(new Error('gesture'));
    expect(await requestHistoryPermission()).toBe(false);
    chromeGlobal.permissions = { ...permissions, request: undefined };
    expect(await requestHistoryPermission()).toBe(false);
  });
});

describe('releaseHistoryPermission', () => {
  it('removes the history permission', async () => {
    await releaseHistoryPermission();
    expect(permissions.remove).toHaveBeenCalledWith(ARG);
  });

  it('swallows a rejection and does nothing without remove', async () => {
    permissions.remove.mockRejectedValue(new Error('no'));
    await expect(releaseHistoryPermission()).resolves.toBeUndefined();
    const remove = permissions.remove;
    chromeGlobal.permissions = { ...permissions, remove: undefined };
    await expect(releaseHistoryPermission()).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('onHistoryPermissionChange', () => {
  it('reports grants and revokes of history only, until unsubscribed', () => {
    const cb = vi.fn();
    const off = onHistoryPermissionChange(cb);

    permissions.onAdded.fire({ permissions: ['tabs'] });
    permissions.onRemoved.fire({ permissions: ['tabs'] });
    permissions.onAdded.fire({ origins: ['https://x/*'] });
    permissions.onRemoved.fire({});
    expect(cb).not.toHaveBeenCalled();

    permissions.onAdded.fire({ permissions: ['tabs', 'history'] });
    expect(cb).toHaveBeenLastCalledWith(true);
    permissions.onRemoved.fire({ permissions: ['history'] });
    expect(cb).toHaveBeenLastCalledWith(false);
    expect(cb).toHaveBeenCalledTimes(2);

    off();
    expect(permissions.onAdded.removeListener).toHaveBeenCalledWith(permissions.onAdded.addListener.mock.calls[0][0]);
    expect(permissions.onRemoved.removeListener).toHaveBeenCalledWith(
      permissions.onRemoved.addListener.mock.calls[0][0],
    );
    permissions.onAdded.fire({ permissions: ['history'] });
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('returns a no-op without chrome.permissions', () => {
    delete chromeGlobal.permissions;
    expect(() => onHistoryPermissionChange(vi.fn())()).not.toThrow();
  });

  it('returns a no-op when either event is missing', () => {
    chromeGlobal.permissions = { ...permissions, onAdded: undefined };
    expect(() => onHistoryPermissionChange(vi.fn())()).not.toThrow();
    expect(permissions.onRemoved.addListener).not.toHaveBeenCalled();

    chromeGlobal.permissions = { ...permissions, onRemoved: undefined };
    expect(() => onHistoryPermissionChange(vi.fn())()).not.toThrow();
    expect(permissions.onAdded.addListener).not.toHaveBeenCalled();
  });
});

describe('hasHistoryApi / searchHistory', () => {
  it('is true only when chrome.history.search exists', () => {
    expect(hasHistoryApi()).toBe(false);
    chromeGlobal.history = {};
    expect(hasHistoryApi()).toBe(false);
    chromeGlobal.history = { search: vi.fn() };
    expect(hasHistoryApi()).toBe(true);
    vi.stubGlobal('chrome', undefined);
    expect(hasHistoryApi()).toBe(false);
  });

  it('resolves with the results, or an empty list for none', async () => {
    const items = [{ id: '1', url: 'https://x.test' }];
    const search = vi.fn((_q: unknown, cb: (r: unknown) => void) => cb(items));
    chromeGlobal.history = { search };
    expect(await searchHistory({ text: 'x', maxResults: 5 })).toEqual(items);
    expect(search.mock.calls[0][0]).toEqual({ text: 'x', maxResults: 5 });

    search.mockImplementation((_q, cb) => cb(undefined));
    expect(await searchHistory({ text: '' })).toEqual([]);
  });
});
