import { and, desc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '../db/client.js';
import {
  auditLogs,
  communityTemplates,
  templateLikes,
  templateReports,
  users,
  type TemplateStatus,
} from '../db/schema.js';
import { NEW_ACCOUNT_HOURS, isNewAccount } from '../lib/account-age.js';

/** Reports from distinct users that hide a template until an admin reviews it. */
export const REPORT_HIDE_THRESHOLD = 5;
/** Templates one account may keep published at once. */
export const MAX_TEMPLATES_PER_USER = 20;
/** Publishes one account may make in any 24 hours. */
export const MAX_PUBLISHES_PER_DAY = 5;
export const NEW_ACCOUNT_MAX_PUBLISHES_PER_DAY = 2;
/** New likes one account may hold from any 24 hours. */
export const MAX_LIKES_PER_DAY = 200;
export const NEW_ACCOUNT_MAX_LIKES_PER_DAY = 30;
/** Likes one template accepts from one network (while its digest is kept). Room for a household or a small office. */
export const MAX_LIKES_PER_NETWORK = 5;
export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 50;

type TemplateSort = 'new' | 'top' | 'trending';

/** What a publish or edit stores; already validated and sanitised by the controller. */
export interface TemplateInput {
  name: string;
  description: string;
  tags: string[];
  minApp: string | null;
  v: number;
  /** The SavedTemplate envelope without id and name. */
  data: Record<string, unknown>;
}

const row = communityTemplates;

/** A tile's place only: enough for a card thumbnail without shipping the whole envelope with every list row. */
interface PreviewItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  v: number;
  minApp: string | null;
  likes: number;
  /** `handle` only while the author's profile is public, so only then is there a creator page to link to. */
  author: { name: string; handle: string | null };
  preview: PreviewItem[];
  createdAt: string;
  updatedAt: string;
}

export interface OwnTemplateSummary extends TemplateSummary {
  status: TemplateStatus;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

const summaryColumns = {
  id: row.id,
  name: row.name,
  description: row.description,
  tags: row.tags,
  v: row.v,
  minApp: row.minApp,
  likes: row.likesCount,
  status: row.status,
  items: sql<unknown>`${row.data} -> 'items'`,
  authorName: users.name,
  authorHandle: sql<string | null>`case when ${users.profilePublic} then ${users.handle} else null end`,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  // Round-trips through ::timestamptz without losing the microseconds a JS Date would drop.
  ts: sql<string>`${row.createdAt}::text`,
};

interface SummaryRow {
  id: string;
  name: string;
  description: string;
  tags: string[];
  v: number;
  minApp: string | null;
  likes: number;
  status: TemplateStatus;
  items: unknown;
  authorName: string;
  authorHandle: string | null;
  createdAt: Date;
  updatedAt: Date;
  ts: string;
  /** Likes of the last 7 days; only selected for sort=trending. */
  trend?: number;
}

/** A display name for the gallery. Never an email address: a name that holds an `@` is shown as anonymous. */
export function publicAuthorName(name: string): string {
  const trimmed = name.trim();
  return trimmed === '' || trimmed.includes('@') ? 'Anonymous' : trimmed;
}

function previewOf(items: unknown): PreviewItem[] {
  if (!Array.isArray(items)) return [];
  const out: PreviewItem[] = [];
  for (const g of items as Partial<PreviewItem>[]) {
    const { i, x, y, w, h } = g ?? {};
    if (typeof i === 'string' && typeof x === 'number' && typeof y === 'number') {
      if (typeof w === 'number' && typeof h === 'number') out.push({ i, x, y, w, h });
    }
  }
  return out;
}

function toOwn(r: SummaryRow): OwnTemplateSummary {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    tags: r.tags,
    v: r.v,
    minApp: r.minApp,
    likes: r.likes,
    status: r.status,
    author: { name: publicAuthorName(r.authorName), handle: r.authorHandle },
    preview: previewOf(r.items),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Public shape: the same minus the moderation status. */
export function toPublic(r: SummaryRow): TemplateSummary {
  const own: Partial<OwnTemplateSummary> = toOwn(r);
  delete own.status;
  return own as TemplateSummary;
}

// ── Cursor ────────────────────────────────────────────────────────────────

interface Cursor {
  s: string;
  /** The like count the order is keyed on: all-time for `top`, last 7 days for `trending`. */
  l?: number;
  t: string;
  i: string;
}

/** What Postgres prints for `timestamptz::text`, e.g. `2026-12-07 10:00:00.123456+00`; anything else is not ours. */
const TS_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$/;
const INT_MAX = 2_147_483_647;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}

/** Null for anything that is not a cursor this server issued for this sort. */
export function decodeCursor(raw: string, sort: string): Cursor | null {
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>;
    const ok =
      c.s === sort &&
      typeof c.t === 'string' &&
      c.t.length <= 64 &&
      TS_RE.test(c.t) &&
      !Number.isNaN(Date.parse(c.t)) &&
      typeof c.i === 'string' &&
      UUID_RE.test(c.i) &&
      (sort === 'new' || (typeof c.l === 'number' && Number.isInteger(c.l) && c.l >= 0 && c.l <= INT_MAX));
    return ok ? (c as Cursor) : null;
  } catch {
    return null;
  }
}

