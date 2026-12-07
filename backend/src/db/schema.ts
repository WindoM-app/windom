import {
  pgTable,
  uuid,
  text,
  timestamp,
  boolean,
  index,
  uniqueIndex,
  integer,
  jsonb,
  primaryKey,
  customType,
  check,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

// ── Users ──────────────────────────────────────────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').unique(),
    name: text('name').notNull().default(''),
    passwordHash: text('password_hash'),
    emailVerified: boolean('email_verified').notNull().default(false),
    /** Public creator handle: lowercase `[a-z0-9-]` 3-24, claimed by the user. Unique, so two claims cannot both win. */
    handle: text('handle'),
    /** Plain-text profile line, up to 160 characters. */
    bio: text('bio').notNull().default(''),
    /** Opt-in: only a public profile is served at /creators/:handle. */
    profilePublic: boolean('profile_public').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_handle_idx').on(table.handle),
    check('users_handle_chk', sql`${table.handle} is null or ${table.handle} ~ '^[a-z0-9]([a-z0-9-]{1,22})[a-z0-9]$'`),
  ],
);

// ── Refresh Sessions ───────────────────────────────────────────────────────

export const refreshSessions = pgTable(
  'refresh_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    /** SHA-256 hex of the raw token - uniquely indexed for O(1) session lookup. */
    tokenLookup: text('token_lookup'),
    rotatedFromId: uuid('rotated_from_id'),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    userAgent: text('user_agent').notNull().default(''),
    /** Coarse "Browser · OS" parsed at sign-in/renewal; null for rows that predate it. */
    deviceLabel: text('device_label'),
    /** HMAC-SHA-256 hex (server-keyed) of the client IP; rows before the switch hold plain SHA-256 - stored hashed for anomaly detection, never as plaintext. */
    ip: text('ip').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    renewalCount: integer('renewal_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('refresh_sessions_token_lookup_idx').on(table.tokenLookup),
    // Enables O(1) lookup for token reuse detection (WHERE rotated_from_id = $1)
    index('refresh_sessions_rotated_from_idx').on(table.rotatedFromId),
  ],
);

// ── OAuth Accounts ─────────────────────────────────────────────────────────

export const oauthAccounts = pgTable(
  'oauth_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // 'google' | 'spotify'
    providerUserId: text('provider_user_id').notNull(),
    accessTokenEnc: text('access_token_enc').notNull(),
    refreshTokenEnc: text('refresh_token_enc'),
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }),
    scopes: text('scopes').array().notNull().default([]),
    /** For PKCE (BYOA) Spotify connections - the user's own Spotify app client_id. Null for legacy shared-app connections. */
    providerClientId: text('provider_client_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('oauth_accounts_provider_user_idx').on(table.provider, table.providerUserId),
    // Enables O(1) lookup for per-user provider queries (WHERE user_id = $1 AND provider = $2)
    // Used by spotify.service, calendar.service, and integrations.service on every request
    index('oauth_accounts_user_provider_idx').on(table.userId, table.provider),
  ],
);

// ── OAuth States (for CSRF protection) ────────────────────────────────────

