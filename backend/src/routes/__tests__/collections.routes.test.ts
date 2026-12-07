import { randomUUID } from 'node:crypto';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { collectionItems, collectionReports, collections, communityTemplates, users } from '../../db/schema.js';
import { signAccessToken } from '../../lib/jwt.js';
import { buildTestApp } from '../../test-utils/app.js';
import { closeDb, truncateAll } from '../../test-utils/db.js';
import {
  MAX_COLLECTIONS_PER_USER,
  MAX_ITEMS_PER_COLLECTION,
  moderateCollection,
} from '../../services/collections.service.js';
import { REPORT_HIDE_THRESHOLD } from '../../services/templates.service.js';
import { run as moderate } from '../../scripts/moderate-templates.js';

/** Collections: CRUD, caps, ownership, reports, cascade and cursors (issue #707). */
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

/** A template row straight in the database: the publish API caps at 5 a day, collections need dozens. */
async function template(authorId: string, name = 'T'): Promise<string> {
  const [row] = await db
    .insert(communityTemplates)
    .values({ authorId, name, data: { v: 2, items: [{ i: 'clock', x: 0, y: 0, w: 8, h: 6 }] }, v: 2 })
    .returning({ id: communityTemplates.id });
  return row?.id ?? '';
}

const create = (a: Account, payload: Record<string, unknown> = { name: 'Favourites' }) =>
  app.inject({ method: 'POST', url: '/collections', headers: a.auth, payload });
const add = (a: Account, col: string, tpl: string) =>
  app.inject({ method: 'PUT', url: `/collections/${col}/items/${tpl}`, headers: a.auth });
const remove = (a: Account, col: string, tpl: string) =>
  app.inject({ method: 'DELETE', url: `/collections/${col}/items/${tpl}`, headers: a.auth });
const cursorOf = (c: Record<string, unknown>): string => Buffer.from(JSON.stringify(c)).toString('base64url');

async function shelf(a: Account, payload: Record<string, unknown> = { name: 'Favourites' }): Promise<string> {
  const res = await create(a, payload);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string }>().id;
}

let ada: Account;
let eve: Account;
beforeEach(async () => {
  await truncateAll();
  ada = await account({ name: 'Ada' });
  eve = await account({ name: 'Eve' });
});
afterAll(async () => {
  await app.close();
  await closeDb();
});

