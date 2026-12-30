import { z } from 'zod';
import type { FastifyRequest, FastifyReply } from 'fastify';
import * as settingsService from '../services/settings.service.js';

const quickLinkSchema = z.object({
  /** The extension's own id for the link (`n` + 8 chars, or a seeded one); kept so a sync does not re-derive it. */
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  name: z.string().max(100),
  url: z
    .url()
    .max(2048)
    .refine(
      (value) => {
        try {
          const protocol = new URL(value).protocol;
          return protocol === 'http:' || protocol === 'https:';
        } catch {
          return false;
        }
      },
      { error: 'Only HTTP and HTTPS links are allowed' },
    ),
  icon: z.string().max(2048).optional(),
});

/** Exported so export-policy.test.ts can check every settings key is classified for GET /me/export. */
// Generous on purpose: exceeding a limit rejects the whole settings upload.
const watchlistSchema = z.array(z.string().max(100)).max(500);

/** The widget ids the dashboard grid knows (web/src/lib/dashboard-grid.ts WIDGET_IDS). */
const WIDGET_IDS = [
  'weather',
  'links',
  'spotify',
  'clock',
  'finance',
  'focus',
  'quote',
  'player',
  'search',
  'todo',
  'calendar',
  'history',
  'toptracks',
  'gmail',
  'github',
] as const;

/** Layout versions 1..9: a newer client's version is stored as sent, never a reason to refuse the upload. */
const layoutVersionSchema = z.number().int().min(1).max(9);

/** The grid is far smaller than this; the bound only stops a place that could never be on any grid. */
const GRID_LIMIT = 128;

/** One widget's place on the dashboard grid (#591). Bounds are generous: the client clamps. */
const gridItemSchema = z
  .object({
    i: z.enum(WIDGET_IDS),
    x: z.number().int().min(0).max(GRID_LIMIT),
    y: z.number().int().min(0).max(GRID_LIMIT),
    w: z.number().int().min(1).max(GRID_LIMIT),
    h: z.number().int().min(1).max(GRID_LIMIT),
    /** Where the content sits in its cells, across (a) and down (va), and which way it runs (d). */
    a: z.enum(['start', 'center', 'end']).optional(),
    va: z.enum(['start', 'center', 'end']).optional(),
    d: z.enum(['row', 'col']).optional(),
    /** Locked: cannot be moved, resized or removed. */
    lk: z.boolean().optional(),
    /** Group id: tiles with the same one are selected, moved and locked together. */
    g: z.string().min(1).max(8).optional(),
    /**
     * Size modes: how many cells the tile grows by on hover (h) and when open (o), as [wider, taller],
     * and from which corner or edge (an) it grows.
     */
    m: z
      .strictObject({
        h: z.tuple([z.number().int().min(0).max(64), z.number().int().min(0).max(64)]).optional(),
        o: z.tuple([z.number().int().min(0).max(64), z.number().int().min(0).max(64)]).optional(),
        an: z.enum(['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se']).optional(),
      })
      .optional(),
    /** Stacking order. */
    z: z.number().int().min(-50).max(50).optional(),
    /** Whether the item may overlap others. */
    ov: z.boolean().optional(),
    /** Appearance. Strict: an unknown key is a client bug, not something to keep. */
    ap: z
      .strictObject({
        s: z.enum(['g', 't', 'o', 'c', 's']).optional(),
        c: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/)
          .optional(),
        sh: z.number().int().min(0).max(3).optional(),
        e: z
          .array(z.enum(['b', 'n', 'g', 'i']))
          .max(4)
          .optional(),
        /** Legacy corner step 0-4, read once and replaced by `rr`. */
        r: z.number().int().min(0).max(4).optional(),
        /** Corner radius as a percent of the tile's short side; 100 is a pill or circle. */
        rr: z.number().int().min(0).max(100).optional(),
      })
      .optional(),
  })
  .refine((g) => g.x + g.w <= GRID_LIMIT && g.y + g.h <= GRID_LIMIT, { error: 'Place is outside the grid' });

/** A widget id this server does not know is a newer client's: it is dropped, not a reason to refuse the whole upload. */
const dropUnknownWidgets = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.filter(
        (g) =>
          !(typeof g === 'object' && g !== null && typeof (g as { i?: unknown }).i === 'string') ||
          (WIDGET_IDS as readonly string[]).includes((g as { i: string }).i),
      )
    : value;
const gridLayoutSchema = z.preprocess(dropUnknownWidgets, z.array(gridItemSchema).max(40));
/** Optional widgets (sidebar sections, search) the user put on the grid. */
export const pinnedSchema = z.array(z.string().min(1).max(32)).max(20);

/** A NUL cannot be stored in jsonb and would surface as a 500, so free text bound for a settings blob has no control characters. */
// eslint-disable-next-line no-control-regex
const NO_CONTROL_CHARS = /^[^\u0000-\u001F\u007F]*$/;

const clockSchema = z.object({
  timeFormat: z.enum(['12h', '24h']),
  showSeconds: z.boolean(),
  leadingZero: z.boolean(),
  style: z.enum(['default', 'glass', 'outline']),
  color: z.string().max(50).regex(NO_CONTROL_CHARS),
  size: z.number().int().min(20).max(500),
  weight: z.union([z.literal(100), z.literal(200), z.literal(400), z.literal(600)]),
  showDate: z.boolean(),
  dateFormat: z.enum(['long', 'short', 'numeric']),
});

/**
 * A layout the user saved as their own template: where widgets go, which show, and how the clock
 * looks. The community gallery uses this too, without the narrow layout.
 */
