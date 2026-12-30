import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '../db/client.js';
import {
  auditLogs,
  collectionItems,
  collectionReports,
  collections,
  communityTemplates,
  users,
  type CollectionVisibility,
  type TemplateStatus,
} from '../db/schema.js';
import {
  REPORT_HIDE_THRESHOLD,
  UUID_RE,
  classifyOwner,
  pageFrom,
  type Ownership,
  decodeCursor,
  InvalidCursorError,
  guardCursor,
  deleteIfOwned,
  lockAccount,
  countToday,
  publicAuthorName,
  listRows,
  toPublic,
  type Page,
  type TemplateSummary,
} from './templates.service.js';

/** Collections one account may own. */
export const MAX_COLLECTIONS_PER_USER = 20;
/** Collections one account may create in any 24 hours, deleted ones included. */
export const MAX_COLLECTIONS_PER_DAY = 30;
export const NEW_ACCOUNT_MAX_COLLECTIONS_PER_DAY = 5;
/** Templates one collection may hold. */
export const MAX_ITEMS_PER_COLLECTION = 50;

type CollectionSort = 'new' | 'top';

export interface CollectionInput {
  name: string;
  description: string;
  visibility: CollectionVisibility;
}

export interface CollectionSummary {
  id: string;
  name: string;
  description: string;
  visibility: CollectionVisibility;
  itemsCount: number;
  owner: { name: string; handle: string | null };
  createdAt: string;
  updatedAt: string;
}

export interface OwnCollectionSummary extends CollectionSummary {
  status: TemplateStatus;
}

export interface CollectionDetail extends CollectionSummary {
  items: TemplateSummary[];
}

const c = collections;

const summaryColumns = {
  id: c.id,
  name: c.name,
  description: c.description,
  visibility: c.visibility,
  itemsCount: c.itemsCount,
  status: c.status,
  ownerName: users.name,
  // Only a public profile gives the owner a page, so only then is the handle shown.
  ownerHandle: sql<string | null>`case when ${users.profilePublic} then ${users.handle} else null end`,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
  ts: sql<string>`${c.createdAt}::text`,
};

type Row = {
  id: string;
  name: string;
  description: string;
  visibility: CollectionVisibility;
  itemsCount: number;
  status: TemplateStatus;
  ownerName: string;
  ownerHandle: string | null;
  createdAt: Date;
  updatedAt: Date;
  ts: string;
};

function toOwn(r: Row): OwnCollectionSummary {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    visibility: r.visibility,
    itemsCount: r.itemsCount,
    status: r.status,
    owner: { name: publicAuthorName(r.ownerName), handle: r.ownerHandle },
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function toPublicSummary(r: Row): CollectionSummary {
  const own: Partial<OwnCollectionSummary> = toOwn(r);
  delete own.status;
  return own as CollectionSummary;
}

// ── Reads ─────────────────────────────────────────────────────────────────

interface ListOptions {
  sort: CollectionSort;
  cursor?: string | undefined;
  limit: number;
  /** Own list: every status and visibility of this owner's collections. */
  ownerId?: string;
}

async function listRowsOf(opts: ListOptions): Promise<Page<Row>> {
  const where: SQL[] = [];
  if (opts.ownerId) where.push(eq(c.ownerId, opts.ownerId));
  // A public list shows shelves that hold something: an empty public shelf is only noise.
  else where.push(eq(c.status, 'visible'), eq(c.visibility, 'public'), sql`${c.itemsCount} > 0`);
  if (opts.cursor) {
    const k = decodeCursor(opts.cursor, opts.sort);
    if (!k) throw new InvalidCursorError();
    where.push(
      opts.sort === 'top'
        ? sql`(${c.itemsCount}, ${c.createdAt}, ${c.id}) < (${k.l}::int, ${k.t}::timestamptz, ${k.i}::uuid)`
        : sql`(${c.createdAt}, ${c.id}) < (${k.t}::timestamptz, ${k.i}::uuid)`,
    );
  }
  const order =
    opts.sort === 'top' ? [desc(c.itemsCount), desc(c.createdAt), desc(c.id)] : [desc(c.createdAt), desc(c.id)];
  const rows: Row[] = await guardCursor(opts.cursor, () =>
    db
      .select(summaryColumns)
      .from(c)
      .innerJoin(users, eq(users.id, c.ownerId))
      .where(and(...where))
      .orderBy(...order)
      .limit(opts.limit + 1),
  );
  return pageFrom(rows, opts.limit, opts.sort, (r) => r.itemsCount);
}

export async function listPublicCollections(opts: Omit<ListOptions, 'ownerId'>): Promise<Page<CollectionSummary>> {
  const { items, nextCursor } = await listRowsOf(opts);
  return { items: items.map(toPublicSummary), nextCursor };
}

export async function listOwnCollections(
  userId: string,
  opts: { cursor?: string | undefined; limit: number },
): Promise<Page<OwnCollectionSummary>> {
  const { items, nextCursor } = await listRowsOf({ ...opts, sort: 'new', ownerId: userId });
  return { items: items.map(toOwn), nextCursor };
}

/** The visible templates of a collection in the order they were added; hidden or removed ones are skipped. */
async function itemsOf(collectionId: string): Promise<TemplateSummary[]> {
  const ids = db
    .select({ id: collectionItems.templateId })
    .from(collectionItems)
    .where(eq(collectionItems.collectionId, collectionId));
  const { items } = await listRows({
    sort: 'new',
    limit: MAX_ITEMS_PER_COLLECTION,
    restrictToIds: sql`${communityTemplates.id} in (${ids})`,
  });
  const position = new Map(
    (
      await db
        .select({ id: collectionItems.templateId, position: collectionItems.position })
        .from(collectionItems)
        .where(eq(collectionItems.collectionId, collectionId))
        .orderBy(asc(collectionItems.position))
    ).map((r) => [r.id, r.position]),
  );
  return items.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0)).map(toPublic);
}

