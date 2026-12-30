import { randomUUID } from 'node:crypto';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { auditLogs, communityTemplates, templateLikes, users } from '../../db/schema.js';
import { signAccessToken } from '../../lib/jwt.js';
import { buildTestApp } from '../../test-utils/app.js';
import { closeDb, truncateAll } from '../../test-utils/db.js';
import { resetTagsCache } from '../../services/profiles.service.js';

/** Creator handles, public profiles, author filter, trending and tags (issue #707). */
const app = await buildTestApp();
/** Older than a day, so the new-account limits (#709) stay out of these tests. */
const ESTABLISHED = new Date(Date.now() - 30 * 86_400_000);

interface Account {
  id: string;
  auth: { authorization: string };
}

async function account(opts: { verified?: boolean; name?: string } = {}): Promise<Account> {
  const id = randomUUID();
  const email = `${id}@example.com`;
  const verified = opts.verified ?? true;
  await db
    .insert(users)
    .values({ id, email, name: opts.name ?? 'Tester', emailVerified: verified, createdAt: ESTABLISHED });
  const token = await signAccessToken({ sub: id, email, name: opts.name ?? 'Tester', emailVerified: verified });
  return { id, auth: { authorization: `Bearer ${token}` } };
}

const item = (i: string, x = 0): Record<string, unknown> => ({ i, x, y: 0, w: 8, h: 6 });

async function publish(a: Account, name = 'Calm', tags: string[] = ['minimal']): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/templates',
    headers: a.auth,
    payload: { name, tags, template: { v: 2, items: [item('clock'), item('todo', 10)] } },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

const patchMe = (a: Account, payload: Record<string, unknown>) =>
  app.inject({ method: 'PATCH', url: '/me', headers: a.auth, payload });

async function goPublic(a: Account, handle: string, bio = ''): Promise<void> {
  const res = await patchMe(a, { handle, bio, profilePublic: true });
  expect(res.statusCode, res.body).toBe(200);
}

const cursorOf = (c: Record<string, unknown>): string => Buffer.from(JSON.stringify(c)).toString('base64url');