export class InvalidCursorError extends Error {}

/** Runs a page query; a cursor that parses but does not cast (an out-of-range date such as Feb 31) is the caller's fault, not a 500. */
export async function guardCursor<T>(cursor: string | undefined, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (cursor && isDataError(err)) throw new InvalidCursorError();
    throw err;
  }
}

/** Cuts `limit` rows off the `limit + 1` fetched and, when one was left over, the cursor that continues after the last. */
export function pageFrom<R extends { ts: string; id: string }>(
  rows: R[],
  limit: number,
  sort: string,
  keyOf: (r: R) => number,
): Page<R> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const nextCursor =
    rows.length > limit && last
      ? encodeCursor({ s: sort, ...(sort === 'new' ? {} : { l: keyOf(last) }), t: last.ts, i: last.id })
      : null;
  return { items, nextCursor };
}

// ── Search ────────────────────────────────────────────────────────────────

/** Words of the query as prefix terms, `fo:* & dar:*`. Letters and digits only, so nothing reaches to_tsquery as syntax. */
function toPrefixQuery(q: string): string | null {
  const words = stripPoints(q)
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  if (!words) return null;
  return words
    .slice(0, 8)
    .map((w) => `${w.slice(0, 30)}:*`)
    .join(' & ');
}

/** Hebrew vowel points and cantillation marks: they split a word in the tokenizer, so search ignores them on both sides. */
const stripPoints = (s: string): string => s.normalize('NFC').replace(/[\u0591-\u05C7]/g, '');

/**
 * The text a template is found by. Dots, hyphens and underscores become spaces: the parser keeps `example.com` or
 * `dark_mode` as one token, so a search for `com` or `mode` would miss it (the query is split the same way).
 */
function searchText(i: Pick<TemplateInput, 'name' | 'description' | 'tags'>): string {
  return stripPoints(`${i.name} ${i.description} ${i.tags.join(' ')}`).replace(/[._-]+/g, ' ');
}

// ── Reads ─────────────────────────────────────────────────────────────────

interface ListOptions {
  q?: string | undefined;
  tag?: string | undefined;
  sort: TemplateSort;
  cursor?: string | undefined;
  limit: number;
  /** Public list of one creator's visible templates (the caller resolved the handle and checked the profile is public). */
  creatorId?: string | undefined;
  /** Extra condition on the template row (a collection's members); the caller builds it. */
  restrictToIds?: SQL | undefined;
  /** Own list: every status of this author's templates. Otherwise only visible ones. */
  authorId?: string;
  /** Liked list: templates this user liked (visible only). */
  likedBy?: string;
}

/** Postgres class 22 (data exception): a value that does not fit its type. */
function isDataError(err: unknown): boolean {
  for (let e: unknown = err; typeof e === 'object' && e !== null; e = (e as { cause?: unknown }).cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && code.startsWith('22')) return true;
  }
  return false;
}

