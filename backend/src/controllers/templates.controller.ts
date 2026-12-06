import { z } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { savedTemplateSchema, pinnedSchema } from './settings.controller.js';
import * as templates from '../services/templates.service.js';
import {
  EVENT_NAME_KEY,
  EVENT_TEMPLATE_AUTO_HIDDEN,
  EVENT_TEMPLATE_REPORTED,
  recordTemplateReport,
} from '../telemetry/events.js';

/** The newest layout grid this server understands. A template from a newer client is refused, not guessed at. */
const SUPPORTED_TEMPLATE_VERSION = 2;
/** The grid a v2 layout lives on (web/src/lib/grid-engine); a v1 grid is coarser, so these bounds are generous for it. */
const GRID_COLS = 64;
const GRID_ROWS = 36;
/** The stored envelope, as UTF-8 JSON. The extension keeps whole layouts under chrome.storage.sync's 8 KB per item. */
const MAX_TEMPLATE_BYTES = 8192;

const REPORT_REASONS = ['spam', 'offensive', 'broken', 'other'] as const;

// ── Text ──────────────────────────────────────────────────────────────────

// Zero-width, word-joiner, BOM and bidi embedding/override/isolate characters. Built from a string so the escapes stay visible.
// eslint-disable-next-line no-misleading-character-class
const INVISIBLE = new RegExp('[\\u200B\\u200C\\u200D\\u2060\\uFEFF\\u202A-\\u202E\\u2066-\\u2069]', 'g');

/** Drops everything from a `<` to the next `>` (or the end) and every stray `>`: no angle bracket survives. */
function stripTags(input: string): string {
  let out = '';
  let inTag = false;
  for (const ch of input) {
    if (ch === '<') inTag = true;
    else if (ch === '>') inTag = false;
    else if (!inTag) out += ch;
  }
  return out;
}

/**
 * Plain text only. Removes HTML tags and any stray angle bracket, control characters (newline and tab
 * survive only when `multiline`), zero-width and bidi-override characters (an LRM or RLM is kept: Hebrew needs them),
 * then trims.
 */
function sanitiseText(input: string, multiline: boolean): string {
  let s = stripTags(input.normalize('NFC'));
  // eslint-disable-next-line no-control-regex
  s = s.replace(multiline ? /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g : /[\u0000-\u001F\u007F-\u009F]/g, ' ');
  s = s.replace(INVISIBLE, '');
  s = multiline ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim();
}

const nameSchema = z
  .string()
  .max(200)
  .transform((s) => sanitiseText(s, false))
  .pipe(z.string().min(1).max(40));
const descriptionSchema = z
  .string()
  .max(1000)
  .transform((s) => sanitiseText(s, true))
  .pipe(z.string().max(200));
const tagSchema = z
  .string()
  .max(40)
  .transform((s) => s.trim().toLowerCase())
  .pipe(
    z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .min(2)
      .max(24),
  );
const tagsSchema = z
  .array(tagSchema)
  .max(5)
  .transform((tags) => [...new Set(tags)]);

// ── Publish body ──────────────────────────────────────────────────────────

/**
 * The layout part of the SavedTemplate, strict: `savedTemplateSchema` gives the widget id enum, per-item
 * bounds, appearance and the allowed `settings` keys (anything else is stripped, so a token or key typed into
 * a settings blob can never be published), and drops unknown widget ids. Added here: a version is required,
 * at least one tile and no more than 40, every tile inside the 64 x 36 grid.
 */
const templateBodySchema = savedTemplateSchema
  .omit({ id: true, name: true })
  .extend({
    pinned: pinnedSchema.optional(),
    off: pinnedSchema.optional(),
    settings: savedTemplateSchema.shape.settings.optional(),
  })
  .required({ v: true })
  .superRefine((t, ctx) => {
    if (t.items.length === 0)
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'A template needs at least one widget' });
    const seen = new Set<string>();
    t.items.forEach((g, n) => {
      if (seen.has(g.i)) ctx.addIssue({ code: 'custom', path: ['items', n], message: 'A widget can be placed once' });
      seen.add(g.i);
      if (g.x + g.w > GRID_COLS || g.y + g.h > GRID_ROWS) {
        ctx.addIssue({ code: 'custom', path: ['items', n], message: 'Place is outside the grid' });
      }
    });
  });