async function findRow(id: string): Promise<Row | null> {
  if (!UUID_RE.test(id)) return null;
  const [r] = await db
    .select(summaryColumns)
    .from(c)
    .innerJoin(users, eq(users.id, c.ownerId))
    .where(eq(c.id, id))
    .limit(1);
  return r ?? null;
}

/** Public detail: null unless the collection is public and visible. */
export async function getPublicCollection(id: string): Promise<CollectionDetail | null> {
  const r = await findRow(id);
  if (!r || r.status !== 'visible' || r.visibility !== 'public') return null;
  const items = await itemsOf(id);
  return { ...toPublicSummary(r), itemsCount: items.length, items };
}

/** The owner's view of one of their collections, whatever its visibility or status. Null for anyone else's. */
export async function getOwnCollection(
  userId: string,
  id: string,
): Promise<(OwnCollectionSummary & { items: TemplateSummary[] }) | null> {
  const r = await findRow(id);
  if (!r) return null;
  const [owner] = await db.select({ id: c.ownerId }).from(c).where(eq(c.id, id)).limit(1);
  if (owner?.id !== userId) return null;
  return { ...toOwn(r), items: await itemsOf(id) };
}

// ── Writes ────────────────────────────────────────────────────────────────

export type CreateResult = { ok: true; id: string } | { ok: false; reason: 'limit' | 'daily_limit' };

export async function createCollection(userId: string, input: CollectionInput): Promise<CreateResult> {
  return db.transaction(async (tx): Promise<CreateResult> => {
    const { isNew } = await lockAccount(tx, 'collection-create', userId);
    const [n] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(c)
      .where(eq(c.ownerId, userId));
    if ((n?.n ?? 0) >= MAX_COLLECTIONS_PER_USER) return { ok: false, reason: 'limit' };
    const perDay = isNew ? NEW_ACCOUNT_MAX_COLLECTIONS_PER_DAY : MAX_COLLECTIONS_PER_DAY;
    if ((await countToday(tx, userId, 'collection_created')) >= perDay) return { ok: false, reason: 'daily_limit' };
    const [created] = await tx
      .insert(c)
      .values({ ownerId: userId, name: input.name, description: input.description, visibility: input.visibility })
      .returning({ id: c.id });
    await tx.insert(auditLogs).values({ userId, action: 'collection_created' });
    return { ok: true, id: created.id };
  });
}

export type OwnedResult = 'ok' | 'not_found' | 'forbidden' | 'locked';

async function ownership(userId: string, id: string): Promise<Ownership> {
  if (!UUID_RE.test(id)) return { kind: 'not_found' };
  const [found] = await db.select({ ownerId: c.ownerId, status: c.status }).from(c).where(eq(c.id, id)).limit(1);
  return classifyOwner(found, userId);
}

/** A hidden or removed collection is locked: moderation, not the owner, decides its fate. */
export async function updateCollection(
  userId: string,
  id: string,
  input: Partial<CollectionInput>,
): Promise<OwnedResult> {
  const own = await ownership(userId, id);
  if (own.kind !== 'owned') return own.kind;
  if (own.status !== 'visible') return 'locked';
  const updated = await db
    .update(c)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(c.id, id), eq(c.status, 'visible')))
    .returning({ id: c.id });
  return updated.length === 0 ? 'locked' : 'ok';
}

export async function deleteCollection(userId: string, id: string): Promise<OwnedResult> {
  return deleteIfOwned(await ownership(userId, id), () => db.delete(c).where(eq(c.id, id)));
}

export type ItemResult =
  | { ok: true; itemsCount: number; inCollection: boolean }
  | { ok: false; reason: 'not_found' | 'forbidden' | 'locked' | 'template_not_found' | 'full' };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The collection row, locked for this transaction, or why the caller may not touch it. */
async function lockOwned(
  tx: Tx,
  userId: string,
  id: string,
): Promise<{ status: TemplateStatus; count: number } | { ok: false; reason: 'not_found' | 'forbidden' }> {
  if (!UUID_RE.test(id)) return { ok: false, reason: 'not_found' };
  const [col] = await tx
    .select({ ownerId: c.ownerId, status: c.status, count: c.itemsCount })
    .from(c)
    .where(eq(c.id, id))
    .for('update')
    .limit(1);
  const own = classifyOwner(col, userId);
  return own.kind === 'owned' && col
    ? { status: col.status, count: col.count }
    : { ok: false, reason: own.kind === 'owned' ? 'not_found' : own.kind };
}

