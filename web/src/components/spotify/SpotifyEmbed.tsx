import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useOnePlayingTab, useSpotifyEmbedItem, useSpotifyEmbedTheme } from '../../hooks/useSpotifyEmbed';
import { embedFrameFor, embedSrc, openSrc, type EmbedFrame } from '../../lib/spotify-embed';
import type { SpotifyItem } from '../../lib/spotify-uri';

/** Spotify's own player for the saved link. Nothing is loaded until a link is saved. */
export function SpotifyEmbed() {
  const { item } = useSpotifyEmbedItem();
  // Keyed by item: a new link is a new frame with its own loading state.
  return item ? <EmbedFrame key={`${item.type}:${item.id}`} item={item} /> : null;
}

/** How long a frame may take before the tile says it did not load (blocked or offline). */
const LOAD_TIMEOUT_MS = 12000;

/** The frame Spotify should draw for the tile this box fills (rules: embedFrameFor). */
function useEmbedFrame() {
  const boxRef = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<EmbedFrame>(() => embedFrameFor(0, 0));
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const next = embedFrameFor(box.clientWidth, box.clientHeight);
      setFrame((prev) => (prev.layout === next.layout && prev.height === next.height ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [boxRef, frame] as const;
}

function EmbedFrame({ item }: { item: SpotifyItem }) {
  const frameRef = useOnePlayingTab();
  const { theme } = useSpotifyEmbedTheme();
  const [boxRef, frame] = useEmbedFrame();
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  useEffect(() => {
    const timer = window.setTimeout(() => setState((s) => (s === 'loading' ? 'failed' : s)), LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      ref={boxRef}
      className="spotify-embed"
      aria-busy={state === 'loading'}
      data-state={state}
      data-layout={frame.layout}
      style={{ '--spotify-embed-h': frame.height === null ? '100%' : `${frame.height}px` } as CSSProperties}
    >
      <iframe
        ref={frameRef}
        src={embedSrc(item, theme)}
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
