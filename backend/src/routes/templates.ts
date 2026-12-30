import type { FastifyInstance } from 'fastify';
import { authenticate } from '../middleware/authenticate.js';
import {
  browseTemplatesController,
  getTemplateController,
  getTemplateDataController,
  publishTemplateController,
  updateTemplateController,
  deleteTemplateController,
  likeTemplateController,
  unlikeTemplateController,
  reportTemplateController,
  listMyTemplatesController,
  listMyLikesController,
} from '../controllers/templates.controller.js';

const security = [{ bearerAuth: [] }];
const errorResponse = { $ref: 'Error#' };

const summaryProperties = {
  id: { type: 'string', format: 'uuid' },
  name: { type: 'string' },
  description: { type: 'string' },
  tags: { type: 'array', items: { type: 'string' } },
  v: { type: 'integer' },
  minApp: { type: ['string', 'null'] },
  likes: { type: 'integer' },
  author: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      handle: { type: ['string', 'null'], description: "The creator's handle, only while their profile is public" },
    },
  },
  preview: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        i: { type: 'string' },
        x: { type: 'integer' },
        y: { type: 'integer' },
        w: { type: 'integer' },
        h: { type: 'integer' },
      },
    },
  },
  createdAt: { type: 'string', format: 'date-time' },
  updatedAt: { type: 'string', format: 'date-time' },
};

export const reportResponse = {
  200: { type: 'object', properties: { reported: { type: 'boolean' }, alreadyReported: { type: 'boolean' } } },
  201: { type: 'object', properties: { reported: { type: 'boolean' }, alreadyReported: { type: 'boolean' } } },
  400: errorResponse,
  401: errorResponse,
  403: errorResponse,
  404: errorResponse,
};

const pageOf = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'object',
  properties: {
    items: { type: 'array', items: { type: 'object', properties: { ...summaryProperties, ...extra } } },
    nextCursor: { type: ['string', 'null'] },
  },
});

const idParam = { type: 'object', properties: { id: { type: 'string' } } };
const pageQuerystring = {
  cursor: { type: 'string', description: "Opaque; pass back the previous page's nextCursor" },
  limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
};
const templateBody = {
  type: 'object',
  required: ['name', 'template'],
  properties: {
    name: { type: 'string', description: '1-40 characters, plain text' },
    description: { type: 'string', description: 'Up to 200 characters, plain text' },
    tags: { type: 'array', items: { type: 'string' }, description: 'Up to 5 lowercase slugs, 2-24 characters' },
    minApp: { type: 'string', description: 'Oldest extension version that can apply it, e.g. "1.13.0"' },
    template: {
      type: 'object',
      required: ['v', 'items'],
      additionalProperties: true,
      description:
        'The saved template without id and name: { v, items, pinned?, off?, settings? }, at most 8192 bytes once validated',
    },
  },
};