/**
 * Likes in the last 7 days that are worth ranking by: not the author's own, and not from an account that was new when
 * it liked (the cheap way to farm). `likes` and `sort=top` still count them. Uses template_likes_template_created_idx;
 * a template without any counts 0 and sorts by age.
 */
const TREND = sql<number>`(select count(*)::int from template_likes tl join users liker on liker.id = tl.user_id where tl.template_id = ${row.id} and tl.created_at > now() - interval '7 days' and tl.user_id <> ${row.authorId} and tl.created_at >= liker.created_at + make_interval(hours => ${NEW_ACCOUNT_HOURS}))`;

export async function listRows(opts: ListOptions): Promise<Page<SummaryRow>> {
  const where: SQL[] = [];
  if (opts.authorId) where.push(eq(row.authorId, opts.authorId));
  else where.push(eq(row.status, 'visible'));
  if (opts.restrictToIds) where.push(opts.restrictToIds);
  if (opts.creatorId) where.push(eq(row.authorId, opts.creatorId));
  if (opts.likedBy) {
    where.push(sql`${row.id} in (select template_id from template_likes where user_id = ${opts.likedBy})`);
  }
  if (opts.tag) where.push(sql`${row.tags} @> ARRAY[${opts.tag.trim().toLowerCase()}]::text[]`);
  if (opts.q !== undefined && opts.q.trim() !== '') {
    const query = toPrefixQuery(opts.q);
    if (!query) return { items: [], nextCursor: null };
    where.push(sql`${row.search} @@ to_tsquery('simple', ${query})`);
  }
  if (opts.cursor) {
    const c = decodeCursor(opts.cursor, opts.sort);
    if (!c) throw new InvalidCursorError();
    const key = opts.sort === 'trending' ? TREND : row.likesCount;
    where.push(
      opts.sort === 'new'
        ? sql`(${row.createdAt}, ${row.id}) < (${c.t}::timestamptz, ${c.i}::uuid)`
        : sql`(${key}, ${row.createdAt}, ${row.id}) < (${c.l}::int, ${c.t}::timestamptz, ${c.i}::uuid)`,
    );
  }

  const order =
    opts.sort === 'new'
      ? [desc(row.createdAt), desc(row.id)]
      : [desc(opts.sort === 'trending' ? TREND : row.likesCount), desc(row.createdAt), desc(row.id)];

  const rows: SummaryRow[] = await guardCursor(opts.cursor, () =>
    db
      .select(opts.sort === 'trending' ? { ...summaryColumns, trend: TREND } : summaryColumns)
      .from(row)
      .innerJoin(users, eq(users.id, row.authorId))
      .where(and(...where))
      .orderBy(...order)
      .limit(opts.limit + 1),
  );

  return pageFrom(rows, opts.limit, opts.sort, (r) => (opts.sort === 'trending' ? (r.trend ?? 0) : r.likes));
}

export async function listPublicTemplates(
  opts: Omit<ListOptions, 'authorId' | 'likedBy' | 'restrictToIds'>,
): Promise<Page<TemplateSummary>> {
  const { items, nextCursor } = await listRows(opts);
  return { items: items.map(toPublic), nextCursor };
}

export async function listOwnTemplates(
  userId: string,
  opts: { cursor?: string | undefined; limit: number },
): Promise<Page<OwnTemplateSummary>> {
  const { items, nextCursor } = await listRows({ ...opts, sort: 'new', authorId: userId });
  return { items: items.map(toOwn), nextCursor };
}

export async function listLikedTemplates(
  userId: string,
  opts: { cursor?: string | undefined; limit: number },
): Promise<Page<TemplateSummary>> {
  const { items, nextCursor } = await listRows({ ...opts, sort: 'new', likedBy: userId });
  return { items: items.map(toPublic), nextCursor };
}

type DataRow = SummaryRow & { data: Record<string, unknown> };

async function findVisibleRow(id: string): Promise<DataRow | null> {
  if (!UUID_RE.test(id)) return null;
  const rows = (await db
    .select({ ...summaryColumns, data: row.data })
    .from(row)
    .innerJoin(users, eq(users.id, row.authorId))
    .where(and(eq(row.id, id), eq(row.status, 'visible')))
    .limit(1)) as DataRow[];
  return rows[0] ?? null;
}