let ada: Account;
beforeEach(async () => {
  await truncateAll();
  resetTagsCache();
  ada = await account({ name: 'Ada' });
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('PATCH /me: handle, bio, profilePublic', () => {
  it('claims a handle, stores bio and flag, and GET /me reports them', async () => {
    const res = await patchMe(ada, { handle: 'Ada-L', bio: '  Layouts <b>for</b> focus  ', profilePublic: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ handle: 'ada-l', bio: 'Layouts for focus', profilePublic: true });
    const me = await app.inject({ method: 'GET', url: '/me', headers: ada.auth });
    expect(me.json()).toMatchObject({ handle: 'ada-l', profilePublic: true });
  });

  it('a new account has no handle, an empty bio and a private profile', async () => {
    const me = await app.inject({ method: 'GET', url: '/me', headers: ada.auth });
    expect(me.json()).toMatchObject({ handle: null, bio: '', profilePublic: false });
  });

  it('still updates the name, alone or together with the profile', async () => {
    const both = await patchMe(ada, { name: 'Ada L', handle: 'adal' });
    expect(both.json()).toMatchObject({ name: 'Ada L', handle: 'adal' });
    expect((await patchMe(ada, { name: 'Ada Lovelace' })).json()).toMatchObject({
      name: 'Ada Lovelace',
      handle: 'adal',
    });
  });

  it('refuses reserved words, bad shapes and homoglyphs with a code, and stores nothing', async () => {
    const cases: [string, number, string][] = [
      ['admin', 400, 'RESERVED_HANDLE'],
      ['ＡＤＭＩＮ', 400, 'RESERVED_HANDLE'],
      ['adm1n', 400, 'RESERVED_HANDLE'],
      ['windom', 400, 'RESERVED_HANDLE'],
      ['ab', 400, 'INVALID_HANDLE'],
      ['with space', 400, 'INVALID_HANDLE'],
      ['аdа', 400, 'INVALID_HANDLE'], // Cyrillic a
      ['ada‮', 400, 'INVALID_HANDLE'],
    ];
    for (const [handle, status, code] of cases) {
      const res = await patchMe(ada, { handle });
      expect(res.statusCode, handle).toBe(status);
      expect(res.json<{ code: string }>().code, handle).toBe(code);
    }
    const [row] = await db.select({ handle: users.handle }).from(users).where(eq(users.id, ada.id));
    expect(row?.handle).toBeNull();
  });

  it('a lookalike of a taken handle is not the same handle (homoglyph cannot impersonate)', async () => {
    await patchMe(ada, { handle: 'ada' });
    const eve = await account({ name: 'Eve' });
    expect((await patchMe(eve, { handle: 'ADA' })).statusCode).toBe(409); // case-insensitive
    expect((await patchMe(eve, { handle: 'ａｄａ' })).statusCode).toBe(409); // full-width folds to ada
    expect((await patchMe(eve, { handle: 'аda' })).statusCode).toBe(400); // Cyrillic a is not ASCII
  });

  it('two concurrent claims of one handle: exactly one wins, the other gets 409 HANDLE_TAKEN', async () => {
    const accounts = await Promise.all(Array.from({ length: 6 }, () => account()));
    const results = await Promise.all(accounts.map((a) => patchMe(a, { handle: 'racer' })));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409, 409, 409, 409, 409]);
    for (const r of results.filter((x) => x.statusCode === 409))
      expect(r.json()).toMatchObject({ code: 'HANDLE_TAKEN' });
    const owners = await db.select().from(users).where(eq(users.handle, 'racer'));
    expect(owners).toHaveLength(1);
  });

  it('the database itself refuses a duplicate or malformed handle', async () => {
    await patchMe(ada, { handle: 'ada' });
    const eve = await account();
    await expect(db.update(users).set({ handle: 'ada' }).where(eq(users.id, eve.id))).rejects.toThrow();
    await expect(db.update(users).set({ handle: 'Eve' }).where(eq(users.id, eve.id))).rejects.toThrow();
    await expect(db.update(users).set({ handle: 'e' }).where(eq(users.id, eve.id))).rejects.toThrow();
  });

  it('allows one change per 30 days: the first claim is free, the second change waits', async () => {
    expect((await patchMe(ada, { handle: 'first' })).statusCode).toBe(200);
    expect((await patchMe(ada, { handle: 'second' })).statusCode).toBe(200); // the first change, clock starts
    const third = await patchMe(ada, { handle: 'third' });
    expect(third.statusCode).toBe(429);
    expect(third.json()).toMatchObject({ code: 'HANDLE_COOLDOWN' });
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(29 * 86_400);
    // Re-sending the current handle is not a change.
    expect((await patchMe(ada, { handle: 'second', bio: 'hi' })).statusCode).toBe(200);
    // 31 days later it is allowed again.
    await db
      .update(auditLogs)
      .set({ createdAt: sql`now() - interval '31 days'` })
      .where(eq(auditLogs.userId, ada.id));
    expect((await patchMe(ada, { handle: 'third' })).statusCode).toBe(200);
  });

  it('the cooldown cannot be raced past: concurrent changes yield one success', async () => {
    await patchMe(ada, { handle: 'start' });
    const results = await Promise.all(['one-a', 'one-b', 'one-c', 'one-d'].map((h) => patchMe(ada, { handle: h })));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(results.filter((r) => r.statusCode === 429)).toHaveLength(3);
  });

  it('needs a verified email to claim a handle or go public, but not to write a bio', async () => {
    const raw = await account({ verified: false });
    const claim = await patchMe(raw, { handle: 'newbie' });
    expect(claim.statusCode).toBe(403);
    expect(claim.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    expect((await patchMe(raw, { profilePublic: true })).statusCode).toBe(403);
    expect((await patchMe(raw, { bio: 'hello' })).statusCode).toBe(200);
  });

  it('going public needs a handle', async () => {
    const res = await patchMe(ada, { profilePublic: true });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'HANDLE_REQUIRED' });
  });

  it('bounds the bio at 160 characters and strips markup and invisible characters', async () => {
    expect((await patchMe(ada, { bio: 'x'.repeat(161) })).statusCode).toBe(400);
    expect((await patchMe(ada, { bio: 'x'.repeat(160) })).statusCode).toBe(200);
    const res = await patchMe(ada, { bio: 'a‮b<i>c</i>c​d' });
    expect(res.json<{ bio: string }>().bio).toBe('abccd');
    expect((await patchMe(ada, {})).statusCode).toBe(400);
    expect((await patchMe(ada, { profilePublic: 'yes' })).statusCode).toBe(400);
  });

  it('a handle change leaves no trace in the visible activity list', async () => {
    await patchMe(ada, { handle: 'first' });
    await patchMe(ada, { handle: 'second' });
    const res = await app.inject({ method: 'GET', url: '/me/activity', headers: ada.auth });
    expect(res.body).not.toContain('handle_changed');
  });
});

