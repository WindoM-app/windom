import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../app.js';
import { signAccessToken } from '../../lib/jwt.js';
import { updateSettings } from '../../services/settings.service.js';

vi.mock('../../services/settings.service.js', () => ({ updateSettings: vi.fn(), getSettingsRecord: vi.fn() }));

// The stored blob the locked read-modify-write sees, and a spy on what it writes.
let stored: Record<string, unknown> = {};
const saveSettings = vi.fn();

let app: FastifyInstance;
let authorization: string;
beforeAll(async () => {
  app = await buildApp({ logger: false, skipRateLimit: true });
  authorization = `Bearer ${await signAccessToken({ sub: 'user-1', email: 'user@example.com', name: '', emailVerified: true })}`;
});
beforeEach(() => {
  vi.resetAllMocks();
  stored = {};
  saveSettings.mockReset();
  vi.mocked(updateSettings).mockImplementation((userId, merge) => {
    const data = merge(stored);
    saveSettings(userId, data);
    return Promise.resolve({ data, updatedAt: 1, previousUpdatedAt: null });
  });
});
afterAll(async () => app.close());

function saveLink(url: unknown): ReturnType<typeof app.inject> {
  return app.inject({
    method: 'PUT',
    url: '/settings',
    headers: { authorization },
    payload: { widgets: { quickLinks: [{ name: 'Example', url }] } },
  });
}

describe('settings link validation', () => {
  it.each([
    'https://example.com',
    'http://localhost:8080/path?q=1#top',
    'HTTPS://example.com',
    'https://例え.jp',
    'http://[::1]:8080',
    ' https://example.com ',
  ])('accepts HTTP(S) link %s', async (url) => {
    const response = await saveLink(url);
    expect(response.statusCode).toBe(200);
    // Stored trimmed: the validator normalises surrounding whitespace rather
    // than persisting a link that renders with a space in it and breaks any
    // consumer that feeds it to `new URL()`.
    expect(saveSettings).toHaveBeenCalledWith('user-1', {
      widgets: { quickLinks: [{ name: 'Example', url: url.trim() }] },
    });
  });

  it.each(
    [
      '',
      'https://',
      'example.com',
      '//example.com',
      '/path',
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html,test',
      'file:///tmp/test',
      'chrome://settings',
      'chrome-extension://id/page',
      'ftp://example.com',
      'mailto:a@b.com',
      'https://example.com:99999',
      'https://example.com/' + 'a'.repeat(2048),
      null,
      42,
      {},
      [],
    ].map((value) => [value]),
  )('rejects invalid destination %j before touching stored settings', async (url) => {
    const response = await saveLink(url);
    expect(response.statusCode).toBe(400);
    expect(updateSettings).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('rejects an entire batch if even one link is unsafe', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/settings',
      headers: { authorization },
      payload: {
        widgets: {
          quickLinks: [
            { name: 'Safe', url: 'https://example.com' },
            { name: 'Unsafe', url: 'javascript:alert(1)' },
          ],
        },
      },
    });
    expect(response.statusCode).toBe(400);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('preserves unrelated settings when saving valid links', async () => {
    stored = { clock: { showSeconds: true }, widgets: { showLinks: false } };
    expect((await saveLink('https://example.com')).statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', {
      clock: { showSeconds: true },
      widgets: { showLinks: false, quickLinks: [{ name: 'Example', url: 'https://example.com' }] },
    });
  });

  it('requires authentication before saving', async () => {
    const response = await app.inject({ method: 'PUT', url: '/settings', payload: { widgets: { quickLinks: [] } } });
    expect(response.statusCode).toBe(401);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it('allows clearing the link list', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/settings',
      headers: { authorization },
      payload: { widgets: { quickLinks: [] } },
    });
    expect(response.statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { widgets: { quickLinks: [] } });
  });
});