export interface TemplateDetail extends TemplateSummary {
  pinned: string[];
  off: string[];
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

export async function getPublicTemplate(id: string): Promise<TemplateDetail | null> {
  const r = await findVisibleRow(id);
  if (!r) return null;
  return { ...toPublic(r), pinned: strings(r.data['pinned']), off: strings(r.data['off']) };
}

/** The SavedTemplate the extension applies: the stored envelope with the gallery id and name put back. */
export async function getPublicTemplateData(id: string): Promise<Record<string, unknown> | null> {
  const r = await findVisibleRow(id);
  return r ? { ...r.data, v: r.v, id: r.id, name: r.name } : null;
}

// ── Writes ────────────────────────────────────────────────────────────────

export async function isEmailVerified(userId: string): Promise<boolean> {
  const rows = await db.select({ v: users.emailVerified }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0]?.v === true;
}

export type CreateResult =
  { ok: true; id: string } | { ok: false; reason: 'daily_limit'; max: number } | { ok: false; reason: 'total_limit' };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Takes a per-account lock until the transaction ends and says whether the account is new. The daily limits are
 * read-then-insert, so without the lock concurrent requests would all read the same count.
 */
export async function lockAccount(tx: Tx, scope: string, userId: string): Promise<{ isNew: boolean }> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${scope}:${userId}`}, 0))`);
  const [user] = await tx.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, userId)).limit(1);
  return { isNew: !user || isNewAccount(user.createdAt) };
}

const dayAgo = (): Date => new Date(Date.now() - 24 * 3_600_000);

/** Audit rows of one counting action in the last 24 hours; unlike the content itself, a delete does not remove them. */
export async function countToday(
  tx: Tx,
  userId: string,
  action: 'template_published' | 'collection_created',
): Promise<number> {
  const [logged] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLogs)
    .where(and(eq(auditLogs.userId, userId), eq(auditLogs.action, action), gt(auditLogs.createdAt, dayAgo())));
  return logged?.n ?? 0;
}

export async function createTemplate(userId: string, input: TemplateInput): Promise<CreateResult> {
  return db.transaction(async (tx): Promise<CreateResult> => {
    const { isNew } = await lockAccount(tx, 'template-publish', userId);
    const max = isNew ? NEW_ACCOUNT_MAX_PUBLISHES_PER_DAY : MAX_PUBLISHES_PER_DAY;
    // Publishes are counted in the audit log, not in the templates table: deleting a template removes its row, and
    // delete-then-republish would otherwise never reach the limit. Templates that predate the log still count.
    const [logged, recent, total] = await Promise.all([
      countToday(tx, userId, 'template_published'),
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(row)
        .where(and(eq(row.authorId, userId), gt(row.createdAt, dayAgo()))),
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(row)
        .where(and(eq(row.authorId, userId), inArray(row.status, ['visible', 'hidden']))),
    ]);
    if (Math.max(logged, recent[0]?.n ?? 0) >= max) return { ok: false, reason: 'daily_limit', max };
    if ((total[0]?.n ?? 0) >= MAX_TEMPLATES_PER_USER) return { ok: false, reason: 'total_limit' };

    const [created] = await tx
      .insert(row)
      .values({
        authorId: userId,
        name: input.name,
        description: input.description,
        tags: input.tags,
        data: input.data,
        v: input.v,
        minApp: input.minApp,
        search: sql`to_tsvector('simple', ${searchText(input)})`,
      })
      .returning({ id: row.id });
    // Same transaction, so the count and the row cannot disagree (recordAudit swallows errors; this must not).
    await tx.insert(auditLogs).values({ userId, action: 'template_published' });
    return { ok: true, id: created.id };
  });
}

export type OwnedResult = 'ok' | 'not_found' | 'forbidden' | 'locked';

export type Ownership = { kind: 'owned'; status: TemplateStatus } | { kind: 'not_found' | 'forbidden' };

