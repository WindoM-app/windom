import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { LightMyRequestResponse } from 'fastify';
import { db } from '../../db/client.js';
import { auditLogs, collections, communityTemplates, templateLikes, users } from '../../db/schema.js';
import { signAccessToken } from '../../lib/jwt.js';
import { listUserActivity, purgeSpentTokens } from '../../services/audit.service.js';
import {
  MAX_LIKES_PER_DAY,
  MAX_LIKES_PER_NETWORK,
  MAX_PUBLISHES_PER_DAY,
  NEW_ACCOUNT_MAX_LIKES_PER_DAY,
  NEW_ACCOUNT_MAX_PUBLISHES_PER_DAY,
} from '../../services/templates.service.js';
import { MAX_COLLECTIONS_PER_DAY, NEW_ACCOUNT_MAX_COLLECTIONS_PER_DAY } from '../../services/collections.service.js';
import { buildTestApp } from '../../test-utils/app.js';
import { closeDb, truncateAll } from '../../test-utils/db.js';

/** Like-farming and spam limits (issue #709). */
const app = await buildTestApp();

beforeEach(truncateAll);
afterAll(async () => {
  await app.close();
  await closeDb();
});

interface Account {
  id: string;
  auth: { authorization: string };
}

async function account(age: 'new' | 'old' = 'old'): Promise<Account> {
  const id = randomUUID();
  const email = `${id}@example.com`;
  await db.insert(users).values({
    id,
    email,
    name: 'T',
    emailVerified: true,
    createdAt: new Date(Date.now() - (age === 'old' ? 30 * 86_400_000 : 60_000)),
  });
  const token = await signAccessToken({ sub: id, email, name: 'T', emailVerified: true });
  return { id, auth: { authorization: `Bearer ${token}` } };
}

const DATA = { v: 2, items: [{ i: 'clock', x: 0, y: 0, w: 8, h: 6 }] };

async function templates(authorId: string, n: number): Promise<string[]> {
  const rows = await db
    .insert(communityTemplates)
    .values(Array.from({ length: n }, (_, i) => ({ authorId, name: `T${i}`, data: DATA, v: 2 })))
    .returning({ id: communityTemplates.id });
  return rows.map((r) => r.id);
}

let host = 0;
/** A different address each time, so only the tests about one network share one. */
const freshIp = (): string => `198.18.${Math.floor(++host / 250)}.${(host % 250) + 1}`;

const like = (a: Account, id: string, ip: string = freshIp()): Promise<LightMyRequestResponse> =>
  app.inject({ method: 'PUT', url: `/templates/${id}/like`, headers: { ...a.auth, 'fly-client-ip': ip } });
const unlike = (a: Account, id: string): Promise<LightMyRequestResponse> =>
  app.inject({ method: 'DELETE', url: `/templates/${id}/like`, headers: a.auth });
const publish = (a: Account): Promise<LightMyRequestResponse> =>
  app.inject({ method: 'POST', url: '/templates', headers: a.auth, payload: { name: 'N', template: DATA } });
const shelf = (a: Account): Promise<LightMyRequestResponse> =>
  app.inject({ method: 'POST', url: '/collections', headers: a.auth, payload: { name: 'N' } });

describe.each([
  ['new', NEW_ACCOUNT_MAX_LIKES_PER_DAY],
  ['old', MAX_LIKES_PER_DAY],
] as const)('likes per day, %s account', (age, max) => {
  it(`stops at ${max}`, async () => {
    const author = await account();
    const fan = await account(age);
    const ids = await templates(author.id, max + 1);
    await db.insert(templateLikes).values(ids.slice(0, max - 1).map((templateId) => ({ userId: fan.id, templateId })));

    expect((await like(fan, ids[max - 1])).statusCode).toBe(200);
    const res = await like(fan, ids[max]);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'LIKE_LIMIT' });
    // Repeating a like that exists and taking one back still work at the limit.
    expect((await like(fan, ids[0])).statusCode).toBe(200);
    expect((await unlike(fan, ids[0])).statusCode).toBe(200);
  });
});