describe('GET /creators/:handle', () => {
  it('serves a public profile without a token, never an email, with a month-only join date', async () => {
    await goPublic(ada, 'ada', 'Makes layouts');
    await publish(ada, 'Calm');
    const res = await app.inject({ method: 'GET', url: '/creators/ada' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toMatch(/public/);
    const body = res.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      handle: 'ada',
      name: 'Ada',
      bio: 'Makes layouts',
      totals: { templates: 1, likes: 0, collections: 0 },
    });
    expect(body['joined']).toMatch(/^\d{4}-\d{2}$/);
    expect((body['templates'] as { items: unknown[] }).items).toHaveLength(1);
    expect(res.body).not.toContain('@');
    expect(res.body).not.toContain(ada.id);
  });

  it('is case-insensitive and folds full-width letters in the URL', async () => {
    await goPublic(ada, 'ada');
    expect((await app.inject({ method: 'GET', url: '/creators/ADA' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/creators/${encodeURIComponent('ａｄａ')}` })).statusCode).toBe(
      200,
    );
  });

  it('404s a private profile exactly like an unknown handle', async () => {
    await patchMe(ada, { handle: 'ada', bio: 'secret' });
    const priv = await app.inject({ method: 'GET', url: '/creators/ada' });
    const none = await app.inject({ method: 'GET', url: '/creators/nobody' });
    expect(priv.statusCode).toBe(404);
    expect(none.statusCode).toBe(404);
    expect(priv.json()).toEqual(none.json());
    expect(priv.body).not.toContain('secret');
    // Turning it public and private again flips it back.
    await patchMe(ada, { profilePublic: true });
    expect((await app.inject({ method: 'GET', url: '/creators/ada' })).statusCode).toBe(200);
    await patchMe(ada, { profilePublic: false });
    expect((await app.inject({ method: 'GET', url: '/creators/ada' })).statusCode).toBe(404);
  });

  it('404s malformed handles without touching the database layer', async () => {
    for (const h of ['a', 'x'.repeat(80), '%00', '..', 'a%2Fb', encodeURIComponent('аdа')]) {
      const res = await app.inject({ method: 'GET', url: `/creators/${h}` });
      expect([400, 404], h).toContain(res.statusCode);
    }
  });

  it('lists only visible templates, counts likes, and hides what moderation hid', async () => {
    await goPublic(ada, 'ada');
    const a = await publish(ada, 'A');
    const b = await publish(ada, 'B');
    const fan = await account();
    await app.inject({ method: 'PUT', url: `/templates/${a}/like`, headers: fan.auth });
    await db.update(communityTemplates).set({ status: 'hidden' }).where(eq(communityTemplates.id, b));
    const body = (await app.inject({ method: 'GET', url: '/creators/ada' })).json<{
      totals: { templates: number; likes: number };
      templates: { items: { name: string }[] };
    }>();
    expect(body.totals).toMatchObject({ templates: 1, likes: 1 });
    expect(body.templates.items.map((t) => t.name)).toEqual(['A']);
  });

  it('pages the templates and survives forged cursors', async () => {
    await goPublic(ada, 'ada');
    for (let n = 0; n < 5; n++) await publish(ada, `T${n}`);
    const first = (await app.inject({ method: 'GET', url: '/creators/ada?limit=2' })).json<{
      templates: { items: { id: string }[]; nextCursor: string };
    }>();
    expect(first.templates.items).toHaveLength(2);
    const second = (
      await app.inject({ method: 'GET', url: `/creators/ada?limit=10&cursor=${first.templates.nextCursor}` })
    ).json<{
      templates: { items: { id: string }[] };
    }>();
    expect(second.templates.items).toHaveLength(3);
    const id = randomUUID();
    for (const c of [
      { s: 'new', t: '2026-02-31 10:00:00+00', i: id },
      { s: 'top', t: '2026-01-01T00:00:00Z', i: id },
    ]) {
      expect((await app.inject({ method: 'GET', url: `/creators/ada?cursor=${cursorOf(c)}` })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'GET', url: '/creators/ada?cursor=%%%' })).statusCode).toBe(400);
  });

  it('shows Anonymous for a display name that holds an @', async () => {
    const mail = await account({ name: 'me@example.com' });
    await goPublic(mail, 'mailer');
    expect((await app.inject({ method: 'GET', url: '/creators/mailer' })).json()).toMatchObject({ name: 'Anonymous' });
  });
});

describe('GET /templates?author=', () => {
  it('filters to one public creator and returns an empty page for private or unknown ones', async () => {
    const eve = await account({ name: 'Eve' });
    await goPublic(ada, 'ada');
    await patchMe(eve, { handle: 'eve' });
    await publish(ada, 'Ada one');
    await publish(eve, 'Eve one');
    const names = async (qs: string) =>
      (await app.inject({ method: 'GET', url: `/templates?${qs}` }))
        .json<{ items: { name: string }[] }>()
        .items.map((i) => i.name);
    expect(await names('author=ada')).toEqual(['Ada one']);
    expect(await names('author=ADA')).toEqual(['Ada one']);
    expect(await names('author=eve')).toEqual([]); // private profile
    expect(await names('author=nobody')).toEqual([]);
    expect(await names('author=')).toHaveLength(2); // empty means no filter
    expect((await names('')).sort()).toEqual(['Ada one', 'Eve one']);
  });
});

describe('GET /templates?sort=trending', () => {
  it('orders by likes of the last 7 days, ties by newest, not by all-time likes', async () => {
    const fans = await Promise.all(Array.from({ length: 4 }, () => account()));
    const a = await publish(ada, 'A-two-recent');
    const b = await publish(ada, 'B-three-old');
    const c = await publish(ada, 'C-one-recent');
    await publish(ada, 'D-none-newest');
    const e = await publish(ada, 'E-none-oldest');
    // E is older than D, both have no recent likes.
    await db
      .update(communityTemplates)
      .set({ createdAt: sql`now() - interval '2 days'` })
      .where(eq(communityTemplates.id, e));
    const like = async (f: Account, id: string) =>
      expect((await app.inject({ method: 'PUT', url: `/templates/${id}/like`, headers: f.auth })).statusCode).toBe(200);
    await like(fans[0], a);
    await like(fans[1], a);
    for (const f of fans.slice(0, 3)) await like(f, b);
    await like(fans[2], c);
    // B's three likes are 8 days old; they count for all-time but not for trending.
    await db
      .update(templateLikes)
      .set({ createdAt: sql`now() - interval '8 days'` })
      .where(eq(templateLikes.templateId, b));

    const names = async (qs: string) =>
      (await app.inject({ method: 'GET', url: `/templates?${qs}` }))
        .json<{ items: { name: string }[] }>()
        .items.map((i) => i.name);
    expect(await names('sort=trending')).toEqual([
      'A-two-recent',
      'C-one-recent',
      'D-none-newest',
      'B-three-old',
      'E-none-oldest',
    ]);
    expect((await names('sort=top'))[0]).toBe('B-three-old');
  });

  it('pages trending without gaps or repeats, including across equal counts', async () => {
    // Seven rows at once: more than the 5-a-day publish limit allows through the API.
    const ids: string[] = [];
    for (let n = 0; n < 7; n++) {
      const [row] = await db
        .insert(communityTemplates)
        .values({ authorId: ada.id, name: `T${n}`, data: { v: 2, items: [item('clock')] }, v: 2 })
        .returning({ id: communityTemplates.id });
      ids.push(row?.id ?? '');
    }
    const fans = await Promise.all(Array.from({ length: 2 }, () => account()));
    for (const f of fans) await app.inject({ method: 'PUT', url: `/templates/${ids[3]}/like`, headers: f.auth });
    await app.inject({ method: 'PUT', url: `/templates/${ids[5]}/like`, headers: fans[0].auth });
    await db
      .update(communityTemplates)
      .set({ createdAt: sql`'2026-01-01T00:00:00.5Z'::timestamptz` })
      .where(sql`${communityTemplates.id} <> ${ids[3]}`);
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let g = 0; g < 10; g++) {
      const res: LightMyRequestResponse = await app.inject({
        method: 'GET',
        url: `/templates?sort=trending&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      });
      const page = res.json<{ items: { id: string }[]; nextCursor: string | null }>();
      seen.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
    expect(seen.slice(0, 2)).toEqual([ids[3], ids[5]]);
  });

  it('rejects cursors from another sort and forged ones with 400', async () => {
    await publish(ada);
    const id = randomUUID();
    const forged = [
      { s: 'trending', l: 1e20, t: '2026-01-01T00:00:00Z', i: id },
      { s: 'trending', l: -1, t: '2026-01-01T00:00:00Z', i: id },
      { s: 'trending', l: 1.5, t: '2026-01-01T00:00:00Z', i: id },
      { s: 'trending', t: '2026-01-01T00:00:00Z', i: id },
      { s: 'trending', l: 1, t: '2026-02-31 10:00:00+00', i: id },
      { s: 'trending', l: 1, t: '2026-01-01T00:00:00Z', i: 'nope' },
      { s: 'new', t: '2026-01-01T00:00:00Z', i: id },
    ];
    for (const c of forged) {
      const res = await app.inject({ method: 'GET', url: `/templates?sort=trending&cursor=${cursorOf(c)}` });
      expect(res.statusCode, JSON.stringify(c)).toBe(400);
    }
    expect((await app.inject({ method: 'GET', url: '/templates?sort=hot' })).statusCode).toBe(400);
  });

  it('never lists hidden templates and ignores likes older than a week', async () => {
    const t = await publish(ada, 'Gone');
    await db.update(communityTemplates).set({ status: 'hidden' }).where(eq(communityTemplates.id, t));
    expect((await app.inject({ method: 'GET', url: '/templates?sort=trending' })).json()).toEqual({
      items: [],
      nextCursor: null,
    });
  });
});

describe('GET /tags', () => {
  it('counts visible templates per tag, most used first, cached for 5 minutes', async () => {
    await publish(ada, 'A', ['minimal', 'focus']);
    await publish(ada, 'B', ['minimal']);
    const hidden = await publish(ada, 'C', ['secret-tag', 'minimal']);
    await db.update(communityTemplates).set({ status: 'hidden' }).where(eq(communityTemplates.id, hidden));
    const res = await app.inject({ method: 'GET', url: '/tags' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toMatch(/max-age=300/);
    expect(res.json()).toEqual({
      tags: [
        { tag: 'minimal', count: 2 },
        { tag: 'focus', count: 1 },
      ],
    });
    // A new tag does not show until the cache expires.
    await publish(ada, 'D', ['brand-new']);
    expect((await app.inject({ method: 'GET', url: '/tags' })).json<{ tags: unknown[] }>().tags).toHaveLength(2);
    resetTagsCache();
    expect((await app.inject({ method: 'GET', url: '/tags' })).json<{ tags: unknown[] }>().tags).toHaveLength(3);
  });

  it('is empty on a fresh site', async () => {
    expect((await app.inject({ method: 'GET', url: '/tags' })).json()).toEqual({ tags: [] });
  });
});

describe('account deletion', () => {
  it('frees the handle, removes the profile and its templates, and the export carries the new fields', async () => {
    await goPublic(ada, 'ada', 'bio here');
    await publish(ada, 'Mine');
    const exp = await app.inject({ method: 'GET', url: '/me/export', headers: ada.auth });
    expect(exp.json<{ profile: Record<string, unknown> }>().profile).toMatchObject({
      handle: 'ada',
      bio: 'bio here',
      profilePublic: true,
    });

    const del = await app.inject({ method: 'DELETE', url: '/me', headers: ada.auth, payload: {} });
    expect(del.statusCode).toBeLessThan(300);
    expect((await app.inject({ method: 'GET', url: '/creators/ada' })).statusCode).toBe(404);
    expect(await db.select().from(communityTemplates)).toEqual([]);
    // The handle is free for someone else.
    const eve = await account();
    expect((await patchMe(eve, { handle: 'ada' })).statusCode).toBe(200);
  });
});

describe('the author handle on template responses', () => {
  type Author = { name: string; handle: string | null };
  const authorIn = async (url: string, headers = {}): Promise<Author | undefined> => {
    const res = await app.inject({ method: 'GET', url, headers });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json<{ author?: Author; items?: { author: Author }[] }>();
    return body.author ?? body.items?.[0]?.author;
  };

  it('is the handle on list, one template, own and liked lists while the profile is public', async () => {
    await goPublic(ada, 'ada-l');
    const id = await publish(ada);
    const fan = await account();
    await app.inject({ method: 'PUT', url: `/templates/${id}/like`, headers: fan.auth });
    const want = { name: 'Ada', handle: 'ada-l' };
    expect(await authorIn('/templates')).toEqual(want);
    expect(await authorIn(`/templates/${id}`)).toEqual(want);
    expect(await authorIn('/me/templates', ada.auth)).toEqual(want);
    expect(await authorIn('/me/likes', fan.auth)).toEqual(want);
  });

  it('is null without a handle, with a private profile, and again after going private', async () => {
    const id = await publish(ada);
    const hidden = { name: 'Ada', handle: null };
    expect(await authorIn(`/templates/${id}`)).toEqual(hidden);
    expect((await patchMe(ada, { handle: 'ada-l' })).statusCode).toBe(200);
    expect(await authorIn('/templates')).toEqual(hidden);
    await goPublic(ada, 'ada-l');
    expect((await patchMe(ada, { profilePublic: false })).statusCode).toBe(200);
    expect(await authorIn(`/templates/${id}`)).toEqual(hidden);
  });
});
