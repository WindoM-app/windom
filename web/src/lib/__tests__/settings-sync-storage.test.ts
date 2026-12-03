import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  scopes: [] as string[],
  data: new Map<string, unknown>(),
  set: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../chrome-storage', () => ({
  localStore: {
    // A copy, as chrome.storage gives: the code must write back what it changes.
    get: async (key: string, fallback: unknown) =>
      store.data.has(key) ? structuredClone(store.data.get(key)) : fallback,
    set: store.set,
  },
}));
vi.mock('../logger', () => ({
  createLogger: (scope: string) => {
    store.scopes.push(scope);
    return { warn: store.warn, info: vi.fn(), error: vi.fn(), debug: vi.fn() };
  },
}));

import {
  DIRTY_KEY,
  LEGACY_LOCAL_UPDATED_AT_KEY,
  SERVER_REV_KEY,
  clearAllDirty,
  clearDirty,
  getBaseRev,
  getDirty,
  getLegacyLocalUpdatedAt,
  markDirty,
  planSync,
  revisionAfterPush,
  setBaseRev,
  type PlanInput,
} from '../settings-sync';

beforeEach(() => {
  store.data.clear();
  store.warn.mockReset();
  store.set.mockReset();
  store.set.mockImplementation(async (key: string, value: unknown) => {
    store.data.set(key, value);
    return true;
  });
});

describe('storage keys', () => {
  it('are the documented per-device keys', () => {
    expect(SERVER_REV_KEY).toBe('windom_settings_server_rev');
    expect(DIRTY_KEY).toBe('windom_settings_dirty');
    expect(LEGACY_LOCAL_UPDATED_AT_KEY).toBe('windom_settings_updated_at');
  });
});

describe('base revision', () => {
  it('reads a number and nothing else', async () => {
    expect(await getBaseRev()).toBeUndefined();
    store.data.set(SERVER_REV_KEY, 42);
    expect(await getBaseRev()).toBe(42);
    store.data.set(SERVER_REV_KEY, '42');
    expect(await getBaseRev()).toBeUndefined();
  });

  it('writes the revision, warning only when the write fails', async () => {
    await setBaseRev(7);
    expect(store.data.get(SERVER_REV_KEY)).toBe(7);
    expect(store.warn).not.toHaveBeenCalled();

    store.set.mockResolvedValue(false);
    await setBaseRev(8);
    expect(store.warn).toHaveBeenCalledTimes(1);
    expect(store.warn).toHaveBeenCalledWith('Could not record the settings revision');
  });

  it('logs under its own scope', () => {
    expect(store.scopes).toContain('settings-sync');
  });
});

describe('dirty sections', () => {
  it('reads a plain object, and anything else as empty', async () => {
    expect(await getDirty()).toEqual({});
    store.data.set(DIRTY_KEY, { clock: 5 });
    expect(await getDirty()).toEqual({ clock: 5 });
    for (const junk of [null, [1, 2], 'x', 3]) {
      store.data.set(DIRTY_KEY, junk);
      expect(await getDirty()).toEqual({});
    }
  });

  it('stamps each section with the current time, keeping the others', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    store.data.set(DIRTY_KEY, { weather: 1 });
    await markDirty(['clock', 'general']);
    expect(store.data.get(DIRTY_KEY)).toEqual({ weather: 1, clock: 1000, general: 1000 });
    expect(store.warn).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('writes nothing for no sections', async () => {
    await markDirty([]);
    expect(store.set).not.toHaveBeenCalled();
  });

  it('warns when the mark cannot be written', async () => {
    store.set.mockResolvedValue(false);
    await markDirty(['clock']);
    expect(store.warn).toHaveBeenCalledTimes(1);
    expect(store.warn).toHaveBeenCalledWith('Could not mark settings as unsynced');
  });

  it('clears only the sections whose stamp is the one sent', async () => {
    store.data.set(DIRTY_KEY, { clock: 1, general: 2, weather: 3 });
    await clearDirty({ clock: 1, general: 99 });
    expect(store.data.get(DIRTY_KEY)).toEqual({ general: 2, weather: 3 });
  });

  it('does not write when nothing matched', async () => {
    store.data.set(DIRTY_KEY, { clock: 1 });
    await clearDirty({ clock: 2, other: 1 });
    expect(store.set).not.toHaveBeenCalled();
  });

  it('clears everything', async () => {
    store.data.set(DIRTY_KEY, { clock: 1 });
    await clearAllDirty();
    expect(store.set).toHaveBeenCalledWith(DIRTY_KEY, {});
  });
});

describe('legacy stamp', () => {
  it('reads a number, and anything else as 0', async () => {
    expect(await getLegacyLocalUpdatedAt()).toBe(0);
    store.data.set(LEGACY_LOCAL_UPDATED_AT_KEY, 123);
    expect(await getLegacyLocalUpdatedAt()).toBe(123);
    store.data.set(LEGACY_LOCAL_UPDATED_AT_KEY, '123');
    expect(await getLegacyLocalUpdatedAt()).toBe(0);
  });
});

describe('planSync edges', () => {
  const base: PlanInput = {
    backendEmpty: false,
    backendWins: false,
    serverRev: 100,
    baseRev: 100,
    dirtySections: ['clock'],
    legacyLocalUpdatedAt: 0,
    syncableSections: ['general', 'clock'],
  };

  it('an empty server wins over login', () => {
    expect(planSync({ ...base, backendEmpty: true, backendWins: true })).toEqual({ kind: 'push-all' });
  });

  it('login wins over a matching revision', () => {
    expect(planSync({ ...base, backendWins: true })).toEqual({ kind: 'pull', keepLocal: [] });
  });

  it('a null server revision is treated like a pre-#251 backend', () => {
    expect(planSync({ ...base, serverRev: null })).toEqual({ kind: 'pull', keepLocal: ['clock'] });
    // Even when this device has no revision either: null == null is not agreement.
    expect(planSync({ ...base, serverRev: null, baseRev: null })).toEqual({ kind: 'pull', keepLocal: ['clock'] });
    // And the legacy stamp is never weighed against a missing revision.
    expect(planSync({ ...base, serverRev: null, baseRev: undefined, legacyLocalUpdatedAt: 5 })).toEqual({
      kind: 'pull',
      keepLocal: ['clock'],
    });
  });

  it('a legacy stamp equal to the server revision keeps only the dirty sections', () => {
    expect(planSync({ ...base, baseRev: null, legacyLocalUpdatedAt: 100 })).toEqual({
      kind: 'pull',
      keepLocal: ['clock'],
    });
    expect(planSync({ ...base, baseRev: undefined, legacyLocalUpdatedAt: 101 })).toEqual({
      kind: 'pull',
      keepLocal: ['general', 'clock'],
    });
  });
});

describe('revisionAfterPush edges', () => {
  it('gives nothing without a response', () => {
    expect(revisionAfterPush(1, undefined)).toBeUndefined();
  });

  it('gives nothing for a null revision', () => {
    expect(revisionAfterPush(null, { data: null, updatedAt: null, previousUpdatedAt: null })).toBeUndefined();
  });

  it('treats an absent base and an absent previous revision as the same (first write)', () => {
    expect(revisionAfterPush(undefined, { data: null, updatedAt: 5 })).toBe(5);
    expect(revisionAfterPush(undefined, { data: null, updatedAt: 5, previousUpdatedAt: 4 })).toBeUndefined();
    expect(revisionAfterPush(4, { data: null, updatedAt: 5 })).toBeUndefined();
  });
});
