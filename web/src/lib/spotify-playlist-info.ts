/**
 * A playlist's name and cover, asked from Spotify when the card is shown. The
 * library bundles IDs only: Spotify's names and artwork are not stored.
 * https://developer.spotify.com/documentation/embeds/reference/oembed
 */

export interface PlaylistInfo {
  title: string;
  cover: string | null;
}

/** `gone`: Spotify no longer has it. `offline`: could not ask; worth asking again. */
export type PlaylistLookup = PlaylistInfo | 'gone' | 'offline';

const cache = new Map<string, Promise<PlaylistLookup>>();

function coverFrom(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === 'https:' && /\.(scdn\.co|spotifycdn\.com)$/.test(hostname) ? value : null;
  } catch {
    return null;
  }
}

async function ask(id: string): Promise<PlaylistLookup> {
  const url = encodeURIComponent(`https://open.spotify.com/playlist/${id}`);
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${url}`, {
      credentials: 'omit',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return 'gone';
    if (!res.ok) return 'offline';
    const body = (await res.json()) as { title?: unknown; thumbnail_url?: unknown };
    if (typeof body.title !== 'string' || !body.title) return 'offline';
    return { title: body.title, cover: coverFrom(body.thumbnail_url) };
  } catch {
    return 'offline';
  }
}

/** Answers are kept for this tab only. */
export function lookUpPlaylist(id: string): Promise<PlaylistLookup> {
  let found = cache.get(id);
  if (!found) {
    found = ask(id).then((result) => {
      if (result === 'offline') cache.delete(id);
      return result;
    });
    cache.set(id, found);
  }
  return found;
}
