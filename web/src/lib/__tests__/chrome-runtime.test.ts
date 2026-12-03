import { afterEach, describe, expect, it, vi } from 'vitest';

const chromeGlobal = globalThis.chrome as unknown as Record<string, unknown>;
const realChrome = globalThis.chrome;

async function load(protocol: string, runtime?: unknown, withChrome = true) {
  vi.resetModules();
  if (withChrome) {
    vi.stubGlobal('chrome', realChrome);
    chromeGlobal.runtime = runtime;
  } else {
    vi.stubGlobal('chrome', undefined);
  }
  vi.stubGlobal('location', { ...window.location, protocol });
  return import('../chrome-runtime');
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete chromeGlobal.runtime;
});

describe('context detection', () => {
  it('sees the chrome API and an extension page', async () => {
    const m = await load('chrome-extension:', {});
    expect(m.hasChromeApi).toBe(true);
    expect(m.isContentScript).toBe(false);
  });

  it('sees a content script on an ordinary page', async () => {
    const m = await load('https:', {});
    expect(m.isContentScript).toBe(true);
  });

  it('sees no chrome API outside the extension', async () => {
    const m = await load('https:', undefined, false);
    expect(m.hasChromeApi).toBe(false);
  });
});

describe('extensionUrl', () => {
  it('uses chrome.runtime.getURL when there is one', async () => {
    const getURL = vi.fn((p: string) => `chrome-extension://id/${p}`);
    const { extensionUrl } = await load('chrome-extension:', { getURL });
    expect(extensionUrl('a/b.png')).toBe('chrome-extension://id/a/b.png');
    expect(getURL).toHaveBeenCalledWith('a/b.png');
  });

  it('falls back to a root path without getURL or without chrome', async () => {
    let m = await load('https:', {});
    expect(m.extensionUrl('a/b.png')).toBe('/a/b.png');
    m = await load('https:', undefined);
    expect(m.extensionUrl('x')).toBe('/x');
    m = await load('https:', undefined, false);
    expect(m.extensionUrl('y')).toBe('/y');
  });
});

describe('sendToBackground', () => {
  const msg = { type: 'WINDOM_CMD_NEW_TAB' } as const;

  it('sends the message and resolves with the reply', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: 1 });
    const { sendToBackground } = await load('https:', { id: 'ext', sendMessage });
    expect(await sendToBackground(msg)).toEqual({ ok: 1 });
    expect(sendMessage).toHaveBeenCalledWith(msg);
  });

  it('turns an undefined reply into null', async () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const { sendToBackground } = await load('https:', { id: 'ext', sendMessage });
    expect(await sendToBackground(msg)).toBeNull();
  });

  it('is null without a runtime id (orphaned script) and does not send', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: 1 });
    const { sendToBackground } = await load('https:', { sendMessage });
    expect(await sendToBackground(msg)).toBeNull();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('is null without a runtime or without chrome', async () => {
    let m = await load('https:', undefined);
    expect(await m.sendToBackground(msg)).toBeNull();
    m = await load('https:', undefined, false);
    expect(await m.sendToBackground(msg)).toBeNull();
  });

  it('is null when sending throws', async () => {
    const sendMessage = vi.fn().mockRejectedValue(new Error('Extension context invalidated'));
    const { sendToBackground } = await load('https:', { id: 'ext', sendMessage });
    expect(await sendToBackground(msg)).toBeNull();
  });

  it('sendTabCommand fires the message', async () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const { sendTabCommand } = await load('https:', { id: 'ext', sendMessage });
    expect(sendTabCommand({ type: 'WINDOM_CMD_OPEN_URL', url: 'https://x' })).toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith({ type: 'WINDOM_CMD_OPEN_URL', url: 'https://x' });
  });
});