/** What a row's owner and status mean for the caller: not there, someone else's, or theirs. */
export function classifyOwner(
  found: { ownerId: string; status: TemplateStatus } | undefined,
  userId: string,
): Ownership {
  if (!found) return { kind: 'not_found' };
  if (found.ownerId !== userId) return { kind: 'forbidden' };
  return { kind: 'owned', status: found.status };
}

async function ownership(userId: string, id: string): Promise<Ownership> {
  if (!UUID_RE.test(id)) return { kind: 'not_found' };
  const [found] = await db
    .select({ ownerId: row.authorId, status: row.status })
    .from(row)
    .where(eq(row.id, id))
    .limit(1);
  return classifyOwner(found, userId);
}

/** Edits a template the caller authored. A hidden or removed one is locked: moderation, not the author, decides its fate. */
export async function updateTemplate(userId: string, id: string, input: TemplateInput): Promise<OwnedResult> {
  const own = await ownership(userId, id);
  if (own.kind !== 'owned') return own.kind;
  if (own.status !== 'visible') return 'locked';
  const updated = await db
    .update(row)
    .set({
      name: input.name,
      description: input.description,
      tags: input.tags,
      data: input.data,
      v: input.v,
      minApp: input.minApp,
      search: sql`to_tsvector('simple', ${searchText(input)})`,
      updatedAt: new Date(),
    })
    .where(and(eq(row.id, id), eq(row.status, 'visible')))
    .returning({ id: row.id });
  // A hide that landed between the check above and this write wins: moderation, not the author, decides.
  return updated.length === 0 ? 'locked' : 'ok';
}

export async function deleteTemplate(userId: string, id: string): Promise<OwnedResult> {
  return deleteIfOwned(await ownership(userId, id), () => db.delete(row).where(eq(row.id, id)));
}

/** Runs `remove` for a row the caller owns, in whatever status; otherwise says why not. */
export async function deleteIfOwned(own: Ownership, remove: () => Promise<unknown>): Promise<OwnedResult> {
  if (own.kind !== 'owned') return own.kind;
  await remove();
  return 'ok';
}

export type LikeResult =
  { ok: true; likes: number } | { ok: false; reason: 'not_found' | 'daily_limit' | 'network_limit' };

/** Why a new like is refused, if it is. The caller holds the template's row lock and takes the account's here. */
async function likeLimit(
  tx: Tx,
  userId: string,
  templateId: string,
  ipHash: string,
): Promise<'daily_limit' | 'network_limit' | null> {
  const { isNew } = await lockAccount(tx, 'template-like', userId);
  const count = sql<number>`count(*)::int`;
  const [today] = await tx
    .select({ n: count })
    .from(templateLikes)
    .where(and(eq(templateLikes.userId, userId), gt(templateLikes.createdAt, dayAgo())));
  if ((today?.n ?? 0) >= (isNew ? NEW_ACCOUNT_MAX_LIKES_PER_DAY : MAX_LIKES_PER_DAY)) return 'daily_limit';
  const [network] = await tx
    .select({ n: count })
    .from(templateLikes)
    .where(and(eq(templateLikes.templateId, templateId), eq(templateLikes.ipHash, ipHash)));
  return (network?.n ?? 0) >= MAX_LIKES_PER_NETWORK ? 'network_limit' : null;
}

/** Idempotent like: a second call changes nothing and is never refused by a limit. */
export async function likeTemplate(userId: string, id: string, ipHash: string): Promise<LikeResult> {
  if (!UUID_RE.test(id)) return { ok: false, reason: 'not_found' };
  return db.transaction(async (tx): Promise<LikeResult> => {
    const [target] = await tx
      .select({ likes: row.likesCount })
      .from(row)
      .where(and(eq(row.id, id), eq(row.status, 'visible')))
      .for('update')
      .limit(1);
    if (!target) return { ok: false, reason: 'not_found' };
    const [existing] = await tx
      .select({ id: templateLikes.templateId })
      .from(templateLikes)
      .where(and(eq(templateLikes.userId, userId), eq(templateLikes.templateId, id)))
      .limit(1);
    if (existing) return { ok: true, likes: target.likes };
    const refused = await likeLimit(tx, userId, id, ipHash);
    if (refused) return { ok: false, reason: refused };
    await tx.insert(templateLikes).values({ userId, templateId: id, ipHash });
    const [updated] = await tx
      .update(row)
      .set({ likesCount: sql`${row.likesCount} + 1` })
      .where(eq(row.id, id))
      .returning({ likes: row.likesCount });
    return { ok: true, likes: updated.likes };
  });
}

