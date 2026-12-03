import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const chromeGlobal = globalThis.chrome as unknown as Record<string, unknown>;
const realChrome = globalThis.chrome;

function event() {
  return { addListener: vi.fn(), removeListener: vi.fn() };
}

let tabs: Record<string, ReturnType<typeof vi.fn> | ReturnType<typeof event> | undefined>;
let windows: { update: ReturnType<typeof vi.fn> };
let sendMessage: ReturnType<typeof vi.fn>;

/** `none` is an ordinary web page without chrome; `none-page` a chrome-extension: URL without it. */
type Ctx = 'page' | 'content' | 'none' | 'none-page';

async function load(ctx: Ctx = 'page') {
  vi.resetModules();
  if (ctx === 'none' || ctx === 'none-page') vi.stubGlobal('chrome', undefined);
  else vi.stubGlobal('chrome', realChrome);
  const extensionPage = ctx === 'page' || ctx === 'none-page';
  vi.stubGlobal('location', { ...window.location, protocol: extensionPage ? 'chrome-extension:' : 'https:' });
  return import('../chrome-tabs');
}

const fn = (k: string) => tabs[k] as ReturnType<typeof vi.fn>;

beforeEach(() => {
  tabs = {
    query: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({}),
    update: vi.fn(),
    remove: vi.fn(),
    duplicate: vi.fn(),
    onActivated: event(),
    onUpdated: event(),
    onRemoved: event(),
  };
  windows = { update: vi.fn() };
  sendMessage = vi.fn().mockResolvedValue(undefined);
  Object.assign(chromeGlobal, { tabs, windows, runtime: { id: 'ext', sendMessage } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete chromeGlobal.tabs;
  delete chromeGlobal.windows;
  delete chromeGlobal.runtime;
});

describe('canQueryTabs / queryTabs', () => {
  it('is true only with chrome.tabs.query', async () => {
    const m = await load();
    expect(m.canQueryTabs()).toBe(true);
    tabs.query = undefined;
    expect(m.canQueryTabs()).toBe(false);
    delete chromeGlobal.tabs;
    expect(m.canQueryTabs()).toBe(false);
  });

  it('is false without chrome at all', async () => {
    const m = await load('none');
    expect(m.canQueryTabs()).toBe(false);
  });

  it('passes the query through, defaulting to all tabs', async () => {
    const m = await load();
    fn('query').mockResolvedValue([{ id: 1 }]);
    expect(await m.queryTabs()).toEqual([{ id: 1 }]);
    expect(fn('query')).toHaveBeenCalledWith({});
    await m.queryTabs({ pinned: true });
    expect(fn('query')).toHaveBeenLastCalledWith({ pinned: true });
  });
});

describe('onTabsChanged', () => {
  it('calls back on activate, update and remove, and unsubscribes the same listeners', async () => {
    const m = await load();
    const cb = vi.fn();
    const off = m.onTabsChanged(cb);
    const evs = ['onActivated', 'onUpdated', 'onRemoved'].map((k) => tabs[k] as ReturnType<typeof event>);
    for (const ev of evs) {
      expect(ev.addListener).toHaveBeenCalledTimes(1);
      ev.addListener.mock.calls[0][0]();
    }
    expect(cb).toHaveBeenCalledTimes(3);
    off();
    for (const ev of evs) expect(ev.removeListener).toHaveBeenCalledWith(ev.addListener.mock.calls[0][0]);
  });

  it('tolerates missing events', async () => {
    const m = await load();
    tabs.onActivated = undefined;
    tabs.onUpdated = undefined;
    tabs.onRemoved = undefined;
    expect(() => m.onTabsChanged(vi.fn())()).not.toThrow();
  });
});

describe('focusTab', () => {
  it('activates the tab and focuses its window on an extension page', async () => {
    const m = await load();
    m.focusTab(4, 2);
    expect(fn('update')).toHaveBeenCalledWith(4, { active: true });
    expect(windows.update).toHaveBeenCalledWith(2, { focused: true });
  });

  it('focuses window 0 but not an unknown window', async () => {
    const m = await load();
    m.focusTab(4, 0);
    expect(windows.update).toHaveBeenCalledWith(0, { focused: true });
    windows.update.mockClear();
    m.focusTab(4, null);
    m.focusTab(4);
    expect(windows.update).not.toHaveBeenCalled();
    expect(fn('update')).toHaveBeenCalledTimes(3);
  });

  it('goes through the background worker from a content script', async () => {
    const m = await load('content');
    m.focusTab(4, 2);
    m.focusTab(5, null);
    expect(sendMessage).toHaveBeenNthCalledWith(1, { type: 'WINDOM_CMD_FOCUS_TAB', tabId: 4, windowId: 2 });
    expect(sendMessage).toHaveBeenNthCalledWith(2, { type: 'WINDOM_CMD_FOCUS_TAB', tabId: 5, windowId: undefined });
    expect(fn('update')).not.toHaveBeenCalled();
    expect(windows.update).not.toHaveBeenCalled();
  });
});

describe('searchOpenTabs', () => {
  it('matches the queried tabs on an extension page', async () => {
    const m = await load();
    fn('query').mockResolvedValue([
      { id: 1, windowId: 1, title: 'Foo', url: 'https://foo.test' },
      { id: 2, windowId: 1, title: 'Bar', url: 'https://bar.test' },
    ]);
    expect(await m.searchOpenTabs('foo')).toEqual([
      { tabId: 1, windowId: 1, title: 'Foo', url: 'https://foo.test', favicon: undefined },
    ]);
    expect(fn('query')).toHaveBeenCalledWith({});
  });

  it('is empty when tabs cannot be queried or the query fails', async () => {
    const m = await load();
    fn('query').mockRejectedValue(new Error('x'));
    expect(await m.searchOpenTabs('foo')).toEqual([]);
    tabs.query = undefined;
    expect(await m.searchOpenTabs('foo')).toEqual([]);
  });

  it('is empty without chrome', async () => {
    const m = await load('none');
    expect(await m.searchOpenTabs('foo')).toEqual([]);
  });

  it('asks the background worker from a content script', async () => {
    const m = await load('content');
    const match = { tabId: 1, title: 'Foo' };
    sendMessage.mockResolvedValue({ tabs: [match] });
    expect(await m.searchOpenTabs('foo')).toEqual([match]);
    expect(sendMessage).toHaveBeenCalledWith({ type: 'WINDOM_CMD_QUERY_TABS', query: 'foo' });
    expect(fn('query')).not.toHaveBeenCalled();

    sendMessage.mockResolvedValue({});
    expect(await m.searchOpenTabs('foo')).toEqual([]);
    sendMessage.mockResolvedValue(undefined);
    expect(await m.searchOpenTabs('foo')).toEqual([]);
  });
});

describe('createTab / ensureTab', () => {
  it('creates a tab with or without a url', async () => {
    const m = await load();
    m.createTab();
    m.createTab('https://x.test');
    expect(fn('create').mock.calls).toStrictEqual([[{}], [{ url: 'https://x.test' }]]);
  });

  it('opens a window when tabs cannot be queried', async () => {
    const m = await load();
    tabs.query = undefined;
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await m.ensureTab('https://x.test', 'https://x.test/*', true);
    expect(open).toHaveBeenCalledWith('https://x.test', '_blank', 'noopener');
    expect(fn('create')).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('creates a focused tab when the existing match has no id', async () => {
    const m = await load();
    fn('query').mockResolvedValue([{ windowId: 1 }]);
    await m.ensureTab('https://x.test', 'p', true);
    expect(fn('create')).toHaveBeenCalledWith({ url: 'https://x.test', active: true });
    expect(fn('update')).not.toHaveBeenCalled();
  });

  it('focuses tab id 0 rather than opening a new one', async () => {
    const m = await load();
    fn('query').mockResolvedValue([{ id: 0, windowId: 3 }]);
    await m.ensureTab('https://x.test', 'p', true);
    expect(fn('create')).not.toHaveBeenCalled();
    expect(fn('update')).toHaveBeenCalledWith(0, { active: true });
    expect(windows.update).toHaveBeenCalledWith(3, { focused: true });
  });
});

describe('tab commands on an extension page', () => {
  it('openNewTab creates an empty tab', async () => {
    const m = await load();
    m.openNewTab();
    expect(fn('create')).toHaveBeenCalledWith({});
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('openUrlInNewTab creates a tab for the url', async () => {
    const m = await load();
    m.openUrlInNewTab('https://x.test');
    expect(fn('create')).toHaveBeenCalledWith({ url: 'https://x.test' });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('closes, duplicates and pins the active tab of the current window', async () => {
    const m = await load();
    fn('query').mockResolvedValue([{ id: 7, pinned: false }]);
    await m.closeActiveTab();
    expect(fn('query')).toHaveBeenCalledWith({ active: true, currentWindow: true });
    expect(fn('remove')).toHaveBeenCalledWith(7);
    await m.duplicateActiveTab();
    expect(fn('duplicate')).toHaveBeenCalledWith(7);
    await m.togglePinActiveTab();
    expect(fn('update')).toHaveBeenCalledWith(7, { pinned: true });
    fn('query').mockResolvedValue([{ id: 7, pinned: true }]);
    await m.togglePinActiveTab();
    expect(fn('update')).toHaveBeenLastCalledWith(7, { pinned: false });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('does nothing without an active tab id', async () => {
    const m = await load();
    fn('query').mockResolvedValue([]);
    await m.closeActiveTab();
    await m.duplicateActiveTab();
    await m.togglePinActiveTab();
    fn('query').mockResolvedValue([{ id: 0 }]);
    await m.closeActiveTab();
    await m.duplicateActiveTab();
    await m.togglePinActiveTab();
    expect(fn('remove')).not.toHaveBeenCalled();
    expect(fn('duplicate')).not.toHaveBeenCalled();
    expect(fn('update')).not.toHaveBeenCalled();
  });
});

describe('tab commands from a content script', () => {
  it('sends each command to the background worker instead of calling chrome.tabs', async () => {
    const m = await load('content');
    m.openNewTab();
    m.openUrlInNewTab('https://x.test');
    await m.closeActiveTab();
    await m.duplicateActiveTab();
    await m.togglePinActiveTab();
    expect(sendMessage.mock.calls.map((c) => c[0])).toEqual([
      { type: 'WINDOM_CMD_NEW_TAB' },
      { type: 'WINDOM_CMD_OPEN_URL', url: 'https://x.test' },
      { type: 'WINDOM_CMD_CLOSE_TAB' },
      { type: 'WINDOM_CMD_DUPLICATE_TAB' },
      { type: 'WINDOM_CMD_PIN_TAB' },
    ]);
    for (const k of ['create', 'query', 'remove', 'duplicate', 'update']) expect(fn(k)).not.toHaveBeenCalled();
  });
});

describe('tab commands without chrome', () => {
  it('are no-ops even when the page looks like an extension page', async () => {
    const m = await load('none-page');
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    expect(() => m.openNewTab()).not.toThrow();
    await expect(m.closeActiveTab()).resolves.toBeUndefined();
    await expect(m.duplicateActiveTab()).resolves.toBeUndefined();
    await expect(m.togglePinActiveTab()).resolves.toBeUndefined();
    expect(await m.searchOpenTabs('x')).toEqual([]);
    m.openUrlInNewTab('https://x.test');
    expect(open).toHaveBeenCalledWith('https://x.test', '_blank');
    open.mockRestore();
  });

  it('are no-ops, except opening a url which falls back to window.open', async () => {
    const m = await load('none');
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    m.openNewTab();
    m.openUrlInNewTab('https://x.test');
    await m.closeActiveTab();
    await m.duplicateActiveTab();
    await m.togglePinActiveTab();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://x.test', '_blank');
    for (const k of ['create', 'query', 'remove', 'duplicate', 'update']) expect(fn(k)).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    open.mockRestore();
  });
});
