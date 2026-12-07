import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { auditLogs, communityTemplates, users } from '../../db/schema.js';
import { signAccessToken } from '../../lib/jwt.js';
import { buildTestApp } from '../../test-utils/app.js';
import { closeDb, truncateAll } from '../../test-utils/db.js';
import { MAX_PUBLISHES_PER_DAY, REPORT_HIDE_THRESHOLD } from '../../services/templates.service.js';

/** Edge cases and hostile input around the community templates API (bug hunt). */
const app = await buildTestApp();
/** Older than a day, so the new-account limits (#709) stay out of these tests. */
const ESTABLISHED = new Date(Date.now() - 30 * 86_400_000);

interface Account {
  id: string;
  auth: { authorization: string };
}

async function account(name = 'Tester'): Promise<Account> {
  const id = randomUUID();
  const email = `${id}@example.com`;
  await db.insert(users).values({ id, email, name, emailVerified: true, createdAt: ESTABLISHED });
  const token = await signAccessToken({ sub: id, email, name, emailVerified: true });
  return { id, auth: { authorization: `Bearer ${token}` } };
}

const item = (i: string, x = 0, y = 0, w = 8, h = 6): Record<string, unknown> => ({ i, x, y, w, h });

function body(over: Record<string, unknown> = {}, template: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: 'Calm', template: { v: 2, items: [item('clock'), item('todo', 10)], ...template }, ...over };
}

const post = (a: Account, over: Record<string, unknown> = {}, template: Record<string, unknown> = {}) =>
  app.inject({ method: 'POST', url: '/templates', headers: a.auth, payload: body(over, template) });

