import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { auditLogs, communityTemplates, templateLikes, users } from '../../db/schema.js';
import { signAccessToken } from '../../lib/jwt.js';
import { buildApp } from '../../app.js';
import { buildTestApp } from '../../test-utils/app.js';
import { closeDb, truncateAll } from '../../test-utils/db.js';
import { MAX_PUBLISHES_PER_DAY, REPORT_HIDE_THRESHOLD } from '../../services/templates.service.js';
import { run as moderate } from '../../scripts/moderate-templates.js';

const app = await buildTestApp();
/** Older than a day, so the new-account limits (#709) stay out of these tests. */
const ESTABLISHED = new Date(Date.now() - 30 * 86_400_000);

interface Account {
  id: string;
  auth: { authorization: string };
}

async function account(opts: { verified?: boolean; name?: string; email?: string } = {}): Promise<Account> {
  const id = randomUUID();
  const email = opts.email ?? `${id}@example.com`;
  const name = opts.name ?? 'Tester';
  await db.insert(users).values({ id, email, name, emailVerified: opts.verified ?? true, createdAt: ESTABLISHED });
  const token = await signAccessToken({ sub: id, email, name, emailVerified: opts.verified ?? true });
  return { id, auth: { authorization: `Bearer ${token}` } };
}

const item = (i: string, x = 0, y = 0, w = 8, h = 6): Record<string, unknown> => ({ i, x, y, w, h });

function body(over: Record<string, unknown> = {}, template: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'Calm focus',
    description: 'Clock and todo, nothing else',
    tags: ['minimal', 'focus'],
    template: { v: 2, items: [item('clock'), item('todo', 10)], off: ['gmail'], ...template },
    ...over,
  };
}

async function publish(
  a: Account,
  over: Record<string, unknown> = {},
  template: Record<string, unknown> = {},
): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/templates', headers: a.auth, payload: body(over, template) });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