export const oauthStates = pgTable('oauth_states', {
  id: uuid('id').primaryKey().defaultRandom(),
  state: text('state').notNull().unique(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  purpose: text('purpose').notNull(), // 'login' | 'link'
  used: boolean('used').notNull().default(false),
  /** For PKCE (BYOA) Spotify flows - the user's own Spotify app client_id. Null for legacy flows. */
  clientId: text('client_id'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ── Email Tokens (verification + password reset) ───────────────────────────

export const emailTokens = pgTable(
  'email_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    /** bcrypt hash of raw token — for constant-time verification. */
    tokenHash: text('token_hash'),
    /** SHA-256 hex of raw token — for O(1) lookup (deterministic). */
    tokenLookup: text('token_lookup'),
    type: text('type').notNull(), // 'verify_email' | 'password_reset' | 'change_email'
    /** change_email only: the address the account moves to once its owner confirms it. */
    newEmail: text('new_email'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('email_tokens_lookup_idx').on(table.tokenLookup)],
);

// ── User Settings ──────────────────────────────────────────────────────────

export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  data: jsonb('data').notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ── Audit Logs (#232) ──────────────────────────────────────────────────────

/**
 * The fixed list of security events written to audit_logs. Stored as text rather than a
 * Postgres enum so adding an action is a code change, not a type migration.
 */
export const AUDIT_ACTIONS = [
  'account_created',
  'sign_in',
  'sign_in_google',
  'sign_in_failed',
  'sign_out',
  'password_changed',
  'password_reset_requested',
  'password_reset',
  'email_verified',
  /** Also the counter for the daily limit on change requests. */
  'email_change_requested',
  'email_changed',
  'account_deleted',
  'session_revoked',
  'sessions_revoked_others',
  'token_reuse_detected',
  'data_exported',
  'integration_connected_google',
  'integration_connected_spotify',
  'integration_connected_github',
  'integration_disconnected_google',
  'integration_disconnected_spotify',
  'integration_disconnected_github',
  /** Not a security event: the publish counter for the daily limit, which a delete must not reset. */
  'template_published',
  /** Not a security event: the cooldown clock for changing a creator handle. Only changes are logged, not the first claim. */
  'handle_changed',
  /** Not a security event: the counter for the daily collection limit, which a delete must not reset. */
  'collection_created',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Security log of sensitive account actions. Deliberately minimal: no IP, no raw User-Agent,
 * no email, no token - only who, what, when, which session and a coarse "Browser · OS".
 * Rows cascade with the user (GDPR erasure); account_deleted is written afterwards with a
 * null userId as an anonymous tombstone. Purged after AUDIT_RETENTION_DAYS (audit.service.ts).
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Null for a failed sign-in on an unknown email and for the account_deleted tombstone. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').$type<AuditAction>().notNull(),
    /** Refresh session the event concerns, when there is one. No FK, so the row outlives the session. */
    sessionId: uuid('session_id'),
    /** Same coarse "Browser · OS" label as refresh_sessions.device_label. */
    deviceLabel: text('device_label'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_user_created_idx').on(table.userId, table.createdAt),
    index('audit_logs_created_idx').on(table.createdAt),
  ],
);

// ── Community templates (public gallery) ───────────────────────────────────

/** Moderation state. `hidden`: auto-hidden by reports, awaiting review. `removed`: taken down by an admin. */
export const TEMPLATE_STATUSES = ['visible', 'hidden', 'removed'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

/**
 * A layout a verified user published for everyone. `data` holds the validated SavedTemplate
 * envelope without id/name (layout geometry, appearance, widget visibility only - never tokens).
 * `search` is a tsvector written by the service on every insert/update, not a generated column
 * (array_to_string is not immutable, which Postgres requires of a generation expression).
 */
export const communityTemplates = pgTable(
  'community_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    data: jsonb('data').notNull(),
    /** The layout grid version of `data`; clients refuse a version newer than their own. */
    v: integer('v').notNull(),
    /** Oldest extension version that can apply it, when the author said so. */
    minApp: text('min_app'),
    likesCount: integer('likes_count').notNull().default(0),
    reportsCount: integer('reports_count').notNull().default(0),
    status: text('status').$type<TemplateStatus>().notNull().default('visible'),
    search: tsvector('search')
      .notNull()
      .default(sql`''::tsvector`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('community_templates_status_chk', sql`${table.status} in ('visible', 'hidden', 'removed')`),
    index('community_templates_status_created_idx').on(table.status, table.createdAt),
    index('community_templates_status_likes_idx').on(table.status, table.likesCount),
    index('community_templates_search_idx').using('gin', table.search),
    index('community_templates_tags_idx').using('gin', table.tags),
    index('community_templates_author_idx').on(table.authorId),
  ],
);

export const templateLikes = pgTable(
  'template_likes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    templateId: uuid('template_id')
      .notNull()
      .references(() => communityTemplates.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Server-keyed digest of the liker's network (lib/network-digest.ts); cleared after 30 days. */
    ipHash: text('ip_hash'),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.templateId] }),
    index('template_likes_template_idx').on(table.templateId),
    // Trending counts a template's likes of the last 7 days.
    index('template_likes_template_created_idx').on(table.templateId, table.createdAt),
  ],
);

export const templateReports = pgTable(
  'template_reports',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    templateId: uuid('template_id')
      .notNull()
      .references(() => communityTemplates.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.templateId] }),
    index('template_reports_template_idx').on(table.templateId),
  ],
);

// ── Collections ────────────────────────────────────────────────────────────

// The column builders' own types are long; the inferred return is the point of these two helpers.
/* eslint-disable @typescript-eslint/explicit-function-return-type */
const createdAtColumn = (name = 'created_at') => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const updatedAtColumn = () => createdAtColumn('updated_at');
/* eslint-enable @typescript-eslint/explicit-function-return-type */

export const COLLECTION_VISIBILITIES = ['public', 'private'] as const;
export type CollectionVisibility = (typeof COLLECTION_VISIBILITIES)[number];

/** A named, ordered shelf of community templates. Same moderation states as a template. */
export const collections = pgTable(
  'collections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    visibility: text('visibility').$type<CollectionVisibility>().notNull().default('public'),
    /** Rows in collection_items, kept in step under the collection's row lock. */
    itemsCount: integer('items_count').notNull().default(0),
    reportsCount: integer('reports_count').notNull().default(0),
    status: text('status').$type<TemplateStatus>().notNull().default('visible'),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check('collections_status_chk', sql`${table.status} in ('visible', 'hidden', 'removed')`),
    check('collections_visibility_chk', sql`${table.visibility} in ('public', 'private')`),
    index('collections_owner_idx').on(table.ownerId),
    index('collections_public_created_idx').on(table.status, table.visibility, table.createdAt),
  ],
);

export const collectionItems = pgTable(
  'collection_items',
  {
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    templateId: uuid('template_id')
      .notNull()
      .references(() => communityTemplates.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    addedAt: createdAtColumn('added_at'),
  },
  (table) => [
    primaryKey({ columns: [table.collectionId, table.templateId] }),
    index('collection_items_template_idx').on(table.templateId),
  ],
);

/** Same shape as template_reports: one per user, the 5th from distinct users hides the collection. */
export const collectionReports = pgTable(
  'collection_reports',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.collectionId] }),
    index('collection_reports_collection_idx').on(table.collectionId),
  ],
);

// ── Relations ──────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ many }) => ({
  refreshSessions: many(refreshSessions),
  oauthAccounts: many(oauthAccounts),
  oauthStates: many(oauthStates),
  emailTokens: many(emailTokens),
  auditLogs: many(auditLogs),
}));

export const refreshSessionsRelations = relations(refreshSessions, ({ one }) => ({
  user: one(users, { fields: [refreshSessions.userId], references: [users.id] }),
}));

export const oauthAccountsRelations = relations(oauthAccounts, ({ one }) => ({
  user: one(users, { fields: [oauthAccounts.userId], references: [users.id] }),
}));
