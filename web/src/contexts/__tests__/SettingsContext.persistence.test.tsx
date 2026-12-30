/**
 * The provider against a storage that behaves like chrome.storage (sorted JSON copies, 8 KB per
 * item, a write limit): what was changed is what a reload reads.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act, cleanup } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('../../lib/api', () => ({
  getAccessToken: vi.fn().mockResolvedValue(null),
  refreshAccessToken: vi.fn().mockResolvedValue(null),
  apiGet: vi.fn(),
  apiPut: vi.fn(),
}));

import { SettingsProvider, useSettings } from '../SettingsContext';
import { defaultSettings } from '../../types/settings';
import { getAccessToken, apiGet, apiPut } from '../../lib/api';
import { SERVER_REV_KEY } from '../../lib/settings-sync';
import { chromeClone } from '../../lib/__fixtures__/chrome-like';

type Area = Record<string, unknown>;
let sync: Area;
let local: Area;
/** Writes to refuse, as chrome does past 120 a minute. */
let refuse: number;

const read = (area: Area, keys: unknown) => {
  const names = keys === null ? Object.keys(area) : ([] as string[]).concat(keys as string[]);
  return chromeClone(Object.fromEntries(names.filter((k) => k in area).map((k) => [k, area[k]])));
};

function fakeArea(of: () => Area, limited: boolean) {
  return {
    get: async (keys: unknown) => read(of(), keys),
    set: async (values: Area) => {
      if (limited) {
        if (refuse > 0) {
          refuse--;
          throw new Error('This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota.');
        }
        for (const [k, v] of Object.entries(values)) {
          if (k.length + JSON.stringify(v).length > 8192) throw new Error('QUOTA_BYTES_PER_ITEM quota exceeded');
        }
      }
      Object.assign(of(), chromeClone(values));
    },
    remove: async (keys: unknown) => {
      for (const k of ([] as string[]).concat(keys as string[])) delete of()[k];
    },
    clear: async () => {
      for (const k of Object.keys(of())) delete of()[k];
    },
  };
}

const wrapper = ({ children }: { children: ReactNode }) => <SettingsProvider>{children}</SettingsProvider>;
async function mount() {
  const hook = renderHook(() => useSettings(), { wrapper });
  await waitFor(() => expect(hook.result.current.loaded).toBe(true));
  return hook;
}
/** Close the tab and open a new one. */
async function reload() {
  cleanup();
  return mount();
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  sync = {};
  local = {};
  refuse = 0;
  const storage = chrome.storage as unknown as Record<'sync' | 'local', ReturnType<typeof fakeArea>>;
  for (const [name, of, limited] of [
    ['sync', () => sync, true],
    ['local', () => local, false],
  ] as const) {
    const area = fakeArea(of, limited);
    for (const method of ['get', 'set', 'remove', 'clear'] as const) {
      vi.mocked(storage[name][method] as (...a: never[]) => unknown).mockImplementation(area[method] as never);
    }
  }
  vi.mocked(getAccessToken).mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

describe('what is stored is what a reload reads', () => {
  it('settings from the first version survive their first run and a reload', async () => {
    sync = { userName: 'Hen', clockSize: 90, showWeather: false, todos: [{ id: '1', text: 'keep me' }] };
    await mount();
    const { result } = await reload();
    expect(result.current.settings.general.userName).toBe('Hen');
    expect(result.current.settings.clock.size).toBe(90);
    expect(result.current.settings.weather.show).toBe(false);
    expect(sync.todos).toEqual([{ id: '1', text: 'keep me' }]);
    expect(sync).not.toHaveProperty('clockSize');
  });

  it('an edit made before storage was read does not replace the stored section with defaults', async () => {
    sync = { isFirstInstall: false, clock: { ...defaultSettings.clock, size: 77 } };
    const hook = renderHook(() => useSettings(), { wrapper });
    await act(async () => {
      await hook.result.current.update('clock', { showSeconds: true });
    });
    expect(sync.clock).toMatchObject({ size: 77, showSeconds: true });
  });

  it('leaving the page right after an edit stores it', async () => {
    sync = { isFirstInstall: false };
    const { result } = await mount();
    act(() => {
      void result.current.update('clock', { size: 90 });
      window.dispatchEvent(new Event('pagehide'));
      // An editor flushing its own pending change on the same event, after the provider's handler.
      void result.current.update('general', { userName: 'Late' });
    });
    expect(sync.general).toMatchObject({ userName: 'Late' });
    window.dispatchEvent(new Event('pageshow'));
  });

  it('a write refused by the rate limit is sent again, and the failure is said meanwhile', async () => {
    sync = { isFirstInstall: false };
    const { result } = await mount();
    vi.useFakeTimers();
    refuse = 2;
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.update('clock', { size: 90 });
    });
    expect(ok).toBe(false);
    expect(result.current.saveFailed).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100_000);
    });
    expect(sync.clock).toMatchObject({ size: 90 });
    expect(result.current.saveFailed).toBe(false);
  });

  it('one section too large for sync does not take the rest of the write with it', async () => {
    sync = { isFirstInstall: false };
    const { result } = await mount();
    await act(async () => {
      await result.current.updateMultiple({
        general: { ...defaultSettings.general, userName: 'x'.repeat(9000) },
        clock: { ...defaultSettings.clock, size: 90 },
      });
    });
    expect(sync.clock).toMatchObject({ size: 90 });
    expect(result.current.saveFailed).toBe(true);
  });
});

