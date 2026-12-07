import { z } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import * as collections from '../services/collections.service.js';
import * as profiles from '../services/profiles.service.js';
import { InvalidCursorError } from '../services/templates.service.js';
import {
  EVENT_COLLECTION_AUTO_HIDDEN,
  EVENT_COLLECTION_REPORTED,
  EVENT_NAME_KEY,
  recordCollectionReport,
} from '../telemetry/events.js';
import {
  PUBLIC_CACHE,
  REPORT_REASONS,
  descriptionSchema,
  fail,
  idParams,
  nameSchema,
  pageOrBadCursor,
  pageQuery,
  requireVerified,
  sendPage,
} from './templates.controller.js';

// ── Creators and tags (public) ────────────────────────────────────────────

const handleParams = z.object({ handle: z.string().max(60) });

export async function getCreatorController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const params = handleParams.safeParse(req.params);
  if (!params.success) return fail(reply, 404, 'Not Found', 'Creator not found');
  const { handle } = params.data;
  const parsed = pageQuery.safeParse(req.query);
  if (!parsed.success) return fail(reply, 400, 'Bad Request', 'Invalid query');
  try {
    const found = await profiles.getCreator(handle, parsed.data);
    if (!found) return fail(reply, 404, 'Not Found', 'Creator not found');
    reply.header('Cache-Control', PUBLIC_CACHE);
    void reply.send(found);
  } catch (err) {
    if (err instanceof InvalidCursorError) {
      return fail(reply, 400, 'Bad Request', 'Invalid cursor', 'INVALID_CURSOR');
    }
    throw err;
  }
}

export async function listTagsController(_req: FastifyRequest, reply: FastifyReply): Promise<void> {
  reply.header('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  void reply.send({ tags: await profiles.topTags() });
}

// ── Collections ───────────────────────────────────────────────────────────

const visibilitySchema = z.enum(['public', 'private']);
const createBody = z.object({
  name: nameSchema,
  description: descriptionSchema.optional().default(''),
  visibility: visibilitySchema.optional().default('public'),
});
const updateBody = z
  .object({
    name: nameSchema.optional(),
    description: descriptionSchema.optional(),
    visibility: visibilitySchema.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { error: 'Nothing to change' });
const listQuery = pageQuery.extend({ sort: z.enum(['new', 'top']).default('new') });
const itemParams = z.object({ id: z.string().max(64).catch(''), templateId: z.string().max(64).catch('') });

/** The :id segment, or an empty string for one too long to be an id (which then simply finds nothing). */
const idOf = (req: FastifyRequest): string => {
  const parsed = idParams.safeParse(req.params);
  return parsed.success ? parsed.data.id : '';
};

function invalidCollection(reply: FastifyReply, err: z.ZodError): void {
  fail(reply, 400, 'Bad Request', `Invalid collection: ${err.issues[0]?.message ?? ''}`, 'INVALID_COLLECTION');
}

const collectionNotFound = (reply: FastifyReply): void => fail(reply, 404, 'Not Found', 'Collection not found');

function sendOwned(reply: FastifyReply, result: collections.OwnedResult, ok: () => void): void {
  if (result === 'ok') return ok();
  if (result === 'not_found') return collectionNotFound(reply);
  if (result === 'forbidden') return fail(reply, 403, 'Forbidden', 'Only the owner can change this collection');
  fail(reply, 409, 'Conflict', 'This collection is under review and cannot be edited', 'COLLECTION_LOCKED');
}

export async function listCollectionsController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) return fail(reply, 400, 'Bad Request', 'Invalid query');
  const page = await pageOrBadCursor(reply, () => collections.listPublicCollections(parsed.data));
  if (page) sendPage(reply, page, PUBLIC_CACHE);
}

export async function getCollectionController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const id = idOf(req);
  const found = await collections.getPublicCollection(id);
  if (!found) return collectionNotFound(reply);
  reply.header('Cache-Control', PUBLIC_CACHE);
  void reply.send(found);
}