let author: Account;
beforeEach(async () => {
  await truncateAll();
  author = await account({ name: 'Ada' });
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('public browse', () => {
  it('needs no token, never exposes an email, and is cacheable', async () => {
    const withEmailName = await account({ name: 'leak@example.com', email: 'leak@example.com' });
    await publish(author);
    await publish(withEmailName, { name: 'Other' });
    const res = await app.inject({ method: 'GET', url: '/templates' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toMatch(/public/);
    expect(res.body).not.toContain('@');
    expect(res.body).not.toContain('authorId');
    const { items } = res.json<{ items: { name: string; author: { name: string }; preview: unknown[] }[] }>();
    expect(items.map((i) => i.author.name).sort()).toEqual(['Ada', 'Anonymous']);
    expect(items[0]?.preview.length).toBe(2);
  });

  it('serves detail and data without a token, 404 for unknown and malformed ids', async () => {
    const id = await publish(author);
    const detail = await app.inject({ method: 'GET', url: `/templates/${id}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      id,
      name: 'Calm focus',
      likes: 0,
      off: ['gmail'],
      tags: ['minimal', 'focus'],
    });
    const data = await app.inject({ method: 'GET', url: `/templates/${id}/data` });
    expect(data.json()).toMatchObject({ id, name: 'Calm focus', v: 2, off: ['gmail'] });
    expect(data.json<{ items: unknown[] }>().items).toHaveLength(2);
    expect((await app.inject({ method: 'GET', url: `/templates/${randomUUID()}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/templates/not-a-uuid/data' })).statusCode).toBe(404);
  });

  it('searches by word prefix over name, description and tags, and filters by tag', async () => {
    await publish(author, { name: 'Dark dashboard', description: 'Moody evenings', tags: ['dark'] });
    await publish(author, { name: 'Sunny', description: 'Bright morning layout', tags: ['light', 'focus'] });
    const names = async (qs: string): Promise<string[]> =>
      (await app.inject({ method: 'GET', url: `/templates?${qs}` }))
        .json<{ items: { name: string }[] }>()
        .items.map((i) => i.name);
    expect(await names('q=dar')).toEqual(['Dark dashboard']);
    expect(await names('q=morning')).toEqual(['Sunny']);
    expect(await names('q=bright+lay')).toEqual(['Sunny']);
    expect(await names('q=focus')).toEqual(['Sunny']);
    expect(await names('q=%27%3B+drop+table+users%3B--')).toEqual([]);
    expect(await names('q=%21%21%21')).toEqual([]);
    expect(await names('tag=dark')).toEqual(['Dark dashboard']);
    expect(await names('tag=nope')).toEqual([]);
  });

  it('sorts new and top, and pages with a keyset cursor without gaps or repeats', async () => {
    const ids: string[] = [];
    for (let n = 0; n < 5; n++) ids.push(await publish(author, { name: `T${n}` }));
    const fan = await account();
    await db.update(communityTemplates).set({ likesCount: 3 }).where(eq(communityTemplates.id, ids[1]));
    await db.update(communityTemplates).set({ likesCount: 3 }).where(eq(communityTemplates.id, ids[3]));
    await db.update(communityTemplates).set({ likesCount: 9 }).where(eq(communityTemplates.id, ids[0]));
    void fan;

    const walk = async (sort: string): Promise<string[]> => {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let guard = 0; guard < 10; guard++) {
        const qs: string = `sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`;
        const res = await app.inject({ method: 'GET', url: `/templates?${qs}` });
        expect(res.statusCode).toBe(200);
        const page = res.json<{ items: { id: string }[]; nextCursor: string | null }>();
        expect(page.items.length).toBeLessThanOrEqual(2);
        seen.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      return seen;
    };
    expect(await walk('new')).toEqual([...ids].reverse());
    expect(await walk('top')).toEqual([ids[0], ids[3], ids[1], ids[4], ids[2]]);
  });

  it('rejects a cursor from the other sort, a forged cursor and a bad limit', async () => {
    for (let n = 0; n < 3; n++) await publish(author, { name: `T${n}` });
    const first = await app.inject({ method: 'GET', url: '/templates?limit=1' });
    const cursor = first.json<{ nextCursor: string }>().nextCursor;
    expect((await app.inject({ method: 'GET', url: `/templates?sort=top&cursor=${cursor}` })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/templates?cursor=garbage' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/templates?limit=500' })).statusCode).toBe(400);
  });

  it('is rate limited by IP when the limiter is on', async () => {
    const limited = await buildApp({ logger: false });
    try {
      let last = 0;
      for (let n = 0; n < 61; n++) {
        last = (
          await limited.inject({ method: 'GET', url: '/templates', headers: { 'fly-client-ip': '198.51.100.7' } })
        ).statusCode;
      }
      expect(last).toBe(429);
      const other = await limited.inject({
        method: 'GET',
        url: '/templates',
        headers: { 'fly-client-ip': '198.51.100.8' },
      });
      expect(other.statusCode).toBe(200);
    } finally {
      await limited.close();
    }
  });
});

describe('publish validation', () => {
  const post = (payload: unknown, a: Account = author): ReturnType<typeof app.inject> =>
    app.inject({ method: 'POST', url: '/templates', headers: a.auth, payload: payload as object });

  it('requires a sign-in', async () => {
    const res = await app.inject({ method: 'POST', url: '/templates', payload: body() });
    expect(res.statusCode).toBe(401);
  });

  it('refuses an unverified email with 403, even when the token claims verified', async () => {
    const unverified = await account({ verified: false });
    const res = await post(body(), unverified);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    const stale = await account({ verified: false });
    stale.auth = {
      authorization: `Bearer ${await signAccessToken({ sub: stale.id, email: 'x@example.com', name: 'x', emailVerified: true })}`,
    };
    expect((await post(body(), stale)).statusCode).toBe(403);
  });

  it('accepts a token whose claim is stale-false once the database says verified', async () => {
    const lateVerified = await account({ verified: true });
    lateVerified.auth = {
      authorization: `Bearer ${await signAccessToken({ sub: lateVerified.id, email: 'x@example.com', name: 'x', emailVerified: false })}`,
    };
    expect((await post(body(), lateVerified)).statusCode).toBe(201);
  });

  it('accepts a client that sends its narrow layout, and publishes the wide one only', async () => {
    const id = await publish(author, {}, { small: [item('clock')] });
    const res = await app.inject({ method: 'GET', url: `/templates/${id}/data` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).not.toHaveProperty('small');
  });

  it('refuses a layout from a newer client', async () => {
    const res = await post(body({}, { v: 3 }));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'TEMPLATE_VERSION_NEWER' });
  });

  it('requires a version', async () => {
    const payload = body();
    delete (payload['template'] as Record<string, unknown>)['v'];
    expect((await post(payload)).statusCode).toBe(400);
  });

  it('drops unknown widget ids and refuses a template left with none', async () => {
    const id = await publish(author, {}, { items: [item('clock'), item('hologram', 20)] });
    const data = await app.inject({ method: 'GET', url: `/templates/${id}/data` });
    expect(data.json<{ items: { i: string }[] }>().items.map((g) => g.i)).toEqual(['clock']);
    const none = await post(body({}, { items: [item('hologram')] }));
    expect(none.statusCode).toBe(400);
    expect(none.json()).toMatchObject({ code: 'INVALID_TEMPLATE' });
  });

  it('refuses more than 40 tiles, tiles off the 64x36 grid, and bad geometry', async () => {
    expect((await post(body({}, { items: Array.from({ length: 41 }, () => item('clock')) }))).statusCode).toBe(400);
    expect((await post(body({}, { items: [item('clock', 60, 0, 8, 4)] }))).statusCode).toBe(400);
    expect((await post(body({}, { items: [item('clock', 0, 34, 4, 4)] }))).statusCode).toBe(400);
    expect((await post(body({}, { items: [item('clock', -1)] }))).statusCode).toBe(400);
    expect((await post(body({}, { items: [item('clock', 0, 0, 0, 3)] }))).statusCode).toBe(400);
    expect((await post(body({}, { items: [{ ...item('clock'), ap: { c: 'javascript:alert(1)' } }] }))).statusCode).toBe(
      400,
    );
  });

  it('accepts the largest legal envelope: every widget once, every field at its limit (it stays under 8 KB)', async () => {
    const ids = [
      'weather',
      'links',
      'spotify',
      'clock',
      'finance',
      'focus',
      'quote',
      'player',
      'search',
      'todo',
    ].concat(['calendar', 'history', 'toptracks', 'gmail', 'github']);
    const heavy = ids.map((i, n) => ({
      ...item(i, n * 4, n % 30, 4, 4),
      g: 'abcdefgh',
      lk: true,
      z: 10,
      ov: true,
      a: 'start',
      va: 'center',
      d: 'row',
      m: { h: [1, 1], o: [2, 2], an: 'nw' },
      ap: { s: 'g', c: '#aabbccdd', sh: 1, e: ['b', 'n', 'g', 'i'], r: 1, rr: 50 },
    }));
    const res = await post(
      body(
        {},
        {
          items: heavy,
          settings: { clock: { color: 'c'.repeat(50) } },
          pinned: Array.from({ length: 20 }, () => 'x'.repeat(32)),
          off: Array.from({ length: 20 }, () => 'y'.repeat(32)),
        },
      ),
    );
    expect(res.statusCode, res.body).toBe(201);
  });

  it('strips unknown settings keys so a secret typed into a blob is never published', async () => {
    const id = await publish(
      author,
      {},
      {
        settings: {
          clock: { size: 80 },
          weather: { show: true, apiKey: 'SECRET-KEY' },
          spotify: { token: 'SECRET-TOKEN' },
        },
      },
    );
    const res = await app.inject({ method: 'GET', url: `/templates/${id}/data` });
    expect(res.body).not.toContain('SECRET');
    expect(res.json<{ settings: unknown }>().settings).toEqual({ clock: { size: 80 }, weather: { show: true } });
  });

  it('sanitises text: no HTML, no control or bidi-override characters', async () => {
    const id = await publish(author, {
      name: '  <b>Bold</b>‮ move\n<script>alert(1)</script>  ',
      description: 'line one\n\n\n\nline <img src=x onerror=1> two\u0007',
      tags: ['Minimal', 'minimal', ' Dark-Mode '],
    });
    const res = (await app.inject({ method: 'GET', url: `/templates/${id}` })).json<{
      name: string;
      description: string;
      tags: string[];
    }>();
    expect(res.name).toBe('Bold move alert(1)');
    expect(res.description).toBe('line one\n\nline two');
    expect(res.tags).toEqual(['minimal', 'dark-mode']);
    const text = `${res.name}${res.description}`;
    expect(text.includes('<') || text.includes('>')).toBe(false);
    expect([...text].some((c) => c === String.fromCharCode(0x202e) || c === String.fromCharCode(7))).toBe(false);
  });

  it('refuses an empty name, an over-long name or description, and bad tags', async () => {
    expect((await post(body({ name: '   ' }))).statusCode).toBe(400);
    expect((await post(body({ name: 'x'.repeat(41) }))).statusCode).toBe(400);
    expect((await post(body({ name: '<b></b>' }))).statusCode).toBe(400);
    expect((await post(body({ description: 'x'.repeat(201) }))).statusCode).toBe(400);
    expect((await post(body({ tags: ['a b'] }))).statusCode).toBe(400);
    expect((await post(body({ tags: ['one', 'two', 'three', 'four', 'five', 'six'] }))).statusCode).toBe(400);
  });

  it('allows at most 5 publishes per account per day and 20 published at once', async () => {
    for (let n = 0; n < MAX_PUBLISHES_PER_DAY; n++) await publish(author, { name: `T${n}` });
    const sixth = await post(body({ name: 'T6' }));
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json()).toMatchObject({ code: 'PUBLISH_LIMIT' });
    const other = await account();
    expect((await post(body(), other)).statusCode).toBe(201);

    await db.update(communityTemplates).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) });
    await db.update(auditLogs).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) });
    for (let n = 0; n < 15; n++)
      await db.insert(communityTemplates).values({
        authorId: author.id,
        name: `Old${n}`,
        data: { items: [] },
        v: 2,
        createdAt: new Date(Date.now() - 3 * 86_400_000),
      });
    const capped = await post(body({ name: 'One too many' }), author);
    expect(capped.statusCode).toBe(409);
    expect(capped.json()).toMatchObject({ code: 'TEMPLATE_LIMIT' });
  });
});

