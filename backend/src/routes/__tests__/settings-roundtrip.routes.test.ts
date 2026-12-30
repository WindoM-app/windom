/**
 * What the extension uploads is what it gets back: a zod object drops keys it does not name, so
 * every field of a grid item, a layout and a saved template is sent here and compared.
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { signAccessToken } from '../../lib/jwt.js';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { truncateAll } from '../../test-utils/db.js';

let app: FastifyInstance;
let authorization: string;
beforeAll(async () => {
  app = await buildApp({ logger: false, skipRateLimit: true });
});
beforeEach(async () => {
  await truncateAll();
  const [user] = await db.insert(users).values({ email: 'rt@example.com', name: 'RT' }).returning();
  const token = await signAccessToken({ sub: user.id, email: user.email, name: 'RT', emailVerified: true });
  authorization = `Bearer ${token}`;
});
afterAll(async () => app.close());

const put = (payload: object) => app.inject({ method: 'PUT', url: '/settings', headers: { authorization }, payload });
const get = async () => {
  const res = await app.inject({ method: 'GET', url: '/settings', headers: { authorization } });
  return res.json<{ data: { general: { userName: string }; templates: { saved: { name: string }[] } } }>();
};

/** Every field a grid item can carry. */
const item = {
  i: 'player',
  x: 0,
  y: 28,
  w: 4,
  h: 4,
  a: 'end',
  va: 'start',
  d: 'row',
  lk: true,
  g: 'g1',
  m: { h: [8, 0], o: [12, 4], an: 'sw' },
  z: -3,
  ov: true,
  ap: { s: 's', c: '#aabbcc', sh: 2, e: ['b', 'n', 'g', 'i'], rr: 55 },
};
const settings = {
  general: {
    userName: 'Hen',
    searchEngine: 'brave',
    sidebarSide: 'left',
    showGreeting: false,
    showHistory: true,
    showTodo: false,
  },
  clock: {
    timeFormat: '24h',
    showSeconds: true,
    leadingZero: true,
    style: 'outline',
    color: '#a78bfa',
    size: 130,
    weight: 600,
    showDate: true,
    dateFormat: 'numeric',
  },
  weather: { show: false, unit: 'C', location: 'Haifa' },
  widgets: { showLinks: false, showFocus: true, showQuotes: false, siteIcons: true, quoteSource: 'local' },
  layout: {
    v: 2,
    items: [item, { i: 'clock', x: 16, y: 8, w: 32, h: 10, ap: { r: 3 } }],
    small: [{ i: 'quote', x: 0, y: 0, w: 14, h: 4 }],
    template: 'mine-12345678',
    pinned: ['search', 'todo'],
    off: [],
  },
  templates: {
    saved: [
      {
        v: 2,
        id: 'mine-12345678',
        name: 'Work \u{1F600}',
        items: [item],
        small: [{ i: 'quote', x: 0, y: 0, w: 14, h: 4 }],
        pinned: ['calendar'],
        off: ['spotify'],
        settings: {
          clock: { style: 'glass', weight: 100, size: 110, showDate: false, color: '#ffffff' },
          weather: { show: true },
          widgets: { showLinks: true, showFocus: false, showQuotes: true },
          general: { showGreeting: false },
        },
      },
    ],
  },
};

describe('settings round trip', () => {
  it('returns every field as it was sent', async () => {
    expect((await put(settings)).statusCode).toBe(200);
    expect((await get()).data).toEqual(settings);
  });

  it('half an emoji in a name is repaired, not a server error that blocks every later sync', async () => {
    const res = await put({
      general: { userName: 'A\ud83d' },
      templates: { saved: [{ id: 'mine-1', name: 'B\ud83d', items: [], settings: {} }] },
    });
    expect(res.statusCode).toBe(200);
    const { data } = await get();
    expect(data.general.userName).toBe('A�');
    expect(data.templates.saved[0].name).toBe('B�');
  });
});
