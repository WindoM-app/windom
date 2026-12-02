/** Search engines and how typed text becomes a page to open. Shared by the search overlay and the search widget. */
import type { GeneralSettings } from '../types/settings';
import { isValidUrl } from '../utils/url';

export type SearchEngine = GeneralSettings['searchEngine'];

export const ENGINES: Record<SearchEngine, string> = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  brave: 'https://search.brave.com/search?q=',
};

export const ENGINE_LABELS: Record<SearchEngine, string> = {
  google: 'Google',
  bing: 'Bing',
  duckduckgo: 'DDG',
  brave: 'Brave',
};

export const ENGINE_LIST: SearchEngine[] = ['google', 'bing', 'duckduckgo', 'brave'];

/** Typed text as a web address when it looks like one ("example.com", "localhost:3000"), else ''. */
export function resolveAsUrl(input: string): string {
  const s = input.trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^localhost(:\d+)?(\/.*)?$/i.test(s)) return `http://${s}`;
  if (/^[a-zA-Z0-9]([a-zA-Z0-9-]*\.)+[a-zA-Z]{2,}(:\d+)?(\/.*)?$/.test(s)) return `https://${s}`;
  return '';
}

/** Where typed text goes: the web address it names, or a search for it. Only http(s) addresses are opened. */
export function destinationFor(input: string, engine: SearchEngine): string {
  const url = resolveAsUrl(input);
  return isValidUrl(url) ? new URL(url).href : (ENGINES[engine] ?? ENGINES.google) + encodeURIComponent(input.trim());
}