const publishSchema = z.object({
  name: nameSchema,
  description: descriptionSchema.optional().default(''),
  tags: tagsSchema.optional().default([]),
  /** Oldest extension version that can apply it, e.g. "1.13.0". */
  minApp: z
    .string()
    .regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/)
    .optional(),
  template: templateBodySchema,
});

type Fail = { statusCode: number; message: string; code: string };

function parsePublish(body: unknown): { ok: true; input: templates.TemplateInput } | { ok: false; fail: Fail } {
  const parsed = publishSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.join('.') ?? '';
    return {
      ok: false,
      fail: {
        statusCode: 400,
        code: 'INVALID_TEMPLATE',
        message: `Invalid template${where ? ` (${where})` : ''}: ${issue?.message ?? ''}`,
      },
    };
  }
  const { template, name, description, tags, minApp } = parsed.data;
  if (template.v > SUPPORTED_TEMPLATE_VERSION) {
    return {
      ok: false,
      fail: {
        statusCode: 400,
        code: 'TEMPLATE_VERSION_NEWER',
        message: `Layout version ${template.v} is newer than this server supports (${SUPPORTED_TEMPLATE_VERSION}); update the server first`,
      },
    };
  }
  const data: Record<string, unknown> = {
    v: template.v,
    items: template.items,
    pinned: template.pinned ?? [],
    off: template.off ?? [],
    settings: template.settings ?? {},
  };
  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > MAX_TEMPLATE_BYTES) {
    return {
      ok: false,
      fail: {
        statusCode: 413,
        code: 'TEMPLATE_TOO_LARGE',
        message: `A template may be at most ${MAX_TEMPLATE_BYTES} bytes`,
      },
    };
  }
  return { ok: true, input: { name, description, tags, minApp: minApp ?? null, v: template.v, data } };
}

// ── Helpers ───────────────────────────────────────────────────────────────

function fail(reply: FastifyReply, statusCode: number, error: string, message: string, code?: string): void {
  void reply.status(statusCode).send({ statusCode, error, message, ...(code ? { code } : {}) });
}

const notFound = (reply: FastifyReply): void => fail(reply, 404, 'Not Found', 'Template not found');

/** Publishing and liking need a verified address; the database decides, not a token claim that may predate the verification. */
async function requireVerified(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  if (await templates.isEmailVerified(req.user.sub)) return true;
  fail(reply, 403, 'Forbidden', 'Verify your email address to do this', 'EMAIL_NOT_VERIFIED');
  return false;
}

const idParams = z.object({ id: z.string().max(64) });
const pageQuery = z.object({
  cursor: z.string().max(400).optional(),
  limit: z.coerce.number().int().min(1).max(templates.PAGE_SIZE_MAX).default(templates.PAGE_SIZE_DEFAULT),
});
const browseQuery = pageQuery.extend({
  q: z.string().max(80).optional(),
  tag: z.string().max(24).optional(),
  sort: z.enum(['new', 'top']).default('new'),
});

function sendPage<T>(reply: FastifyReply, page: templates.Page<T>, cacheControl: string): void {
  reply.header('Cache-Control', cacheControl);
  void reply.send(page);
}

async function pageOrBadCursor<T>(
  reply: FastifyReply,
  run: () => Promise<templates.Page<T>>,
): Promise<templates.Page<T> | null> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof templates.InvalidCursorError) {
      fail(reply, 400, 'Bad Request', 'Invalid cursor', 'INVALID_CURSOR');
      return null;
    }
    throw err;
  }
}

const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=300';

// ── Public ────────────────────────────────────────────────────────────────

export async function browseTemplatesController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = browseQuery.safeParse(req.query);
  if (!parsed.success) return fail(reply, 400, 'Bad Request', 'Invalid query');
  const page = await pageOrBadCursor(reply, () => templates.listPublicTemplates(parsed.data));
  if (page) sendPage(reply, page, PUBLIC_CACHE);
}

export async function getTemplateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id } = idParams.parse(req.params);
  const found = await templates.getPublicTemplate(id);
  if (!found) return notFound(reply);
  reply.header('Cache-Control', PUBLIC_CACHE);
  void reply.send(found);
}

export async function getTemplateDataController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id } = idParams.parse(req.params);
  const found = await templates.getPublicTemplateData(id);
  if (!found) return notFound(reply);
  reply.header('Cache-Control', PUBLIC_CACHE);
  void reply.send(found);
}

// ── Authenticated ─────────────────────────────────────────────────────────