describe('likes per day under concurrency', () => {
  it('does not let parallel requests pass the limit', async () => {
    const author = await account();
    const fan = await account('new');
    const ids = await templates(author.id, NEW_ACCOUNT_MAX_LIKES_PER_DAY + 4);
    const seeded = NEW_ACCOUNT_MAX_LIKES_PER_DAY - 2;
    await db.insert(templateLikes).values(ids.slice(0, seeded).map((templateId) => ({ userId: fan.id, templateId })));
    const res = await Promise.all(ids.slice(seeded).map((id) => like(fan, id)));
    expect(res.filter((r) => r.statusCode === 200)).toHaveLength(2);
  });
});

describe('likes on one template from one network', () => {
  it(`counts ${MAX_LIKES_PER_NETWORK} accounts and refuses the next, without keeping the address`, async () => {
    const author = await account();
    const [id, other] = await templates(author.id, 2);
    for (let n = 0; n < MAX_LIKES_PER_NETWORK; n++) {
      expect((await like(await account(), id, '203.0.113.7')).statusCode).toBe(200);
    }
    const extra = await account();
    const res = await like(extra, id, '203.0.113.7');
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'LIKE_LIMIT' });
    expect((await like(extra, other, '203.0.113.7')).statusCode).toBe(200);
    expect((await like(extra, id, '203.0.113.8')).statusCode).toBe(200);
    for (const row of await db.select().from(templateLikes)) expect(row.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('treats an IPv6 /64 as one network', async () => {
    const author = await account();
    const [id] = await templates(author.id, 1);
    for (let n = 1; n <= MAX_LIKES_PER_NETWORK; n++) await like(await account(), id, `2001:db8:1:2::${n}`);
    expect((await like(await account(), id, '2001:0db8:0001:0002:ffff::1')).statusCode).toBe(429);
    expect((await like(await account(), id, '2001:db8:1:3::1')).statusCode).toBe(200);
  });

  it('forgets the network digest after 30 days', async () => {
    const author = await account();
    const [id] = await templates(author.id, 1);
    await like(await account(), id);
    await purgeSpentTokens();
    expect((await db.select().from(templateLikes))[0]?.ipHash).not.toBeNull();
    await db.update(templateLikes).set({ createdAt: sql`now() - interval '31 days'` });
    await purgeSpentTokens();
    expect((await db.select().from(templateLikes))[0]?.ipHash).toBeNull();
  });
});

describe('trending ignores farmed likes', () => {
  it('skips new accounts and the author, while the total still counts them', async () => {
    const author = await account();
    const [farmed, honest] = await templates(author.id, 2);
    await db
      .update(communityTemplates)
      .set({ createdAt: sql`now() - interval '1 day'` })
      .where(eq(communityTemplates.id, honest));
    for (let n = 0; n < 3; n++) await like(await account('new'), farmed);
    await like(author, farmed);
    await like(await account(), honest);

    const list = async (sort: string) =>
      (await app.inject({ method: 'GET', url: `/templates?sort=${sort}` })).json<{
        items: { id: string; likes: number }[];
      }>().items;
    expect((await list('trending')).map((i) => i.id)).toEqual([honest, farmed]);
    expect((await list('top'))[0]).toMatchObject({ id: farmed, likes: 4 });
  });
});

describe('publishing', () => {
  it.each([
    ['new', NEW_ACCOUNT_MAX_PUBLISHES_PER_DAY],
    ['old', MAX_PUBLISHES_PER_DAY],
  ] as const)('%s account: %i a day', async (age, max) => {
    const a = await account(age);
    for (let n = 0; n < max; n++) expect((await publish(a)).statusCode).toBe(201);
    const res = await publish(a);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'PUBLISH_LIMIT' });
    expect(res.json<{ message: string }>().message).toContain(String(max));
  });
});

describe('collections created per day', () => {
  it.each([
    ['new', NEW_ACCOUNT_MAX_COLLECTIONS_PER_DAY],
    ['old', MAX_COLLECTIONS_PER_DAY],
  ] as const)('%s account: %i a day, and deleting does not give them back', async (age, max) => {
    const a = await account(age);
    for (let n = 0; n < max; n++) {
      expect((await shelf(a)).statusCode).toBe(201);
      await db.delete(collections);
    }
    const res = await shelf(a);
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: 'COLLECTION_DAILY_LIMIT' });
    // Bookkeeping, not a security event.
    expect(await listUserActivity(a.id, 100)).toEqual([]);

    await db.update(auditLogs).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) });
    expect((await shelf(a)).statusCode).toBe(201);
  });
});