export async function createCollectionController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) {
    return invalidCollection(reply, parsed.error);
  }
  if (!(await requireVerified(req, reply))) return;
  const created = await collections.createCollection(req.user.sub, parsed.data);
  if (!created.ok) {
    if (created.reason === 'daily_limit') {
      return fail(
        reply,
        429,
        'Too Many Requests',
        'You have created as many collections as a day allows. Try again tomorrow.',
        'COLLECTION_DAILY_LIMIT',
      );
    }
    return fail(
      reply,
      409,
      'Conflict',
      `You can keep at most ${collections.MAX_COLLECTIONS_PER_USER} collections; delete one first`,
      'COLLECTION_LIMIT',
    );
  }
  void reply.status(201).send({ id: created.id });
}

export async function updateCollectionController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const id = idOf(req);
  const parsed = updateBody.safeParse(req.body);
  if (!parsed.success) {
    return invalidCollection(reply, parsed.error);
  }
  if (!(await requireVerified(req, reply))) return;
  const input: Partial<collections.CollectionInput> = {};
  if (parsed.data.name !== undefined) input.name = parsed.data.name;
  if (parsed.data.description !== undefined) input.description = parsed.data.description;
  if (parsed.data.visibility !== undefined) input.visibility = parsed.data.visibility;
  sendOwned(reply, await collections.updateCollection(req.user.sub, id, input), () => void reply.send({ id }));
}

export async function deleteCollectionController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const id = idOf(req);
  sendOwned(reply, await collections.deleteCollection(req.user.sub, id), () => void reply.send({ success: true }));
}

function sendItem(reply: FastifyReply, result: collections.ItemResult): void {
  if (result.ok) return void reply.send({ inCollection: result.inCollection, itemsCount: result.itemsCount });
  switch (result.reason) {
    case 'not_found':
      return collectionNotFound(reply);
    case 'forbidden':
      return fail(reply, 403, 'Forbidden', 'Only the owner can change this collection');
    case 'locked':
      return fail(reply, 409, 'Conflict', 'This collection is under review and cannot be edited', 'COLLECTION_LOCKED');
    case 'template_not_found':
      return fail(reply, 404, 'Not Found', 'Template not found');
    case 'full':
      return fail(
        reply,
        409,
        'Conflict',
        `A collection holds at most ${collections.MAX_ITEMS_PER_COLLECTION} templates`,
        'COLLECTION_FULL',
      );
  }
}

export async function addCollectionItemController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id, templateId } = itemParams.parse(req.params);
  if (!(await requireVerified(req, reply))) return;
  sendItem(reply, await collections.addItem(req.user.sub, id, templateId));
}

export async function removeCollectionItemController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id, templateId } = itemParams.parse(req.params);
  sendItem(reply, await collections.removeItem(req.user.sub, id, templateId));
}

const reportSchema = z.object({ reason: z.enum(REPORT_REASONS).default('other') });

export async function reportCollectionController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const id = idOf(req);
  const body = reportSchema.safeParse(req.body ?? {});
  if (!body.success) return fail(reply, 400, 'Bad Request', 'Invalid report');
  if (!(await requireVerified(req, reply))) return;
  const result = await collections.reportCollection(req.user.sub, id, body.data.reason);
  if (!result.ok) return collectionNotFound(reply);
  if (!result.alreadyReported) {
    recordCollectionReport(result.hidden);
    req.log.info(
      { [EVENT_NAME_KEY]: EVENT_COLLECTION_REPORTED, 'collection.id': id, 'collection.reports': result.reports },
      'Collection reported',
    );
    if (result.hidden) {
      req.log.warn(
        { [EVENT_NAME_KEY]: EVENT_COLLECTION_AUTO_HIDDEN, 'collection.id': id, 'collection.reports': result.reports },
        'Collection hidden after reports - review it with npm run templates:moderate -- hide <id> collection',
      );
    }
  }
  void reply
    .status(result.alreadyReported ? 200 : 201)
    .send({ reported: true, alreadyReported: result.alreadyReported });
}

export async function listMyCollectionsController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = pageQuery.safeParse(req.query);
  if (!parsed.success) return fail(reply, 400, 'Bad Request', 'Invalid query');
  const page = await pageOrBadCursor(reply, () => collections.listOwnCollections(req.user.sub, parsed.data));
  if (page) sendPage(reply, page, 'private, no-store');
}

export async function getMyCollectionController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const id = idOf(req);
  const found = await collections.getOwnCollection(req.user.sub, id);
  if (!found) return collectionNotFound(reply);
  reply.header('Cache-Control', 'private, no-store');
  void reply.send(found);
}
