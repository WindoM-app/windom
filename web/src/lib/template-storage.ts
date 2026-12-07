/**
 * How saved templates sit in chrome.storage.sync, which holds 8 KB per item. In settings (and on
 * the server) they are one list, `templates.saved`. In storage the `templates` item keeps their wide
 * layouts - the shape older versions read - and each narrow layout is an item of its own. Templates
 * that no longer fit the one item (a merge can pass the cap) get their own items too, so none is
 * ever dropped for room.
 */
import type { SavedTemplate } from './dashboard-grid';
import { syncStorage } from './chrome-storage';

export const NARROW_PREFIX = 'windom_tpl_n_';
export const EXTRA_PREFIX = 'windom_tpl_x_';
/** Most of an item's 8192 bytes a value may take, with room for the key. */
export const SYNC_BUDGET_BYTES = 7600;
export const bytesOf = (key: string, value: unknown) => new TextEncoder().encode(key + JSON.stringify(value)).length;

export const isTemplateKey = (key: string) =>
  key === 'templates' || key.startsWith(NARROW_PREFIX) || key.startsWith(EXTRA_PREFIX);

export function sideEntries(t: SavedTemplate): { wide: SavedTemplate; narrow: SavedTemplate['small'] } {
  const { small, ...wide } = t;
  return { wide, narrow: small };
}

/** The storage items for this list, the `templates` item included. */
export function splitTemplates(saved: readonly SavedTemplate[]): Record<string, unknown> {
  const main: SavedTemplate[] = [];
  const side: Record<string, unknown> = {};
  let full = false;
  saved.forEach((t, ord) => {
    const { wide, narrow } = sideEntries(t);
    if (narrow !== undefined) side[NARROW_PREFIX + t.id] = narrow;
    full ||= bytesOf('templates', { saved: [...main, wide] }) > SYNC_BUDGET_BYTES;
    if (full) side[EXTRA_PREFIX + t.id] = { ...wide, ord };
    else main.push(wide);
  });
  return { templates: { saved: main }, ...side };
}

/** The list as settings hold it, from every item of sync storage. */
export function joinTemplates(raw: Record<string, unknown>): SavedTemplate[] {
  const stored = (raw.templates as { saved?: unknown } | undefined)?.saved;
  const main = Array.isArray(stored) ? (stored as SavedTemplate[]).filter(Boolean) : [];
  const extra = Object.entries(raw)
    .filter(([k]) => k.startsWith(EXTRA_PREFIX))
    .map(([, v]) => v as SavedTemplate & { ord?: number })
    .filter((t) => !main.some((m) => m.id === t.id))
    .sort((a, b) => (a.ord ?? 0) - (b.ord ?? 0))
    .map(({ ord: _, ...t }) => t as SavedTemplate);
  return [...main, ...extra].map((t) => {
    const small = raw[NARROW_PREFIX + t.id] as SavedTemplate['small'];
    return small === undefined ? t : { ...t, small };
  });
}

/** Side items in storage that `next` no longer has. */
export function staleTemplateKeys(stored: Record<string, unknown>, next: Record<string, unknown>): string[] {
  return Object.keys(stored).filter((k) => k !== 'templates' && isTemplateKey(k) && !(k in next));
}

/** `syncStorage.setMultiple` for settings sections, with `templates` laid out as above. */
export async function writeSections(values: Record<string, unknown>): Promise<boolean> {
  const templates = values.templates as { saved?: SavedTemplate[] } | undefined;
  if (!templates) return syncStorage.setMultiple(values);
  const split = splitTemplates(templates.saved ?? []);
  const ok = await syncStorage.setMultiple({ ...values, ...split });
  if (ok) {
    try {
      const stale = staleTemplateKeys(await syncStorage.getAll(), split);
      if (stale.length) await chrome.storage.sync.remove(stale);
    } catch {
      // Left behind, an unused item does no harm and goes with the next write.
    }
  }
  return ok;
}