export async function publishTemplateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const result = parsePublish(req.body);
  if (!result.ok)
    return fail(
      reply,
      result.fail.statusCode,
      result.fail.statusCode === 413 ? 'Payload Too Large' : 'Bad Request',
      result.fail.message,
      result.fail.code,
    );
  if (!(await requireVerified(req, reply))) return;
  const created = await templates.createTemplate(req.user.sub, result.input);
  if (!created.ok) {
    return created.reason === 'daily_limit'
      ? fail(
          reply,
          429,
          'Too Many Requests',
          `You can publish at most ${templates.MAX_PUBLISHES_PER_DAY} templates a day`,
          'PUBLISH_LIMIT',
        )
      : fail(
          reply,
          409,
          'Conflict',
          `You can keep at most ${templates.MAX_TEMPLATES_PER_USER} templates published; delete one first`,
          'TEMPLATE_LIMIT',
        );
  }
  void reply.status(201).send({ id: created.id });
}

export async function updateTemplateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id } = idParams.parse(req.params);
  const result = parsePublish(req.body);
  if (!result.ok)
    return fail(
      reply,
      result.fail.statusCode,
      result.fail.statusCode === 413 ? 'Payload Too Large' : 'Bad Request',
      result.fail.message,
      result.fail.code,
    );
  if (!(await requireVerified(req, reply))) return;
  sendOwned(reply, await templates.updateTemplate(req.user.sub, id, result.input), () => void reply.send({ id }));
}

export async function deleteTemplateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id } = idParams.parse(req.params);
  sendOwned(reply, await templates.deleteTemplate(req.user.sub, id), () => void reply.send({ success: true }));
}

function sendOwned(reply: FastifyReply, result: templates.OwnedResult, ok: () => void): void {
  if (result === 'ok') return ok();
  if (result === 'not_found') return notFound(reply);
  if (result === 'forbidden') return fail(reply, 403, 'Forbidden', 'Only the author can change this template');
  fail(reply, 409, 'Conflict', 'This template is under review and cannot be edited', 'TEMPLATE_LOCKED');
}

export async function likeTemplateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id } = idParams.parse(req.params);
  if (!(await requireVerified(req, reply))) return;
  const result = await templates.likeTemplate(req.user.sub, id);
  if (!result) return notFound(reply);
  void reply.send({ liked: true, likes: result.likes });
}

export async function unlikeTemplateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id } = idParams.parse(req.params);
  const result = await templates.unlikeTemplate(req.user.sub, id);
  if (!result) return notFound(reply);
  void reply.send({ liked: false, likes: result.likes });
}

const reportSchema = z.object({ reason: z.enum(REPORT_REASONS).default('other') });

export async function reportTemplateController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { id } = idParams.parse(req.params);
  const body = reportSchema.safeParse(req.body ?? {});
  if (!body.success) return fail(reply, 400, 'Bad Request', 'Invalid report');
  if (!(await requireVerified(req, reply))) return;
  const result = await templates.reportTemplate(req.user.sub, id, body.data.reason);
  if (!result.ok) return notFound(reply);
  if (!result.alreadyReported) {
    recordTemplateReport(result.hidden);
    req.log.info(
      { [EVENT_NAME_KEY]: EVENT_TEMPLATE_REPORTED, 'template.id': id, 'template.reports': result.reports },
      'Template reported',
    );
    if (result.hidden) {
      req.log.warn(
        { [EVENT_NAME_KEY]: EVENT_TEMPLATE_AUTO_HIDDEN, 'template.id': id, 'template.reports': result.reports },
        'Template hidden after reports - review it with npm run templates:moderate',
      );
    }
  }
  void reply
    .status(result.alreadyReported ? 200 : 201)
    .send({ reported: true, alreadyReported: result.alreadyReported });
}

export async function listMyTemplatesController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = pageQuery.safeParse(req.query);
  if (!parsed.success) return fail(reply, 400, 'Bad Request', 'Invalid query');
  const page = await pageOrBadCursor(reply, () => templates.listOwnTemplates(req.user.sub, parsed.data));
  if (page) sendPage(reply, page, 'private, no-store');
}

export async function listMyLikesController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = pageQuery.safeParse(req.query);
  if (!parsed.success) return fail(reply, 400, 'Bad Request', 'Invalid query');
  const page = await pageOrBadCursor(reply, () => templates.listLikedTemplates(req.user.sub, parsed.data));
  if (page) sendPage(reply, page, 'private, no-store');
}