/** Idempotent add. Needs a visible template and room (50). */
export async function addItem(userId: string, collectionId: string, templateId: string): Promise<ItemResult> {
  return db.transaction(async (tx): Promise<ItemResult> => {
    const col = await lockOwned(tx, userId, collectionId);
    if ('reason' in col) return col;
    if (col.status !== 'visible') return { ok: false, reason: 'locked' };
    if (!UUID_RE.test(templateId)) return { ok: false, reason: 'template_not_found' };
    const [tpl] = await tx
      .select({ id: communityTemplates.id })
      .from(communityTemplates)
      .where(and(eq(communityTemplates.id, templateId), eq(communityTemplates.status, 'visible')))
      .limit(1);
    if (!tpl) return { ok: false, reason: 'template_not_found' };
    const [existing] = await tx
      .select({ id: collectionItems.templateId })
      .from(collectionItems)
      .where(and(eq(collectionItems.collectionId, collectionId), eq(collectionItems.templateId, templateId)))
      .limit(1);
    if (existing) return { ok: true, itemsCount: col.count, inCollection: true };
    if (col.count >= MAX_ITEMS_PER_COLLECTION) return { ok: false, reason: 'full' };
    await tx.insert(collectionItems).values({
      collectionId,
      templateId,
      position: sql`(select coalesce(max(position), -1) + 1 from collection_items where collection_id = ${collectionId})`,
    });
    const [updated] = await tx
      .update(c)
      .set({ itemsCount: sql`${c.itemsCount} + 1`, updatedAt: new Date() })
      .where(eq(c.id, collectionId))
      .returning({ n: c.itemsCount });
    return { ok: true, itemsCount: updated?.n ?? col.count + 1, inCollection: true };
  });
}

/** Idempotent remove. Works on a locked collection too: an owner may always take things off their own shelf. */
export async function removeItem(userId: string, collectionId: string, templateId: string): Promise<ItemResult> {
  return db.transaction(async (tx): Promise<ItemResult> => {
    const col = await lockOwned(tx, userId, collectionId);
    if ('reason' in col) return col;
    if (!UUID_RE.test(templateId)) return { ok: true, itemsCount: col.count, inCollection: false };
    const removed = await tx
      .delete(collectionItems)
      .where(and(eq(collectionItems.collectionId, collectionId), eq(collectionItems.templateId, templateId)))
      .returning({ id: collectionItems.templateId });
    if (removed.length === 0) return { ok: true, itemsCount: col.count, inCollection: false };
    const [updated] = await tx
      .update(c)
      .set({ itemsCount: sql`greatest(${c.itemsCount} - 1, 0)`, updatedAt: new Date() })
      .where(eq(c.id, collectionId))
      .returning({ n: c.itemsCount });
    return { ok: true, itemsCount: updated?.n ?? 0, inCollection: false };
  });
}

export type ReportResult =
  { ok: true; alreadyReported: boolean; hidden: boolean; reports: number } | { ok: false; reason: 'not_found' };

/** One report per user on a public, visible collection; the 5th from distinct users hides it. Reporting your own is allowed but pointless. */
export async function reportCollection(userId: string, id: string, reason: string): Promise<ReportResult> {
  if (!UUID_RE.test(id)) return { ok: false, reason: 'not_found' };
  return db.transaction(async (tx): Promise<ReportResult> => {
    const [target] = await tx
      .select({ reports: c.reportsCount })
      .from(c)
      .where(and(eq(c.id, id), eq(c.status, 'visible'), eq(c.visibility, 'public')))
      .for('update')
      .limit(1);
    if (!target) return { ok: false, reason: 'not_found' };
    const inserted = await tx
      .insert(collectionReports)
      .values({ userId, collectionId: id, reason })
      .onConflictDoNothing()
      .returning({ id: collectionReports.collectionId });
    if (inserted.length === 0) return { ok: true, alreadyReported: true, hidden: false, reports: target.reports };
    const reports = target.reports + 1;
    const hidden = reports >= REPORT_HIDE_THRESHOLD;
    await tx
      .update(c)
      .set({ reportsCount: reports, ...(hidden ? { status: 'hidden' as const } : {}) })
      .where(eq(c.id, id));
    return { ok: true, alreadyReported: false, hidden, reports };
  });
}

// ── Moderation (scripts/moderate-templates.ts) ─────────────────────────────

const MODERATION_STATUS = { hide: 'hidden', remove: 'removed', restore: 'visible' } as const;

export async function moderateCollection(
  id: string,
  action: keyof typeof MODERATION_STATUS,
): Promise<TemplateStatus | null> {
  if (!UUID_RE.test(id)) return null;
  const [updated] = await db
    .update(c)
    .set({ status: MODERATION_STATUS[action], ...(action === 'restore' ? { reportsCount: 0 } : {}) })
    .where(eq(c.id, id))
    .returning({ status: c.status });
  return updated?.status ?? null;
}