async function publish(a: Account, over: Record<string, unknown> = {}): Promise<string> {
  const res = await post(a, over);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

const list = (qs: string) => app.inject({ method: 'GET', url: `/templates?${qs}` });
const cursorOf = (c: Record<string, unknown>): string => Buffer.from(JSON.stringify(c)).toString('base64url');
const count = (res: { json: <T>() => T }): number => res.json<{ items: unknown[] }>().items.length;

let author: Account;
beforeEach(async () => {
  await truncateAll();
  author = await account('Ada');
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('cursor hardening', () => {
  it('answers 400, never 500, for well-formed JSON cursors that Postgres cannot cast', async () => {
    const id = randomUUID();
    const forged = [
      { s: 'new', t: 'Dec 7 2026 10:00 GMT+0200', i: id },
      { s: 'new', t: '2026', i: id },
      { s: 'new', t: '2026-02-31 10:00:00+00', i: id },
      { s: 'new', t: '2026-13-01 10:00:00+00', i: id },
      { s: 'top', l: 1e20, t: '2026-01-01T00:00:00Z', i: id },
      { s: 'top', l: -1e20, t: '2026-01-01T00:00:00Z', i: id },
    ];
    for (const c of forged) {
      const res = await list(`sort=${String(c.s)}&cursor=${cursorOf(c)}`);
      expect(res.statusCode, JSON.stringify(c)).toBe(400);
    }
  });

  it('keeps paging stable when many rows share one timestamp and one like count', async () => {
    for (let n = 0; n < 5; n++) await publish(author, { name: `T${n}` });
    await db.update(communityTemplates).set({ createdAt: sql`'2026-01-01T00:00:00.5Z'::timestamptz`, likesCount: 2 });
    for (const sort of ['new', 'top']) {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let g = 0; g < 10; g++) {
        const res = await list(`sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        const page = res.json<{ items: { id: string }[]; nextCursor: string | null }>();
        seen.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
    }
  });

  it('a row deleted between pages leaves no gap and no repeat', async () => {
    const ids: string[] = [];
    for (let n = 0; n < 5; n++) ids.push(await publish(author, { name: `T${n}` }));
    const first = (await list('limit=2')).json<{ items: { id: string }[]; nextCursor: string }>();
    await db.delete(communityTemplates).where(eq(communityTemplates.id, first.items[1].id));
    const second = (await list(`limit=10&cursor=${first.nextCursor}`)).json<{ items: { id: string }[] }>();
    expect(second.items.map((i) => i.id)).toEqual([ids[2], ids[1], ids[0]]);
  });
});

describe('publish limit', () => {
  it('counts deleted templates: delete-then-republish does not reset the daily limit', async () => {
    for (let n = 0; n < MAX_PUBLISHES_PER_DAY; n++) {
      const id = await publish(author, { name: `T${n}` });
      const del = await app.inject({ method: 'DELETE', url: `/templates/${id}`, headers: author.auth });
      expect(del.statusCode).toBe(200);
    }
    const res = await post(author, { name: 'Again' });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'PUBLISH_LIMIT' });
  });

  it('forgets publishes older than 24 hours', async () => {
    for (let n = 0; n < MAX_PUBLISHES_PER_DAY; n++) await publish(author, { name: `T${n}` });
    await db.update(auditLogs).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) });
    await db.update(communityTemplates).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) });
    expect((await post(author, { name: 'Fresh' })).statusCode).toBe(201);
  });
});

describe('query edge cases', () => {
  it('filters tags case-insensitively, as tags are stored lowercase', async () => {
    await publish(author, { name: 'Dark one', tags: ['dark'] });
    expect(count(await list('tag=Dark'))).toBe(1);
  });

  it('treats empty, whitespace, punctuation-only, long and hostile q without error', async () => {
    await publish(author, { name: 'Dark dashboard', description: 'שלום עולם', tags: ['dark'] });
    const qs = [
      'q=',
      'q=%20%20',
      'q=%22%22',
      'q=%26%7C!%3A*%28%29%3C-%3E',
      `q=${'a'.repeat(80)}`,
      `q=${'ab+'.repeat(26)}`,
    ];
    for (const q of qs) expect((await list(q)).statusCode, q).toBe(200);
    expect((await list('q=' + 'a'.repeat(81))).statusCode).toBe(400);
    expect(count(await list('q=the'))).toBe(0);
    expect(count(await list('q=' + encodeURIComponent('שלו')))).toBe(1);
    expect(count(await list('q=DARK'))).toBe(1);
    expect((await list('q=%00')).statusCode).toBe(200);
    expect((await list('q=a&q=b')).statusCode).toBe(400);
  });

  it('finds a Hebrew template when the query carries niqqud', async () => {
    await publish(author, { name: 'שלום', tags: [] });
    expect(count(await list('q=' + encodeURIComponent('שָׁלוֹם')))).toBe(1);
  });

  it('finds a template by a part of a dotted, hyphenated or underscored word', async () => {
    await publish(author, { name: 'example.com start page', description: 'dark_mode tweaks', tags: ['my-tag'] });
    for (const q of ['com', 'example', 'example.com', 'mode', 'dark_mode', 'tag', 'my-tag']) {
      expect(count(await list(`q=${encodeURIComponent(q)}`)), q).toBe(1);
    }
  });

  it('bounds limit', async () => {
    for (const l of ['0', '-1', '1.5', 'abc', '51', 'Infinity', 'NaN']) {
      expect((await list(`limit=${l}`)).statusCode, l).toBe(400);
    }
    expect((await list('limit=50')).statusCode).toBe(200);
    expect((await list('limit=1')).statusCode).toBe(200);
  });
});

describe('publish fuzz', () => {
  it('refuses hostile geometry', async () => {
    const bad = [
      item('clock', -1),
      item('clock', 0, 0, 0, 1),
      item('clock', 0, 0, 1.5, 1),
      item('clock', 0, 0, 1e9, 1),
      { i: 'clock', x: 'NaN', y: 0, w: 1, h: 1 },
      { i: 'clock', x: null, y: 0, w: 1, h: 1 },
      item('clock', 60, 0, 8, 6),
      item('clock', 0, 34, 8, 6),
      item('clock', Number.MAX_SAFE_INTEGER, 0, 1, 1),
    ];
    for (const g of bad) {
      expect((await post(author, {}, { items: [g] })).statusCode, JSON.stringify(g)).toBe(400);
    }
  });

  it('refuses duplicate tile ids: one widget cannot be placed twice', async () => {
    const res = await post(author, {}, { items: [item('clock'), item('clock', 20, 20)] });
    expect(res.statusCode).toBe(400);
  });

  it('refuses unknown keys in ap and m, and huge arrays', async () => {
    expect((await post(author, {}, { items: [{ ...item('clock'), ap: { evil: 1 } }] })).statusCode).toBe(400);
    expect((await post(author, {}, { items: [{ ...item('clock'), m: { h: [1, 1], x: 1 } }] })).statusCode).toBe(400);
    const many = Array.from({ length: 5000 }, (_, n) => item('clock', n % 50));
    expect((await post(author, {}, { items: many })).statusCode).toBe(400);
    expect((await post(author, {}, { pinned: Array.from({ length: 5000 }, () => 'x') })).statusCode).toBe(400);
  });

  it('answers 400, not 500, for a NUL in the clock colour (jsonb cannot store it)', async () => {
    const res = await post(author, {}, { settings: { clock: { color: 'red\u0000' } } });
    expect(res.statusCode).toBe(400);
  });

  it('survives hostile text: RTL override, zero-width, emoji, NUL, lone surrogates', async () => {
    const cases: [string, string][] = [
      ['‮evil‬', 'evil'],
      ['a​b‍c', 'abc'],
      ['😀 party', '😀 party'],
      ['nul\u0000byte', 'nul byte'],
      ['שלום‏', 'שלום‏'],
    ];
    for (const [name, want] of cases) {
      const id = await publish(author, { name });
      const got = await app.inject({ method: 'GET', url: `/templates/${id}` });
      expect(got.json<{ name: string }>().name).toBe(want);
      await app.inject({ method: 'DELETE', url: `/templates/${id}`, headers: author.auth });
    }
    expect((await post(author, { name: '​‮ ' })).statusCode).toBe(400);
    expect((await post(author, { name: '<b></b>' })).statusCode).toBe(400);
    // A fresh account: the five publishes above (deleted or not) used up this one's day.
    expect((await post(await account(), { name: 'x\ud800y' })).statusCode).toBe(201);
    expect((await post(author, { description: 'q'.repeat(201) })).statusCode).toBe(400);
  });

  it('does not let concurrent publishes slip past the daily limit', async () => {
    const res = await Promise.all(Array.from({ length: 12 }, () => post(author)));
    expect(res.filter((r) => r.statusCode === 201)).toHaveLength(MAX_PUBLISHES_PER_DAY);
  });
});

describe('races', () => {
  it('the fifth concurrent report hides exactly once and the sixth is not found', async () => {
    const id = await publish(author);
    const reporters = await Promise.all(Array.from({ length: REPORT_HIDE_THRESHOLD + 1 }, () => account()));
    const res = await Promise.all(
      reporters.map((r) =>
        app.inject({ method: 'POST', url: `/templates/${id}/report`, headers: r.auth, payload: {} }),
      ),
    );
    const codes = res.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 201)).toHaveLength(REPORT_HIDE_THRESHOLD);
    expect(codes.filter((c) => c === 404)).toHaveLength(1);
    const [stored] = await db.select().from(communityTemplates).where(eq(communityTemplates.id, id));
    expect(stored?.status).toBe('hidden');
    expect(stored?.reportsCount).toBe(REPORT_HIDE_THRESHOLD);
  });

  it('like and unlike storms never leave the counter off the real number of like rows', async () => {
    const id = await publish(author);
    const fans = await Promise.all(Array.from({ length: 6 }, () => account()));
    await Promise.all(
      fans.flatMap((f) => [
        app.inject({ method: 'PUT', url: `/templates/${id}/like`, headers: f.auth }),
        app.inject({ method: 'DELETE', url: `/templates/${id}/like`, headers: f.auth }),
        app.inject({ method: 'PUT', url: `/templates/${id}/like`, headers: f.auth }),
      ]),
    );
    const [stored] = await db.select().from(communityTemplates).where(eq(communityTemplates.id, id));
    const real = await db.execute(sql`select count(*)::int as n from template_likes where template_id = ${id}`);
    expect(stored?.likesCount).toBe((real.rows[0] as { n: number }).n);
  });

  it('refuses to edit a hidden template', async () => {
    const id = await publish(author);
    await db.update(communityTemplates).set({ status: 'hidden' }).where(eq(communityTemplates.id, id));
    const res = await app.inject({
      method: 'PUT',
      url: `/templates/${id}`,
      headers: author.auth,
      payload: body({ name: 'Edited' }),
    });
    expect(res.statusCode).toBe(409);
    const [stored] = await db.select().from(communityTemplates).where(eq(communityTemplates.id, id));
    expect(stored?.name).toBe('Calm');
  });
});