export const savedTemplateSchema = z.object({
  /** The grid its places are in; without it the next pull would read a v2 template as v1 and double it. */
  v: layoutVersionSchema.optional(),
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(40),
  items: gridLayoutSchema,
  settings: z
    .object({
      clock: clockSchema.pick({ style: true, weight: true, size: true, showDate: true, color: true }).partial(),
      weather: z.object({ show: z.boolean() }).partial(),
      widgets: z.object({ showLinks: z.boolean(), showFocus: z.boolean(), showQuotes: z.boolean() }).partial(),
      general: z.object({ showGreeting: z.boolean() }).partial(),
    })
    .partial(),
});

export const settingsSectionSchema = z.object({
  general: z
    .object({
      userName: z.string().max(50),
      searchEngine: z.enum(['google', 'bing', 'duckduckgo', 'brave']),
      sidebarSide: z.enum(['left', 'right']),
      showGreeting: z.boolean(),
      showHistory: z.boolean(),
      showTodo: z.boolean(),
    })
    .partial()
    .optional(),

  clock: clockSchema.partial().optional(),

  background: z
    .object({
      source: z.enum(['unsplash', 'local']),
      unsplashApiKey: z.string().max(100),
      unsplashCollectionId: z.string().max(100),
    })
    .partial()
    .optional(),

  weather: z
    .object({
      show: z.boolean(),
      unit: z.enum(['F', 'C']),
      location: z.string().max(100),
      apiKey: z.string().max(100),
    })
    .partial()
    .optional(),

  widgets: z
    .object({
      showLinks: z.boolean(),
      showFocus: z.boolean(),
      showQuotes: z.boolean(),
      siteIcons: z.boolean(),
      quoteSource: z.enum(['local', 'api']),
      quickLinks: z.array(quickLinkSchema).max(50),
    })
    .partial()
    .optional(),

  integrations: z
    .object({
      calendar: z
        .object({
          days: z.union([z.literal(7), z.literal(14), z.literal(30)]),
          connected: z.boolean(),
        })
        .partial()
        .optional(),
      spotify: z
        .object({
          connected: z.boolean(),
          showTopTracks: z.boolean(),
        })
        .partial()
        .optional(),
      gmail: z
        .object({
          connected: z.boolean(),
          show: z.boolean(),
        })
        .partial()
        .optional(),
      finance: z
        .object({
          connected: z.boolean(),
          showStocks: z.boolean(),
          showCrypto: z.boolean(),
          watchlistTickers: watchlistSchema,
          cryptoWatchlist: watchlistSchema,
        })
        .partial()
        .optional(),
      github: z
        .object({
          connected: z.boolean(),
          show: z.boolean(),
        })
        .partial()
        .optional(),
    })
    .partial()
    .optional(),

  /** The dashboard grid: where each widget sits. Whether it shows stays in its own section. */
  layout: z
    .object({
      v: layoutVersionSchema,
      items: gridLayoutSchema,
      small: gridLayoutSchema,
      template: z.string().max(40),
      pinned: pinnedSchema,
      off: pinnedSchema,
    })
    .partial()
    .optional(),

  /** The user's own templates. */
  templates: z
    .object({
      saved: z
        .array(
          savedTemplateSchema.extend({
            /** The narrow arrangement (1.14.2); empty when the user never made one. */
            small: gridLayoutSchema.optional(),
            pinned: pinnedSchema.optional(),
            off: pinnedSchema.optional(),
          }),
        )
        // The extension saves up to 6, but merging two devices keeps them all.
        .max(32),
    })
    .partial()
    .optional(),

  _updatedAt: z.number().optional(),
});

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/**
 * Merge incoming sections over the stored blob; unrelated sections and keys survive.
 * `integrations` holds one object per provider, so it is merged one level deeper:
 * a client that sends only some of a provider's keys must not erase the others.
 */
function mergeSections(
  existing: Record<string, unknown>,
  incomingSections: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...existing };
  for (const [section, value] of Object.entries(incomingSections)) {
    if (value === undefined) continue;
    const stored = asRecord(existing[section]);
    const next: Record<string, unknown> = { ...stored, ...asRecord(value) };
    if (section === 'integrations') {
      for (const [provider, fields] of Object.entries(asRecord(value))) {
        next[provider] = { ...asRecord(stored[provider]), ...asRecord(fields) };
      }
    }
    merged[section] = next;
  }
  return merged;
}

/**
 * Half an emoji (a name cut at a length limit by an older client) cannot be stored in jsonb: it was
 * a 500 on every upload from then on. Each lone surrogate becomes the replacement character.
 */
function wellFormed(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(/\p{Surrogate}/gu, '\uFFFD');
  if (Array.isArray(value)) return value.map(wellFormed);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, wellFormed(v)]));
}

/**
 * Both responses carry `updatedAt`, the server-assigned revision (epoch ms) the
 * extension compares for conflict resolution (#251). It sits beside `data`,
 * not inside it, so extension versions that predate it see the shape they know.
 */
export async function getSettingsController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const record = await settingsService.getSettingsRecord(req.user.sub);
  void reply.send({ data: record?.data ?? null, updatedAt: record?.updatedAt ?? null });
}

export async function putSettingsController(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const parsed = settingsSectionSchema.safeParse(req.body);
  if (!parsed.success) {
    void reply.status(400).send({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Invalid settings: links must use HTTP or HTTPS and fields must match the settings schema',
    });
    return;
  }

  // `_updatedAt` is the client-clock stamp older extension versions still send.
  // It is accepted and ignored: the server assigns the revision.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { _updatedAt: _, ...incomingSections } = parsed.data;

  const saved = await settingsService.updateSettings(req.user.sub, (existing) =>
    mergeSections(existing, wellFormed(incomingSections) as Record<string, unknown>),
  );
  void reply.send({ data: saved.data, updatedAt: saved.updatedAt, previousUpdatedAt: saved.previousUpdatedAt });
}