/** Idempotent unlike. Works on any existing template, so a like on a since-hidden one can still be withdrawn. */
export async function unlikeTemplate(userId: string, id: string): Promise<{ likes: number } | null> {
  if (!UUID_RE.test(id)) return null;
  return db.transaction(async (tx) => {
    const target = await tx.select({ likes: row.likesCount }).from(row).where(eq(row.id, id)).for('update').limit(1);
    if (!target[0]) return null;
    const removed = await tx
      .delete(templateLikes)
      .where(and(eq(templateLikes.userId, userId), eq(templateLikes.templateId, id)))
      .returning({ id: templateLikes.templateId });
    if (removed.length === 0) return { likes: target[0].likes };
    const [updated] = await tx
      .update(row)
      .set({ likesCount: sql`greatest(${row.likesCount} - 1, 0)` })
      .where(eq(row.id, id))
      .returning({ likes: row.likesCount });
    return { likes: updated.likes };
  });
}

export type ReportResult =
  { ok: true; alreadyReported: boolean; hidden: boolean; reports: number } | { ok: false; reason: 'not_found' };

/** One report per user. The report that reaches the threshold hides the template until an admin restores it. */
export async function reportTemplate(userId: string, id: string, reason: string): Promise<ReportResult> {
  if (!UUID_RE.test(id)) return { ok: false, reason: 'not_found' };
  return db.transaction(async (tx): Promise<ReportResult> => {
    const target = await tx
      .select({ reports: row.reportsCount })
      .from(row)
      .where(and(eq(row.id, id), eq(row.status, 'visible')))
      .for('update')
      .limit(1);
    if (!target[0]) return { ok: false, reason: 'not_found' };
    const inserted = await tx
      .insert(templateReports)
      .values({ userId, templateId: id, reason })
      .onConflictDoNothing()
      .returning({ id: templateReports.templateId });
    if (inserted.length === 0) return { ok: true, alreadyReported: true, hidden: false, reports: target[0].reports };
    const reports = target[0].reports + 1;
    const hidden = reports >= REPORT_HIDE_THRESHOLD;
    await tx
      .update(row)
      .set({ reportsCount: reports, ...(hidden ? { status: 'hidden' as const } : {}) })
      .where(eq(row.id, id));
    return { ok: true, alreadyReported: false, hidden, reports };
  });
}

// ── Moderation (scripts/moderate-templates.ts) ─────────────────────────────

export type ModerationAction = 'hide' | 'remove' | 'restore';

const MODERATION_STATUS: Record<ModerationAction, TemplateStatus> = {
  hide: 'hidden',
  remove: 'removed',
  restore: 'visible',
};

/** Sets the status. Restoring also zeroes the report counter, so the template is not one report from hidden again. */
export async function moderateTemplate(id: string, action: ModerationAction): Promise<TemplateStatus | null> {
  if (!UUID_RE.test(id)) return null;
  const [updated] = await db
    .update(row)
    .set({ status: MODERATION_STATUS[action], ...(action === 'restore' ? { reportsCount: 0 } : {}) })
    .where(eq(row.id, id))
    .returning({ status: row.status });
  return updated?.status ?? null;
}

/**
 * Takes a user's likes off other templates' counters. Account deletion calls it first: the like rows
 * cascade away with the user, and without this the counters would keep counting them.
 */
export async function withdrawLikesOf(userId: string): Promise<void> {
  await db
    .update(row)
    .set({ likesCount: sql`greatest(${row.likesCount} - 1, 0)` })
    .where(sql`${row.id} in (select template_id from template_likes where user_id = ${userId})`);
}