describe('author-only edits', () => {
  it('lets the author replace and delete, and nobody else', async () => {
    const id = await publish(author);
    const intruder = await account();
    const put = (a: Account, name: string): ReturnType<typeof app.inject> =>
      app.inject({ method: 'PUT', url: `/templates/${id}`, headers: a.auth, payload: body({ name }) });

    expect((await put(intruder, 'Hijack')).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/templates/${id}`, headers: intruder.auth })).statusCode).toBe(
      403,
    );
    expect((await app.inject({ method: 'PUT', url: `/templates/${id}`, payload: body() })).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'PUT', url: `/templates/${randomUUID()}`, headers: author.auth, payload: body() }))
        .statusCode,
    ).toBe(404);

    expect((await put(author, 'Renamed')).statusCode).toBe(200);
    const after = await app.inject({ method: 'GET', url: `/templates/${id}` });
    expect(after.json()).toMatchObject({ name: 'Renamed' });
    expect(
      (await app.inject({ method: 'GET', url: '/templates?q=renam' })).json<{ items: unknown[] }>().items,
    ).toHaveLength(1);
    expect(
      (await app.inject({ method: 'GET', url: '/templates?q=calm' })).json<{ items: unknown[] }>().items,
    ).toHaveLength(0);

    expect((await app.inject({ method: 'DELETE', url: `/templates/${id}`, headers: author.auth })).statusCode).toBe(
      200,
    );
    expect((await app.inject({ method: 'GET', url: `/templates/${id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/templates/${id}`, headers: author.auth })).statusCode).toBe(
      404,
    );
  });

  it('locks a template once moderation has hidden it', async () => {
    const id = await publish(author);
    await moderate(['hide', id]);
    const res = await app.inject({ method: 'PUT', url: `/templates/${id}`, headers: author.auth, payload: body() });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'TEMPLATE_LOCKED' });
    expect((await app.inject({ method: 'DELETE', url: `/templates/${id}`, headers: author.auth })).statusCode).toBe(
      200,
    );
  });
});

describe('likes', () => {
  const like = (a: Account, id: string, method: 'PUT' | 'DELETE' = 'PUT'): ReturnType<typeof app.inject> =>
    app.inject({ method, url: `/templates/${id}/like`, headers: a.auth });

  it('is idempotent in both directions and keeps the count exact', async () => {
    const id = await publish(author);
    const a = await account();
    const b = await account();
    expect((await like(a, id)).json()).toEqual({ liked: true, likes: 1 });
    expect((await like(a, id)).json()).toEqual({ liked: true, likes: 1 });
    expect((await like(b, id)).json()).toEqual({ liked: true, likes: 2 });
    expect((await app.inject({ method: 'GET', url: `/templates/${id}` })).json()).toMatchObject({ likes: 2 });
    expect((await like(a, id, 'DELETE')).json()).toEqual({ liked: false, likes: 1 });
    expect((await like(a, id, 'DELETE')).json()).toEqual({ liked: false, likes: 1 });
    expect(await db.select().from(templateLikes)).toHaveLength(1);
  });

  it('survives concurrent duplicate likes', async () => {
    const id = await publish(author);
    const a = await account();
    await Promise.all(Array.from({ length: 6 }, () => like(a, id)));
    expect((await app.inject({ method: 'GET', url: `/templates/${id}` })).json()).toMatchObject({ likes: 1 });
  });

  it('needs sign-in and a verified email, and 404s on unknown or hidden templates', async () => {
    const id = await publish(author);
    expect((await app.inject({ method: 'PUT', url: `/templates/${id}/like` })).statusCode).toBe(401);
    expect((await like(await account({ verified: false }), id)).statusCode).toBe(403);
    expect((await like(author, randomUUID())).statusCode).toBe(404);
    await moderate(['remove', id]);
    expect((await like(author, id)).statusCode).toBe(404);
  });

  it('lists what the caller liked and what the caller published, with status', async () => {
    const mine = await publish(author, { name: 'Mine' });
    const other = await account();
    const theirs = await publish(other, { name: 'Theirs' });
    await like(author, theirs);
    const likes = await app.inject({ method: 'GET', url: '/me/likes', headers: author.auth });
    expect(likes.json<{ items: { id: string }[] }>().items.map((i) => i.id)).toEqual([theirs]);
    await moderate(['hide', mine]);
    const own = await app.inject({ method: 'GET', url: '/me/templates', headers: author.auth });
    expect(own.json<{ items: { id: string; status: string }[] }>().items).toEqual([
      expect.objectContaining({ id: mine, status: 'hidden' }),
    ]);
    expect((await app.inject({ method: 'GET', url: '/me/templates' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/me/likes' })).statusCode).toBe(401);
  });
});

describe('reports', () => {
  const report = (a: Account, id: string, payload: object = { reason: 'spam' }): ReturnType<typeof app.inject> =>
    app.inject({ method: 'POST', url: `/templates/${id}/report`, headers: a.auth, payload });

  it('counts one report per user and hides the template at the threshold', async () => {
    const id = await publish(author);
    const reporters = await Promise.all(Array.from({ length: REPORT_HIDE_THRESHOLD }, () => account()));
    const first = reporters[0];
    expect((await report(first, id)).statusCode).toBe(201);
    const again = await report(first, id);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ alreadyReported: true });
    for (const r of reporters.slice(1, -1)) await report(r, id);
    expect((await app.inject({ method: 'GET', url: `/templates/${id}` })).statusCode).toBe(200);

    await report(reporters.at(-1) as Account, id);
    expect((await app.inject({ method: 'GET', url: `/templates/${id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/templates/${id}/data` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/templates' })).json<{ items: unknown[] }>().items).toHaveLength(0);
    const own = await app.inject({ method: 'GET', url: '/me/templates', headers: author.auth });
    expect(own.json<{ items: { status: string }[] }>().items[0]?.status).toBe('hidden');

    // A repeat report on the hidden template is a 404 and cannot disturb it.
    expect((await report(first, id)).statusCode).toBe(404);
  });

  it('needs sign-in, a verified email and a known reason', async () => {
    const id = await publish(author);
    expect((await app.inject({ method: 'POST', url: `/templates/${id}/report` })).statusCode).toBe(401);
    expect((await report(await account({ verified: false }), id)).statusCode).toBe(403);
    expect((await report(await account(), id, { reason: 'because' })).statusCode).toBe(400);
    expect((await report(await account(), randomUUID())).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'POST', url: `/templates/${id}/report`, headers: (await account()).auth }))
        .statusCode,
    ).toBe(201);
  });
});

describe('moderation script', () => {
  it('hides, removes and restores, and restoring resets the report counter', async () => {
    const id = await publish(author);
    await db.update(communityTemplates).set({ reportsCount: 4 }).where(eq(communityTemplates.id, id));
    expect(await moderate(['hide', id])).toBe(0);
    expect((await app.inject({ method: 'GET', url: `/templates/${id}` })).statusCode).toBe(404);
    expect(await moderate(['remove', id])).toBe(0);
    expect(await moderate(['restore', id])).toBe(0);
    expect((await app.inject({ method: 'GET', url: `/templates/${id}` })).statusCode).toBe(200);
    expect((await db.select().from(communityTemplates))[0]?.reportsCount).toBe(0);
  });

  it('exits non-zero on bad usage or an unknown id', async () => {
    expect(await moderate(['nuke', randomUUID()])).toBe(2);
    expect(await moderate(['hide'])).toBe(2);
    expect(await moderate(['hide', randomUUID()])).toBe(1);
    expect(await moderate(['hide', 'not-a-uuid'])).toBe(1);
  });
});

describe('export and account deletion', () => {
  it("exports the caller's templates, likes and reports and nobody else's", async () => {
    const mine = await publish(author, { name: 'Mine' });
    const other = await account();
    const theirs = await publish(other, { name: 'Theirs' });
    await app.inject({ method: 'PUT', url: `/templates/${theirs}/like`, headers: author.auth });
    await app.inject({
      method: 'POST',
      url: `/templates/${theirs}/report`,
      headers: author.auth,
      payload: { reason: 'spam' },
    });
    await app.inject({ method: 'PUT', url: `/templates/${mine}/like`, headers: other.auth });

    const res = await app.inject({ method: 'GET', url: '/me/export', headers: author.auth });
    const exported = res.json<Record<string, Record<string, unknown>[]>>();
    expect(exported['communityTemplates']?.map((t) => t['name'])).toEqual(['Mine']);
    expect(exported['communityTemplates']?.[0]).not.toHaveProperty('authorId');
    expect(exported['communityTemplates']?.[0]).not.toHaveProperty('search');
    expect(exported['templateLikes']?.map((l) => l['templateId'])).toEqual([theirs]);
    expect(exported['templateReports']).toEqual([expect.objectContaining({ templateId: theirs, reason: 'spam' })]);
    expect(res.body).not.toContain('Theirs');
  });

  it('deleting the account removes its templates, likes and reports and keeps other counts true', async () => {
    const mine = await publish(author, { name: 'Mine' });
    const other = await account();
    const theirs = await publish(other, { name: 'Theirs' });
    await app.inject({ method: 'PUT', url: `/templates/${theirs}/like`, headers: author.auth });
    await app.inject({ method: 'PUT', url: `/templates/${mine}/like`, headers: other.auth });

    const del = await app.inject({ method: 'DELETE', url: '/me', headers: author.auth, payload: {} });
    expect(del.statusCode).toBeLessThan(300);
    expect((await app.inject({ method: 'GET', url: `/templates/${mine}` })).statusCode).toBe(404);
    const remaining = await db.select().from(communityTemplates);
    expect(remaining.map((t) => t.name)).toEqual(['Theirs']);
    expect(await db.select().from(templateLikes)).toEqual([]);
    // The like the deleted account left on someone else's template is gone from its counter too.
    expect((await app.inject({ method: 'GET', url: `/templates/${theirs}` })).json()).toMatchObject({ likes: 0 });
  });
});

describe('CORS', () => {
  it('allows PATCH in the preflight', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/me',
      headers: { origin: 'http://localhost:3000', 'access-control-request-method': 'PATCH' },
    });
    expect(String(res.headers['access-control-allow-methods'])).toContain('PATCH');
  });
});