describe('create, read, update, delete', () => {
  it('creates a public collection by default and serves it without a token', async () => {
    const id = await shelf(ada, { name: '  Calm <b>layouts</b> ', description: 'for focus' });
    const t = await template(ada.id, 'Calm');
    expect((await add(ada, id, t)).json()).toEqual({ inCollection: true, itemsCount: 1 });
    const res = await app.inject({ method: 'GET', url: `/collections/${id}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toMatch(/public/);
    expect(res.json()).toMatchObject({
      id,
      name: 'Calm layouts',
      description: 'for focus',
      visibility: 'public',
      itemsCount: 1,
      owner: { name: 'Ada', handle: null },
      items: [expect.objectContaining({ id: t, name: 'Calm' })],
    });
    expect(res.body).not.toContain('@');
    expect(res.body).not.toContain(ada.id);
    expect(res.body).not.toContain('status');
  });

  it('shows the owner handle only while the owner profile is public', async () => {
    const id = await shelf(ada);
    await add(ada, id, await template(ada.id));
    await db.update(users).set({ handle: 'ada' }).where(eq(users.id, ada.id));
    expect((await app.inject({ method: 'GET', url: `/collections/${id}` })).json()).toMatchObject({
      owner: { handle: null },
    });
    await db.update(users).set({ profilePublic: true }).where(eq(users.id, ada.id));
    expect((await app.inject({ method: 'GET', url: `/collections/${id}` })).json()).toMatchObject({
      owner: { handle: 'ada' },
    });
  });

  it('needs sign-in and a verified email, and validates the body', async () => {
    expect((await app.inject({ method: 'POST', url: '/collections', payload: { name: 'x' } })).statusCode).toBe(401);
    const raw = await account({ verified: false });
    const res = await create(raw);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    for (const bad of [
      {},
      { name: '' },
      { name: 'x'.repeat(41) },
      { name: 'ok', description: 'd'.repeat(201) },
      { name: 'ok', visibility: 'secret' },
      { name: 'ok', extra: 1 },
    ]) {
      const r = await create(ada, bad);
      // An unknown extra key is ignored (like templates); the rest are refused.
      expect(r.statusCode, JSON.stringify(bad)).toBe('extra' in bad ? 201 : 400);
    }
  });

  it('private collections are 404 to everyone but the owner, who reads them through /me', async () => {
    const id = await shelf(ada, { name: 'Mine', visibility: 'private' });
    await add(ada, id, await template(ada.id));
    expect((await app.inject({ method: 'GET', url: `/collections/${id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/collections' })).json()).toEqual({ items: [], nextCursor: null });
    expect((await app.inject({ method: 'GET', url: `/me/collections/${id}`, headers: ada.auth })).json()).toMatchObject(
      {
        name: 'Mine',
        visibility: 'private',
        status: 'visible',
        items: [expect.anything()],
      },
    );
    expect((await app.inject({ method: 'GET', url: `/me/collections/${id}`, headers: eve.auth })).statusCode).toBe(404);
    const mine = (await app.inject({ method: 'GET', url: '/me/collections', headers: ada.auth })).json<{
      items: { id: string }[];
    }>();
    expect(mine.items.map((c) => c.id)).toEqual([id]);
    expect((await app.inject({ method: 'GET', url: '/me/collections', headers: eve.auth })).json()).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it('only the owner can rename, change visibility or delete; others get 403, unknown ids 404', async () => {
    const id = await shelf(ada);
    const patch = (a: Account, payload: Record<string, unknown>, target = id) =>
      app.inject({ method: 'PATCH', url: `/collections/${target}`, headers: a.auth, payload });
    expect((await patch(eve, { name: 'Mine now' })).statusCode).toBe(403);
    expect((await app.inject({ method: 'DELETE', url: `/collections/${id}`, headers: eve.auth })).statusCode).toBe(403);
    expect((await patch(ada, { name: 'Renamed', visibility: 'private' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/collections/${id}` })).statusCode).toBe(404);
    expect((await patch(ada, {})).statusCode).toBe(400);
    expect((await patch(ada, { name: 'x' }, randomUUID())).statusCode).toBe(404);
    expect((await patch(ada, { name: 'x' }, 'not-a-uuid')).statusCode).toBe(404);
    expect((await patch(ada, { name: 'x' }, 'x'.repeat(80))).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/collections/${id}`, headers: ada.auth })).json()).toEqual({
      success: true,
    });
    expect((await app.inject({ method: 'GET', url: `/me/collections/${id}`, headers: ada.auth })).statusCode).toBe(404);
  });

  it('deleting a collection keeps its templates', async () => {
    const id = await shelf(ada);
    const t = await template(eve.id, 'Theirs');
    await add(ada, id, t);
    await app.inject({ method: 'DELETE', url: `/collections/${id}`, headers: ada.auth });
    expect(await db.select().from(collectionItems)).toEqual([]);
    expect((await app.inject({ method: 'GET', url: `/templates/${t}` })).statusCode).toBe(200);
  });
});

describe('items', () => {
  it('add and remove are idempotent and keep the count true', async () => {
    const id = await shelf(ada);
    const t1 = await template(eve.id, 'One');
    const t2 = await template(eve.id, 'Two');
    expect((await add(ada, id, t1)).json()).toEqual({ inCollection: true, itemsCount: 1 });
    expect((await add(ada, id, t1)).json()).toEqual({ inCollection: true, itemsCount: 1 });
    expect((await add(ada, id, t2)).json()).toEqual({ inCollection: true, itemsCount: 2 });
    expect((await remove(ada, id, t1)).json()).toEqual({ inCollection: false, itemsCount: 1 });
    expect((await remove(ada, id, t1)).json()).toEqual({ inCollection: false, itemsCount: 1 });
    expect((await remove(ada, id, randomUUID())).json()).toEqual({ inCollection: false, itemsCount: 1 });
    expect((await remove(ada, id, 'junk')).json()).toEqual({ inCollection: false, itemsCount: 1 });
    const [row] = await db.select().from(collections).where(eq(collections.id, id));
    expect(row?.itemsCount).toBe(1);
  });

  it('keeps the order they were added in, also after a removal', async () => {
    const id = await shelf(ada);
    const ts: string[] = [];
    for (const n of ['A', 'B', 'C', 'D']) ts.push(await template(eve.id, n));
    for (const t of ts) await add(ada, id, t);
    await remove(ada, id, ts[1]);
    await add(ada, id, ts[1]);
    const names = (await app.inject({ method: 'GET', url: `/collections/${id}` }))
      .json<{ items: { name: string }[] }>()
      .items.map((i) => i.name);
    expect(names).toEqual(['A', 'C', 'D', 'B']);
  });

  it('only the owner may add or remove; the template must exist and be visible', async () => {
    const id = await shelf(ada);
    const t = await template(eve.id);
    expect((await add(eve, id, t)).statusCode).toBe(403);
    expect((await remove(eve, id, t)).statusCode).toBe(403);
    expect((await add(ada, randomUUID(), t)).statusCode).toBe(404);
    expect((await add(ada, id, randomUUID())).statusCode).toBe(404);
    expect((await add(ada, id, 'junk')).statusCode).toBe(404);
    await db.update(communityTemplates).set({ status: 'hidden' }).where(eq(communityTemplates.id, t));
    expect((await add(ada, id, t)).statusCode).toBe(404);
    expect((await add({ id: ada.id, auth: { authorization: '' } }, id, t)).statusCode).toBe(401);
    const raw = await account({ verified: false });
    const mine = await shelf(ada, { name: 'Other' });
    expect((await add(raw, mine, t)).statusCode).toBe(403);
  });

  it('a template that moderation hides disappears from the shelf, and a deleted one is gone', async () => {
    const id = await shelf(ada);
    const t1 = await template(eve.id, 'Keep');
    const t2 = await template(eve.id, 'Hide');
    const t3 = await template(eve.id, 'Delete');
    for (const t of [t1, t2, t3]) await add(ada, id, t);
    await db.update(communityTemplates).set({ status: 'hidden' }).where(eq(communityTemplates.id, t2));
    await db.delete(communityTemplates).where(eq(communityTemplates.id, t3));
    const body = (await app.inject({ method: 'GET', url: `/collections/${id}` })).json<{
      items: { name: string }[];
      itemsCount: number;
    }>();
    expect(body.items.map((i) => i.name)).toEqual(['Keep']);
    expect(body.itemsCount).toBe(1);
  });
});

describe('caps', () => {
  it(`allows ${MAX_ITEMS_PER_COLLECTION} templates per collection and refuses the next with 409 COLLECTION_FULL`, async () => {
    const id = await shelf(ada);
    const ts: string[] = [];
    for (let n = 0; n < MAX_ITEMS_PER_COLLECTION + 1; n++) ts.push(await template(eve.id, `T${n}`));
    for (const t of ts.slice(0, MAX_ITEMS_PER_COLLECTION)) expect((await add(ada, id, t)).statusCode).toBe(200);
    const full = await add(ada, id, ts[MAX_ITEMS_PER_COLLECTION]);
    expect(full.statusCode).toBe(409);
    expect(full.json()).toMatchObject({ code: 'COLLECTION_FULL' });
    // Re-adding a member is not "adding": still idempotent when full.
    expect((await add(ada, id, ts[0])).json()).toEqual({
      inCollection: true,
      itemsCount: MAX_ITEMS_PER_COLLECTION,
    });
    // Room again after a removal.
    await remove(ada, id, ts[0]);
    expect((await add(ada, id, ts[MAX_ITEMS_PER_COLLECTION])).statusCode).toBe(200);
  });

  it('concurrent adds cannot overshoot the item cap', async () => {
    const id = await shelf(ada);
    const ts: string[] = [];
    for (let n = 0; n < MAX_ITEMS_PER_COLLECTION + 6; n++) ts.push(await template(eve.id, `T${n}`));
    for (const t of ts.slice(0, MAX_ITEMS_PER_COLLECTION - 3)) await add(ada, id, t);
    const results = await Promise.all(ts.slice(MAX_ITEMS_PER_COLLECTION - 3).map((t) => add(ada, id, t)));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(3);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(6);
    const rows = await db.select().from(collectionItems).where(eq(collectionItems.collectionId, id));
    expect(rows).toHaveLength(MAX_ITEMS_PER_COLLECTION);
    expect(new Set(rows.map((r) => r.position)).size).toBe(MAX_ITEMS_PER_COLLECTION);
  });

  it(`allows ${MAX_COLLECTIONS_PER_USER} collections per account, even created at once`, async () => {
    for (let n = 0; n < MAX_COLLECTIONS_PER_USER - 4; n++) await shelf(ada, { name: `C${n}` });
    const burst = await Promise.all(Array.from({ length: 8 }, (_, n) => create(ada, { name: `B${n}` })));
    expect(burst.filter((r) => r.statusCode === 201)).toHaveLength(4);
    const refused = burst.filter((r) => r.statusCode === 409);
    expect(refused).toHaveLength(4);
    expect(refused[0]?.json()).toMatchObject({ code: 'COLLECTION_LIMIT' });
    const [{ n }] = (await db
      .select({ n: sql<number>`count(*)::int` })
      .from(collections)
      .where(eq(collections.ownerId, ada.id))) as [{ n: number }];
    expect(n).toBe(MAX_COLLECTIONS_PER_USER);
    // Another account is unaffected, and a delete makes room.
    expect((await create(eve)).statusCode).toBe(201);
    const one = (await app.inject({ method: 'GET', url: '/me/collections', headers: ada.auth })).json<{
      items: { id: string }[];
    }>().items[0];
    await app.inject({ method: 'DELETE', url: `/collections/${one?.id}`, headers: ada.auth });
    expect((await create(ada)).statusCode).toBe(201);
  });
});

describe('public listing', () => {
  it('lists public, visible, non-empty collections newest first, and top by size', async () => {
    const empty = await shelf(ada, { name: 'Empty' });
    const small = await shelf(ada, { name: 'Small' });
    const big = await shelf(eve, { name: 'Big' });
    const priv = await shelf(eve, { name: 'Private', visibility: 'private' });
    const t = [await template(ada.id), await template(ada.id), await template(ada.id)];
    await add(ada, small, t[0]);
    for (const x of t) await add(eve, big, x);
    await add(eve, priv, t[0]);
    expect(empty).toBeTruthy();
    const names = async (qs: string) =>
      (await app.inject({ method: 'GET', url: `/collections?${qs}` }))
        .json<{ items: { name: string }[] }>()
        .items.map((c) => c.name);
    expect(await names('')).toEqual(['Big', 'Small']);
    expect(await names('sort=top')).toEqual(['Big', 'Small']);
    await db.update(collections).set({ status: 'hidden' }).where(eq(collections.id, big));
    expect(await names('sort=top')).toEqual(['Small']);
    const res = await app.inject({ method: 'GET', url: '/collections' });
    expect(res.headers['cache-control']).toMatch(/public/);
    expect(res.body).not.toContain('@');
  });

  it('pages both sorts without gaps or repeats when rows tie', async () => {
    const t = await template(ada.id);
    for (let n = 0; n < 5; n++) {
      const id = await shelf(n % 2 ? ada : eve, { name: `C${n}` });
      await add(n % 2 ? ada : eve, id, t);
    }
    await db.update(collections).set({ createdAt: sql`'2026-01-01T00:00:00.5Z'::timestamptz` });
    for (const sort of ['new', 'top']) {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let g = 0; g < 10; g++) {
        const res: LightMyRequestResponse = await app.inject({
          method: 'GET',
          url: `/collections?sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        });
        const page = res.json<{ items: { id: string }[]; nextCursor: string | null }>();
        seen.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      expect(seen, sort).toHaveLength(5);
      expect(new Set(seen).size, sort).toBe(5);
    }
  });

  it('answers 400, never 500, to forged, foreign and garbage cursors', async () => {
    const id = randomUUID();
    const forged = [
      { s: 'new', t: 'Dec 7 2026', i: id },
      { s: 'new', t: '2026-02-31 10:00:00+00', i: id },
      { s: 'new', t: '2026-01-01T00:00:00Z', i: 'x' },
      { s: 'top', l: 1e20, t: '2026-01-01T00:00:00Z', i: id },
      { s: 'top', l: -3, t: '2026-01-01T00:00:00Z', i: id },
      { s: 'top', t: '2026-01-01T00:00:00Z', i: id },
      { s: 'trending', l: 1, t: '2026-01-01T00:00:00Z', i: id },
      { s: 'top', l: 1, t: "2026-01-01T00:00:00Z'; drop table users;--", i: id },
    ];
    for (const sort of ['new', 'top']) {
      for (const c of forged) {
        const res = await app.inject({ method: 'GET', url: `/collections?sort=${sort}&cursor=${cursorOf(c)}` });
        // A cursor issued for the other sort, or for none, is refused; one valid for this sort is simply a page.
        expect([200, 400], `${sort} ${JSON.stringify(c)}`).toContain(res.statusCode);
        if (c.s !== sort) expect(res.statusCode).toBe(400);
      }
    }
    for (const junk of [
      '%%%',
      'e30',
      cursorOf({}),
      'x'.repeat(401),
      Buffer.from('[1,2]').toString('base64url'),
      Buffer.from('null').toString('base64url'),
    ]) {
      expect((await app.inject({ method: 'GET', url: `/collections?cursor=${junk}` })).statusCode, junk).toBe(400);
      expect(
        (await app.inject({ method: 'GET', url: `/me/collections?cursor=${junk}`, headers: ada.auth })).statusCode,
        junk,
      ).toBe(400);
    }
    expect((await app.inject({ method: 'GET', url: '/collections?limit=0' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/collections?limit=51' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/collections?sort=hot' })).statusCode).toBe(400);
  });
});

describe('reports', () => {
  it(`hides a collection after ${REPORT_HIDE_THRESHOLD} reports from distinct users, not before`, async () => {
    const id = await shelf(ada);
    await add(ada, id, await template(ada.id));
    const reporters = await Promise.all(Array.from({ length: REPORT_HIDE_THRESHOLD }, () => account()));
    const report = (a: Account, reason?: string) =>
      app.inject({
        method: 'POST',
        url: `/collections/${id}/report`,
        headers: a.auth,
        payload: reason ? { reason } : {},
      });
    const first = await report(reporters[0], 'spam');
    expect(first.statusCode).toBe(201);
    expect((await report(reporters[0])).json()).toEqual({ reported: true, alreadyReported: true });
    expect((await report(reporters[0])).statusCode).toBe(200);
    for (const r of reporters.slice(1, -1)) expect((await report(r)).statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: `/collections/${id}` })).statusCode).toBe(200);
    expect((await report(reporters.at(-1) as Account)).statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: `/collections/${id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/collections' })).json()).toEqual({ items: [], nextCursor: null });
    // The owner still sees it, with its status, and cannot edit it.
    expect((await app.inject({ method: 'GET', url: `/me/collections/${id}`, headers: ada.auth })).json()).toMatchObject(
      { status: 'hidden' },
    );
    const edit = await app.inject({
      method: 'PATCH',
      url: `/collections/${id}`,
      headers: ada.auth,
      payload: { name: 'Sneaky' },
    });
    expect(edit.statusCode).toBe(409);
    expect(edit.json()).toMatchObject({ code: 'COLLECTION_LOCKED' });
    expect((await add(ada, id, await template(ada.id))).statusCode).toBe(409);
    // Removing from a locked shelf is allowed; so is deleting it.
    expect((await app.inject({ method: 'DELETE', url: `/collections/${id}`, headers: ada.auth })).statusCode).toBe(200);
  });

  it('refuses a bad reason, an unverified reporter, private and unknown collections', async () => {
    const id = await shelf(ada);
    const priv = await shelf(ada, { name: 'Private', visibility: 'private' });
    const post = (a: Account, target: string, payload: Record<string, unknown> = {}) =>
      app.inject({ method: 'POST', url: `/collections/${target}/report`, headers: a.auth, payload });
    expect((await post(eve, id, { reason: 'because' })).statusCode).toBe(400);
    expect((await post(await account({ verified: false }), id)).statusCode).toBe(403);
    expect((await post(eve, priv)).statusCode).toBe(404);
    expect((await post(eve, randomUUID())).statusCode).toBe(404);
    expect((await post(eve, 'junk')).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/collections/${id}/report`, payload: {} })).statusCode).toBe(401);
  });

  it('the moderation script hides, restores (zeroing reports) and removes a collection', async () => {
    const id = await shelf(ada);
    await db.insert(collectionReports).values({ userId: eve.id, collectionId: id, reason: 'spam' });
    await db.update(collections).set({ reportsCount: 4 }).where(eq(collections.id, id));
    expect(await moderate(['hide', id, 'collection'])).toBe(0);
    expect((await db.select().from(collections).where(eq(collections.id, id)))[0]?.status).toBe('hidden');
    expect(await moderate(['restore', id, 'collection'])).toBe(0);
    const [row] = await db.select().from(collections).where(eq(collections.id, id));
    expect(row).toMatchObject({ status: 'visible', reportsCount: 0 });
    expect(await moderateCollection(id, 'remove')).toBe('removed');
    expect(await moderate(['hide', randomUUID(), 'collection'])).toBe(1);
    expect(await moderate(['hide', id, 'profile'])).toBe(2);
  });
});

describe('account deletion and export', () => {
  it('deleting the owner removes their collections, items and reports; others keep theirs', async () => {
    const mine = await shelf(ada, { name: 'Mine' });
    const theirs = await shelf(eve, { name: 'Theirs' });
    const tpl = await template(eve.id);
    await add(ada, mine, tpl);
    await add(eve, theirs, tpl);
    await app.inject({ method: 'POST', url: `/collections/${theirs}/report`, headers: ada.auth, payload: {} });
    const del = await app.inject({ method: 'DELETE', url: '/me', headers: ada.auth, payload: {} });
    expect(del.statusCode).toBeLessThan(300);
    expect((await db.select().from(collections)).map((c) => c.name)).toEqual(['Theirs']);
    expect((await db.select().from(collectionItems)).map((i) => i.collectionId)).toEqual([theirs]);
    expect(await db.select().from(collectionReports)).toEqual([]);
  });

  it('deleting a template author removes the template from other peoples shelves and keeps the count true', async () => {
    const id = await shelf(ada);
    const t1 = await template(eve.id, 'Eves');
    const t2 = await template(ada.id, 'Adas');
    await add(ada, id, t1);
    await add(ada, id, t2);
    await app.inject({ method: 'DELETE', url: '/me', headers: eve.auth, payload: {} });
    const body = (await app.inject({ method: 'GET', url: `/collections/${id}` })).json<{
      items: { name: string }[];
      itemsCount: number;
    }>();
    expect(body.items.map((i) => i.name)).toEqual(['Adas']);
    expect(body.itemsCount).toBe(1);
  });

  it('exports your collections, their items and your reports, and nothing of anyone else', async () => {
    const mine = await shelf(ada, { name: 'Mine', visibility: 'private' });
    const theirs = await shelf(eve, { name: 'Theirs' });
    const t = await template(eve.id);
    await add(ada, mine, t);
    await add(eve, theirs, t);
    await app.inject({
      method: 'POST',
      url: `/collections/${theirs}/report`,
      headers: ada.auth,
      payload: { reason: 'spam' },
    });
    const res = await app.inject({ method: 'GET', url: '/me/export', headers: ada.auth });
    const out = res.json<Record<string, Record<string, unknown>[]>>();
    expect(out['collections']).toEqual([expect.objectContaining({ id: mine, name: 'Mine', visibility: 'private' })]);
    expect(out['collectionItems']).toEqual([
      expect.objectContaining({ collectionId: mine, templateId: t, position: 0 }),
    ]);
    expect(out['collectionReports']).toEqual([expect.objectContaining({ collectionId: theirs, reason: 'spam' })]);
    expect(res.body).not.toContain('Theirs');
    expect(Object.keys(out['collections']?.[0] ?? {})).not.toContain('reportsCount');
  });
});
