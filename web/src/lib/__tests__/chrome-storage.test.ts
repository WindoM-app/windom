import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localStore, syncStorage } from '../chrome-storage';

type Mock = ReturnType<typeof vi.fn>;
const storage = chrome.storage as unknown as {
  sync: Record<'get' | 'set' | 'remove' | 'clear', Mock>;
  local: Record<'get' | 'set' | 'remove' | 'clear', Mock>;
  onChanged: { addListener: Mock; removeListener: Mock };
};

let errorSpy: ReturnType<typeof vi.spyOn>;
const boom = new Error('quota');

beforeEach(() => {
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errorSpy.mockRestore());

describe('syncStorage', () => {
  it('getAll reads every key and rejects on failure', async () => {
    storage.sync.get.mockResolvedValue({ a: 1 });
    expect(await syncStorage.getAll()).toEqual({ a: 1 });
    expect(storage.sync.get).toHaveBeenCalledWith(null);
    storage.sync.get.mockRejectedValue(boom);
    await expect(syncStorage.getAll()).rejects.toBe(boom);
  });

  it('get returns the stored value, including falsy ones, else the default', async () => {
    storage.sync.get.mockResolvedValue({ k: 0 });
    expect(await syncStorage.get('k', 5)).toBe(0);
    expect(storage.sync.get).toHaveBeenCalledWith(['k']);
    storage.sync.get.mockResolvedValue({ k: null });
    expect(await syncStorage.get('k', 5)).toBeNull();
    storage.sync.get.mockResolvedValue({});
    expect(await syncStorage.get('k', 5)).toBe(5);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('get logs and returns the default on failure', async () => {
    storage.sync.get.mockRejectedValue(boom);
    expect(await syncStorage.get('k', 'd')).toBe('d');
    expect(errorSpy).toHaveBeenCalledWith('Error getting storage key "k":', boom);
  });

  it('set writes the one key', async () => {
    expect(await syncStorage.set('k', { v: 1 })).toBe(true);
    expect(storage.sync.set).toHaveBeenCalledWith({ k: { v: 1 } });
    storage.sync.set.mockRejectedValue(boom);
    expect(await syncStorage.set('k', 1)).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith('Error setting storage key "k":', boom);
  });

  it('getMultiple merges stored values over the defaults', async () => {
    storage.sync.get.mockResolvedValue({ a: 'stored', b: undefined, c: 0, extra: 9 });
    const defaults = { a: 'da', b: 'db', c: 1 };
    const out = await syncStorage.getMultiple(defaults);
    expect(out).toEqual({ a: 'stored', b: 'db', c: 0 });
    expect(out).not.toBe(defaults);
    expect(defaults).toEqual({ a: 'da', b: 'db', c: 1 });
    expect(storage.sync.get).toHaveBeenCalledWith(['a', 'b', 'c']);
  });

  it('getMultiple returns the defaults on failure', async () => {
    storage.sync.get.mockRejectedValue(boom);
    const defaults = { a: 1 };
    expect(await syncStorage.getMultiple(defaults)).toBe(defaults);
    expect(errorSpy).toHaveBeenCalledWith('Error getting multiple storage keys:', boom);
  });

  it('setMultiple writes all values', async () => {
    expect(await syncStorage.setMultiple({ a: 1, b: 2 })).toBe(true);
    expect(storage.sync.set).toHaveBeenCalledWith({ a: 1, b: 2 });
    storage.sync.set.mockRejectedValue(boom);
    expect(await syncStorage.setMultiple({})).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith('Error setting multiple storage values:', boom);
  });

  it('remove and clear report success and failure', async () => {
    expect(await syncStorage.remove('k')).toBe(true);
    expect(storage.sync.remove).toHaveBeenCalledWith('k');
    expect(await syncStorage.clear()).toBe(true);
    expect(storage.sync.clear).toHaveBeenCalled();
    storage.sync.remove.mockRejectedValue(boom);
    storage.sync.clear.mockRejectedValue(boom);
    expect(await syncStorage.remove('k')).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith('Error removing storage key "k":', boom);
    expect(await syncStorage.clear()).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith('Error clearing storage:', boom);
  });

  it('onChange forwards only sync changes and unsubscribes the same listener', () => {
    const cb = vi.fn();
    const off = syncStorage.onChange(cb);
    const listener = storage.onChanged.addListener.mock.calls[0][0];
    const changes = { k: { newValue: 1 } };
    listener(changes, 'local');
    expect(cb).not.toHaveBeenCalled();
    listener(changes, 'sync');
    expect(cb).toHaveBeenCalledWith(changes);
    off();
    expect(storage.onChanged.removeListener).toHaveBeenCalledWith(listener);
  });
});

describe('localStore', () => {
  it('get returns the stored value, including falsy ones, else the default', async () => {
    storage.local.get.mockResolvedValue({ k: '' });
    expect(await localStore.get('k', 'd')).toBe('');
    expect(storage.local.get).toHaveBeenCalledWith(['k']);
    storage.local.get.mockResolvedValue({});
    expect(await localStore.get('k', 'd')).toBe('d');
    storage.local.get.mockRejectedValue(boom);
    expect(await localStore.get('k', 'd')).toBe('d');
    expect(errorSpy).toHaveBeenCalledWith('Error getting local storage key "k":', boom);
  });

  it('set, remove and clear report success and failure', async () => {
    expect(await localStore.set('k', 1)).toBe(true);
    expect(storage.local.set).toHaveBeenCalledWith({ k: 1 });
    expect(await localStore.remove('k')).toBe(true);
    expect(storage.local.remove).toHaveBeenCalledWith('k');
    expect(await localStore.clear()).toBe(true);
    expect(storage.local.clear).toHaveBeenCalled();
    expect(storage.sync.set).not.toHaveBeenCalled();

    storage.local.set.mockRejectedValue(boom);
    storage.local.remove.mockRejectedValue(boom);
    storage.local.clear.mockRejectedValue(boom);
    expect(await localStore.set('k', 1)).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith('Error setting local storage key "k":', boom);
    expect(await localStore.remove('k')).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith('Error removing local storage key "k":', boom);
    expect(await localStore.clear()).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith('Error clearing local storage:', boom);
  });

  it('onChange forwards only local changes and unsubscribes the same listener', () => {
    const cb = vi.fn();
    const off = localStore.onChange(cb);
    const listener = storage.onChanged.addListener.mock.calls[0][0];
    const changes = { k: { newValue: 1 } };
    listener(changes, 'sync');
    expect(cb).not.toHaveBeenCalled();
    listener(changes, 'local');
    expect(cb).toHaveBeenCalledWith(changes);
    off();
    expect(storage.onChanged.removeListener).toHaveBeenCalledWith(listener);
  });
});
