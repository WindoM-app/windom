/** Pure helpers for the quick links: the dock's menu, keyboard and drag, and the rules the Settings tab and the saved list share. */
import type { QuickLink } from '../types/settings';
import { LINK_NAME_MAX, checkLinkUrl, hostLabel } from '../utils/url';
import { hashCode } from '../utils/hash';

export const DOCK_ITEMS_PER_ROW = 9;
const DOCK_MAX_ROWS = 3;
/** The one maximum number of links: what the dock can show, what Settings lets you add, what is kept on load. */
export const MAX_LINKS = DOCK_MAX_ROWS * DOCK_ITEMS_PER_ROW;

/** `items` with the item at `from` moved to position `to` (clamped). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= items.length) return next;
  const target = Math.max(0, Math.min(items.length - 1, to));
  if (target === from) return next;
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item as T);
  return next;
}

/** "GitHub, position 3 of 8" - spoken after every move. */
export function describePosition(name: string, index: number, total: number): string {
  return `${name}, position ${index + 1} of ${total}`;
}

/** A fresh id for a link added now. Older links get `m<index>` when first read. */
export function newLinkId(): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : '';
  return `n${rand || Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Reads whatever is stored as the link list: keeps well-formed entries, gives
 * each a unique id (old data gets `m<index>`, nothing is written back by
 * reading), and keeps at most MAX_LINKS.
 */
export function normaliseLinks(raw: unknown): { links: QuickLink[] } {
  if (!Array.isArray(raw)) return { links: [] };
  const used = new Set<string>();
  const links: QuickLink[] = [];
  raw.forEach((entry, index) => {
    if (links.length >= MAX_LINKS) return;
    if (typeof entry !== 'object' || entry === null) return;
    const e = entry as Partial<QuickLink>;
    if (typeof e.name !== 'string' || typeof e.url !== 'string') return;
    let id = typeof e.id === 'string' && e.id && !used.has(e.id) ? e.id : `m${index}`;
    while (used.has(id)) id += '_';
    used.add(id);
    links.push({ id, name: e.name, url: e.url, icon: typeof e.icon === 'string' ? e.icon : '' });
  });
  return { links };
}

/** chrome.storage.sync allows 8192 bytes per item; the whole `widgets` section is one item. */
const SYNC_ITEM_BUDGET = 8000;

/** Whether the `widgets` section would still fit one sync item with these links. */
export function linksFit(widgets: object, links: readonly QuickLink[]): boolean {
  const bytes = new TextEncoder().encode('widgets' + JSON.stringify({ ...widgets, quickLinks: links })).length;
  return bytes <= SYNC_ITEM_BUDGET;
}

export type LinkResolved = { ok: true; link: Pick<QuickLink, 'name' | 'url' | 'icon'> } | { ok: false; error: string };

/** A typed name and address as a link to save: bare hosts get a scheme, an empty name becomes the hostname. */
export function resolveLink(name: string, typedUrl: string): LinkResolved {
  const checked = checkLinkUrl(typedUrl);
  if (!checked.ok) return checked;
  const trimmed = name.trim();
  if (trimmed.length > LINK_NAME_MAX) {
    return { ok: false, error: `That name is too long (${trimmed.length} of ${LINK_NAME_MAX} characters).` };
  }
  return { ok: true, link: { name: trimmed || hostLabel(checked.url), url: checked.url, icon: '' } };
}

function addressKey(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    return `${u.protocol}//${u.hostname.replace(/^www\./, '').toLowerCase()}:${u.port}${path}${u.search}${u.hash}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

/** Whether two addresses point at the same place (case, `www.` and a trailing slash do not count). */
export function sameAddress(a: string, b: string): boolean {
  return addressKey(a) === addressKey(b);
}

/** The letter and hue of a link's avatar: stable per site, so two links rarely look alike. */
export function avatarOf(link: Pick<QuickLink, 'name' | 'url'>): { letter: string; hue: number } {
  const host = hostLabel(link.url);
  const source = link.name.trim() || host || '?';
  const letter = (Array.from(source)[0] ?? '?').toLocaleUpperCase();
  return { letter, hue: Math.abs(hashCode(host || source)) % 360 };
}

// ─── Import / export: a small, versioned JSON document ───────────────────────

/** The file format: `{ "v": 1, "links": [{ "name", "url" }] }`. */
export function exportLinks(links: readonly QuickLink[]): string {
  return JSON.stringify({ v: 1, links: links.map((l) => ({ name: l.name, url: l.url })) }, null, 2);
}

export type ImportResult =
  { ok: true; add: QuickLink[]; duplicates: number; invalid: number; truncated: number } | { ok: false; error: string };

/** Validates an exported document against the current list: invalid rows and duplicates are skipped, the rest capped at the free room. */
export function parseImport(text: string, existing: readonly QuickLink[]): ImportResult {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  const d = doc as { v?: unknown; links?: unknown } | null;
  if (!d || d.v !== 1 || !Array.isArray(d.links)) {
    return { ok: false, error: 'That is not a WindoM quick-links file (version 1).' };
  }
  const known = existing.map((l) => l.url);
  const add: QuickLink[] = [];
  let duplicates = 0;
  let invalid = 0;
  let truncated = 0;
  const rows = d.links as unknown[];
  for (const [index, row] of rows.entries()) {
    // Room is gone: the rest are not looked at (a huge file would otherwise be parsed row by row for nothing).
    if (existing.length + add.length >= MAX_LINKS) {
      truncated = rows.length - index;
      break;
    }
    const r = row as { name?: unknown; url?: unknown } | null;
    if (!r || typeof r.url !== 'string') {
      invalid++;
      continue;
    }
    const resolved = resolveLink(typeof r.name === 'string' ? r.name : '', r.url);
    if (!resolved.ok) {
      invalid++;
      continue;
    }
    if (known.some((u) => sameAddress(u, resolved.link.url))) {
      duplicates++;
      continue;
    }
    known.push(resolved.link.url);
    add.push({ ...resolved.link, id: newLinkId() });
  }
  return { ok: true, add, duplicates, invalid, truncated };
}
