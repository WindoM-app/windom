/**
 * The whole path against a storage that behaves like chrome.storage (sorted JSON copies, change
 * events): signing in with two different layouts, putting the question off, reloading, choosing; and
 * an editor left behind by another writer.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, renderHook, screen, act, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { useLayoutEffect, type ReactNode } from 'react';

vi.mock('../../../lib/api', () => ({
  getAccessToken: vi.fn(),
  refreshAccessToken: vi.fn().mockResolvedValue(null),
  apiGet: vi.fn(),
  apiPut: vi.fn(),
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../../hooks/useSpotifyAccess', () => ({ useSpotifyAccess: () => ({ source: null, player: false }) }));
vi.mock('../../../hooks/useSpotifyEmbed', () => ({ useSpotifyEmbedItem: () => ({ item: null }) }));

import { SettingsProvider, useSettings } from '../../../contexts/SettingsContext';
import { ConflictHost } from '../ConflictHost';
import { useDashboardLayout } from '../../../hooks/useDashboardLayout';
import { getAccessToken, apiGet, apiPut } from '../../../lib/api';
import { chromeClone } from '../../../lib/__fixtures__/chrome-like';
import { LAYOUT_EVENT } from '../../../lib/settings-events';
import { captureTemplate } from '../../../lib/templates';
import { defaultSettings, type Settings } from '../../../types/settings';

type Area = Record<string, unknown>;
let sync: Area;
let local: Area;
let server: { data: Record<string, Record<string, unknown>>; updatedAt: number };
let puts: Record<string, Record<string, unknown>>[];
const listeners = new Set<(c: object, area: string) => void>();

function area(of: () => Area, name: 'sync' | 'local') {
  const emit = (changes: object) => queueMicrotask(() => listeners.forEach((l) => l(changes, name)));
  return {
    get: async (keys: unknown) => {
      const names = keys === null ? Object.keys(of()) : ([] as string[]).concat(keys as string[]);
      return chromeClone(Object.fromEntries(names.filter((k) => k in of()).map((k) => [k, of()[k]])));
    },
    set: async (values: Area) => {
      Object.assign(of(), chromeClone(values));
      emit(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { newValue: chromeClone(v) }])));
    },
    remove: async (keys: unknown) => {
      for (const k of ([] as string[]).concat(keys as string[])) delete of()[k];
      emit(Object.fromEntries(([] as string[]).concat(keys as string[]).map((k) => [k, {}])));
    },
    clear: async () => {},
  };
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  sync = { isFirstInstall: false };
  local = {};
  puts = [];
  listeners.clear();
  const storage = chrome.storage as unknown as Record<'sync' | 'local', ReturnType<typeof area>>;
  for (const [name, of] of [
    ['sync', () => sync],
    ['local', () => local],
  ] as const) {
    const fake = area(of, name);
    for (const m of ['get', 'set', 'remove', 'clear'] as const) {
      vi.mocked(storage[name][m] as (...a: never[]) => unknown).mockImplementation(fake[m] as never);
    }
  }
  vi.mocked(chrome.storage.onChanged.addListener).mockImplementation((l) => void listeners.add(l as never));
  vi.mocked(chrome.storage.onChanged.removeListener).mockImplementation((l) => void listeners.delete(l as never));
  vi.mocked(getAccessToken).mockResolvedValue(null);
  vi.mocked(apiGet).mockImplementation(async () => chromeClone(server) as never);
  vi.mocked(apiPut).mockImplementation(async (_path, body) => {
    const sections = chromeClone(body) as Record<string, Record<string, unknown>>;
    puts.push(sections);
    const previousUpdatedAt = server.updatedAt;
    for (const [k, v] of Object.entries(sections)) server.data[k] = { ...server.data[k], ...v };
    server.updatedAt = previousUpdatedAt + 1;
    return { data: server.data, updatedAt: server.updatedAt, previousUpdatedAt } as never;
  });
});

const page = (color: string, saved?: string): Settings => {
  const s = structuredClone(defaultSettings);
  s.clock.color = color;
  if (saved) s.templates = { saved: [captureTemplate(s, saved, `mine-${saved}`)] };
  return s;
};
const asServer = (s: Settings) => ({
  data: chromeClone({ clock: s.clock, layout: s.layout, templates: s.templates }) as never,
  updatedAt: 500,
});
const storeHere = (s: Settings) => {
  Object.assign(sync, chromeClone({ clock: s.clock, layout: s.layout, templates: s.templates }));
};

let api: ReturnType<typeof useSettings>;
function Probe() {
  const value = useSettings();
  useLayoutEffect(() => {
    api = value;
  });
  return null;
}
async function mount(extra?: ReactNode) {
  render(
    <SettingsProvider>
      <Probe />
      <ConflictHost />
      {extra}
    </SettingsProvider>,
  );
  await waitFor(() => expect(api.loaded).toBe(true));
}
async function signIn() {
  vi.mocked(getAccessToken).mockResolvedValue('t');
  await act(async () => {
    window.dispatchEvent(new CustomEvent('windom-auth-login', { detail: { name: '' } }));
  });
}
const dialog = () => screen.findByRole('dialog', { name: 'Which layout do you want?' }, { timeout: 3000 });
const noDialog = () => expect(screen.queryByRole('dialog')).toBeNull();
const press = async (name: string | RegExp) => {
  const button = await screen.findByRole('button', { name });
  await act(async () => {
    fireEvent.click(button);
  });
};
const sentColours = () => puts.map((p) => p.clock?.color).filter(Boolean);

describe('signing in with a different layout here and on the account', () => {
  beforeEach(() => {
    storeHere(page('#111111', 'Here'));
    server = asServer(page('#222222', 'There'));
  });

  it('asks, overwrites and uploads nothing of the look, and merges the templates', async () => {
    await mount();
    await signIn();
    await dialog();
    expect(screen.getByRole('region', { name: 'This device' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Your account' })).toBeTruthy();
    expect(screen.getByText('Clock colour')).toBeTruthy();
    expect(api.settings.clock.color).toBe('#111111');
    expect(api.settings.templates.saved.map((t) => t.name)).toEqual(['There', 'Here']);
    await waitFor(() => expect(puts.some((p) => p.templates)).toBe(true));
    expect(sentColours()).toEqual([]);
    expect(server.data.clock!.color).toBe('#222222');
  });

  it('closing decides nothing, an edit stays here, and the question comes back after a reload', async () => {
    await mount();
    await signIn();
    await dialog();
    await press('Decide later');
    await waitFor(noDialog);
    expect(screen.getByRole('button', { name: 'Compare' })).toBeTruthy();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => {
      await api.update('clock', { color: '#333333' });
      await vi.advanceTimersByTimeAsync(6000);
    });
    vi.useRealTimers();
    expect(sentColours()).toEqual([]);

    cleanup();
    await mount();
    await dialog();
    expect(api.settings.clock.color).toBe('#333333');
    expect(server.data.clock!.color).toBe('#222222');
  });

  it('keeping this device uploads it and saves the other as a template', async () => {
    await mount();
    await signIn();
    await dialog();
    fireEvent.click(screen.getByRole('checkbox'));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await press('Keep this one: This device');
    await act(() => vi.advanceTimersByTimeAsync(6000));
    vi.useRealTimers();
    await waitFor(() => expect(server.data.clock!.color).toBe('#111111'));
    const saved = api.settings.templates.saved;
    expect(saved.map((t) => t.name)).toEqual(['There', 'Here', 'From your account']);
    expect(saved[2]!.settings.clock!.color).toBe('#222222');
    expect(local.windom_conflict_account).toBeUndefined();
    cleanup();
    await mount();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    noDialog();
  });

  it('using the account changes the page', async () => {
    await mount();
    await signIn();
    await dialog();
    await press('Keep this one: Your account');
    await waitFor(() => expect(api.settings.clock.color).toBe('#222222'));
    await waitFor(() => expect(sync.clock).toMatchObject({ color: '#222222' }));
    expect(local.windom_conflict_account).toBeUndefined();
  });
});

describe('no question', () => {
  it.each([
    ['the account is untouched', '#111111', '#ffffff', '#111111'],
    ['this device is untouched', '#ffffff', '#222222', '#222222'],
    ['both are the same', '#111111', '#111111', '#111111'],
  ])('when %s', async (_name, mine, theirs, shown) => {
    storeHere(page(mine));
    server = asServer(page(theirs));
    await mount();
    await signIn();
    await waitFor(() => expect(api.settings.clock.color).toBe(shown));
    await waitFor(() => expect(local.windom_settings_server_rev).toBeGreaterThanOrEqual(500));
    noDialog();
  });
});

describe('an edit here while another device writes', () => {
  it('asks instead of writing over it', async () => {
    storeHere(page('#111111'));
    server = asServer(page('#111111'));
    await mount();
    await signIn();
    await waitFor(() => expect(local.windom_settings_server_rev).toBe(500));
    server.data.clock!.color = '#999999';
    server.updatedAt = 900;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => {
      await api.update('clock', { color: '#333333' });
      await vi.advanceTimersByTimeAsync(6000);
    });
    vi.useRealTimers();
    await dialog();
    expect(server.data.clock!.color).toBe('#999999');
    expect(api.settings.clock.color).toBe('#333333');
  });
});

describe('an editor left open while another tab saves', () => {
  async function arrange() {
    // A wide window: the editor works on the wide list.
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SettingsProvider>
        <Probe />
        <ConflictHost />
        {children}
      </SettingsProvider>
    );
    const hook = renderHook(() => useDashboardLayout(), { wrapper });
    await waitFor(() => expect(api.loaded).toBe(true));
    await act(async () => {
      document.dispatchEvent(new CustomEvent(LAYOUT_EVENT.EDIT));
    });
    return hook;
  }
  const move = (layout: Settings['layout']['items'], id: string, by: number) =>
    layout.map((g) => (g.i === id ? { ...g, y: g.y + by } : g));
  const otherTabSaves = async (items: Settings['layout']['items']) => {
    await act(async () => {
      await chrome.storage.sync.set({
        layout: { ...defaultSettings.layout, items },
        windom_key_timestamps: { layout: Date.now() + 1000 },
      });
      await new Promise((r) => setTimeout(r, 20));
    });
  };

  it('does not write over it, and asks', async () => {
    const { result } = await arrange();
    await otherTabSaves(move(defaultSettings.layout.items, 'quote', -1));
    await act(async () => {
      result.current.save(move(defaultSettings.layout.items, 'clock', -2));
    });
    await dialog();
    expect(result.current.editing).toBe(false);
    const stored = (sync.layout as Settings['layout']).items;
    expect(stored.find((g) => g.i === 'clock')!.y).toBe(defaultSettings.layout.items.find((g) => g.i === 'clock')!.y);
    expect(screen.getByRole('region', { name: 'This tab (not saved)' })).toBeTruthy();

    await press('Keep this one: This tab (not saved)');
    await waitFor(() => {
      const items = (sync.layout as Settings['layout']).items;
      expect(items.find((g) => g.i === 'clock')!.y).toBe(
        defaultSettings.layout.items.find((g) => g.i === 'clock')!.y - 2,
      );
    });
  });

  it('saves as usual when only its own changes were stored', async () => {
    const { result } = await arrange();
    for (const by of [-1, -2]) {
      await act(async () => {
        result.current.save(move(defaultSettings.layout.items, 'clock', by));
        await new Promise((r) => setTimeout(r, 20));
      });
    }
    noDialog();
    expect(result.current.editing).toBe(true);
    expect(local.windom_conflict_tab).toBeUndefined();
  });
});
