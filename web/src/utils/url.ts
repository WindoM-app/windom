/** Longest link name and address a quick link may have (chrome.storage.sync holds all links in one 8 KB item). */
export const LINK_NAME_MAX = 60;
export const LINK_URL_MAX = 512;

/** Only HTTP(S) destinations are supported for user-configurable links. */
export function isValidUrl(url: string): boolean {
  try {
    if (url.length > 2048) return false;
    const parsed = new URL(url);
    // Chrome percent-encodes a space in a host instead of throwing, as Node does.
    if (parsed.hostname.includes('%')) return false;
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** `localhost:3000`, `host:8080/path`: a host and a port, which a scheme test would take for `localhost:`. */
const HOST_PORT = /^[^\s/?#@:[\]]+:\d{1,5}(?:[/?#]|$)/;

/** A typed address becomes a URL: a bare `example.com` gets https://, `host:port` gets http://, a scheme is kept. */
export function toDestination(typed: string): string {
  const t = typed.trim();
  if (HOST_PORT.test(t)) return `http://${t}`;
  return HAS_SCHEME.test(t) ? t : `https://${t}`;
}

export type UrlCheck = { ok: true; url: string } | { ok: false; error: string };

/** Normalises a typed address and says what is wrong with it when it cannot be used. */
export function checkLinkUrl(typed: string): UrlCheck {
  const t = typed.trim();
  if (!t) return { ok: false, error: 'Enter a web address, such as example.com.' };
  const url = toDestination(t);
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  if (scheme && scheme !== 'http' && scheme !== 'https') {
    return { ok: false, error: `Only HTTP or HTTPS addresses work, not "${scheme}:".` };
  }
  if (url.length > LINK_URL_MAX) {
    return { ok: false, error: `That address is too long (${url.length} of ${LINK_URL_MAX} characters).` };
  }
  if (!isValidUrl(url)) {
    return { ok: false, error: 'That is not a valid web address (HTTP or HTTPS), such as example.com.' };
  }
  return { ok: true, url };
}

/** The host without a leading `www.`, or '' when the URL has none. */
export function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * A site-icon address from Google's favicon service, or '' unless the user
 * switched site icons on: asking sends the link's hostname to Google, so
 * nothing is requested by default.
 */
export function getFaviconUrl(url: string, enabled = false): string {
  if (!enabled || !isValidUrl(url)) return '';
  try {
    const { hostname } = new URL(url);
    if (!hostname.includes('.')) return '';
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;
  } catch {
    return '';
  }
}
