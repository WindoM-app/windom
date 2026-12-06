import { useMemo } from 'react';
import { useSettings } from '../contexts/SettingsContext';
import { defaultSettings, type QuickLink } from '../types/settings';
import { LINK_NAME_MAX, LINK_URL_MAX } from '../utils/url';
import { MAX_LINKS, linksFit, moveItem, newLinkId, normaliseLinks } from '../lib/quick-links';

export type LinkInput = Pick<QuickLink, 'name' | 'url' | 'icon'>;

export type LinkSave =
  { ok: true } | { ok: false; reason: 'full' | 'too-long' | 'too-large' | 'failed'; message: string };

const refuse = (reason: 'full' | 'too-long' | 'too-large' | 'failed', message: string): LinkSave => ({
  ok: false,
  reason,
  message,
});

/** The quick links: read (well-formed, with ids, at most MAX_LINKS) and written (capped, measured, never silently lost). */
export function useLinks() {
  const { settings, update } = useSettings();
  const stored = settings.widgets.quickLinks ?? defaultSettings.widgets.quickLinks;
  const links = useMemo(() => normaliseLinks(stored).links, [stored]);

  /** Writes the whole list, or says why it will not fit. Nothing is changed when it refuses. */
  const setLinks = async (next: QuickLink[]): Promise<LinkSave> => {
    if (next.length > MAX_LINKS) return refuse('full', `${MAX_LINKS} of ${MAX_LINKS} links used.`);
    if (!linksFit(settings.widgets, next)) {
      return refuse(
        'too-large',
        'Not enough sync storage for these links. Shorten some names or addresses, or remove a link.',
      );
    }
    const saved = await update('widgets', { quickLinks: next });
    return saved ? { ok: true } : refuse('failed', 'Your links could not be saved. Try again.');
  };

  const tooLong = (link: LinkInput): LinkSave | null => {
    if (link.name.length > LINK_NAME_MAX)
      return refuse('too-long', `Names are limited to ${LINK_NAME_MAX} characters.`);
    if (link.url.length > LINK_URL_MAX)
      return refuse('too-long', `Addresses are limited to ${LINK_URL_MAX} characters.`);
    return null;
  };

  const addLink = async (link: LinkInput): Promise<LinkSave> => {
    if (links.length >= MAX_LINKS) return refuse('full', `${MAX_LINKS} of ${MAX_LINKS} links used.`);
    return tooLong(link) ?? setLinks([...links, { ...link, id: newLinkId() }]);
  };

  /** Adds several at once (an import); the caller has already checked them. */
  const addLinks = (more: QuickLink[]) => setLinks([...links, ...more]);

  const removeLink = (index: number) => setLinks(links.filter((_, i) => i !== index));

  const updateLink = async (index: number, updated: QuickLink): Promise<LinkSave> => {
    const bad = tooLong(updated);
    if (bad) return bad;
    const next = [...links];
    next[index] = { ...updated, id: links[index]?.id ?? updated.id };
    return setLinks(next);
  };

  const moveLink = (from: number, to: number) => setLinks(moveItem(links, from, to));

  /** Puts a removed link back where it was (Undo). */
  const insertLink = (index: number, link: QuickLink): Promise<LinkSave> => {
    const next = [...links];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, link);
    return setLinks(next);
  };

  return { links, setLinks, addLink, addLinks, removeLink, updateLink, moveLink, insertLink };
}