describe('settings the extension syncs', () => {
  const put = (payload: object) => app.inject({ method: 'PUT', url: '/settings', headers: { authorization }, payload });

  it('keeps every synced key instead of silently dropping it', async () => {
    const payload = {
      general: { showHistory: true, showTodo: false },
      integrations: {
        spotify: { connected: true, showTopTracks: true },
        finance: {
          connected: false,
          showStocks: true,
          showCrypto: true,
          watchlistTickers: ['AAPL'],
          cryptoWatchlist: ['bitcoin'],
        },
        github: { connected: true, show: false },
      },
    };

    expect((await put(payload)).statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', payload);
  });

  it('does not erase provider keys a partial upload leaves out', async () => {
    stored = { integrations: { spotify: { showTopTracks: true }, github: { show: false } } };

    await put({ integrations: { spotify: { connected: true } } });

    expect(saveSettings).toHaveBeenCalledWith('user-1', {
      integrations: { spotify: { connected: true, showTopTracks: true }, github: { show: false } },
    });
  });
});

describe('settings dashboard layout', () => {
  const put = (layout: unknown) =>
    app.inject({ method: 'PUT', url: '/settings', headers: { authorization }, payload: { layout } });

  it.each([
    [{ saved: [{ id: 't', name: '', items: [], settings: {} }] }],
    [{ saved: [{ id: 't', name: 'x', items: [], settings: { clock: { size: 9000 } } }] }],
  ])('refuses a malformed saved template %#', async (templates) => {
    const res = await app.inject({
      method: 'PUT',
      url: '/settings',
      headers: { authorization },
      payload: { templates },
    });
    expect(res.statusCode).toBe(400);
  });

  it.each([1, 2, 3, 9])('accepts layout v%i', async (v) => {
    expect((await put({ v })).statusCode).toBe(200);
  });

  it("keeps a saved template's version, off and pinned through a PUT (v2 must not come back as v1)", async () => {
    const template = {
      v: 2,
      id: 'mine-1',
      name: 'Mine',
      items: [{ i: 'clock', x: 16, y: 8, w: 32, h: 12 }],
      pinned: ['todo'],
      off: ['spotify', 'finance'],
      settings: { weather: { show: false } },
    };
    const res = await app.inject({
      method: 'PUT',
      url: '/settings',
      headers: { authorization },
      payload: { templates: { saved: [template] } },
    });
    expect(res.statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { templates: { saved: [template] } });
  });

  it('drops a widget id it does not know instead of refusing the upload', async () => {
    const known = { i: 'clock', x: 8, y: 4, w: 16, h: 6 };
    const res = await put({ v: 3, items: [known, { i: 'hologram', x: 0, y: 0, w: 4, h: 4 }], small: [] });
    expect(res.statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { layout: { v: 3, items: [known], small: [] } });
  });

  it('still refuses a malformed place on a known widget', async () => {
    expect((await put({ items: [{ i: 'clock', x: 0, y: 0, w: 0, h: 1 }] })).statusCode).toBe(400);
  });

  it('keeps a, off, z, ov and ap on items', async () => {
    const items = [
      {
        i: 'clock',
        x: 0,
        y: 120,
        w: 128,
        h: 3,
        a: 'end',
        z: -5,
        ov: true,
        ap: { s: 'g', c: '#aabbcc80', sh: 3, e: ['b', 'i'], r: 4 },
      },
    ];
    expect((await put({ v: 2, items, off: ['finance'] })).statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { layout: { v: 2, items, off: ['finance'] } });
  });

  it('keeps va, d, lk, g, m and a continuous radius', async () => {
    const items = [
      {
        i: 'player',
        x: 0,
        y: 0,
        w: 8,
        h: 4,
        va: 'end',
        d: 'col',
        lk: true,
        g: 'ab12',
        m: { h: [4, 2], o: [20, 12], an: 'se' },
        ap: { rr: 100 },
      },
    ];
    expect((await put({ v: 2, items })).statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { layout: { v: 2, items } });
  });

  it.each([
    [{ va: 'middle' }],
    [{ d: 'diag' }],
    [{ lk: 'yes' }],
    [{ g: '' }],
    [{ g: 'toolonggroup' }],
    [{ m: { h: [1] } }],
    [{ m: { an: 'up' } }],
    [{ m: { nope: 1 } }],
    [{ ap: { rr: 101 } }],
  ])('refuses a bad item field %#', async (extra) => {
    const res = await put({ v: 2, items: [{ i: 'clock', x: 0, y: 0, w: 1, h: 1, ...extra }] });
    expect(res.statusCode).toBe(400);
  });

  it.each([
    [{ c: 'red' }],
    [{ c: '#12345' }],
    [{ sh: 4 }],
    [{ r: 5 }],
    [{ e: ['b', 'n', 'g', 'i', 'b'] }],
    [{ s: 'x' }],
    [{ nope: 1 }],
  ])('refuses a bad item appearance %#', async (ap) => {
    const res = await put({ v: 2, items: [{ i: 'clock', x: 0, y: 0, w: 1, h: 1, ap }] });
    expect(res.statusCode).toBe(400);
  });

  it('stores the pinned widgets', async () => {
    expect((await put({ pinned: ['todo', 'calendar'] })).statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { layout: { pinned: ['todo', 'calendar'] } });
  });

  it('stores the grid and replaces the whole list on the next save', async () => {
    stored = { layout: { v: 1, items: [{ i: 'clock', x: 8, y: 4, w: 16, h: 6 }], template: 'minimal' } };
    const items = [{ i: 'quote', x: 8, y: 15, w: 16, h: 2 }];
    expect((await put({ v: 1, items })).statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { layout: { v: 1, items, template: 'minimal' } });
  });

  it('stores up to 32 saved templates (a merge of devices) and refuses a 33rd', async () => {
    const saved = (n: number) =>
      Array.from({ length: n }, (_, k) => ({
        id: `t${k}`,
        name: ` Mine ${k} `,
        items: [{ i: 'clock', x: 8, y: 4, w: 16, h: 6 }],
        settings: { clock: { style: 'outline', size: 140 }, weather: { show: false } },
      }));
    const putTemplates = (list: unknown) =>
      app.inject({
        method: 'PUT',
        url: '/settings',
        headers: { authorization },
        payload: { templates: { saved: list } },
      });
    expect((await putTemplates(saved(32))).statusCode).toBe(200);
    const stored = saveSettings.mock.calls[0][1] as { templates: { saved: { name: string }[] } };
    expect(stored.templates.saved[0].name).toBe('Mine 0');
    expect((await putTemplates(saved(33))).statusCode).toBe(400);
    expect((await putTemplates([{ ...saved(1)[0], pinned: ['todo', 'search'] }])).statusCode).toBe(200);
  });

  it.each([
    { pinned: [''] },
    { pinned: Array.from({ length: 21 }, (_, n) => `w${n}`) },
    { v: 10, items: [] },
    { v: 0, items: [] },
    { v: 1.5, items: [] },
    { v: 1, items: [{ i: 'clock', x: 120, y: 0, w: 20, h: 1 }] },
    { v: 1, items: [{ i: 'clock', x: 0, y: 125, w: 1, h: 6 }] },
    { v: 1, items: [{ i: 'clock', x: 0, y: 0, w: 1, h: 0 }] },
    { v: 1, items: [{ i: 'clock', x: -1, y: 0, w: 1, h: 1 }] },
    { v: 1, items: [{ i: 'clock', x: 0, y: 0, w: 0, h: 1 }] },
    { v: 1, items: [{ i: 'clock', x: 0.5, y: 0, w: 1, h: 1 }] },
    { v: 1, items: Array.from({ length: 41 }, (_, n) => ({ i: 'clock', x: n, y: 0, w: 1, h: 1 })) },
  ])('refuses a malformed layout %#', async (layout) => {
    expect((await put(layout)).statusCode).toBe(400);
    expect(saveSettings).not.toHaveBeenCalled();
  });
});

describe('quick link ids and site icons sync', () => {
  const put = (payload: object) => app.inject({ method: 'PUT', url: '/settings', headers: { authorization }, payload });

  it('keeps link ids and widgets.siteIcons through a save', async () => {
    const widgets = { siteIcons: true, quickLinks: [{ id: 'nab12cd34', name: 'Example', url: 'https://example.com' }] };
    expect((await put({ widgets })).statusCode).toBe(200);
    expect(saveSettings).toHaveBeenCalledWith('user-1', { widgets });
  });

  it.each(['', 'has space', 'a/b', '<x>', 'x'.repeat(65)])('rejects link id %j', async (id) => {
    const response = await put({ widgets: { quickLinks: [{ id, name: 'Example', url: 'https://example.com' }] } });
    expect(response.statusCode).toBe(400);
  });

  it('rejects a non-boolean siteIcons', async () => {
    expect((await put({ widgets: { siteIcons: 'yes' } })).statusCode).toBe(400);
  });

  it('still strips unknown link and widget keys', async () => {
    await put({ widgets: { evil: 1, quickLinks: [{ id: 'a1', name: 'E', url: 'https://example.com', evil: 1 }] } });
    expect(saveSettings).toHaveBeenCalledWith('user-1', {
      widgets: { quickLinks: [{ id: 'a1', name: 'E', url: 'https://example.com' }] },
    });
  });

  it('still rejects oversize names and urls', async () => {
    const link = { name: 'n'.repeat(101), url: 'https://example.com' };
    expect((await put({ widgets: { quickLinks: [link] } })).statusCode).toBe(400);
  });
});
