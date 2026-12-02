import { useSettings } from '../contexts/SettingsContext';
import { defaultSettings, type QuickLink } from '../types/settings';
import { moveItem } from '../lib/quick-links';

const MAX_LINKS = 27;

export function useLinks() {
  const { settings, update } = useSettings();
  const links = settings.widgets.quickLinks ?? defaultSettings.widgets.quickLinks;

  const setLinks = (newLinks: QuickLink[]) => update('widgets', { quickLinks: newLinks });

  const addLink = (link?: QuickLink) => {
    if (links.length >= MAX_LINKS) return;
    const isValidLink = (v: unknown): v is QuickLink =>
      typeof v === 'object' && v !== null && 'url' in v && 'name' in v;
    setLinks([...links, isValidLink(link) ? link : { name: 'New Link', url: 'https://', icon: '' }]);
  };

  const removeLink = (index: number) => {
    setLinks(links.filter((_, i) => i !== index));
  };

  const updateLink = (index: number, updated: QuickLink) => {
    const next = [...links];
    next[index] = updated;
    setLinks(next);
  };

  const moveLink = (from: number, to: number) => setLinks(moveItem(links, from, to));

  /** Puts a removed link back where it was (the dock's Undo). */
  const insertLink = (index: number, link: QuickLink) => {
    if (links.length >= MAX_LINKS) return;
    const next = [...links];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, link);
    setLinks(next);
  };

  return { links, setLinks, addLink, removeLink, updateLink, moveLink, insertLink };
}
