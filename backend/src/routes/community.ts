import type { FastifyInstance } from 'fastify';
import { reportResponse } from './templates.js';
import { authenticate } from '../middleware/authenticate.js';
import {
  addCollectionItemController,
  createCollectionController,
  deleteCollectionController,
  getCollectionController,
  getCreatorController,
  getMyCollectionController,
  listCollectionsController,
  listMyCollectionsController,
  listTagsController,
  removeCollectionItemController,
  reportCollectionController,
  updateCollectionController,
} from '../controllers/community.controller.js';

const security = [{ bearerAuth: [] }];
const errorResponse = { $ref: 'Error#' };

const looseObject = { type: 'object', additionalProperties: true };
const looseObjects = {
  type: 'object',
  properties: { items: { type: 'array', items: looseObject }, nextCursor: { type: ['string', 'null'] } },
};
const idParam = { type: 'object', properties: { id: { type: 'string' } } };
const itemParams = { type: 'object', properties: { id: { type: 'string' }, templateId: { type: 'string' } } };
const pageQuerystring = {
  cursor: { type: 'string', description: "Opaque; pass back the previous page's nextCursor" },
  limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
};
const collectionBody = {
  type: 'object',
  properties: {
    name: { type: 'string', description: '1-40 characters, plain text' },
    description: { type: 'string', description: 'Up to 200 characters, plain text' },
    visibility: { type: 'string', enum: ['public', 'private'], default: 'public' },
  },
};
const itemResponse = {
  200: { type: 'object', properties: { inCollection: { type: 'boolean' }, itemsCount: { type: 'integer' } } },
  401: errorResponse,
  403: errorResponse,
  404: errorResponse,
  409: errorResponse,
};

export function communityRoutes(app: FastifyInstance): void {
  // ── Public ────────────────────────────────────────────────────────────────

  app.get(
    '/creators/:handle',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Community'],
        summary: 'A creator profile (public, only when they opted in)',
        description:
          'Name, bio, handle, join month, totals and a page of their visible templates. 404 for an unknown handle and for a private profile alike. No email address is ever returned.',
        params: { type: 'object', properties: { handle: { type: 'string' } } },
        querystring: { type: 'object', properties: pageQuerystring },
        response: { 200: looseObject, 400: errorResponse, 404: errorResponse, 429: errorResponse },
      },
    },
    getCreatorController,
  );

  app.get(
    '/tags',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Community'],
        summary: 'Top tags of visible templates with counts (public, cached 5 minutes)',
        response: {
          200: {
            type: 'object',
            properties: {
              tags: {
                type: 'array',
                items: { type: 'object', properties: { tag: { type: 'string' }, count: { type: 'integer' } } },
              },
            },
          },
          429: errorResponse,
        },
      },
    },
    listTagsController,
  );

  app.get(
    '/collections',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Community'],
        summary: 'Public collections that hold something (public)',
        description: '`sort=new` (default) or `sort=top` (most templates). Keyset-paginated like /templates.',
        querystring: {
          type: 'object',
          properties: { sort: { type: 'string', enum: ['new', 'top'], default: 'new' }, ...pageQuerystring },
        },
        response: { 200: looseObjects, 400: errorResponse, 429: errorResponse },
      },
    },
    listCollectionsController,
  );

  app.get(
    '/collections/:id',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: {
        tags: ['Community'],
        summary: 'One public collection with its visible templates (public)',
        params: idParam,
        response: { 200: looseObject, 404: errorResponse, 429: errorResponse },
      },
    },
    getCollectionController,
  );

  // ── Signed in ─────────────────────────────────────────────────────────────

  app.post(
    '/collections',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
      schema: {
        tags: ['Community'],
        summary: 'Create a collection (verified email, at most 20 per account)',
        security,
        body: { ...collectionBody, required: ['name'] },
        response: {
          201: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } },
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          409: errorResponse,
          429: errorResponse,
        },
      },
    },
    createCollectionController,
  );

  app.patch(
    '/collections/:id',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['Community'],
        summary: 'Rename or re-describe a collection, or change its visibility (owner only)',
        security,
        params: idParam,
        // No default here: an absent visibility must stay absent, not become 'public'.
        body: {
          ...collectionBody,
          properties: { ...collectionBody.properties, visibility: { type: 'string', enum: ['public', 'private'] } },
        },
        response: {
          200: { type: 'object', properties: { id: { type: 'string' } } },
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    updateCollectionController,
  );

  app.delete(
    '/collections/:id',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 60, timeWindow: '1 hour' } },
      schema: {
        tags: ['Community'],
        summary: 'Delete a collection (owner only; the templates stay)',
        security,
        params: idParam,
        response: {
          200: { type: 'object', properties: { success: { type: 'boolean' } } },
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    deleteCollectionController,
  );

  app.put(
    '/collections/:id/items/:templateId',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
      schema: {
        tags: ['Community'],
        summary: 'Add a visible template to a collection (idempotent, owner only, at most 50)',
        security,
        params: itemParams,
        response: itemResponse,
      },
    },
    addCollectionItemController,
  );

  app.delete(
    '/collections/:id/items/:templateId',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 120, timeWindow: '1 hour' } },
      schema: {
        tags: ['Community'],
        summary: 'Take a template out of a collection (idempotent, owner only)',
        security,
        params: itemParams,
        response: itemResponse,
      },
    },
    removeCollectionItemController,
  );

  app.post(
    '/collections/:id/report',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        tags: ['Community'],
        summary: 'Report a public collection (once per user, verified email)',
        description:
          'Optional JSON body { reason: "spam" | "offensive" | "broken" | "other" }. The fifth report from distinct users hides the collection until an admin reviews it.',
        security,
        params: idParam,
        response: reportResponse,
      },
    },
    reportCollectionController,
  );

  app.get(
    '/me/collections',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Community'],
        summary: 'Your collections (public and private), newest first, with their moderation status',
        security,
        querystring: { type: 'object', properties: pageQuerystring },
        response: { 200: looseObjects, 400: errorResponse, 401: errorResponse },
      },
    },
    listMyCollectionsController,
  );

  app.get(
    '/me/collections/:id',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: {
        tags: ['Community'],
        summary: 'One of your collections with its templates, whatever its visibility',
        security,
        params: idParam,
        response: { 200: looseObject, 401: errorResponse, 404: errorResponse },
      },
    },
    getMyCollectionController,
  );
}
