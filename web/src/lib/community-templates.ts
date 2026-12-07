/**
 * The community gallery's client side (docs/community-templates-api.md): the API calls,
 * and the small pure rules around them (link parsing, tags, the "turns off" note, error text).
 */
import { ApiError, apiDelete, apiGet, apiGetPublic, apiPost, apiPut } from './api';
import { WIDGETS, type SavedTemplate, type WidgetId } from './dashboard-grid';
import { appVersion } from './chrome-runtime';
import { shownInTemplate } from './templates';

export type Sort = 'new' | 'top';
export type ReportReason = 'spam' | 'offensive' | 'broken' | 'other';

export interface CommunitySummary {
  id: string;
  name: string;
  description: string;
  tags: string[];
  v: number;
  minApp: string | null;
  likes: number;
  /** `handle` only for a public profile; a server from before handles were listed sends none. */
  author: { name: string; handle?: string | null };
  preview: { i: string; x: number; y: number; w: number; h: number }[];
  createdAt: string;
  updatedAt: string;
}

export interface MyTemplate extends CommunitySummary {
  status: 'visible' | 'hidden' | 'removed';
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

const PAGE_SIZE = 20;
export const NAME_MAX = 40;
export const DESCRIPTION_MAX = 200;
export const TAGS_MAX = 5;
export const REPORT_REASONS: readonly { id: ReportReason; label: string }[] = [
  { id: 'spam', label: 'Spam' },
  { id: 'offensive', label: 'Offensive' },
  { id: 'broken', label: 'Broken' },
  { id: 'other', label: 'Other' },
];

const enc = encodeURIComponent;

export const COMMUNITY_URL = 'https://windom.app/community';

/** The creator's page on windom.app; null without a public handle, and for anything not shaped like one. */
export const creatorUrl = (handle: string | null | undefined): string | null =>
  handle && /^[a-z0-9-]{3,24}$/.test(handle) ? `https://windom.app/u/${handle}` : null;

export function listCommunity(opts: {
  q: string;
  sort: Sort;
  cursor?: string | null;
}): Promise<Page<CommunitySummary>> {
  const params = new URLSearchParams({ sort: opts.sort, limit: String(PAGE_SIZE) });
  if (opts.q.trim()) params.set('q', opts.q.trim());
  if (opts.cursor) params.set('cursor', opts.cursor);
  return apiGetPublic(`/templates?${params}`);
}

export const getCommunity = (id: string) => apiGetPublic<CommunitySummary>(`/templates/${enc(id)}`);
export const getCommunityData = (id: string) => apiGetPublic<SavedTemplate>(`/templates/${enc(id)}/data`);
export const likeCommunity = (id: string) => apiPut<{ liked: boolean; likes: number }>(`/templates/${enc(id)}/like`);
export const unlikeCommunity = (id: string) =>
  apiDelete<{ liked: boolean; likes: number }>(`/templates/${enc(id)}/like`);
export const reportCommunity = (id: string, reason: ReportReason) =>
  apiPost<{ alreadyReported?: boolean }>(`/templates/${enc(id)}/report`, { reason });
export const listMine = () => apiGet<Page<MyTemplate>>(`/me/templates?limit=50`);
export const listMyLikes = () => apiGet<Page<CommunitySummary>>(`/me/likes?limit=50`);
export const deleteMine = (id: string) => apiDelete<{ success: boolean }>(`/templates/${enc(id)}`);

export interface PublishInput {
  name: string;
  description: string;
  tags: string[];
  template: SavedTemplate;
}

export const publishTemplate = (input: PublishInput) => {
  // The gallery holds wide layouts only: whoever applies one keeps their own narrow arrangement.
  const template = { ...input.template };
  delete template.small;
  return apiPost<{ id: string }>('/templates', { ...input, template, minApp: appVersion() || undefined });
};

/** The id in a pasted `https://windom.app/templates/<id>` link or a bare id; null when it is neither. */
export function parseTemplateRef(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const link = /^https?:\/\/(?:www\.)?windom\.app\/templates\/([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(text);
  let id = text;
  if (link?.[1]) {
    try {
      id = decodeURIComponent(link[1]);
    } catch {
      return null; // a malformed %-escape is not an id
    }
  }
  return /^[A-Za-z0-9_-]{6,64}$/.test(id) ? id : null;
}

/** A link with a username or password in it (`https://user:pass@host/...`): never accepted, and worth saying so. */
export const hasLinkCredentials = (input: string): boolean => /^https?:\/\/[^/?#\s]*@/i.test(input.trim());

/** Comma or space separated words as the server's tag slugs: lowercase, 2-24 characters, no repeats, at most five. */
export function parseTags(input: string): string[] {
  const slugs = input
    .toLowerCase()
    .split(/[\s,]+/)
    .map((t) => t.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && t.length <= 24);
  return [...new Set(slugs)].slice(0, TAGS_MAX);
}

/** The widgets a template turns off, by label: those it hides outright and those whose switch it sets off. */
export function turnsOff(template: Pick<SavedTemplate, 'off' | 'settings' | 'pinned'>): string[] {
  const shown = shownInTemplate(template.settings, template.pinned);
  const ids = new Set<WidgetId>(template.off ?? []);
  for (const id of ['weather', 'links', 'focus', 'quote'] as const) if (!shown.has(id)) ids.add(id);
  return [...ids].map((id) => WIDGETS[id]?.label ?? id);
}

/** What went wrong, in words for the person, from a failed publish, like or report. */
export function describeError(err: unknown, doing: 'publish' | 'like' | 'report'): string {
  if (!(err instanceof ApiError)) return err instanceof Error ? err.message : 'Something went wrong.';
  switch (err.code) {
    case 'EMAIL_NOT_VERIFIED':
      return `Verify your email address to ${doing}. Open the account settings to resend the link.`;
    case 'TEMPLATE_TOO_LARGE':
      return 'This layout is too large to publish. Remove some styled tiles and try again.';
    case 'TEMPLATE_VERSION_NEWER':
      return 'This layout was made by a newer WindoM. Update WindoM first.';
    case 'PUBLISH_LIMIT':
      return `${err.message}. Try again tomorrow.`;
    case 'LIKE_LIMIT':
      return err.message;
    case 'TEMPLATE_LIMIT':
      return 'You have 20 templates published, the most allowed. Delete one first.';
    case 'INVALID_TEMPLATE':
      return `The server did not accept this layout: ${err.message}`;
    default:
  }
  if (err.status === 413) return 'This layout is too large to publish.';
  if (err.status === 400) return `The server did not accept this: ${err.message}`;
  if (err.status === 401) return `Sign in to ${doing}.`;
  if (err.status === 429) return 'Too many requests. Wait a moment and try again.';
  return err.message;
}
