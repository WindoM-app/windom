import { useEffect, useState } from 'react';
import { useOnePlayingTab, useSpotifyEmbedItem } from '../../hooks/useSpotifyEmbed';
import { embedSrc, openSrc } from '../../lib/spotify-embed';
import type { SpotifyItem } from '../../lib/spotify-uri';

/** Spotify's own player for the saved link. Nothing is loaded until a link is saved. */
export function SpotifyEmbed() {
  const { item } = useSpotifyEmbedItem();
  // Keyed by item: a new link is a new frame with its own loading state.
  return item ? <EmbedFrame key={`${item.type}:${item.id}`} item={item} /> : null;
}

/** How long a frame may take before the tile says it did not load (blocked or offline). */
const LOAD_TIMEOUT_MS = 12000;

function EmbedFrame({ item }: { item: SpotifyItem }) {
  const frameRef = useOnePlayingTab();
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  useEffect(() => {
    const timer = window.setTimeout(() => setState((s) => (s === 'loading' ? 'failed' : s)), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="spotify-embed" aria-busy={state === 'loading'} data-state={state}>
      <iframe
        ref={frameRef}
        src={embedSrc(item)}
        title="Spotify player"
        allow="autoplay; encrypted-media; clipboard-write"
        onLoad={() => setState('loaded')}
      />
      {state === 'loading' && <div className="spotify-embed-skeleton" aria-hidden="true" />}
      {state === 'failed' && (
        <p className="spotify-embed-failed" role="status">
          Spotify did not load.{' '}
          <a href={openSrc(item)} target="_blank" rel="noopener noreferrer">
            Open in Spotify
          </a>
        </p>
      )}
    </div>
  );
}