export function templatesRoutes(app: FastifyInstance): void {
  // ── Public: no sign-in, cacheable, rate limited by IP ──────────────────────

  app.get(
    '/templates',
    {
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Templates'],
        summary: 'Browse and search community templates (public)',
        description:
          'Visible templates only, keyset-paginated. `q` matches name, description and tags by word prefix. `sort=top` orders by likes, `sort=trending` by likes of the last 7 days, not counting the author or accounts under a day old when they liked (ties by newest). `author=<handle>` lists the templates of one public creator. The author is a display name, plus their handle while their profile is public; no email address is ever returned.',
        querystring: {
          type: 'object',
          properties: {
            q: { type: 'string', maxLength: 80 },
            tag: { type: 'string', maxLength: 24 },
            sort: { type: 'string', enum: ['new', 'top', 'trending'], default: 'new' },
            author: {
              type: 'string',
              maxLength: 60,
              description: "A creator's handle; only their templates, and only when their profile is public",
            },
            ...pageQuerystring,
          },
        },
        response: { 200: pageOf(), 400: errorResponse, 429: errorResponse },
      },
    },
    browseTemplatesController,
  );

  app.get(
    '/templates/:id',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: {
        tags: ['Templates'],
        summary: 'One community template (public)',
        params: idParam,
        response: {
          200: {
            type: 'object',
            properties: {
              ...summaryProperties,
              pinned: { type: 'array', items: { type: 'string' } },
              off: { type: 'array', items: { type: 'string' } },
            },
          },
          404: errorResponse,
          429: errorResponse,
        },
      },
    },
    getTemplateController,
  );

  app.get(
    '/templates/:id/data',
    {
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
      schema: {
        tags: ['Templates'],
        summary: 'The SavedTemplate the extension applies (public)',
        description: 'The full envelope { v, id, name, items, pinned, off, settings }; id is the gallery id.',
        params: idParam,
        response: { 200: { type: 'object', additionalProperties: true }, 404: errorResponse, 429: errorResponse },
      },
    },
    getTemplateDataController,
  );

  // ── Signed in ──────────────────────────────────────────────────────────────

  app.post(
    '/templates',
    {
      preHandler: authenticate,
      // Per IP, generously; the real cap is per account per day (templates.service.ts).
      config: { rateLimit: { max: 20, timeWindow: '1 day' } },
      schema: {
        tags: ['Templates'],
        summary: 'Publish a template (verified email)',
        description:
          'Published at once and visible to everyone. Validated strictly: widget ids are checked and unknown ones dropped, at most 40 tiles inside the 64x36 grid, `v` newer than 2 refused, at most 8 KB. At most 5 publishes per account per 24 hours (2 while the account is under a day old) and 20 published at a time.',
        security,
        body: templateBody,
        response: {
          201: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } },
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          409: errorResponse,
          413: errorResponse,
          429: errorResponse,
        },
      },
    },
    publishTemplateController,
  );

  app.put(
    '/templates/:id',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      schema: {
        tags: ['Templates'],
        summary: 'Replace a template you published (author only)',
        security,
        params: idParam,
        body: templateBody,
        response: {
          200: { type: 'object', properties: { id: { type: 'string' } } },
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
          413: errorResponse,
        },
      },
    },
    updateTemplateController,
  );

  app.delete(
    '/templates/:id',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 30, timeWindow: '1 hour' } },
      schema: {
        tags: ['Templates'],
        summary: 'Delete a template you published (author only)',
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
    deleteTemplateController,
  );

  const likeResponse = {
    200: { type: 'object', properties: { liked: { type: 'boolean' }, likes: { type: 'integer' } } },
    401: errorResponse,
    403: errorResponse,
    404: errorResponse,
  };

  app.put(
    '/templates/:id/like',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Templates'],
        summary: 'Like a template (idempotent, verified email)',
        security,
        params: idParam,
        response: likeResponse,
      },
    },
    likeTemplateController,
  );

  app.delete(
    '/templates/:id/like',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Templates'],
        summary: 'Remove your like (idempotent)',
        security,
        params: idParam,
        response: likeResponse,
      },
    },
    unlikeTemplateController,
  );

  app.post(
    '/templates/:id/report',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        tags: ['Templates'],
        summary: 'Report a template (once per user, verified email)',
        description:
          'Optional JSON body { reason: "spam" | "offensive" | "broken" | "other" }. The fifth report from distinct users hides the template until an admin reviews it. A repeat report answers 200 with alreadyReported.',
        security,
        params: idParam,
        response: reportResponse,
      },
    },
    reportTemplateController,
  );

  app.get(
    '/me/templates',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Templates'],
        summary: 'Templates you published, newest first, with their moderation status',
        security,
        querystring: { type: 'object', properties: pageQuerystring },
        response: {
          200: pageOf({ status: { type: 'string', enum: ['visible', 'hidden', 'removed'] } }),
          400: errorResponse,
          401: errorResponse,
        },
      },
    },
    listMyTemplatesController,
  );

  app.get(
    '/me/likes',
    {
      preHandler: authenticate,
      config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: {
        tags: ['Templates'],
        summary: 'Templates you liked (still visible), most recently published first',
        security,
        querystring: { type: 'object', properties: pageQuerystring },
        response: { 200: pageOf(), 400: errorResponse, 401: errorResponse },
      },
    },
    listMyLikesController,
  );
}