describe('with an account', () => {
  const server = (data: object, updatedAt = 200) => ({ data, updatedAt });

  it('applying part of a section does not drop an earlier unsent change from the upload', async () => {
    sync = { isFirstInstall: false };
    const { result } = await mount();
    vi.mocked(getAccessToken).mockResolvedValue('t');
    vi.mocked(apiPut).mockResolvedValue({ data: {}, updatedAt: 2, previousUpdatedAt: 1 });
    vi.useFakeTimers();
    await act(async () => {
      void result.current.update('clock', { timeFormat: '24h' });
      void result.current.updateMultiple({ clock: { size: 90 } as never });
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(vi.mocked(apiPut).mock.calls.slice(-1)[0]![1]).toMatchObject({ clock: { timeFormat: '24h', size: 90 } });
  });

  it('an edit made while the server copy is on its way is kept', async () => {
    sync = { isFirstInstall: false };
    local = { [SERVER_REV_KEY]: 100 };
    let answer!: (v: unknown) => void;
    vi.mocked(getAccessToken).mockResolvedValue('t');
    vi.mocked(apiGet).mockReturnValue(new Promise((r) => (answer = r)) as never);
    vi.mocked(apiPut).mockResolvedValue({ data: {}, updatedAt: 201, previousUpdatedAt: 200 });
    const { result } = await mount();
    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    await act(async () => {
      await result.current.update('layout', { template: 'mine-new' });
    });
    await act(async () => {
      answer(server({ layout: { ...defaultSettings.layout, template: 'old' }, clock: { size: 66 } }));
      await sleep(800);
    });
    expect(result.current.settings.layout.template).toBe('mine-new');
    expect(result.current.settings.clock.size).toBe(66);
    expect(sync.layout).toMatchObject({ template: 'mine-new' });
  });

  it('a server copy that storage refuses is not recorded as taken', async () => {
    sync = { isFirstInstall: false };
    local = { [SERVER_REV_KEY]: 100 };
    vi.mocked(getAccessToken).mockResolvedValue('t');
    vi.mocked(apiGet).mockResolvedValue(server({ general: { userName: 'x'.repeat(9000) } }));
    await mount();
    await act(() => sleep(800));
    expect(local[SERVER_REV_KEY]).toBe(100);
  });
});
