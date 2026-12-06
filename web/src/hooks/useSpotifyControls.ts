/** What the player card asks Spotify beyond playback: the plan, the like, the devices. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { spotifyFor } from '../lib/spotify-source';
import type { SpotifyDeviceInfo, SpotifyFailure, SpotifyProduct, SpotifyTrack } from '../lib/spotify-api';
import { useSpotifyAccess } from './useSpotifyAccess';

/**
 * Premium or not, from /me. 'unknown' (no scope, or not asked yet) is treated
 * as allowed: Spotify itself refuses what it must, and we show that.
 */
export function useSpotifyProduct(): SpotifyProduct {
  const { source } = useSpotifyAccess();
  const [product, setProduct] = useState<SpotifyProduct>('unknown');
  useEffect(() => {
    setProduct('unknown');
    if (!source) return;
    let live = true;
    void spotifyFor(source)
      .fetchProduct()
      .then((result) => {
        if (live && result.ok) setProduct(result.data);
      });
    return () => {
      live = false;
    };
  }, [source]);
  return product;
}

export interface SpotifyLike {
  /** Null until known. */
  liked: boolean | null;
  /** The token lacks the library scope: the user has to reconnect. */
  needsReconnect: boolean;
  /** A failure to report, other than the scope. Cleared by the next try. */
  failure: SpotifyFailure | null;
  toggle: () => void;
}

/** Whether `track` is saved, and a toggle that shows the change first and undoes it if Spotify refuses. */
export function useSpotifyLike(track: SpotifyTrack | null): SpotifyLike {
  const { source } = useSpotifyAccess();
  const id = track?.id ?? null;
  const [liked, setLiked] = useState<boolean | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [failure, setFailure] = useState<SpotifyFailure | null>(null);
  /** Bumped by every toggle and track change, so older answers are ignored. */
  const epochRef = useRef(0);
  const likedRef = useRef(liked);
  useEffect(() => {
    likedRef.current = liked;
  }, [liked]);

  useEffect(() => {
    const epoch = ++epochRef.current;
    setLiked(null);
    setFailure(null);
    if (!source || !id) return;
    void spotifyFor(source)
      .fetchLikedState([id])
      .then((result) => {
        if (epoch !== epochRef.current) return;
        if (result.ok) setLiked(result.data[id] === true);
        else if (result.failure === 'SCOPE_MISSING') setNeedsReconnect(true);
      });
    return () => {
      epochRef.current += 1;
    };
  }, [source, id]);

  const toggle = useCallback(() => {
    if (!source || !id) return;
    const epoch = ++epochRef.current;
    const before = likedRef.current === true;
    setLiked(!before);
    setFailure(null);
    void spotifyFor(source)
      .setLiked(id, !before)
      .then((result) => {
        if (epoch !== epochRef.current || result.ok) return;
        setLiked(before);
        if (result.failure === 'SCOPE_MISSING') setNeedsReconnect(true);
        else setFailure(result.failure);
      });
  }, [source, id]);

  return { liked, needsReconnect, failure, toggle };
}

export interface SpotifyDevices {
  devices: SpotifyDeviceInfo[];
  /** 'loading' until the first answer after opening. */
  status: 'loading' | 'ready' | SpotifyFailure;
}

/** The devices Spotify can play on, read each time `open` turns true. */
export function useSpotifyDevices(open: boolean): SpotifyDevices {
  const { source } = useSpotifyAccess();
  const [state, setState] = useState<SpotifyDevices>({ devices: [], status: 'loading' });
  useEffect(() => {
    if (!open || !source) return;
    let live = true;
    setState((prev) => ({ ...prev, status: 'loading' }));
    void spotifyFor(source)
      .fetchDevices()
      .then((result) => {
        if (!live) return;
        setState(result.ok ? { devices: result.data, status: 'ready' } : { devices: [], status: result.failure });
      });
    return () => {
      live = false;
    };
  }, [open, source]);
  return state;
}
