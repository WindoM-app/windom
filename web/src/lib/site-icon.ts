/**
 * Site icons from the browser's own favicon store (`_favicon`, needs the
 * `favicon` permission). Reading it sends nothing anywhere: Chrome answers from
 * the icons it saved while the user browsed.
 */
import { isValidUrl } from '../utils/url';

/** No one can have visited this, so Chrome answers it with its default globe. */
const NEVER_VISITED = 'http://windom.invalid/';

/** Found icons, so a remount (the drag ghost, a reopened panel) draws at once. */
const found = new Map<string, string>();
let defaultIcon: Promise<Uint8Array> | undefined;

function iconAddress(pageUrl: string): string {
  return `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(pageUrl)}&size=64`;
}

async function iconBytes(pageUrl: string): Promise<Uint8Array> {
  const res = await fetch(iconAddress(pageUrl));
  if (!res.ok) throw new Error(`favicon ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Chrome files an icon under the exact page address. A saved link is often not
 * the address that was visited, so the site's front page is tried too, with and
 * without `www.`.
 */
function candidates(url: string): string[] {
  const page = new URL(url);
  const other = new URL(page.origin);
  other.hostname = page.hostname.startsWith('www.') ? page.hostname.slice(4) : `www.${page.hostname}`;
  return [...new Set([page.href, `${page.origin}/`, other.href])];
}

export function cachedLocalIcon(url: string): string {
  return found.get(url) ?? '';
}

/** The address of the icon Chrome holds for this link, or '' when it holds none. */
export async function findLocalIcon(url: string): Promise<string> {
  if (!isValidUrl(url) || !globalThis.chrome?.runtime?.getURL) return '';
  try {
    defaultIcon ??= iconBytes(NEVER_VISITED);
    const globe = await defaultIcon;
    for (const page of candidates(url)) {
      const bytes = await iconBytes(page);
      if (bytes.length !== globe.length || bytes.some((byte, i) => byte !== globe[i])) {
        const address = iconAddress(page);
        found.set(url, address);
        return address;
      }
    }
  } catch {
    // No `_favicon` here (not Chrome, or not an extension page): the letter stays.
    defaultIcon = undefined;
  }
  return '';
}
