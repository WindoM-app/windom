import { and, eq, gt, sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { auditLogs, collections, communityTemplates, users } from '../db/schema.js';
import { canonicalHandle, checkHandle, isHandleShaped } from '../lib/handle.js';
import { listRows, publicAuthorName, toPublic, type Page, type TemplateSummary } from './templates.service.js';

/** A handle can be changed once in this many days (the first claim is free). */
const HANDLE_COOLDOWN_DAYS = 30;
export const BIO_MAX = 160;
const DAY_MS = 24 * 3_600_000;

export interface ProfileUpdate {
  handle?: string | undefined;
  /** Already sanitised by the controller. */
  bio?: string | undefined;
  profilePublic?: boolean | undefined;
}

export type ProfileResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'invalid_handle'
        | 'reserved_handle'
        | 'handle_taken'
        | 'handle_cooldown'
        | 'handle_required'
        | 'not_found'
        | 'unverified';
      retryAfter?: Date;
    };

/** Postgres 23505 on the handle index, however many layers the driver wrapped it in. */
function isHandleConflict(err: unknown): boolean {
  for (let e: unknown = err; typeof e === 'object' && e !== null; e = (e as { cause?: unknown }).cause) {
    const { code, constraint } = e as { code?: unknown; constraint?: unknown };
    if (code === '23505' && (constraint === 'users_handle_idx' || constraint === undefined)) return true;
  }
  return false;
}

/**
 * Sets handle, bio and the public flag. Claiming a handle or going public needs a verified email, so a throwaway
 * account cannot squat names. The unique index decides a race between two claims: the loser gets `handle_taken`.
 */
export async function updateProfile(userId: string, input: ProfileUpdate): Promise<ProfileResult> {
  let wanted: string | undefined;
  if (input.handle !== undefined) {
    const check = checkHandle(input.handle);
    if (!check.ok) return { ok: false, reason: check.reason === 'reserved' ? 'reserved_handle' : 'invalid_handle' };
    wanted = check.handle;
  }
  try {
    return await db.transaction(async (tx): Promise<ProfileResult> => {
      // One profile write at a time per account: the cooldown is read-then-write.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`profile:${userId}`}, 0))`);
      const [me] = await tx
        .select({ handle: users.handle, verified: users.emailVerified })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!me) return { ok: false, reason: 'not_found' };
      const claiming = wanted !== undefined && wanted !== me.handle;
      if ((claiming || input.profilePublic === true) && !me.verified) return { ok: false, reason: 'unverified' };

      const set: Partial<typeof users.$inferInsert> = {};
      if (input.bio !== undefined) set.bio = input.bio;
      if (input.profilePublic !== undefined) set.profilePublic = input.profilePublic;
      if (claiming && wanted !== undefined) {
        if (me.handle !== null) {
          const since = new Date(Date.now() - HANDLE_COOLDOWN_DAYS * DAY_MS);
          const [last] = await tx
            .select({ at: sql<string | null>`max(${auditLogs.createdAt})` })
            .from(auditLogs)
            .where(
              and(eq(auditLogs.userId, userId), eq(auditLogs.action, 'handle_changed'), gt(auditLogs.createdAt, since)),
            );
          if (last?.at) {
            const retryAfter = new Date(new Date(last.at).getTime() + HANDLE_COOLDOWN_DAYS * DAY_MS);
            return { ok: false, reason: 'handle_cooldown', retryAfter };
          }
        }
        set.handle = wanted;
      }
      if (input.profilePublic === true && (set.handle ?? me.handle) === null) {
        return { ok: false, reason: 'handle_required' };
      }
      if (Object.keys(set).length > 0) await tx.update(users).set(set).where(eq(users.id, userId));
      // Same transaction as the change, so the clock and the handle cannot disagree.
      if (claiming && me.handle !== null) await tx.insert(auditLogs).values({ userId, action: 'handle_changed' });
      return { ok: true };
    });
  } catch (err) {
    if (isHandleConflict(err)) return { ok: false, reason: 'handle_taken' };
    throw err;
  }
}

// ── Public creators ───────────────────────────────────────────────────────

export interface CreatorProfile {
  handle: string;
  name: string;
  bio: string;
  /** `YYYY-MM`: month only, never the day. */
  joined: string;
  totals: { templates: number; likes: number; collections: number };
  templates: Page<TemplateSummary>;
}

/** The user id behind a public profile; null for an unknown handle and for a private profile alike. */
export async function resolvePublicCreator(handleRaw: string): Promise<{ id: string; handle: string } | null> {
  const handle = canonicalHandle(handleRaw);
  if (!isHandleShaped(handle)) return null;
  const [u] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.handle, handle), eq(users.profilePublic, true)))
    .limit(1);
  return u ? { id: u.id, handle } : null;
}

/** Null (404) unless the profile is public. Email is never selected. */
export async function getCreator(
  handleRaw: string,
  opts: { cursor?: string | undefined; limit: number },
): Promise<CreatorProfile | null> {
  const creator = await resolvePublicCreator(handleRaw);
  if (!creator) return null;
  const [u] = await db
    .select({ name: users.name, bio: users.bio, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, creator.id))
    .limit(1);
  if (!u) return null;
  const [t, c] = await Promise.all([
    db
      .select({
        n: sql<number>`count(*)::int`,
        likes: sql<number>`coalesce(sum(${communityTemplates.likesCount}), 0)::int`,
      })
      .from(communityTemplates)
      .where(and(eq(communityTemplates.authorId, creator.id), eq(communityTemplates.status, 'visible'))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(collections)
      .where(
        and(
          eq(collections.ownerId, creator.id),
          eq(collections.status, 'visible'),
          eq(collections.visibility, 'public'),
          gt(collections.itemsCount, 0),
        ),
      ),
  ]);
  const page = await listRows({ sort: 'new', creatorId: creator.id, ...opts });
  return {
    handle: creator.handle,
    name: publicAuthorName(u.name),
    bio: u.bio,
    joined: u.createdAt.toISOString().slice(0, 7),
    totals: { templates: t[0]?.n ?? 0, likes: t[0]?.likes ?? 0, collections: c[0]?.n ?? 0 },
    templates: { items: page.items.map(toPublic), nextCursor: page.nextCursor },
  };
}

// ── Tags ──────────────────────────────────────────────────────────────────

const TAGS_TTL_MS = 5 * 60_000;
const TAGS_LIMIT = 30;
let tagsCache: { at: number; tags: { tag: string; count: number }[] } | null = null;

/** Top tags of visible templates, counted. Cached in memory for 5 minutes (a stale count is harmless). */
export async function topTags(): Promise<{ tag: string; count: number }[]> {
  if (tagsCache && Date.now() - tagsCache.at < TAGS_TTL_MS) return tagsCache.tags;
  const result = await db.execute<{ tag: string; count: number }>(sql`
    select t.tag as tag, count(*)::int as count
    from community_templates c, unnest(c.tags) as t(tag)
    where c.status = 'visible'
    group by t.tag
    order by count desc, t.tag asc
    limit ${TAGS_LIMIT}`);
  const tags = result.rows.map((r) => ({ tag: r.tag, count: Number(r.count) }));
  tagsCache = { at: Date.now(), tags };
  return tags;
}

/** For tests: forget the cached tags. */
export function resetTagsCache(): void {
  tagsCache = null;
}
